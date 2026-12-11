import assert from 'node:assert/strict';
import { ExhibitStore } from '../service/store.js';
import { operator, specimen } from '../service/demo.js';

export const clock = () => new Date('2026-12-11T00:15:00Z');

export function fixture(context, prefix = 'TEST') {
  const store = new ExhibitStore(':memory:', clock);
  context.after(() => store.close());
  return { store, ...operator(store, prefix) };
}

export function declined(fn, code, expected = {}) {
  assert.throws(fn, error => {
    assert.equal(error.code, code);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(error.facts[key], value);
    return true;
  });
}

export function entry(fn, id, profile = 'table') {
  return fn(id, 'submit', specimen(id, profile));
}
