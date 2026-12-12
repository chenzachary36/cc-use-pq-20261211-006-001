import { conflict } from '../entries/terms.js';

function changes(before, after, keys) {
  return keys.flatMap(key => before[key] === after[key] ? [] : [
    { key, previous: before[key], current: after[key] }
  ]);
}

function visibleEvidence(before, after) {
  const previous = new Map(before.map(item => [item.id, item]));
  const current = new Map(after.map(item => [item.id, item]));
  const differences = [];
  for (const [id, item] of previous) {
    const next = current.get(id);
    if (!next) differences.push({ id, title: item.title, change: 'removed' });
    else if (item.title !== next.title || item.kind !== next.kind || item.body !== next.body) {
      differences.push({ id, title: next.title, change: 'updated' });
    }
  }
  for (const [id, item] of current) {
    if (!previous.has(id)) differences.push({ id, title: item.title, change: 'added' });
  }
  return differences;
}

function coordinates(card) {
  return {
    slot: card.slot, venue: card.venue, location: card.location, start: card.start,
    minutes: card.minutes, form: card.form ?? null
  };
}

export function comparePrograms(earlier, later) {
  conflict(earlier.version < later.version, 'VERSION_ORDER', '基准版须早于对照版');
  const previous = new Map(earlier.cards.map(item => [item.id, item]));
  const current = new Map(later.cards.map(item => [item.id, item]));
  const introduced = [];
  const removed = [];
  const updated = [];

  for (const [id, card] of previous) {
    const next = current.get(id);
    if (!next) {
      removed.push({ id, title: card.title, ...coordinates(card) });
      continue;
    }
    const placement = changes(coordinates(card), coordinates(next),
      ['slot', 'location', 'start', 'minutes', 'form']);
    const details = changes(card, next, ['title', 'team', 'summary', 'profile']).map(item => ({
      key: item.key, changed: true
    }));
    const materials = visibleEvidence(card.materials, next.materials);
    if (placement.length || details.length || materials.length) updated.push({
      id, title: next.title, placement, details, materials
    });
  }
  for (const [id, card] of current) {
    if (!previous.has(id)) introduced.push({ id, title: card.title, ...coordinates(card) });
  }
  return {
    before: { version: earlier.version, stamp: earlier.stamp, count: earlier.cards.length },
    after: { version: later.version, stamp: later.stamp, count: later.cards.length },
    introduced, removed, updated
  };
}
