import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { ExhibitStore } from '../service/store.js';
import { operator, seed } from '../service/demo.js';
import { routes } from '../service/routes.js';
import { build } from './build.js';
import { browser, handset, profile } from './handset.js';

async function click(page, name) {
  await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
}

function paths(report) {
  return report.resources.filter(item => item.path.startsWith('/api/')).map(item => item.path);
}

async function run(chrome, mode) {
  const store = new ExhibitStore(':memory:', () => new Date('2026-12-11T03:00:00Z'));
  seed(store, 30, 8);
  const change = operator(store, 'BENCH');
  change.approve('TEAM-09');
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
    await page.goto(origin + '/' + mode + '/');
    await page.getByRole('button', { name: /^校园气象记录 TEAM-01/ }).waitFor();
    const initial = await profile(page, 'visitor-selectable');
    assert.equal(initial.scripts.count, 1);
    assert.deepEqual(paths(initial), ['/api/program']);
    assert.ok(initial.api.bytes < 2200);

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
    await page.getByText('已预留 WEST-3', { exact: true }).waitFor({ timeout: 10000 });
    await click(page, '管理展册');
    await page.getByRole('heading', { name: '管理展册' }).waitFor();
    await page.getByLabel('发布说明').fill('新增 09 号项目');
    await click(page, '发布新展册');
    await page.getByText('已发布第 2 版展册').waitFor();

    await click(page, '节目单');
    await page.getByText('第 2 版', { exact: true }).waitFor();
    await page.getByLabel('展区').selectOption('WEST');
    await page.getByRole('button', { name: /^校园气象记录 TEAM-09/ }).waitFor();
    await click(page, /^校园气象记录 TEAM-09/);
    await page.getByRole('heading', { name: '校园气象记录 TEAM-09' }).waitFor();
    const updated = await profile(page, 'new-publication');
    await click(page, '历史展册');
    await page.getByRole('heading', { name: '历次节目单' }).waitFor();
    await click(page, '对照两版');
    await page.getByRole('heading', { name: '第 1 版 → 第 2 版' }).waitFor();
    await page.getByText(/校园气象记录 TEAM-09 · 西厅工坊/).waitFor();
    const final = await profile(page, 'version-comparison');
    assert.ok(!paths(updated).includes('/api/program/archive'));
    assert.ok(paths(final).includes('/api/program/archive'));
    assert.ok(paths(final).includes('/api/program/compare'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    return { timings: [initial, opened, material, updated, final], previous: store.snapshot(1), current: store.snapshot(2) };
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

await build();
const chrome = await browser();
try {
  const split = await run(chrome, 'split');
  const single = await run(chrome, 'single');
  assert.ok(split.timings[0].scripts.bytes < 9500);
  assert.ok(split.timings[0].scripts.bytes * 1.45 < single.timings[0].scripts.bytes);
  assert.equal(split.previous.cards.length, 8);
  assert.equal(split.current.cards.length, 9);
  assert.deepEqual(split.previous, single.previous);
  assert.deepEqual(split.current, single.current);
  assert.ok(split.current.cards.every(card => !card.materials.some(item => item.id === 'NOTE')));
  console.log(JSON.stringify({ chromium: chrome.version(), matchingProgram: true,
    first: split.previous.cards.length, second: split.current.cards.length,
    split: split.timings, single: single.timings }, null, 2));
} finally {
  await chrome.close();
}
