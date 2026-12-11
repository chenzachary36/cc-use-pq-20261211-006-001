import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specimen } from '../service/demo.js';
import { submission, editData } from '../entries/submission.js';
import { approvedMaterials } from '../entries/clearance.js';
import { declined, entry, fixture } from './support.js';

test('submission separates disclosure candidates from internal facts and trims only public labels', () => {
  const raw = specimen('BOX-A');
  raw.title = '  现场环境记录  ';
  raw.team = ' 甲组 ';
  const saved = submission('BOX-A', 1, raw);
  assert.equal(saved.title, '现场环境记录');
  assert.equal(saved.team, '甲组');
  assert.equal(saved.version, 1);
  assert.equal(saved.profile, 'table');
  assert.equal(saved.minutes, 12);
  assert.deepEqual(saved.media.map(row => [row.id, row.kind, row.scope]), [
    ['STORY','story','candidate'], ['RESULT','results','candidate'], ['NOTE','mentor','private']
  ]);
  assert.equal(editData(saved).id, undefined);
  assert.equal(editData(saved).version, undefined);
  assert.equal(editData(saved).media.length, 3);
  assert.equal(raw.title, '  现场环境记录  ');
});

test('malformed candidates do not write state or request journal', context => {
  const { send, store } = fixture(context);
  const base = specimen('TRY-A');
  for (const [change, error] of [
    [{ minutes: 4 }, 'NUMBER'],
    [{ minutes: '12' }, 'NUMBER'],
    [{ profile: 'auditorium' }, 'CHOICE'],
    [{ media: [] }, 'MATERIAL_COUNT'],
    [{ media: [base.media[0], base.media[0]] }, 'MATERIAL_DUPLICATE'],
    [{ media: [base.media[0], base.media[2]] }, 'MATERIAL_COVERAGE'],
    [{ media: [base.media[0], { ...base.media[1], body: 'a'.repeat(1801) }] }, 'TEXT'],
    [{ permissions: {} }, 'FIELDS'],
    [{ summary: ' ' }, 'TEXT']
  ]) declined(() => send('TRY-A', 'submit', { ...base, ...change }), error);
  assert.deepEqual(store.page(), { entries: [], next: null });
  assert.equal(store.sequence(), 0);
  assert.equal(store.latestVersion(), 0);
});

test('review cannot attest a positive result without the proper evidence type', context => {
  const { send, store } = fixture(context);
  entry(send, 'TEAM-A');
  const view = store.workspace('TEAM-A');
  const common = { decision: 'pass', note: '合成审阅' };
  declined(() => send('TEAM-A', 'review', { role: 'coach', materials: ['STORY'], ...common }), 'REVIEW_RESULTS');
  declined(() => send('TEAM-A', 'review', { role: 'curator', materials: ['RESULT'], ...common }), 'REVIEW_STORY');
  declined(() => send('TEAM-A', 'review', { role: 'coach', materials: [], ...common }), 'REVIEW_MATERIALS');
  declined(() => send('TEAM-A', 'review', { role: 'coach', materials: ['RESULT','RESULT'], ...common }), 'REVIEW_MATERIALS');
  declined(() => send('TEAM-A', 'review', { role: 'coach', materials: ['UNKNOWN'], ...common }), 'NOT_FOUND');
  assert.deepEqual(store.workspace('TEAM-A'), view);
  const held = send('TEAM-A', 'review', { role: 'coach', materials: ['NOTE'], ...common, decision: 'hold' });
  assert.equal(held.entry.clearance.ready, false);
  assert.equal(store.reviews('TEAM-A').reviews.coach.decision, 'hold');
});

test('granting all positive reviews still requires current authorizations', context => {
  const { send, store } = fixture(context);
  entry(send, 'TEAM-A');
  send('TEAM-A', 'review', { role: 'coach', materials: ['RESULT','NOTE'], decision: 'pass', note: '已看' });
  send('TEAM-A', 'review', { role: 'curator', materials: ['STORY'], decision: 'pass', note: '说明清楚' });
  const before = store.workspace('TEAM-A');
  assert.deepEqual(before.clearance.reviewed, ['coach','curator']);
  assert.deepEqual(before.clearance.missing, ['story','results']);
  declined(() => send('TEAM-A', 'permission', { id: 'NOTE', status: 'allow', note: '不可' }), 'PRIVATE_MEDIA');
  assert.deepEqual(store.workspace('TEAM-A'), before);
  send('TEAM-A', 'permission', { id: 'STORY', status: 'allow', note: '允许说明' });
  assert.deepEqual(store.workspace('TEAM-A').clearance.missing, ['results']);
  send('TEAM-A', 'permission', { id: 'RESULT', status: 'allow', note: '允许结果' });
  assert.equal(store.workspace('TEAM-A').clearance.ready, true);
  assert.deepEqual(approvedMaterials(store.state('TEAM-A')).map(row => row.id), ['STORY','RESULT']);
  assert.equal(store.state('TEAM-A').permissions.NOTE, undefined);
});

test('the same material identifiers on a revised submission do not preserve approvals', context => {
  const { send, approve, store } = fixture(context);
  entry(send, 'TEAM-A');
  approve('TEAM-A');
  send('TEAM-A', 'reserve', { slot: 'EAST-1' });
  const replacement = specimen('TEAM-A', 'workbench');
  replacement.media[0].body = '替换的说明';
  declined(() => send('TEAM-A', 'revise', replacement), 'RESERVED');
  assert.equal(store.workspace('TEAM-A').version, 1);
  send('TEAM-A', 'release', { note: '修订设备' });
  const changed = send('TEAM-A', 'revise', replacement);
  assert.equal(changed.entry.version, 2);
  assert.equal(changed.entry.slot, null);
  assert.deepEqual(changed.entry.clearance, { missing: ['story','results'], approved: [], reviewed: [], ready: false });
  assert.equal(store.evidence('TEAM-A','STORY').body, '替换的说明');
  assert.equal(store.editor('TEAM-A').revision, 8);
  assert.deepEqual(store.activity('TEAM-A').events.slice(0,3).map(event => event.action), ['revise','release','reserve']);
});

test('summary reads contain no body and internal evidence is available in the desk view', context => {
  const { send, store } = fixture(context);
  entry(send, 'TEAM-A');
  const summary = store.page().entries[0];
  assert.equal(summary.summary, undefined);
  assert.equal(summary.materials, undefined);
  assert.equal(summary.permissions, undefined);
  const workspace = store.workspace('TEAM-A');
  assert.ok(workspace.materials.every(item => !Object.hasOwn(item,'body')));
  assert.equal(workspace.materials.find(item => item.id === 'NOTE').scope, 'private');
  assert.match(store.evidence('TEAM-A','NOTE').body, /仅供导师/);
  assert.match(store.editor('TEAM-A').data.media[0].body, /连续采集/);
});
