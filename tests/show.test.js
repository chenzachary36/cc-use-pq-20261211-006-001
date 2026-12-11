import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ExhibitStore } from '../service/store.js';
import { operator, seed, specimen } from '../service/demo.js';
import { publicCard, publicCards, publicMaterial } from '../exhibition/program.js';
import { clock, declined, entry, fixture } from './support.js';

test('reservation checks capability, allotted duration, team overlap and booth occupancy independently', context => {
  const { send, store } = fixture(context);
  entry(send, 'TEAM-S', 'screen');
  entry(send, 'TEAM-W', 'workbench');
  const tall = specimen('TEAM-T');
  tall.minutes = 23;
  send('TEAM-T', 'submit', tall);
  const same = specimen('TEAM-P');
  same.team = store.state('TEAM-S').entry.team;
  send('TEAM-P', 'submit', same);
  declined(() => send('TEAM-W', 'reserve', { slot: 'EAST-1' }), 'SLOT_CAPABILITY', { feature: false, duration: true });
  declined(() => send('TEAM-T', 'reserve', { slot: 'STAGE-1' }), 'SLOT_CAPABILITY', { feature: true, duration: false });
  send('TEAM-S', 'reserve', { slot: 'EAST-1' });
  declined(() => send('TEAM-T', 'reserve', { slot: 'EAST-1' }), 'SLOT_CONFLICT', { takenBy: 'TEAM-S', teamClash: null });
  declined(() => send('TEAM-P', 'reserve', { slot: 'WEST-1' }), 'SLOT_CONFLICT', { takenBy: null, teamClash: 'TEAM-S' });
  send('TEAM-W', 'reserve', { slot: 'WEST-1' });
  send('TEAM-P', 'reserve', { slot: 'EAST-2' });
  const plan = store.plan();
  assert.deepEqual(plan.entries.map(row => row.slot), ['EAST-2','EAST-1','WEST-1']);
  const conflict = store.schedule('TEAM-T').slots.find(row => row.id === 'EAST-1');
  assert.equal(conflict.takenBy, 'TEAM-S');
});

test('a program fails atomically when any booked entry is not cleared', context => {
  const { send, approve, store } = fixture(context);
  entry(send, 'TEAM-A');
  entry(send, 'TEAM-B');
  approve('TEAM-A');
  send('TEAM-A', 'reserve', { slot: 'EAST-1' });
  send('TEAM-B', 'reserve', { slot: 'WEST-1' });
  const epoch = store.sequence();
  declined(() => send('EXPO', 'publish', { note: '首版' }), 'PROGRAM_CLEARANCE', { id: 'TEAM-B' });
  assert.equal(store.sequence(), epoch);
  assert.equal(store.latestVersion(), 0);
  assert.deepEqual(store.snapshot().cards, []);
  assert.deepEqual(store.versions(), []);
  assert.deepEqual(store.activity('EXPO').events, []);
  approve('TEAM-B');
  const saved = send('EXPO', 'publish', { note: '首版' });
  assert.equal(saved.version, 1);
  assert.equal(saved.count, 2);
  assert.equal(store.activity('EXPO').events[0].program, 1);
});

test('public snapshots disclose only the approved materials and preserve history after revision', context => {
  const { send, approve, store } = fixture(context);
  entry(send, 'TEAM-A');
  approve('TEAM-A');
  send('TEAM-A', 'reserve', { slot: 'EAST-1' });
  send('EXPO', 'publish', { note: '发布甲案' });
  const original = store.snapshot();
  const card = publicCard(original,'TEAM-A');
  assert.equal(card.materials.length, 2);
  assert.ok(card.materials.every(item => !Object.hasOwn(item,'body')));
  assert.equal(card.version, 1);
  assert.equal(card.slot, 'EAST-1');
  declined(() => publicMaterial(original,'TEAM-A','NOTE'),'NOT_FOUND');
  assert.match(publicMaterial(original,'TEAM-A','STORY').body, /连续采集/);
  send('TEAM-A', 'release', { note: '调整演示地点' });
  const replacement = specimen('TEAM-A','workbench');
  replacement.media[0].body = '替换材料';
  send('TEAM-A','revise',replacement);
  approve('TEAM-A');
  send('TEAM-A','reserve',{ slot: 'WEST-2' });
  send('EXPO','publish',{ note: '发布改版' });
  assert.deepEqual(store.snapshot(1), original);
  assert.equal(store.snapshot().cards[0].slot,'WEST-2');
  assert.equal(publicMaterial(store.snapshot(),'TEAM-A','STORY').body,'替换材料');
  assert.equal(store.versions().length,2);
  assert.equal(store.activity('EXPO').events[0].program,2);
});

test('paging through a pinned public version is stable after a new publication', context => {
  const { store, send } = fixture(context);
  seed(store, 20, 14);
  const one = store.snapshot(1);
  const east = publicCards(one,'EAST',0,2);
  assert.equal(east.version,1);
  assert.equal(east.count,6);
  assert.equal(east.next,2);
  assert.deepEqual(east.cards.map(item => item.id), ['TEAM-01','TEAM-02']);
  assert.ok(east.cards.every(card => !('summary' in card) && !('materials' in card)));
  send('TEAM-03','release',{ note:'调出展区' });
  send('EXPO','publish',{ note:'调出一项' });
  assert.equal(publicCards(store.snapshot(),'EAST',0,2).count,5);
  assert.deepEqual(publicCards(store.snapshot(1),'EAST',east.next,2).cards.map(item => item.id),
    ['TEAM-03','TEAM-04']);
  assert.equal(publicCards(store.snapshot(1),'WEST',0,24).count,6);
  declined(() => store.snapshot(3),'NOT_FOUND');
});

