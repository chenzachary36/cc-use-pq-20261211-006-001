import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ExhibitStore } from '../service/store.js';
import { routes } from '../service/routes.js';
import { operator, seed, specimen } from '../service/demo.js';
import { clock } from './support.js';

async function service(context, shouldSeed = false) {
  const store = new ExhibitStore(':memory:', clock);
  const directory = await mkdtemp(join(tmpdir(), 'showcase-http-'));
  const server = routes(store, directory);
  context.after(async () => {
    if (server.listening) {
      const end = once(server,'close');
      server.close();
      await end;
    }
    store.close();
    await rm(directory, { recursive:true,force:true });
  });
  if (shouldSeed) seed(store,16,12);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = (path, options) => fetch(origin + path, options);
  const helpers = operator(store,'HTTP');
  return { store, directory, request, ...helpers };
}

async function json(request, path, status = 200, options) {
  const response = await request(path,options);
  assert.equal(response.status,status);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.get('cache-control'),'no-store');
  return response.json();
}

function post(value, type = 'application/json') {
  return {
    method:'POST', headers:{ 'Content-Type':type },
    body:typeof value === 'string' ? value : JSON.stringify(value)
  };
}

test('the public itinerary paginates without returning even approved material bodies', async context => {
  const { request } = await service(context,true);
  const opening = await json(request,'/api/program?limit=3');
  assert.equal(opening.version,1);
  assert.equal(opening.next,3);
  assert.equal(opening.count,12);
  assert.equal(opening.cards.length,3);
  assert.equal(opening.cards[0].id,'TEAM-01');
  assert.equal(opening.cards[0].start,540);
  assert.ok(opening.cards.every(card => card.materialCount === 2));
  assert.ok(opening.cards.every(card => card.materials === undefined && card.summary === undefined));
  const next = await json(request,'/api/program?version=1&limit=3&after=3');
  assert.ok(next.cards.every(card => !opening.cards.some(earlier => earlier.id === card.id)));
  assert.equal(next.next,6);
  assert.equal((await json(request,'/api/program?limit=25',422)).code,'NUMBER');
  assert.equal((await json(request,'/api/program?venue=WRONG',422)).code,'CHOICE');
  assert.equal((await json(request,'/api/program?version=two',400)).code,'QUERY');
});

test('public details expose material choices and allowed text while the desk keeps review evidence', async context => {
  const { request } = await service(context,true);
  const card = await json(request,'/api/program/TEAM-01?version=1');
  assert.equal(card.title,'校园气象记录 TEAM-01');
  assert.match(card.summary,/校园气象记录/);
  assert.deepEqual(card.materials.map(item => item.id), ['STORY','RESULT']);
  assert.ok(card.materials.every(item => !('body' in item)));
  assert.equal(card.permissions,undefined);
  assert.equal(card.reviews,undefined);
  const selected = await json(request,'/api/program/TEAM-01/materials/RESULT?version=1');
  assert.match(selected.body,/合成序列/);
  assert.equal((await json(request,'/api/program/TEAM-01/materials/NOTE?version=1',404)).code,'NOT_FOUND');
  assert.equal((await json(request,'/api/program/TEAM-16?version=1',404)).code,'NOT_FOUND');
  assert.equal((await json(request,'/api/program/TEAM-01/materials/RESULT?version=2',404)).code,'NOT_FOUND');
  const review = await json(request,'/api/desk/TEAM-01/reviews');
  assert.ok(review.materials.every(item => item.body === undefined));
  assert.ok(review.reviews.coach.materials.includes('NOTE'));
  const note = await json(request,'/api/desk/TEAM-01/evidence/NOTE');
  assert.equal(note.scope,'private');
  assert.match(note.body,/仅供导师/);
});

