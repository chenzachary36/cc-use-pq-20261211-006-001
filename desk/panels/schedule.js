import { el, field, form, rowlist, time } from '../ui.js';

function availability(slot) {
  if (slot.selected) return '当前预留';
  if (!slot.feature || !slot.duration) return '设备或时长不满足';
  if (slot.takenBy) return '已被 ' + slot.takenBy + ' 占用';
  if (slot.teamClash) return '与 ' + slot.teamClash + ' 的团队场次重叠';
  return '可预留';
}

export async function render(context) {
  const { selected, slots } = await context.get('schedule');
  const root = el('div');
  root.append(el('h3', '场次预留'));
  const available = [];
  const groups = new Map();
  for (const slot of slots) {
    const name = slot.id + ' · ' + time(slot.start) + ' · ' + slot.minutes + ' 分钟';
    const state = availability(slot);
    if (!groups.has(slot.name)) groups.set(slot.name, []);
    groups.get(slot.name).push(name + ' · ' + state);
    if (state === '可预留') available.push([slot.id, name]);
  }
  for (const [name, items] of groups) {
    const group = el('details');
    group.append(el('summary', name), rowlist(items));
    root.append(group);
  }
  if (available.length) root.append(form('保存场次', [
    field('slot', '目标场次', available[0][0], available)
  ], data => context.submit('reserve', selected.revision, data)));
  if (selected.slot) root.append(form('取消预留', [
    field('note', '取消原因')
  ], data => context.submit('release', selected.revision, data)));
  return root;
}
