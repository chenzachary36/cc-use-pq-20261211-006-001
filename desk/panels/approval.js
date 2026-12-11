import { button, el, field, form, rowlist } from '../ui.js';

const roles = [['coach', '导师'], ['curator', '策展']];

export async function render(context) {
  const [grants, audit] = await Promise.all([context.get('permissions'), context.get('reviews')]);
  const root = el('section');
  root.append(el('h3', '授权与审阅'));
  if (audit.revision !== grants.revision) {
    root.append(el('p', '展项读取期间有变化，请重新打开本面板。', 'error'));
    return root;
  }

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
        if (request === turn && context.active()) preview.replaceChildren(el('h4', record.title), el('p', record.body));
      } catch (error) {
        if (request === turn && context.active()) preview.replaceChildren(el('p', error.message, 'error'));
      }
    });
    const decision = grants.permissions[item.id];
    row.append(open, el('small', ' · ' + (item.scope === 'private'
      ? '仅内部' : decision ? (decision.status === 'allow' ? '公开已授权' : '拒绝公开') : '待授权')));
    listing.append(row);
  }
  root.append(listing, preview, rowlist(roles.map(([id, title]) => title + ' · '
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
