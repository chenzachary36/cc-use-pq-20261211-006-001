import { button, el, fetchJson } from '../ui.js';

const panels = {
  editor: ['提交材料', () => import('./editor.js')],
  approval: ['授权与审阅', () => import('./approval.js')],
  schedule: ['场次预留', () => import('./schedule.js')]
};

export async function render(active) {
  const root = el('div');
  const nav = el('div', undefined, 'line');
  const list = el('div');
  const workspace = el('section', undefined, 'pane');
  let selection = 0;
  let refresh = 0;
  let pending;

  async function submit(turn, action, id, revision, data) {
    const payload = { action, id, revision, data };
    const signature = JSON.stringify(payload);
    const request = pending?.signature === signature ? pending.request
      : 'UI-' + crypto.randomUUID().replaceAll('-', '').slice(0, 21).toUpperCase();
    pending = { signature, request };
    const result = await fetchJson('/api/command', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, request }) });
    if (pending?.request === request) pending = undefined;
    if (turn === selection && active()) {
      if (result.entry) await open(result.entry.id);
      else workspace.replaceChildren(el('p', '已发布第 ' + result.version + ' 版展册', 'hint'));
      await queue();
    }
    return result;
  }

  async function queue(after = '') {
    const turn = ++refresh;
    const value = await fetchJson('/api/desk?' + new URLSearchParams({ after }));
    if (!active() || turn !== refresh) return;
    const entries = el('ul', undefined, 'rowlist');
    for (const item of value.entries) {
      const row = el('li');
      const select = button(item.id, () => open(item.id));
      row.append(select, el('span', ' · ' + item.title + (item.slot ? ' · ' + item.slot : '')));
      entries.append(row);
    }
    const pages = el('div', undefined, 'line');
    const update = cursor => queue(cursor).catch(error => {
      if (active()) list.append(el('p', error.message, 'error'));
    });
    if (after) pages.append(button('首页', () => update('')));
    if (value.next) pages.append(button('更多候选', () => update(value.next)));
    list.replaceChildren(entries, pages);
  }

  function context(id, turn) {
    const path = '/api/desk/' + id;
    return {
      get: endpoint => fetchJson(path + (endpoint ? '/' + endpoint : '')),
      active: () => turn === selection && active(),
      submit: (action, revision, data) => submit(turn, action, id, revision, data)
    };
  }

  async function open(id) {
    const turn = ++selection;
    workspace.replaceChildren(el('p', '正在读取 ' + id));
    try {
      const entry = await fetchJson('/api/desk/' + id);
      if (turn !== selection || !active()) return;
      const tabs = el('div', undefined, 'line');
      const content = el('section', undefined, 'pane');
      for (const [name, load] of Object.values(panels)) {
        tabs.append(button(name, async () => {
          const pane = ++selection;
          const ctx = context(id, pane);
          content.replaceChildren(el('p', '正在读取' + name));
          try {
            const panel = await load();
            if (!ctx.active()) return;
            const node = await panel.render(ctx);
            if (ctx.active()) content.replaceChildren(node);
          } catch (error) {
            if (ctx.active()) content.replaceChildren(el('p', error.message, 'error'));
          }
        }));
      }
      workspace.replaceChildren(el('h3', '展项 ' + id),
        el('p', entry.title + ' · 第 ' + entry.version + ' 版 · '
          + (entry.clearance.ready ? '审阅授权齐备' : '审阅授权未齐'), 'hint'),
        el('p', entry.slot ? '已预留 ' + entry.slot : '未预留场次', 'hint'), tabs, content);
    } catch (error) {
      if (turn === selection && active()) workspace.replaceChildren(el('p', error.message, 'error'));
    }
  }

  async function special(name, load) {
    const turn = ++selection;
    workspace.replaceChildren(el('p', '正在读取' + name));
    try {
      const panel = await load();
      if (turn !== selection || !active()) return;
      const node = await panel(turn);
      if (turn === selection && active()) workspace.replaceChildren(node);
    } catch (error) {
      if (turn === selection && active()) workspace.replaceChildren(el('p', error.message, 'error'));
    }
  }

  nav.append(button('登记展项', () => special('登记展项', async () => {
    const module = await import('./editor.js');
    return turn => module.registration((id, data) => submit(turn, 'submit', id, 0, data));
  })), button('管理展册', () => special('管理展册', async () => {
    const module = await import('./publish.js');
    return turn => module.render(context('EXPO', turn));
  })));
  root.append(el('h2', '策展台'), nav, list, workspace);
  await queue();
  return root;
}
