import { button, el, field, form, rowlist } from '../ui.js';

const roles = [['coach', '导师'], ['curator', '策展']];
const exhibitForms = ['brief', 'full'];
const formLabels = { brief: '短讲', full: '完整演示' };
const formName = formLabels;

function materialState(item, grants, dual) {
  if (item.scope === 'private') return '仅内部';
  if (!dual) {
    const decision = grants[item.id];
    return decision ? (decision.status === 'allow' ? '公开已授权' : '拒绝公开') : '待授权';
  }
  const record = grants[item.id] ?? {};
  return exhibitForms
    .filter(form => item.forms === 'both' || item.forms === form)
    .map(form => formName[form] + (record[form]
      ? (record[form].status === 'allow' ? '已授权' : '已拒绝') : '待授权'))
    .join(' · ');
}

export async function render(context) {
  const [grants, audit] = await Promise.all([context.get('permissions'), context.get('reviews')]);
  const root = el('section');
  root.append(el('h3', '授权与审阅'));
  if (audit.revision !== grants.revision) {
    root.append(el('p', '展项读取期间有变化，请重新打开本面板。', 'error'));
    return root;
  }
  const dual = Boolean(grants.forms);
  const catalog = grants.materials;
  const byId = new Map(catalog.map(item => [item.id, item]));
  const preview = el('div', undefined, 'pane');
  const listing = el('ul', undefined, 'rowlist');
  let request = 0;
  for (const item of catalog) {
    const row = el('li');
    const open = button(item.title, async () => {
      const turn = ++request;
      preview.replaceChildren(el('p', '正在读取审阅材料'));
      try {
        const record = await context.get('evidence/' + item.id);
        if (request === turn && context.active()) {
          const tag = dual && record.forms ? ' · 形态：' + (record.forms === 'both'
            ? '两种形态均可' : formName[record.forms]) : '';
          preview.replaceChildren(el('h4', record.title), el('p', record.kind + tag, 'hint'),
            el('p', record.body));
        }
      } catch (error) {
        if (request === turn && context.active()) preview.replaceChildren(el('p', error.message, 'error'));
      }
    });
    row.append(open, el('small', ' · ' + materialState(item, grants.permissions, dual)));
    listing.append(row);
  }
  root.append(listing, preview);

  if (!dual) {
    root.append(rowlist(roles.map(([id, title]) => title + ' · '
      + (audit.reviews[id]?.decision === 'pass' ? '通过' : audit.reviews[id] ? '待处理' : '待审阅'))));
    const options = catalog.filter(item => item.scope === 'candidate').map(item => [item.id, item.title]);
    if (options.length) {
      root.append(form('保存披露决定', [
        field('id', '材料', options[0][0], options),
        field('status', '授权', 'allow', [['allow', '允许公开'], ['deny', '拒绝公开']]),
        field('note', '授权说明')
      ], data => context.submit('permission', grants.revision, data)));
    }
    root.append(form('保存审阅意见', [
      field('role', '岗位', 'coach', roles),
      field('decision', '结论', 'pass', [['pass', '通过'], ['hold', '待修订']]),
      field('materials', '依据编号（用空格分隔）', catalog[0].id),
      field('note', '审阅说明')
    ], data => {
      const materials = data.materials.trim().split(/\s+/);
      if (materials.some(id => !byId.has(id))) throw new Error('只填写此展项的材料编号');
      return context.submit('review', audit.revision, { ...data, materials });
    }));
    return root;
  }

  for (const shape of exhibitForms) {
    const state = audit.clearance.forms[shape];
    root.append(el('h4', formLabels[shape] + ' · '
      + (state.ready ? '审阅授权齐备' : '审阅授权未齐')), rowlist(roles.map(([id, title]) => {
      const record = audit.reviews[id]?.[shape];
      return title + ' · ' + (record?.decision === 'pass' ? '通过' : record ? '待处理' : '待审阅');
    })));
  }
  const formOptions = exhibitForms.map(shape => [shape, formName[shape]]);
  const candidates = catalog.filter(item => item.scope === 'candidate');
  root.append(form('保存形态披露决定', [
    field('form', '展出形态', 'brief', formOptions),
    field('id', '材料', candidates[0].id, candidates.map(item => [item.id, item.title])),
    field('status', '授权', 'allow', [['allow', '允许公开'], ['deny', '拒绝公开']]),
    field('note', '授权说明')
  ], data => {
    const item = byId.get(data.id);
    if (item.forms !== 'both' && item.forms !== data.form) {
      throw new Error('该材料不支持所选展出形态');
    }
    return context.submit('permission', grants.revision, data);
  }));
  root.append(form('保存形态审阅意见', [
    field('form', '展出形态', 'brief', formOptions),
    field('role', '岗位', 'coach', roles),
    field('decision', '结论', 'pass', [['pass', '通过'], ['hold', '待修订']]),
    field('materials', '依据编号（用空格分隔）', catalog[0].id),
    field('note', '审阅说明')
  ], data => {
    const materials = data.materials.trim().split(/\s+/);
    if (materials.some(id => !byId.has(id))) throw new Error('只填写此展项的材料编号');
    return context.submit('review', audit.revision, { ...data, materials });
  }));
  return root;
}
