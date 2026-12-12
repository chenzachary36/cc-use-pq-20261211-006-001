import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { code, integer, text, fields, conflict, choice, exists } from '../entries/terms.js';
import { editData, isDualEntry, materialById, sameShape, submission } from '../entries/submission.js';
import { clearanceState, migrateDualState, permission, review } from '../entries/clearance.js';
import { reserve, releaseBooking, scheduleView } from '../exhibition/schedule.js';
import { publishProgram } from '../exhibition/program.js';

const schema = `
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=4000;
  CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, state TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS programs (version INTEGER PRIMARY KEY, snapshot TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS journal (
    sequence INTEGER PRIMARY KEY, request TEXT NOT NULL UNIQUE, digest TEXT NOT NULL,
    scope TEXT NOT NULL, action TEXT NOT NULL, stamp TEXT NOT NULL, result TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS journal_scope ON journal(scope,sequence);
`;
const actions = ['submit', 'revise', 'permission', 'review', 'reserve', 'release', 'publish'];

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return Object.fromEntries(keys.map(key => [key, canonical(value[key])]));
  }
  return value;
}

function emptyEntry(entry, revision) {
  return { entry, revision, booking: null, permissions: {}, reviews: {}, releaseNote: null };
}

function outline(state) {
  const { id, title, team, version } = state.entry;
  const dual = isDualEntry(state.entry);
  const profile = dual ? undefined : state.entry.profile;
  const minutes = dual ? undefined : state.entry.minutes;
  const base = { id, title, team, version, revision: state.revision,
    slot: state.booking?.slot ?? null, clearance: clearanceState(state) };
  if (dual) {
    base.forms = state.entry.forms;
    base.bookingForm = state.booking?.form ?? null;
  } else {
    base.profile = profile;
    base.minutes = minutes;
  }
  return base;
}

export class ExhibitStore {
  constructor(path, clock = () => new Date()) {
    this.db = new DatabaseSync(path);
    this.db.exec(schema);
    this.clock = clock;
  }

  close() {
    this.db.close();
  }

  latestVersion() {
    return this.db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM programs').get().version;
  }

  sequence() {
    return this.db.prepare('SELECT COALESCE(MAX(sequence),0) AS sequence FROM journal').get().sequence;
  }

  snapshot(key) {
    const version = key ?? this.latestVersion();
    integer(version, 0, Number.MAX_SAFE_INTEGER, '展册版本');
    if (version === 0) return { version: 0, stamp: '', note: '', cards: [] };
    const row = this.db.prepare('SELECT snapshot FROM programs WHERE version=?').get(version);
    return JSON.parse(exists(row, '展册版本').snapshot);
  }

  states() {
    return this.db.prepare('SELECT state FROM entries ORDER BY id').all().map(row => JSON.parse(row.state));
  }

  raw(id) {
    const row = this.db.prepare('SELECT state FROM entries WHERE id=?').get(id);
    return row ? JSON.parse(row.state) : undefined;
  }

  state(id) {
    return exists(this.raw(code(id, '展项编号')), '展项');
  }

  page({ after = '', limit = 8 } = {}) {
    if (after) code(after, '列表位置');
    integer(limit, 1, 24, '每页项目数');
    const rows = this.db.prepare('SELECT state FROM entries WHERE id>? ORDER BY id LIMIT ?')
      .all(after, limit + 1);
    const entries = rows.slice(0, limit).map(row => outline(JSON.parse(row.state)));
    return { entries, next: rows.length > limit ? entries.at(-1).id : null };
  }

  workspace(id) {
    const state = this.state(id);
    const { media, ...data } = editData(state.entry);
    return { ...outline(state), ...data, materials: media.map(({ body, ...item }) => item) };
  }

  editor(id) {
    const state = this.state(id);
    return { revision: state.revision, data: editData(state.entry) };
  }

  permissions(id) {
    const state = this.state(id);
    return { ...this.workspace(id), permissions: state.permissions };
  }

  reviews(id) {
    const state = this.state(id);
    return { ...this.workspace(id), reviews: state.reviews };
  }

  evidence(entry, id) {
    return exists(materialById(this.state(entry).entry, code(id, '材料编号')), '待审材料');
  }

  schedule(id) {
    const state = this.state(id);
    return { selected: outline(state), slots: scheduleView(this.states(), state) };
  }

  plan() {
    const entries = this.states().filter(item => item.booking).map(outline);
    return { version: this.latestVersion(), epoch: this.sequence(), entries };
  }

  archive(before = Number.MAX_SAFE_INTEGER, limit = 8) {
    integer(before, 1, Number.MAX_SAFE_INTEGER, '展册读取位置');
    integer(limit, 1, 24, '每页展册数');
    const rows = this.db.prepare(`
      SELECT version,snapshot FROM programs WHERE version<? ORDER BY version DESC LIMIT ?
    `).all(before, limit + 1);
    const records = rows.slice(0, limit).map(row => {
      const { version, stamp, note, cards } = JSON.parse(row.snapshot);
      return { version, stamp, note, count: cards.length };
    });
    return { records, next: rows.length > limit ? records.at(-1).version : null };
  }