test('HTTP distinguishes malformed commands, replay, stale operations and valid reservation', async context => {
  const { request, command, approve, store } = await service(context);
  const input = command('TEAM-A','submit',specimen('TEAM-A'));
  assert.equal((await json(request,'/api/command',415,post(input,'text/plain'))).code,'CONTENT_TYPE');
  assert.equal((await json(request,'/api/command',400,post('{'))).code,'JSON');
  assert.equal((await json(request,'/api/command',413,post(' '.repeat(29000)))).code,'SIZE');
  const submitted = await json(request,'/api/command',201,post(input));
  assert.equal(submitted.entry.revision,1);
  assert.equal(submitted.entry.clearance.ready,false);
  const repeat = { ...input, data:Object.fromEntries(Object.entries(input.data).reverse()) };
  assert.deepEqual(await json(request,'/api/command',200,post(repeat)),{ ...submitted,replay:true });
  assert.equal(store.sequence(),1);
  approve('TEAM-A');
  const old = command('TEAM-A','reserve',{ slot:'EAST-1' },1);
  const stale = await json(request,'/api/command',409,post(old));
  assert.equal(stale.code,'STALE_ENTRY');
  assert.deepEqual(stale.facts,{ revision:5 });
  const now = command('TEAM-A','reserve',{ slot:'EAST-1' });
  const booked = await json(request,'/api/command',201,post(now));
  assert.equal(booked.entry.slot,'EAST-1');
  assert.equal(booked.entry.clearance.ready,true);
  const plan = await json(request,'/api/desk/EXPO');
  assert.equal(plan.version,0);
  assert.deepEqual(plan.entries.map(item => item.id),['TEAM-A']);
  const published = await json(request,'/api/command',201,post(command('EXPO','publish',{ note:'公开首版' })));
  assert.equal(published.version,1);
  assert.equal(published.count,1);
});

test('desk summaries paginate and the activity endpoint does not duplicate page boundaries', async context => {
  const { request, send } = await service(context,true);
  const first = await json(request,'/api/desk?limit=2');
  assert.deepEqual(first.entries.map(item => item.id),['TEAM-01','TEAM-02']);
  assert.equal(first.next,'TEAM-02');
  assert.equal(first.entries[0].slot,'EAST-1');
  assert.ok(first.entries[0].clearance.ready);
  const another = await json(request,'/api/desk?limit=2&after=TEAM-02');
  assert.deepEqual(another.entries.map(item=>item.id),['TEAM-03','TEAM-04']);
  for (let index=0;index<12;index++) send('TEAM-16','revise',specimen('TEAM-16'));
  const activity = await json(request,'/api/desk/TEAM-16/activity');
  assert.equal(activity.events.length,10);
  assert.equal(activity.events[0].revision,13);
  assert.equal(activity.events[0].action,'revise');
  assert.equal(activity.next,activity.events.at(-1).sequence);
  send('TEAM-16','revise',specimen('TEAM-16'));
  const prior = await json(request,'/api/desk/TEAM-16/activity?before='+activity.next);
  assert.deepEqual(prior.events.map(item=>item.revision),[3,2,1]);
  assert.equal(prior.events.at(-1).action,'submit');
  assert.equal(prior.next,null);
  assert.equal((await json(request,'/api/desk/TEAM-16/activity?before=0',422)).code,'NUMBER');
});

