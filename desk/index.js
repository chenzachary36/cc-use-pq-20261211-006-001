import { button, el, fetchJson, time } from './ui.js';

const visitor = document.querySelector('[data-visitor]');
const staff = document.querySelector('[data-staff]');
const archive = document.querySelector('[data-archive]');
const gallery = document.querySelector('[data-gallery]');
const active = document.querySelector('[data-active]');
const venue = document.querySelector('[data-venue]');
const cards = document.querySelector('[data-cards]');
const version = document.querySelector('[data-version]');
const status = document.querySelector('[data-status]');
const next = document.querySelector('[data-next]');
let directory;
let pageRequest = 0;
let viewRequest = 0;
let mode = 'visitor';
const formNames = { brief: '短讲', full: '完整演示' };

function show(message, className = 'hint') {
  active.hidden = false;
  active.replaceChildren(el('p', message, className));
}

async function card(id, edition) {
  const turn = ++viewRequest;
  show('正在读取展项');
  try {
    const { render } = await import('./panels/card.js');
    if (turn !== viewRequest) return;
    const panel = await render(id, edition, () => turn === viewRequest);
    if (turn === viewRequest) active.replaceChildren(panel);
  } catch (error) {
    if (turn === viewRequest) show(error.message, 'error');
  }
}

async function list(continued = false) {
  const turn = ++pageRequest;
  const query = new URLSearchParams({ venue: venue.value });
  if (continued) {
    query.set('version', directory.version);
    query.set('after', directory.next);
  }
  if (!continued) {
    ++viewRequest;
    active.hidden = true;
  }
  next.disabled = true;
  try {
    const payload = await fetchJson('/api/program?' + query);
    if (turn !== pageRequest || mode !== 'visitor') return;
    directory = payload;
    const rows = payload.cards.map(entry => {
      const item = el('li');
      const select = button(entry.title, () => card(entry.id, payload.version));
      const badge = entry.form ? formNames[entry.form] + ' · ' : '';
      select.append(el('small', time(entry.start) + ' · ' + entry.location + ' · ' + badge + entry.team));
      item.append(select);
      return item;
    });
    cards.replaceChildren(...rows);
    version.textContent = payload.version ? '第 ' + payload.version + ' 版' : '';
    status.textContent = payload.count ? '本展区 ' + payload.count + ' 项' : '暂时没有展项';
    next.hidden = !payload.next;
  } catch (error) {
    if (turn === pageRequest) status.textContent = error.message;
  } finally {
    if (turn === pageRequest) next.disabled = false;
  }
}

visitor.addEventListener('click', () => {
  mode = 'visitor';
  visitor.setAttribute('aria-pressed', 'true');
  staff.setAttribute('aria-pressed', 'false');
  archive.setAttribute('aria-pressed', 'false');
  active.removeAttribute('data-staff-panel');
  gallery.hidden = false;
  list();
});

staff.addEventListener('click', async () => {
  mode = 'staff';
  ++pageRequest;
  const turn = ++viewRequest;
  visitor.setAttribute('aria-pressed', 'false');
  staff.setAttribute('aria-pressed', 'true');
  archive.setAttribute('aria-pressed', 'false');
  gallery.hidden = true;
  active.setAttribute('data-staff-panel', 'true');
  show('正在读取策展台');
  try {
    const panel = await import('./panels/staff.js');
    if (turn !== viewRequest) return;
    const desk = await panel.render(() => turn === viewRequest);
    if (turn === viewRequest) active.replaceChildren(desk);
  } catch (error) {
    if (turn === viewRequest) show(error.message, 'error');
  }
});
archive.addEventListener('click', async () => {
  mode = 'archive';
  ++pageRequest;
  const turn = ++viewRequest;
  visitor.setAttribute('aria-pressed', 'false');
  staff.setAttribute('aria-pressed', 'false');
  archive.setAttribute('aria-pressed', 'true');
  gallery.hidden = true;
  active.setAttribute('data-staff-panel', 'true');
  show('正在读取历史展册');
  try {
    const panel = await import('./panels/archive.js');
    if (turn !== viewRequest) return;
    const content = await panel.render(() => turn === viewRequest);
    if (turn === viewRequest) active.replaceChildren(content);
  } catch (error) {
    if (turn === viewRequest) show(error.message, 'error');
  }
});
next.addEventListener('click', () => list(true));
venue.addEventListener('change', () => list());
list();
