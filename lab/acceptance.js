import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { ExhibitStore } from '../service/store.js';
import { operator, seed, dualSpecimen } from '../service/demo.js';
import { routes } from '../service/routes.js';
import { build } from './build.js';
import { browser, handset, profile } from './handset.js';

async function click(page, name) {
  await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
}

async function waitForText(page, pattern, timeout = 10000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const locator = page.getByText(pattern).first();
    if (await locator.count() > 0 && await locator.isVisible().catch(() => false)) return;
    if (Date.now() > deadline) throw new Error('等待文本超时: ' + pattern);
    await page.waitForTimeout(150);
  }
}

async function waitFor(predicate, timeout = 10000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error('等待条件超时');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

function paths(report) {
  return report.resources.filter(item => item.path.startsWith('/api/')).map(item => item.path);
}

async function prepareStore() {
  const store = new ExhibitStore(':memory:', () => new Date('2026-12-11T03:00:00Z'));
  seed(store, 30, 8);
  const change = operator(store, 'BENCH');
  change.approve('TEAM-09');
  // 双形态展项：先以完整演示编入，再改约短讲
  change.send('DUAL-A', 'submit', dualSpecimen('DUAL-A'));
  change.approveDual('DUAL-A');
  change.send('DUAL-A', 'reserve', { slot: 'WEST-4', form: 'full' });
  change.send('EXPO', 'publish', { note: '双形态完整演示并入' });
  change.send('DUAL-B', 'submit', dualSpecimen('DUAL-B'));
  change.approveDual('DUAL-B');
  change.send('DUAL-B', 'reserve', { slot: 'STAGE-1', form: 'brief' });
  change.send('EXPO', 'publish', { note: '双形态短讲并入' });
  return { store, change };
}

async function prepareSwitchedStore() {
  const { store, change } = await prepareStore();
  change.send('TEAM-09', 'reserve', { slot: 'WEST-3' });
  change.send('EXPO', 'publish', { note: '新增 09 号项目' });
  change.send('DUAL-A', 'release', { note: '改约交流区短讲' });
  change.send('DUAL-A', 'reserve', { slot: 'STAGE-2', form: 'brief' });
  change.send('EXPO', 'publish', { note: 'DUAL-A 切短讲' });
  return store;
}

async function run(chrome, mode) {
  const { store } = await prepareStore();
  const server = routes(store, resolve('dist'));
  let context;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const result = await handset(chrome, origin);
    const { page } = result;
    context = result.context;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', async response => {
      if (response.url().includes('/api/command') && response.status() >= 400) {
        errors.push('HTTP ' + response.status() + ' ' + JSON.stringify(await response.json().catch(() => ({}))));
      }
    });
    await page.goto(origin + '/' + mode + '/');
    await page.getByRole('button', { name: /^校园气象记录 TEAM-01/ }).waitFor();
    const initial = await profile(page, 'visitor-selectable');
    assert.equal(initial.scripts.count, 1);
    assert.deepEqual(paths(initial), ['/api/program']);
    assert.ok(initial.api.bytes < 2400);
    await page.getByRole('button', { name: /^双创双态项目 DUAL-B/ }).waitFor();

    await click(page, /^校园气象记录 TEAM-01/);
    await page.getByRole('heading', { name: '校园气象记录 TEAM-01' }).waitFor();
    const opened = await profile(page, 'card-open');
    assert.deepEqual(paths(opened), ['/api/program', '/api/program/TEAM-01']);
    if (mode === 'split') {
      assert.ok(opened.resources.some(item => /\/card-.*\.js$/.test(item.path)));
      assert.ok(!opened.resources.some(item => /\/(staff|editor|approval|schedule)-.*\.js$/.test(item.path)));
    }
    await click(page, '测点对照');
    await page.getByText('使用合成序列比较上午与傍晚的差异，结果可在展台回放。').waitFor();
    assert.equal(await page.getByText('仅供导师阅读的合成材料，不进展册。').count(), 0);
    const material = await profile(page, 'material-open');
    assert.ok(paths(material).includes('/api/program/TEAM-01/materials/RESULT'));

    await click(page, '策展台');
    await page.getByRole('heading', { name: '策展台' }).waitFor();
    await click(page, '更多候选');
    await click(page, 'TEAM-09');
    await page.getByRole('heading', { name: '展项 TEAM-09' }).waitFor();
    await click(page, '授权与审阅');
    await page.getByRole('heading', { name: '授权与审阅' }).waitFor();
    await click(page, '内部备注');
    await page.getByText('仅供导师阅读的合成材料，不进展册。').waitFor();
    await click(page, '场次预留');
    await page.getByRole('heading', { name: '场次预留' }).waitFor();
    await page.getByLabel('目标场次').selectOption('WEST-3');
    await click(page, '保存场次');
    await waitFor(() => store.state('TEAM-09').booking?.slot === 'WEST-3');
    assert.equal(store.state('TEAM-09').booking.slot, 'WEST-3');
    await click(page, '管理展册');
    await page.getByRole('heading', { name: '管理展册' }).waitFor();
    await page.getByLabel('发布说明').fill('新增 09 号项目');
    await click(page, '发布新展册');
    await page.getByText(/已发布第 4 版展册/).waitFor();

    // DUAL-A 由完整演示改约短讲，失败改约不得丢失原预留
    await click(page, '策展台');
    await click(page, 'DUAL-A');
    await page.getByRole('heading', { name: '展项 DUAL-A' }).waitFor();
    await click(page, '场次预留');
    await page.getByRole('heading', { name: '场次预留' }).waitFor();
    const releaseButton = page.getByRole('button', { name: '取消预留', exact: true });
    await page.getByLabel('取消原因').fill('改约交流区短讲');
    await releaseButton.click();
    await waitFor(() => store.state('DUAL-A').booking === null);
    assert.equal(store.state('DUAL-A').booking, null);
    const choice = page.getByLabel('目标场次与形态');
    const optionValues = await choice.locator('option').evaluateAll(nodes =>
      nodes.map(node => node.value));
    const stageTwo = optionValues.find(value => value.startsWith('STAGE-2|'));
    assert.ok(stageTwo, '应存在可预留的 STAGE-2 短讲场次');
    await choice.selectOption(stageTwo);
    await click(page, '保存形态场次');
    await waitFor(() => store.state('DUAL-A').booking?.slot === 'STAGE-2'
      && store.state('DUAL-A').booking?.form === 'brief', 15000);
    assert.equal(store.state('DUAL-A').booking.slot, 'STAGE-2');
    assert.equal(store.state('DUAL-A').booking.form, 'brief');
    await click(page, '管理展册');
    await page.getByRole('heading', { name: '管理展册' }).waitFor();
    await page.getByLabel('发布说明').fill('DUAL-A 切短讲');
    await click(page, '发布新展册');
    await page.getByText(/已发布第 5 版展册/).waitFor();

    await click(page, '节目单');
    await page.getByText('第 5 版', { exact: true }).waitFor();
    await page.getByLabel('展区').selectOption('STAGE');
    await page.getByRole('button', { name: /^双创双态项目 DUAL-A/ }).waitFor();
    await click(page, /^双创双态项目 DUAL-A/);
    await page.getByRole('heading', { name: '双创双态项目 DUAL-A' }).waitFor();
    const switched = await profile(page, 'switched-card');
    await page.getByRole('button', { name: '精简验证结果' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '完整实验曲线' }).count(), 0);
    await click(page, '精简验证结果');
    await page.getByText('短讲只公开关键验证结论').waitFor();
    assert.equal(await page.getByText('完整展台才公开的逐分钟实验曲线').count(), 0);
    const switchedMaterial = await profile(page, 'switched-material');
    const forbidden = await page.evaluate(async () => {
      const response = await fetch('/api/program/DUAL-A/materials/CURVE?version=5');
      return response.status;
    });
    assert.equal(forbidden, 404);

    await click(page, '历史展册');
    await page.getByRole('heading', { name: '历次节目单' }).waitFor();
    await page.getByLabel('基准版').selectOption('4');
    await page.getByLabel('对照版').selectOption('5');
    await click(page, '对照两版');
    await page.getByRole('heading', { name: '第 4 版 → 第 5 版' }).waitFor();
    await waitFor(async () => (await page.locator('[data-active], section').last().textContent())
      .includes('展出形态'));
    const comparisonText = await page.locator('[data-active], section').last().textContent();
    assert.ok(comparisonText.includes('完整演示') && comparisonText.includes('短讲'));
    const final = await profile(page, 'version-comparison');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(final.cls <= 0.02);
    assert.deepEqual(errors, []);
    return {
      timings: [initial, opened, material, switched, switchedMaterial, final],
      first: store.snapshot(1), dualFull: store.snapshot(2), dualBrief: store.snapshot(5)
    };
  } finally {
    if (context) await context.close();
    if (server.listening) {
      const end = once(server, 'close');
      server.close();
      await end;
    }
    store.close();
  }
}

