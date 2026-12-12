import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dualSpecimen } from '../service/demo.js';
import { clearanceState, formApproved } from '../entries/clearance.js';
import { declined, fixture } from './support.js';

function entry(send, id) {
  return send(id, 'submit', dualSpecimen(id));
}

function clear(store, id, form) {
  return clearanceState(store.state(id)).forms[form];
}

test('dual submissions validate per-form ranges and material form marking', context => {
  const { send, store } = fixture(context);
  const raw = dualSpecimen('DUAL-A');
  declined(() => send('DUAL-A', 'submit', { ...raw, forms: { ...raw.forms, brief: { profile: 'table', minutes: 20 } } }),
    'NUMBER');
  declined(() => send('DUAL-A', 'submit', { ...raw, forms: { ...raw.forms, full: { profile: 'screen', minutes: 15 } } }),
    'NUMBER');
  const badProfile = dualSpecimen('DUAL-A');
  badProfile.forms.brief.profile = 'auditorium';
  declined(() => send('DUAL-A', 'submit', badProfile), 'CHOICE');
  const markedPrivate = dualSpecimen('DUAL-A');
  markedPrivate.media[3].forms = 'both';
  declined(() => send('DUAL-A', 'submit', markedPrivate), 'FIELDS');
  const badForm = dualSpecimen('DUAL-A');
  badForm.media[1].forms = 'workshop';
  declined(() => send('DUAL-A', 'submit', badForm), 'CHOICE');
  const legacyShape = { ...dualSpecimen('DUAL-A') };
  delete legacyShape.forms;
  legacyShape.profile = 'table';
  legacyShape.minutes = 12;
  legacyShape.media = legacyShape.media.map(({ forms, ...item }) => item);
  send('DUAL-A', 'submit', legacyShape);
  const replacement = dualSpecimen('DUAL-A');
  declined(() => send('DUAL-A', 'revise', replacement), 'FORM_SHAPE');
  assert.equal(store.sequence(), 1);
});

test('per-form grants stay independent and internal materials never go public', context => {
  const { send, store } = fixture(context);
  entry(send, 'DUAL-A');
  declined(() => send('DUAL-A', 'permission',
    { id: 'CURVE', form: 'brief', status: 'allow', note: '越权' }), 'FORM_MEDIA');
  declined(() => send('DUAL-A', 'permission',
    { id: 'NOTE', form: 'brief', status: 'allow', note: '内部' }), 'PRIVATE_MEDIA');
  send('DUAL-A', 'permission', { id: 'CURVE', form: 'full', status: 'allow', note: '完整放行' });
  const state = store.state('DUAL-A');
  assert.deepEqual(Object.keys(state.permissions.CURVE), ['full']);
  assert.equal(formApproved(state, 'full').map(item => item.id).includes('CURVE'), true);
  assert.equal(formApproved(state, 'brief').some(item => item.id === 'CURVE'), false);
  send('DUAL-A', 'permission', { id: 'CURVE', form: 'full', status: 'deny', note: '收回' });
  assert.equal(store.state('DUAL-A').permissions.CURVE.full.status, 'deny');
});

test('reviews must cite materials actually available in the target form', context => {
  const { send } = fixture(context);
  entry(send, 'DUAL-A');
  declined(() => send('DUAL-A', 'review', { role: 'coach', form: 'brief',
    decision: 'pass', note: '依据越权', materials: ['CURVE'] }), 'FORM_REVIEW');
  declined(() => send('DUAL-A', 'review', { role: 'coach', form: 'brief',
    decision: 'pass', note: '缺结果依据', materials: ['STORY'] }), 'REVIEW_RESULTS');
  send('DUAL-A', 'review', { role: 'coach', form: 'brief',
    decision: 'pass', note: '短讲结果核对', materials: ['BRIEF'] });
  send('DUAL-A', 'review', { role: 'curator', form: 'brief',
    decision: 'pass', note: '说明核对', materials: ['STORY'] });
  const reviews = send('DUAL-A', 'review', { role: 'coach', form: 'full',
    decision: 'hold', note: '完整结果待核', materials: ['CURVE'] });
  assert.equal(reviews.entry.clearance.forms.brief.reviewed.sort().join(','), 'coach,curator');
  assert.deepEqual(reviews.entry.clearance.forms.full.reviewed, []);
});

