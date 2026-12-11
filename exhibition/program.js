import { approvedMaterials, clearanceState } from '../entries/clearance.js';
import { code, conflict, exists, integer } from '../entries/terms.js';
import { slot, fit } from './schedule.js';

function buildCard(state) {
  const { id, title, team, summary, profile, version, minutes } = state.entry;
  const schedule = slot(state.booking.slot);
  const materials = approvedMaterials(state).map(({ id: materialId, title: name, kind, body }) => ({
    id: materialId, title: name, kind, body
  }));
  return {
    id, title, team, summary, profile, version, minutes,
    slot: schedule.id, venue: schedule.venue, location: schedule.name, start: schedule.start, materials
  };
}

export function publishProgram(states, version, stamp, note) {
  const planned = states.filter(state => state.booking);
  conflict(planned.length > 0, 'EMPTY_PROGRAM', '展册至少需要一个已预留的展项');
  for (const state of planned) {
    const id = state.entry.id;
    const checks = clearanceState(state);
    conflict(checks.ready, 'PROGRAM_CLEARANCE', '有计划展项未获本版审阅与授权', { id, ...checks });
    conflict(state.booking.version === state.entry.version, 'STALE_BOOKING', '有计划展项须重新确认场次', { id });
    const results = fit(state.entry, slot(state.booking.slot), planned);
    conflict(results.feature && results.duration && !results.takenBy && !results.teamClash,
      'PROGRAM_FIT', '有计划展项不再满足场次条件', { id, ...results });
  }
  const cards = planned.map(buildCard).sort((left, right) =>
    left.start - right.start || left.slot.localeCompare(right.slot, 'en'));
  return { version, stamp, note, cards };
}

export function publicCards(snapshot, venue, after = 0, limit = 8) {
  integer(after, 0, Number.MAX_SAFE_INTEGER, '展项列表位置');
  integer(limit, 1, 24, '每页展项数');
  const selected = snapshot.cards.filter(card => !venue || card.venue === venue);
  const cards = selected.slice(after, after + limit).map(({ materials, summary, ...card }) => ({
    ...card, materialCount: materials.length
  }));
  return {
    version: snapshot.version, stamp: snapshot.stamp, count: selected.length, cards,
    next: after + limit < selected.length ? after + limit : null
  };
}

export function publicCard(snapshot, id) {
  const card = exists(snapshot.cards.find(item => item.id === code(id, '展项编号')), '已发布展项');
  const { materials, ...overview } = card;
  return { ...overview, materials: materials.map(({ body, ...heading }) => heading) };
}

export function publicMaterial(snapshot, entry, id) {
  publicCard(snapshot, entry);
  return exists(snapshot.cards.find(card => card.id === entry).materials
    .find(item => item.id === code(id, '材料编号')), '已公开材料');
}
