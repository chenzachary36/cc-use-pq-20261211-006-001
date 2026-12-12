import { code, fields, choice, exists, requireRule, text } from './terms.js';
import { exhibitForms, isDualEntry, coversForm, formsOfMaterial, materialById, materialUnchanged } from './submission.js';

export const reviewerRoles = ['coach', 'curator'];
const requiredKinds = ['story', 'results'];

export function permission(entry, value, previous, at) {
  const dual = isDualEntry(entry);
  fields(value, dual ? ['id', 'form', 'status', 'note'] : ['id', 'status', 'note'], '披露授权');
  const id = code(value.id, '材料编号');
  const item = exists(materialById(entry, id), '材料');
  const status = choice(value.status, ['allow', 'deny'], '披露决定');
  requireRule(item.scope === 'candidate' || status === 'deny', 'PRIVATE_MEDIA', '内部材料不可公开');
  const stamp = { status, note: text(value.note, '授权说明', 120), version: entry.version, at };
  if (!dual) return { ...previous, [id]: stamp };
  const form = choice(value.form, exhibitForms, '展出形态');
  requireRule(item.scope === 'candidate', 'PRIVATE_MEDIA', '内部材料不参与形态授权');
  requireRule(coversForm(item, form), 'FORM_MEDIA', '该材料不可用于本次展出形态');
  const grants = { ...previous };
  grants[id] = { ...grants[id], [form]: stamp };
  return grants;
}

export function review(entry, value, previous, at) {
  const dual = isDualEntry(entry);
  fields(value, dual ? ['role', 'form', 'decision', 'note', 'materials']
    : ['role', 'decision', 'note', 'materials'], '审阅');
  const role = choice(value.role, reviewerRoles, '审阅岗位');
  const decision = choice(value.decision, ['pass', 'hold'], '审阅结论');
  requireRule(Array.isArray(value.materials) && value.materials.length >= 1 && value.materials.length <= 8,
    'REVIEW_MATERIALS', '审阅须指定所依据的材料');
  const materials = value.materials.map(id => code(id, '材料编号'));
  requireRule(new Set(materials).size === materials.length, 'REVIEW_MATERIALS', '审阅材料编号重复');
  const seen = materials.map(id => exists(materialById(entry, id), '材料 ' + id));
  if (decision === 'pass' && role === 'coach') {
    requireRule(seen.some(item => item.kind === 'results'), 'REVIEW_RESULTS', '导师须核对实验结果');
  }
  if (decision === 'pass' && role === 'curator') {
    requireRule(seen.some(item => item.kind === 'story'), 'REVIEW_STORY', '策展须核对项目说明');
  }
  const stamp = {
    decision, note: text(value.note, '审阅说明', 120), materials, version: entry.version, at
  };
  if (!dual) return { ...previous, [role]: stamp };
  const form = choice(value.form, exhibitForms, '展出形态');
  requireRule(seen.every(item => item.scope === 'private' || coversForm(item, form)),
    'FORM_REVIEW', '审阅依据材料不可用于本次展出形态');
  const audits = { ...previous };
  audits[role] = { ...audits[role], [form]: stamp };
  return audits;
}

export function approvedMaterials(state) {
  if (!isDualEntry(state.entry)) {
    return state.entry.media.filter(item => {
      const grant = state.permissions[item.id];
      return item.scope === 'candidate' && grant?.status === 'allow' && grant.version === state.entry.version;
    });
  }
  return formApproved(state, state.booking?.form);
}

export function formApproved(state, form) {
  return state.entry.media.filter(item => {
    if (!coversForm(item, form)) return false;
    const grant = state.permissions[item.id]?.[form];
    return grant?.status === 'allow' && grant.version === state.entry.version;
  });
}

function reviewValid(state, role, form) {
  const record = state.reviews[role]?.[form];
  if (!record || record.decision !== 'pass' || record.version !== state.entry.version) return false;
  const requiredKind = role === 'coach' ? 'results' : 'story';
  return record.materials.some(id => {
    const item = materialById(state.entry, id);
    if (!item || item.kind !== requiredKind) return false;
    return item.scope === 'private' || coversForm(item, form);
  });
}

export function clearanceState(state) {
  const current = state.entry.version;
  if (!isDualEntry(state.entry)) {
    const publicMaterials = approvedMaterials(state);
    const kinds = new Set(publicMaterials.map(item => item.kind));
    const reviewed = reviewerRoles.filter(role => {
      const record = state.reviews[role];
      return record?.decision === 'pass' && record.version === current;
    });
    const missing = requiredKinds.filter(kind => !kinds.has(kind));
    return { reviewed, missing, approved: publicMaterials.map(item => item.id),
      ready: reviewed.length === reviewerRoles.length && missing.length === 0 };
  }
  const forms = {};
  for (const form of exhibitForms) {
    const publicMaterials = formApproved(state, form);
    const kinds = new Set(publicMaterials.map(item => item.kind));
    const reviewed = reviewerRoles.filter(role => reviewValid(state, role, form));
    const missing = requiredKinds.filter(kind => !kinds.has(kind));
    forms[form] = {
      reviewed, missing, approved: publicMaterials.map(item => item.id),
      ready: reviewed.length === reviewerRoles.length && missing.length === 0
    };
  }
  return { forms, ready: exhibitForms.every(form => forms[form].ready) };
}

export function migrateDualState(state, nextEntry, at) {
  const previous = new Map(state.entry.media.map(item => [item.id, item]));
  const permissions = {};
  const reviews = {};
  for (const item of nextEntry.media) {
    const old = previous.get(item.id);
    if (!materialUnchanged(old, item)) continue;
    const allowed = formsOfMaterial(item);
    const grant = state.permissions[item.id];
    if (grant) {
      for (const form of allowed) {
        const record = grant[form];
        if (record) permissions[item.id] = { ...permissions[item.id],
          [form]: { ...record, version: nextEntry.version, at } };
      }
    }
  }
  for (const role of reviewerRoles) {
    for (const form of exhibitForms) {
      const record = state.reviews[role]?.[form];
      if (!record || record.decision !== 'pass' || record.version !== state.entry.version) continue;
      if (record.materials.every(id => {
        const old = previous.get(id);
        const next = materialById(nextEntry, id);
        if (!materialUnchanged(old, next)) return false;
        return next.scope === 'private' || coversForm(next, form);
      })) {
        reviews[role] = { ...reviews[role],
          [form]: { ...record, version: nextEntry.version, at } };
      }
    }
  }
  return { permissions, reviews };
}
