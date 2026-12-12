import { sessionSlots } from '../exhibition/schedule.js';

export function specimen(id, profile = 'table') {
  return {
    title: '校园气象记录 ' + id,
    team: '示范团队 ' + id,
    summary: '现场展示对比不同测点的校园气象记录。',
    profile,
    minutes: 12,
    media: [
      { id: 'STORY', kind: 'story', title: '演示说明', body: '在三处测点连续采集，演示按日期和区域筛选记录。', scope: 'candidate' },
      { id: 'RESULT', kind: 'results', title: '测点对照', body: '使用合成序列比较上午与傍晚的差异，结果可在展台回放。', scope: 'candidate' },
      { id: 'NOTE', kind: 'mentor', title: '内部备注', body: '仅供导师阅读的合成材料，不进展册。', scope: 'private' }
    ]
  };
}

export function dualSpecimen(id) {
  return {
    title: '双创双态项目 ' + id,
    team: '双态团队 ' + id,
    summary: '同一展项可在交流区短讲，也可在东西厅做完整演示。',
    forms: {
      brief: { profile: 'table', minutes: 15 },
      full: { profile: 'screen', minutes: 25 }
    },
    media: [
      { id: 'STORY', kind: 'story', title: '演示说明',
        body: '在三处测点连续采集，演示按日期和区域筛选记录。', scope: 'candidate', forms: 'both' },
      { id: 'BRIEF', kind: 'results', title: '精简验证结果',
        body: '短讲只公开关键验证结论：误差保持在演示阈值内。', scope: 'candidate', forms: 'brief' },
      { id: 'CURVE', kind: 'results', title: '完整实验曲线',
        body: '完整展台才公开的逐分钟实验曲线与回放数据。', scope: 'candidate', forms: 'full' },
      { id: 'NOTE', kind: 'mentor', title: '内部备注',
        body: '仅供导师阅读的合成材料，不进展册。', scope: 'private' }
    ]
  };
}

export function operator(store, prefix = 'DEMO') {
  let counter = 0;
  const command = (id, action, data, revision = action === 'submit' ? 0
    : action === 'publish' ? store.sequence() : store.state(id).revision) => ({
    id, action, data, revision, request: prefix + '-' + (++counter)
  });
  const send = (...args) => store.execute(command(...args));
  function approve(id) {
    send(id, 'permission', { id: 'STORY', status: 'allow', note: '团队授权' });
    send(id, 'permission', { id: 'RESULT', status: 'allow', note: '团队授权' });
    send(id, 'review', { role: 'coach', decision: 'pass', note: '结果清楚', materials: ['RESULT', 'NOTE'] });
    send(id, 'review', { role: 'curator', decision: 'pass', note: '讲解清楚', materials: ['STORY'] });
  }
  function approveDual(id) {
    for (const form of ['brief', 'full']) {
      send(id, 'permission', { id: 'STORY', form, status: 'allow', note: '说明放行' });
      send(id, 'review', { role: 'curator', form, decision: 'pass', note: '说明核对', materials: ['STORY'] });
    }
    send(id, 'permission', { id: 'BRIEF', form: 'brief', status: 'allow', note: '短讲结果放行' });
    send(id, 'permission', { id: 'CURVE', form: 'full', status: 'allow', note: '完整结果放行' });
    send(id, 'review', { role: 'coach', form: 'brief', decision: 'pass', note: '短讲精简结果核对', materials: ['BRIEF'] });
    send(id, 'review', { role: 'coach', form: 'full', decision: 'pass', note: '完整曲线核对', materials: ['CURVE', 'NOTE'] });
  }
  return { send, approve, approveDual, command };
}

export function seed(store, count = 36, published = 14) {
  if (store.sequence()) return;
  const { send, approve } = operator(store);
  const slots = sessionSlots();
  for (let index = 0; index < count; index++) {
    const id = 'TEAM-' + String(index + 1).padStart(2, '0');
    send(id, 'submit', specimen(id, 'table'));
    if (index < published) {
      approve(id);
      send(id, 'reserve', { slot: slots[index].id });
    }
  }
  if (published) send('EXPO', 'publish', { note: '首版体验节目单' });
}