  versions() {
    return this.db.prepare('SELECT snapshot FROM programs ORDER BY version DESC').all().map(row => {
      const { version, stamp, note, cards } = JSON.parse(row.snapshot);
      return { version, stamp, note, count: cards.length };
    });
  }

  activity(scope, before = Number.MAX_SAFE_INTEGER) {
    if (scope !== 'EXPO') this.state(scope);
    integer(before, 1, Number.MAX_SAFE_INTEGER, '操作位置');
    const rows = this.db.prepare(`
      SELECT sequence,action,stamp,result FROM journal WHERE scope=? AND sequence<?
      ORDER BY sequence DESC LIMIT 11
    `).all(scope, before);
    const events = rows.slice(0, 10).map(row => {
      const result = JSON.parse(row.result);
      return { sequence: row.sequence, action: row.action, stamp: row.stamp,
        revision: result.entry?.revision ?? null, program: result.version ?? null };
    });
    return { events, next: rows.length > 10 ? events.at(-1).sequence : null };
  }

  execute(input) {
    fields(input, ['action', 'request', 'id', 'revision', 'data'], '操作');
    const request = code(input.request, '请求编号');
    const id = code(input.id, '展项编号');
    integer(input.revision, 0, Number.MAX_SAFE_INTEGER, '当前操作版次');
    const action = choice(input.action, actions, '操作');
    const digest = createHash('sha256').update(JSON.stringify(canonical(input))).digest('hex');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.db.prepare('SELECT digest,result FROM journal WHERE request=?').get(request);
      if (previous) {
        conflict(previous.digest === digest, 'REQUEST_REUSE', '请求编号已用于另一项操作');
        this.db.exec('COMMIT');
        return { ...JSON.parse(previous.result), replay: true };
      }
      const stamp = this.clock().toISOString();
      const result = action === 'publish' ? this.publish(input, stamp) : this.updateEntry(input, stamp);
      this.db.prepare('INSERT INTO journal(request,digest,scope,action,stamp,result) VALUES(?,?,?,?,?,?)')
        .run(request, digest, id, action, stamp, JSON.stringify(result));
      this.db.exec('COMMIT');
      return { ...result, replay: false };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  updateEntry({ id, action, revision, data }, stamp) {
    conflict(id !== 'EXPO', 'RESERVED_ID', '该编号用于展册');
    const current = this.raw(id);
    let state;
    if (action === 'submit') {
      conflict(!current && revision === 0, 'ENTRY_EXISTS', '展项已登记或初始版次不正确');
      state = emptyEntry(submission(id, 1, data), 1);
    } else {
      exists(current, '展项');
      conflict(current.revision === revision, 'STALE_ENTRY', '展项发生变化，请重新读取', {
        revision: current.revision
      });
      state = this.apply(current, action, data, stamp);
    }
    this.db.prepare(`
      INSERT INTO entries(id,state) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state
    `).run(id, JSON.stringify(state));
    return { entry: outline(state), stamp };
  }

  apply(state, action, data, at) {
    const revision = state.revision + 1;
    const entry = state.entry;
    switch (action) {
      case 'revise':
        conflict(!state.booking, 'RESERVED', '须先取消预留，才能更改展项材料');
        return this.revise(state, data, revision, at);
      case 'permission':
        return { ...state, revision, permissions: permission(entry, data, state.permissions, at) };
      case 'review':
        return { ...state, revision, reviews: review(entry, data, state.reviews, at) };
      case 'reserve':
        return { ...state, revision, booking: reserve(state, data, this.states()) };
      case 'release':
        return { ...state, revision, booking: null, releaseNote: releaseBooking(state, data) };
    }
  }

  revise(state, data, revision, at) {
    const nextEntry = submission(state.entry.id, state.entry.version + 1, data);
    conflict(sameShape(state.entry, data), 'FORM_SHAPE', '单形态与双形态登记不能互相转换');
    if (!isDualEntry(nextEntry)) {
      return emptyEntry(nextEntry, revision);
    }
    const carried = migrateDualState(state, nextEntry, at);
    return { ...state, revision, entry: nextEntry,
      permissions: carried.permissions, reviews: carried.reviews, releaseNote: state.releaseNote };
  }

  publish({ id, revision, data }, stamp) {
    fields(data, ['note'], '展册发布');
    conflict(id === 'EXPO' && revision === this.sequence(), 'STALE_PROGRAM', '展册编排已变化，请重新读取');
    const version = this.latestVersion() + 1;
    const snapshot = publishProgram(this.states(), version, stamp, text(data.note, '发布说明', 120));
    this.db.prepare('INSERT INTO programs(version,snapshot) VALUES(?,?)').run(version, JSON.stringify(snapshot));
    return { version, count: snapshot.cards.length, stamp };
  }
}
