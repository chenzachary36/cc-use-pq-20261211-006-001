import { choice, code, fields, integer, requireRule, text } from './terms.js';

export const mediaKinds = { story: '项目说明', results: '实验结果', mentor: '导师意见' };
export const profiles = ['table', 'screen', 'workbench'];
const mediaFields = ['id', 'kind', 'title', 'body', 'scope'];

function material(row) {
  fields(row, mediaFields, '材料');
  return {
    id: code(row.id, '材料编号'),
    kind: choice(row.kind, Object.keys(mediaKinds), '材料分类'),
    title: text(row.title, '材料标题', 48),
    body: text(row.body, '材料正文', 1800),
    scope: choice(row.scope, ['candidate', 'private'], '披露范围')
  };
}

export function submission(id, version, data) {
  fields(data, ['title', 'team', 'summary', 'profile', 'minutes', 'media'], '展项');
  requireRule(Array.isArray(data.media) && data.media.length >= 2 && data.media.length <= 8,
    'MATERIAL_COUNT', '每个展项登记 2 至 8 份材料');
  const media = data.media.map(material);
  requireRule(new Set(media.map(item => item.id)).size === media.length,
    'MATERIAL_DUPLICATE', '同一展项材料编号须唯一');
  requireRule(media.some(item => item.kind === 'story') && media.some(item => item.kind === 'results'),
    'MATERIAL_COVERAGE', '须提交项目说明和实验结果');
  return {
    id, version,
    title: text(data.title, '项目名称', 64),
    team: text(data.team, '团队名称', 48),
    summary: text(data.summary, '公开摘要', 160),
    profile: choice(data.profile, profiles, '设备条件'),
    minutes: integer(data.minutes, 5, 30, '演示分钟'),
    media
  };
}

export function editData(entry) {
  const { title, team, summary, profile, minutes, media } = entry;
  return { title, team, summary, profile, minutes, media };
}

export function materialById(entry, id) {
  return entry.media.find(item => item.id === id);
}
