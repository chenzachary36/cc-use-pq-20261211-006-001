import { choice, code, fields, integer, requireRule, text } from './terms.js';

export const mediaKinds = { story: '项目说明', results: '实验结果', mentor: '导师意见' };
export const profiles = ['table', 'screen', 'workbench'];
export const exhibitForms = ['brief', 'full'];
export const formLabels = { brief: '短讲', full: '完整演示' };
export const materialForms = ['brief', 'full', 'both'];
const mediaFields = ['id', 'kind', 'title', 'body', 'scope'];
const dualMediaFields = [...mediaFields, 'forms'];
const legacyFields = ['title', 'team', 'summary', 'profile', 'minutes', 'media'];
const dualFields = ['title', 'team', 'summary', 'forms', 'media'];
const minuteRange = { brief: [5, 15], full: [20, 30] };

export function isDualEntry(entry) {
  return Boolean(entry.forms);
}

export function coversForm(item, form) {
  return item.scope === 'candidate' && (item.forms === 'both' || item.forms === form);
}

export function formsOfMaterial(item) {
  if (item.scope !== 'candidate' || !item.forms) return [];
  return item.forms === 'both' ? exhibitForms : [item.forms];
}

function material(row, dual) {
  requireRule(row && typeof row === 'object' && !Array.isArray(row), 'FIELDS', '材料字段不符');
  const keys = Object.keys(row);
  const allowed = !dual || row.scope === 'private' ? mediaFields : dualMediaFields;
  requireRule(keys.length === allowed.length && allowed.every(key => Object.hasOwn(row, key)),
    'FIELDS', '材料字段不符', { allowed });
  const item = {
    id: code(row.id, '材料编号'),
    kind: choice(row.kind, Object.keys(mediaKinds), '材料分类'),
    title: text(row.title, '材料标题', 48),
    body: text(row.body, '材料正文', 1800),
    scope: choice(row.scope, ['candidate', 'private'], '披露范围')
  };
  if (!dual || item.scope === 'private') return item;
  return { ...item, forms: choice(row.forms, materialForms, '材料可用形态') };
}

function formConfig(row, form) {
  fields(row, ['profile', 'minutes'], '形态条件');
  const [low, high] = minuteRange[form];
  return {
    profile: choice(row.profile, profiles, '设备条件'),
    minutes: integer(row.minutes, low, high, formLabels[form] + '演示分钟')
  };
}

export function submission(id, version, data) {
  requireRule(data && typeof data === 'object' && !Array.isArray(data), 'FIELDS', '展项字段不符');
  const dual = Object.hasOwn(data, 'forms');
  fields(data, dual ? dualFields : legacyFields, '展项');
  requireRule(Array.isArray(data.media) && data.media.length >= 2 && data.media.length <= 8,
    'MATERIAL_COUNT', '每个展项登记 2 至 8 份材料');
  const media = data.media.map(row => material(row, dual));
  requireRule(new Set(media.map(item => item.id)).size === media.length,
    'MATERIAL_DUPLICATE', '同一展项材料编号须唯一');
  requireRule(media.some(item => item.kind === 'story') && media.some(item => item.kind === 'results'),
    'MATERIAL_COVERAGE', '须提交项目说明和实验结果');
  const head = {
    id, version,
    title: text(data.title, '项目名称', 64),
    team: text(data.team, '团队名称', 48),
    summary: text(data.summary, '公开摘要', 160)
  };
  if (!dual) {
    return { ...head,
      profile: choice(data.profile, profiles, '设备条件'),
      minutes: integer(data.minutes, 5, 30, '演示分钟'),
      media
    };
  }
  requireRule(data.forms && typeof data.forms === 'object' && !Array.isArray(data.forms),
    'FIELDS', '形态条件字段不符');
  fields(data.forms, exhibitForms, '形态条件');
  return { ...head,
    forms: Object.fromEntries(exhibitForms.map(form => [form, formConfig(data.forms[form], form)])),
    media
  };
}

export function sameShape(entry, data) {
  return isDualEntry(entry) === Object.hasOwn(data, 'forms');
}

export function editData(entry) {
  const { title, team, summary, media } = entry;
  if (isDualEntry(entry)) return { title, team, summary, forms: entry.forms, media };
  return { title, team, summary, profile: entry.profile, minutes: entry.minutes, media };
}

export function materialById(entry, id) {
  return entry.media.find(item => item.id === id);
}

export function materialUnchanged(previous, next) {
  return previous && next && previous.title === next.title && previous.kind === next.kind
    && previous.body === next.body && previous.scope === next.scope;
}