test('stale desk and publication operations do not overwrite facts from another connection', () => {
  const dir = mkdtempSync(join(tmpdir(),'expo-store-'));
  const path = join(dir,'data.sqlite');
  const open = [];
  try {
    const first = new ExhibitStore(path,clock), second = new ExhibitStore(path,clock);
    open.push(first,second);
    const left = operator(first,'LEFT'), right = operator(second,'RIGHT');
    entry(left.send,'TEAM-A');
    left.approve('TEAM-A');
    left.send('TEAM-A','reserve',{ slot:'EAST-1' });
    const competing = right.command('TEAM-A','reserve',{ slot:'WEST-2' });
    const stale = right.command('EXPO','publish',{ note:'旧窗口' });
    left.send('TEAM-A','reserve',{ slot:'EAST-2' });
    declined(() => second.execute(competing),'STALE_ENTRY',{ revision:7 });
    declined(() => second.execute(stale),'STALE_PROGRAM');
    const command = left.command('EXPO','publish',{ note:'已确认' });
    const saved = first.execute(command);
    assert.equal(saved.version,1);
    assert.equal(second.snapshot(1).cards[0].slot,'EAST-2');
    for (const store of open.splice(0)) store.close();
    const restarted = new ExhibitStore(path,clock);
    open.push(restarted);
    assert.deepEqual(restarted.execute(command),{ ...saved,replay:true });
    declined(() => restarted.execute({ ...command, data:{ note:'重复改动' } }),'REQUEST_REUSE');
    assert.equal(restarted.latestVersion(),1);
    assert.equal(restarted.activity('EXPO').events.length,1);
  } finally {
    for (const store of open) store.close();
    rmSync(dir,{ recursive:true,force:true });
  }
});

test('a failed reschedule keeps the original reservation and does not displace another team', context => {
  const { send, approve, store } = fixture(context);
  entry(send,'SAMPLE-A','screen');
  entry(send,'SAMPLE-B','screen');
  approve('SAMPLE-A');
  approve('SAMPLE-B');
  send('SAMPLE-A','reserve',{ slot:'EAST-1' });
  send('SAMPLE-B','reserve',{ slot:'WEST-1' });
  const before = store.plan();
  const log = store.activity('SAMPLE-A');
  declined(() => send('SAMPLE-A','reserve',{ slot:'WEST-1' }),'SLOT_CONFLICT',
    { takenBy:'SAMPLE-B',teamClash:null });
  declined(() => send('SAMPLE-A','reserve',{ slot:'STAGE-1' }),'SLOT_CAPABILITY',
    { feature:false,duration:true });
  assert.deepEqual(store.plan(),before);
  assert.deepEqual(store.activity('SAMPLE-A'),log);
  send('EXPO','publish',{ note:'照原安排公布' });
  const cards = store.snapshot().cards.map(card => [card.id,card.slot]);
  assert.deepEqual(cards,[['SAMPLE-A','EAST-1'],['SAMPLE-B','WEST-1']]);
  assert.deepEqual(store.versions().map(row => [row.version,row.count]),[[1,2]]);
});

test('a cancelled reservation drops from the next program without revoking the previous archive', context => {
  const { send, approve, store } = fixture(context);
  entry(send,'SAMPLE-A');
  entry(send,'SAMPLE-B');
  approve('SAMPLE-A');
  approve('SAMPLE-B');
  send('SAMPLE-A','reserve',{ slot:'EAST-1' });
  send('SAMPLE-B','reserve',{ slot:'WEST-1' });
  send('EXPO','publish',{ note:'首批' });
  send('SAMPLE-B','release',{ note:'团队申请撤出本轮' });
  const readyToPublish = store.plan();
  assert.deepEqual(readyToPublish.entries.map(item=>item.id),['SAMPLE-A']);
  declined(() => send('SAMPLE-B','release',{ note:'重复撤出' }),'NO_BOOKING');
  assert.deepEqual(store.plan(),readyToPublish);
  send('EXPO','publish',{ note:'更新节目单' });
  assert.equal(publicCard(store.snapshot(1),'SAMPLE-B').materials.length,2);
  declined(() => publicCard(store.snapshot(),'SAMPLE-B'),'NOT_FOUND');
  assert.deepEqual(store.versions().map(row=>row.count),[1,2]);
});

test('explicit grant denial blocks the next publish while retaining the already published program', context => {
  const { send, approve, store } = fixture(context);
  entry(send,'SAMPLE-A');
  approve('SAMPLE-A');
  send('SAMPLE-A','reserve',{ slot:'EAST-1' });
  send('EXPO','publish',{ note:'获准公布' });
  const content = publicMaterial(store.snapshot(),'SAMPLE-A','RESULT');
  send('SAMPLE-A','permission',{ id:'RESULT',status:'deny',note:'下轮先核对' });
  assert.deepEqual(store.workspace('SAMPLE-A').clearance.missing,['results']);
  assert.equal(store.workspace('SAMPLE-A').slot,'EAST-1');
  declined(() => send('EXPO','publish',{ note:'尚待核对' }),'PROGRAM_CLEARANCE',
    { id:'SAMPLE-A',missing:['results'] });
  assert.equal(store.latestVersion(),1);
  assert.deepEqual(publicMaterial(store.snapshot(1),'SAMPLE-A','RESULT'),content);
  send('SAMPLE-A','permission',{ id:'RESULT',status:'allow',note:'已核对' });
  send('EXPO','publish',{ note:'核对完毕' });
  assert.equal(store.latestVersion(),2);
  assert.deepEqual(publicMaterial(store.snapshot(2),'SAMPLE-A','RESULT'),content);
});
