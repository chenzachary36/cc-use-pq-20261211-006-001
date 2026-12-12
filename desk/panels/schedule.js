import { el, field, form, rowlist, time } from '../ui.js';

const exhibitForms = ['brief', 'full'];
const formLabels = { brief: '短讲', full: '完整演示' };

function availability(slot) {
  if (slot.selected) return '当前预留';
  if (!slot.feature || !slot.duration) return '设备或时长不满足';
  if (slot.takenBy) return '已被 ' + slot.takenBy + ' 占用';
  if (slot.teamClash) return '与 ' + slot.teamClash + ' 的团队场次重叠';
  return '可预留';
}

function formAvailability(slot, form) {
  const check = slot.forms[form];
  if (!check.feature || !check.duration) return '设备或时长不满足';
  if (check.takenBy) return '已被 ' + check.takenBy + ' 占用';
  if (check.teamClash) return '团队场次重叠';
  return '可预留';
}

function dualReservable(slot, form) {
  const check = slot.forms[form];
  if (slot.venue === 'STAGE' && form !== 'brief') return false;
  return check.feature && check.duration && !check.takenBy && !check.teamClash;
}

function build(root, context, state) {
  const { selected, slots } = state;
  const dual = Boolean(selected.forms);
  root.replaceChildren(el('h3', '场次预留'));
  const available = [];
  const groups = new Map();
  for (const slot of slots) {
    if (!dual) {
      const name = slot.id + ' · ' + time(slot.start) + ' · ' + slot.minutes + ' 分钟';
      const result = availability(slot);
      if (!groups.has(slot.name)) groups.set(slot.name, []);
      groups.get(slot.name).push(name + ' · ' + result);
      if (result === '可预留') available.push([slot.id, name]);
      continue;
    }
    const header = slot.id + ' · ' + time(slot.start) + ' · ' + slot.minutes + ' 分钟'
      + (slot.selected ? ' · 当前预留（' + formLabels[slot.selectedForm] + '）' : '');
    if (!groups.has(slot.name)) groups.set(slot.name, []);
    for (const form of exhibitForms) {
      const label = formLabels[form] + ' · ' + formAvailability(slot, form);
      groups.get(slot.name).push(header + ' · ' + label);
      if (dualReservable(slot, form)) available.push([slot.id + '|' + form, label + ' · ' + slot.id]);
    }
  }
  for (const [name, items] of groups) {
    const group = el('details');
    group.append(el('summary', name), rowlist(items));
    root.append(group);
  }
  // 始终在提交时读取最新版次，避免刷新后旧表单闭包携带过期 revision
  const current = async () => (await context.get('schedule')).selected;
  const refresh = async () => {
    const next = await context.get('schedule');
    if (context.active()) build(root, context, next);
  };
  if (!dual && available.length) root.append(form('保存场次', [
    field('slot', '目标场次', available[0][0], available)
  ], async data => {
    const latest = await current();
    await context.submit('reserve', latest.revision, data);
    await refresh();
  }));
  if (dual && available.length) root.append(form('保存形态场次', [
    field('choice', '目标场次与形态', available[0][0], available)
  ], async data => {
    const [slot, form] = data.choice.split('|');
    const latest = await current();
    await context.submit('reserve', latest.revision, { slot, form });
    await refresh();
  }));
  if (selected.slot) root.append(form('取消预留', [
    field('note', '取消原因')
  ], async data => {
    const latest = await current();
    await context.submit('release', latest.revision, data);
    await refresh();
  }));
}

export async function render(context) {
  const root = el('div');
  build(root, context, await context.get('schedule'));
  return root;
}
