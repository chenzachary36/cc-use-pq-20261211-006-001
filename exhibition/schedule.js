import { code, conflict, exists, fields, text } from '../entries/terms.js';

const locations = {
  EAST: { title: '东厅展区', features: ['table', 'screen'] },
  WEST: { title: '西厅工坊', features: ['table', 'screen', 'workbench'] },
  STAGE: { title: '交流区', features: ['table'] }
};

export function sessionSlots() {
  return Object.entries(locations).flatMap(([venue, location]) =>
    [540, 580, 620, 670, 720, 760].map((start, index) => ({
      id: venue + '-' + (index + 1),
      name: location.title,
      venue,
      start,
      minutes: venue === 'STAGE' ? 15 : 30,
      features: [...location.features]
    })));
}

export function slot(id) {
  return exists(sessionSlots().find(item => item.id === code(id, '场次编号')), '场次');
}

function overlaps(left, right) {
  return left.start < right.start + right.minutes && right.start < left.start + left.minutes;
}

export function fit(entry, requested, candidates) {
  const booked = candidates.filter(other => other.booking && other.entry.id !== entry.id);
  const teamClash = booked.find(other => other.entry.team === entry.team
    && overlaps(requested, slot(other.booking.slot)));
  const occupied = booked.find(other => other.booking.slot === requested.id);
  return {
    feature: requested.features.includes(entry.profile),
    duration: entry.minutes <= requested.minutes,
    takenBy: occupied?.entry.id ?? null,
    teamClash: teamClash?.entry.id ?? null
  };
}

export function reserve(state, data, candidates) {
  fields(data, ['slot'], '场次预留');
  const requested = slot(data.slot);
  const checks = fit(state.entry, requested, candidates);
  conflict(checks.feature && checks.duration, 'SLOT_CAPABILITY', '场次时长或设备条件不满足', checks);
  conflict(!checks.takenBy && !checks.teamClash, 'SLOT_CONFLICT', '展位或团队时间已占用', checks);
  return { slot: requested.id, version: state.entry.version };
}

export function releaseBooking(state, data) {
  fields(data, ['note'], '取消预留');
  conflict(state.booking, 'NO_BOOKING', '展项没有预留场次');
  return text(data.note, '取消说明', 120);
}

export function scheduleView(candidates, selected) {
  return sessionSlots().map(item => ({
    ...item,
    ...fit(selected.entry, item, candidates),
    selected: item.id === selected.booking?.slot
  }));
}