test('revising only one form configuration keeps the other form clearance intact', context => {
  const { send, approveDual, store } = fixture(context);
  entry(send, 'DUAL-A');
  approveDual('DUAL-A');
  assert.equal(clearanceState(store.state('DUAL-A')).ready, true);
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  send('DUAL-A', 'release', { note: '调整短讲时长' });
  const revised = dualSpecimen('DUAL-A');
  revised.forms.brief.minutes = 10;
  const result = send('DUAL-A', 'revise', revised);
  assert.equal(result.entry.clearance.ready, true);
  assert.equal(result.entry.clearance.forms.full.ready, true);
  assert.deepEqual(result.entry.clearance.forms.brief.approved.sort(), ['BRIEF', 'STORY']);
  const state = store.state('DUAL-A');
  assert.equal(state.permissions.CURVE.full.version, 2);
  assert.equal(state.reviews.coach.full.version, 2);
  assert.equal(state.entry.forms.brief.minutes, 10);
});

test('changing a full-only material invalidates full grants and dependent reviews but leaves brief valid', context => {
  const { send, approveDual, store } = fixture(context);
  entry(send, 'DUAL-A');
  approveDual('DUAL-A');
  send('DUAL-A', 'reserve', { slot: 'STAGE-2', form: 'brief' });
  send('DUAL-A', 'release', { note: '更新完整曲线' });
  const revised = dualSpecimen('DUAL-A');
  revised.media[2].body = '替换后的完整实验曲线正文';
  send('DUAL-A', 'revise', revised);
  const state = store.state('DUAL-A');
  assert.equal(state.permissions.CURVE, undefined);
  assert.equal(state.reviews.coach.full, undefined);
  assert.equal(state.reviews.curator.full.version, 2);
  assert.equal(state.permissions.BRIEF.brief.version, 2);
  assert.equal(state.permissions.STORY.brief.version, 2);
  assert.equal(state.reviews.coach.brief.version, 2);
  const view = clearanceState(state);
  assert.equal(view.forms.brief.ready, true);
  assert.equal(view.forms.full.ready, false);
  assert.deepEqual(view.forms.full.missing, ['results']);
  assert.deepEqual(view.forms.full.approved, ['STORY']);
});

test('editing a both-form material invalidates both sides while untouched grants survive', context => {
  const { send, approveDual, store } = fixture(context);
  entry(send, 'DUAL-A');
  approveDual('DUAL-A');
  const revised = dualSpecimen('DUAL-A');
  revised.media[0].body = '两形态共用说明的正文被更新';
  send('DUAL-A', 'revise', revised);
  const state = store.state('DUAL-A');
  assert.equal(state.permissions.STORY, undefined);
  assert.equal(state.reviews.curator, undefined);
  assert.equal(state.permissions.BRIEF.brief.version, 2);
  assert.equal(state.permissions.CURVE.full.version, 2);
  assert.equal(state.reviews.coach.brief.version, 2);
  assert.equal(state.reviews.coach.full.version, 2);
});

