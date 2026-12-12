import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExhibitStore } from '../service/store.js';
import { routes } from '../service/routes.js';
import { operator, dualSpecimen } from '../service/demo.js';
import { clock, declined } from './support.js';

async function service(context) {
  const store = new ExhibitStore(':memory:', clock);
  const directory = await mkdtemp(join(tmpdir(), 'showcase-dual-'));
  const server = routes(store, directory);
  context.after(async () => {
    if (server.listening) {
      const end = once(server, 'close');
      server.close();
      await end;
    }
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = (path, options) => fetch(origin + path, options);
  return { store, request, ...operator(store, 'DHTTP') };
}

async function json(request, path, status = 200, options) {
  const response = await request(path, options);
  assert.equal(response.status, status);
  return response.json();
}

function post(value) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

test('dual desk endpoints expose per-form clearance while public payload stays compact', async context => {
  const { request, send, approveDual, store } = await service(context);
  send('DUAL-A', 'submit', dualSpecimen('DUAL-A'));
  approveDual('DUAL-A');
  const workspace = await json(request, '/api/desk/DUAL-A');
  assert.equal(workspace.forms.brief.minutes, 15);
  assert.equal(workspace.forms.full.minutes, 25);
  assert.deepEqual(workspace.clearance.forms.brief.approved.sort(), ['BRIEF', 'STORY']);
  assert.deepEqual(workspace.clearance.forms.full.approved.sort(), ['CURVE', 'STORY']);
  assert.equal(workspace.profile, undefined);
  assert.ok(workspace.materials.every(item => item.body === undefined));
  const marked = workspace.materials.find(item => item.id === 'CURVE');
  assert.equal(marked.forms, 'full');
  const internal = workspace.materials.find(item => item.id === 'NOTE');
  assert.equal(internal.forms, undefined);
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  send('EXPO', 'publish', { note: '短讲发布' });
  const list = await json(request, '/api/program?limit=24');
  const card = list.cards.find(item => item.id === 'DUAL-A');
  assert.equal(card.form, 'brief');
  assert.equal(card.profile, 'table');
  assert.equal(card.minutes, 15);
  assert.equal(card.materialCount, 2);
  assert.ok(JSON.stringify(list).length < 2400 || list.count <= 24);
  const detail = await json(request, '/api/program/DUAL-A?version=1');
  assert.deepEqual(detail.materials.map(item => item.id), ['STORY', 'BRIEF']);
  assert.equal((await json(request, '/api/program/DUAL-A/materials/CURVE?version=1', 404)).code, 'NOT_FOUND');
  assert.equal((await json(request, '/api/program/DUAL-A/materials/NOTE?version=1', 404)).code, 'NOT_FOUND');
  const brief = await json(request, '/api/program/DUAL-A/materials/BRIEF?version=1');
  assert.match(brief.body, /关键验证结论/);
  assert.equal(store.snapshot(1).cards[0].form, 'brief');
});

test('stage rejects full form and a failed rebid keeps the prior legal reservation over HTTP', async context => {
  const { request, send, approveDual, command, store } = await service(context);
  send('DUAL-A', 'submit', dualSpecimen('DUAL-A'));
  approveDual('DUAL-A');
  send('DUAL-A', 'reserve', { slot: 'WEST-1', form: 'full' });
  const stageFull = command('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'full' });
  assert.equal((await json(request, '/api/command', 409, post(stageFull))).code, 'FORM_SLOT');
  assert.deepEqual(store.state('DUAL-A').booking, { slot: 'WEST-1', form: 'full', version: 1 });
  // 占用 STAGE-1 后，短讲改约应失败且保留西厅完整演示预留
  send('DUAL-B', 'submit', dualSpecimen('DUAL-B'));
  approveDual('DUAL-B');
  send('DUAL-B', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  const clash = command('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  assert.equal((await json(request, '/api/command', 409, post(clash))).code, 'SLOT_CONFLICT');
  assert.deepEqual(store.state('DUAL-A').booking, { slot: 'WEST-1', form: 'full', version: 1 });
});

test('publishing a form is blocked when reviewer evidence never covered that form', async context => {
  const { request, send, command, store } = await service(context);
  send('DUAL-A', 'submit', dualSpecimen('DUAL-A'));
  for (const form of ['brief', 'full']) {
    send('DUAL-A', 'permission', { id: 'STORY', form, status: 'allow', note: '放行' });
  }
  send('DUAL-A', 'permission', { id: 'BRIEF', form: 'brief', status: 'allow', note: '放行' });
  send('DUAL-A', 'permission', { id: 'CURVE', form: 'full', status: 'allow', note: '放行' });
  // 完整演示两岗齐全，但短讲只有策展、没有导师核验精简结果
  send('DUAL-A', 'review', { role: 'curator', form: 'full', decision: 'pass', note: '说明', materials: ['STORY'] });
  send('DUAL-A', 'review', { role: 'coach', form: 'full', decision: 'pass', note: '曲线', materials: ['CURVE'] });
  send('DUAL-A', 'review', { role: 'curator', form: 'brief', decision: 'pass', note: '说明', materials: ['STORY'] });
  send('DUAL-A', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  const blocked = command('EXPO', 'publish', { note: '短讲缺导师' });
  const error = await json(request, '/api/command', 409, post(blocked));
  assert.equal(error.code, 'PROGRAM_CLEARANCE');
  assert.equal(error.facts.form, 'brief');
  assert.equal(store.latestVersion(), 0);
  // 仅导师核验了完整展台材料，短讲仍不能蒙混
  send('DUAL-A', 'review', { role: 'coach', form: 'full', decision: 'pass', note: '重复核验', materials: ['CURVE'] });
  assert.equal(store.latestVersion(), 0);
});

test('revision retains untouched-side decisions and invalidates changed materials through the API', async context => {
  const { request, send, approveDual, store } = await service(context);
  send('DUAL-A', 'submit', dualSpecimen('DUAL-A'));
  approveDual('DUAL-A');
  const revised = dualSpecimen('DUAL-A');
  revised.media[2].body = '更新后的完整曲线，仅完整演示可见';
  send('DUAL-A', 'revise', revised);
  const state = store.state('DUAL-A');
  assert.equal(state.permissions.CURVE, undefined);
  assert.equal(state.reviews.coach.full, undefined);
  assert.equal(state.permissions.BRIEF.brief.version, 2);
  assert.equal(state.reviews.coach.brief.version, 2);
  const workspace = await json(request, '/api/desk/DUAL-A');
  assert.equal(workspace.clearance.forms.brief.ready, true);
  assert.equal(workspace.clearance.forms.full.ready, false);
  // 形态结构不可互转
  const legacy = dualSpecimen('DUAL-A');
  delete legacy.forms;
  legacy.profile = 'table';
  legacy.minutes = 12;
  legacy.media = legacy.media.map(({ forms, ...item }) => item);
  declined(() => send('DUAL-A', 'revise', legacy), 'FORM_SHAPE');
});