test('archive uses a pinned cursor and old snapshots remain independently selectable', async context => {
  const { request, send } = await service(context,true);
  send('TEAM-01','release',{ note:'退出早场' });
  send('EXPO','publish',{ note:'第二版展册' });
  send('TEAM-02','reserve',{ slot:'EAST-1' });
  send('EXPO','publish',{ note:'第三版展册' });
  const first = await json(request,'/api/program/archive?limit=1');
  assert.deepEqual(first.records.map(item => [item.version,item.count]),[[3,11]]);
  assert.equal(first.next,3);
  send('EXPO','publish',{ note:'第四版展册' });
  const second = await json(request,'/api/program/archive?limit=1&before='+first.next);
  assert.deepEqual(second.records.map(item => [item.version,item.count]),[[2,11]]);
  assert.equal(second.next,2);
  assert.equal(second.records[0].cards,undefined);
  const compare = await json(request,'/api/program/compare?from=1&to=3');
  assert.deepEqual(compare.removed.map(item => item.id),['TEAM-01']);
  assert.deepEqual(compare.introduced,[]);
  assert.deepEqual(compare.updated[0].placement.find(item=>item.key==='slot'),
    { key:'slot',previous:'EAST-2',current:'EAST-1' });
  assert.equal((await json(request,'/api/program/compare?from=3&to=1',409)).code,'VERSION_ORDER');
  assert.equal((await json(request,'/api/program/compare?from=1',400)).code,'QUERY');
  const prior = await json(request,'/api/program/TEAM-01?version=1');
  assert.equal(prior.slot,'EAST-1');
  assert.equal((await json(request,'/api/program/TEAM-01',404)).code,'NOT_FOUND');
});

test('constructed assets serve only declared output types and stable cache policies', async context => {
  const { request, directory } = await service(context);
  for (const mode of ['split','single']) {
    const folder = join(directory,mode);
    await mkdir(folder);
    await writeFile(join(folder,'index.html'),'<title>'+mode+'</title>');
    await writeFile(join(folder,'index.js'),'export const mode = '+JSON.stringify(mode));
    await writeFile(join(folder,'staff-a1234567.js'),'export const name = "staff"');
    await writeFile(join(folder,'notes.txt'),'local material');
  }
  const fallback = await request('/');
  assert.equal(fallback.status,200);
  assert.equal(await fallback.text(),'<title>split</title>');
  const reference = await request('/single/');
  assert.equal(await reference.text(),'<title>single</title>');
  const boot = await request('/split/index.js');
  assert.equal(boot.headers.get('cache-control'),'no-cache');
  assert.match(boot.headers.get('content-type'),/^text\/javascript/);
  const chunk = await request('/split/staff-a1234567.js');
  assert.match(chunk.headers.get('cache-control'),/immutable/);
  assert.match(chunk.headers.get('content-security-policy'),/default-src 'self'/);
  assert.equal(chunk.headers.get('x-content-type-options'),'nosniff');
  assert.equal((await json(request,'/split/notes.txt',404)).code,'NOT_FOUND');
  assert.equal((await json(request,'/node_modules/placeholder.js',404)).code,'NOT_FOUND');
});

test('comparison reports updated material metadata without returning old and new text', async context => {
  const { request, approve, send } = await service(context);
  send('TEAM-Z','submit',specimen('TEAM-Z'));
  approve('TEAM-Z');
  send('TEAM-Z','reserve',{ slot:'EAST-1' });
  send('EXPO','publish',{ note:'旧版' });
  send('TEAM-Z','release',{ note:'修改实验摘要' });
  const revised = specimen('TEAM-Z');
  revised.media[1].title = '新的测点对照';
  revised.media[1].body = '后续测点公开文本';
  revised.media[2].body = '另一份未公开文本';
  send('TEAM-Z','revise',revised);
  approve('TEAM-Z');
  send('TEAM-Z','reserve',{ slot:'EAST-1' });
  send('EXPO','publish',{ note:'新版' });
  const response = await json(request,'/api/program/compare?from=1&to=2');
  assert.equal(response.updated.length,1);
  const changed = response.updated[0];
  assert.deepEqual(changed.materials,[{ id:'RESULT',title:'新的测点对照',change:'updated' }]);
  assert.deepEqual(changed.placement,[]);
  assert.deepEqual(changed.details,[]);
  assert.ok(!JSON.stringify(response).includes('后续测点公开文本'));
  assert.ok(!JSON.stringify(response).includes('另一份未公开文本'));
  const detail = await json(request,'/api/program/TEAM-Z/materials/RESULT?version=2');
  assert.equal(detail.body,'后续测点公开文本');
  assert.equal((await json(request,'/api/program/TEAM-Z/materials/NOTE?version=2',404)).code,'NOT_FOUND');
});