test('stage slots only accept brief form and east west slots require an explicit form', context => {
  const { send, approveDual, store } = fixture(context);
  entry(send, 'DUAL-A');
  approveDual('DUAL-A');
  declined(() => send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'full' }), 'FORM_SLOT');
  declined(() => send('DUAL-A', 'reserve', { slot: 'EAST-1' }), 'FIELDS',
    { allowed: ['slot', 'form'] });
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  const long = dualSpecimen('DUAL-T');
  long.forms.brief.minutes = 15;
  long.forms.brief.profile = 'workbench';
  send('DUAL-T', 'submit', long);
  declined(() => send('DUAL-T', 'reserve', { slot: 'STAGE-1', form: 'brief' }), 'SLOT_CAPABILITY');
  declined(() => send('DUAL-T', 'reserve', { slot: 'EAST-1', form: 'brief' }), 'SLOT_CAPABILITY');
  const blocker = dualSpecimen('DUAL-B');
  blocker.team = store.state('DUAL-A').entry.team;
  send('DUAL-B', 'submit', blocker);
  send('DUAL-B', 'reserve', { slot: 'STAGE-2', form: 'brief' });
  const before = store.plan();
  declined(() => send('DUAL-A', 'reserve', { slot: 'STAGE-2', form: 'brief' }), 'SLOT_CONFLICT');
  assert.deepEqual(store.plan(), before);
  assert.equal(store.state('DUAL-A').booking.form, 'brief');
  send('DUAL-A', 'release', { note: '改去西厅' });
  send('DUAL-A', 'reserve', { slot: 'WEST-1', form: 'full' });
  assert.deepEqual(store.state('DUAL-A').booking, { slot: 'WEST-1', form: 'full', version: 1 });
});

test('a form cannot publish without form-specific reviewer evidence even when materials are allowed', context => {
  const { send, store } = fixture(context);
  entry(send, 'DUAL-A');
  for (const form of ['brief', 'full']) {
    send('DUAL-A', 'permission', { id: 'STORY', form, status: 'allow', note: '放行' });
  }
  send('DUAL-A', 'permission', { id: 'BRIEF', form: 'brief', status: 'allow', note: '放行' });
  send('DUAL-A', 'permission', { id: 'CURVE', form: 'full', status: 'allow', note: '放行' });
  send('DUAL-A', 'review', { role: 'curator', form: 'full', decision: 'pass', note: '说明', materials: ['STORY'] });
  send('DUAL-A', 'review', { role: 'coach', form: 'full', decision: 'pass', note: '曲线', materials: ['CURVE'] });
  send('DUAL-A', 'review', { role: 'curator', form: 'brief', decision: 'pass', note: '说明', materials: ['STORY'] });
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  declined(() => send('EXPO', 'publish', { note: '短讲缺导师核验' }), 'PROGRAM_CLEARANCE', {
    id: 'DUAL-A', form: 'brief'
  });
  send('DUAL-A', 'review', { role: 'coach', form: 'brief', decision: 'pass', note: '精简结果', materials: ['BRIEF'] });
  const saved = send('EXPO', 'publish', { note: '短讲首发' });
  assert.equal(saved.count, 1);
  const card = store.snapshot().cards[0];
  assert.equal(card.form, 'brief');
  assert.deepEqual(card.materials.map(item => item.id).sort(), ['BRIEF', 'STORY']);
  assert.equal(card.materials.some(item => item.id === 'CURVE'), false);
  assert.equal(card.minutes, 15);
  assert.equal(card.profile, 'table');
});

test('frozen snapshots keep the published form and materials when the entry later switches forms', context => {
  const { send, approveDual, store } = fixture(context);
  entry(send, 'DUAL-A');
  approveDual('DUAL-A');
  send('DUAL-A', 'reserve', { slot: 'WEST-1', form: 'full' });
  send('EXPO', 'publish', { note: '完整演示版' });
  const first = store.snapshot(1);
  assert.deepEqual(first.cards[0].materials.map(item => item.id), ['STORY', 'CURVE']);
  send('DUAL-A', 'release', { note: '改约短讲' });
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  send('EXPO', 'publish', { note: '短讲版' });
  assert.deepEqual(store.snapshot(1), first);
  const second = store.snapshot(2);
  assert.equal(second.cards[0].form, 'brief');
  assert.deepEqual(second.cards[0].materials.map(item => item.id), ['STORY', 'BRIEF']);
  const frozen = store.snapshot(1);
  assert.equal(frozen.cards[0].materials.some(item => item.body.includes('逐分钟')), true);
});