async function freshVisitor(chrome, mode, seedStore) {
  const server = routes(seedStore, resolve('dist'));
  let context;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const result = await handset(chrome, origin);
    const { page } = result;
    context = result.context;
    await page.goto(origin + '/' + mode + '/');
    await page.getByRole('button', { name: /^双创双态项目 DUAL-A/ }).waitFor();
    const cold = await profile(page, 'fresh-cold');
    await click(page, /^双创双态项目 DUAL-A/);
    await page.getByRole('heading', { name: '双创双态项目 DUAL-A' }).waitFor();
    await click(page, '精简验证结果');
    await page.getByText('短讲只公开关键验证结论').waitFor();
    const done = await profile(page, 'fresh-material');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(done.cls <= 0.02);
    const status = await page.evaluate(async () => {
      const response = await fetch('/api/program/DUAL-A/materials/CURVE?version=5');
      return response.status;
    });
    assert.equal(status, 404);
    return { cold, done };
  } finally {
    if (context) await context.close();
    if (server.listening) {
      const end = once(server, 'close');
      server.close();
      await end;
    }
  }
}

await build();
const chrome = await browser();
try {
  const split = await run(chrome, 'split');
  const single = await run(chrome, 'single');
  assert.ok(split.timings[0].scripts.bytes < 9500);
  assert.ok(split.timings[0].scripts.bytes * 1.45 < single.timings[0].scripts.bytes);
  assert.equal(split.first.cards.length, 8);
  assert.equal(split.dualFull.cards.length, 9);
  assert.equal(split.dualBrief.cards.find(card => card.id === 'DUAL-A').form, 'brief');
  assert.deepEqual(split.first, single.first);
  assert.deepEqual(split.dualFull, single.dualFull);
  assert.deepEqual(split.dualBrief, single.dualBrief);
  assert.ok(split.dualBrief.cards.every(card => !card.materials.some(item => item.id === 'NOTE')));
  const fullCard = split.dualFull.cards.find(card => card.id === 'DUAL-A');
  assert.equal(fullCard.form, 'full');
  assert.deepEqual(fullCard.materials.map(item => item.id), ['STORY', 'CURVE']);
  const briefCard = split.dualBrief.cards.find(card => card.id === 'DUAL-A');
  assert.deepEqual(briefCard.materials.map(item => item.id), ['STORY', 'BRIEF']);

  const sharedStore = await prepareSwitchedStore();
  const splitVisitor = await freshVisitor(chrome, 'split', sharedStore);
  const singleVisitor = await freshVisitor(chrome, 'single', sharedStore);
  assert.ok(splitVisitor.cold.api.bytes < 2400);
  assert.ok(splitVisitor.done.scripts.bytes <= 13500);
  assert.ok(splitVisitor.cold.scripts.bytes * 1.45 < singleVisitor.cold.scripts.bytes);
  console.log(JSON.stringify({ chromium: chrome.version(), matchingProgram: true,
    split: split.timings, single: single.timings,
    freshSplit: splitVisitor, freshSingle: singleVisitor }, null, 2));
  sharedStore.close();
} finally {
  await chrome.close();
}
