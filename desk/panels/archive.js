import { button, el, fetchJson, field, rowlist, time } from '../ui.js';

const evidenceLabels = { added: '新增材料', removed: '减少材料', updated: '材料更新' };
const placementLabels = { slot: '场次', location: '地点', start: '开始', minutes: '时长', form: '展出形态' };
const formNames = { brief: '短讲', full: '完整演示' };

function placementText(row) {
  if (row.key === 'form') {
    return '展出形态 · ' + (row.previous ? formNames[row.previous] : '—') + ' → '
      + (row.current ? formNames[row.current] : '—');
  }
  const before = row.key === 'start' ? time(row.previous) : row.previous;
  const after = row.key === 'start' ? time(row.current) : row.current;
  return placementLabels[row.key] + ' · ' + before + ' → ' + after;
}

function cardSummary(item) {
  return item.title + ' · ' + item.location + ' · ' + time(item.start);
}

function group(parent, name, values) {
  if (values.length) parent.append(el('h4', name), rowlist(values));
}

function report(data) {
  const root = el('div', undefined, 'pane');
  root.append(el('h3', '第 ' + data.before.version + ' 版 → 第 ' + data.after.version + ' 版'));
  group(root, '新增展项', data.introduced.map(cardSummary));
  group(root, '未列入新版', data.removed.map(cardSummary));
  if (data.updated.length) root.append(el('h4', '内容或排期变化'));
  for (const item of data.updated) {
    const section = el('details');
    const placements = item.placement.map(placementText);
    const evidence = item.materials.map(row => evidenceLabels[row.change] + ' · ' + row.title);
    section.append(el('summary', item.title), rowlist([...placements, ...evidence]));
    if (item.details.length) section.append(el('p', '展项说明有变化', 'hint'));
    root.append(section);
  }
  if (!data.introduced.length && !data.removed.length && !data.updated.length) {
    root.append(el('p', '两版节目安排一致。'));
  }
  return root;
}

export async function render(active) {
  const initial = await fetchJson('/api/program/archive');
  const items = initial.records;
  const root = el('section');
  root.append(el('h2', '历次节目单'));
  if (!items.length) {
    root.append(el('p', '暂未公布节目单', 'hint'));
    return root;
  }
  const target = el('div');
  let sequence = 0;
  async function load(path, view) {
    const turn = ++sequence;
    target.replaceChildren(el('p', '正在加载'));
    try {
      const value = await fetchJson(path);
      if (turn === sequence && active()) target.replaceChildren(view(value));
    } catch (error) {
      if (turn === sequence && active()) target.replaceChildren(el('p', error.message, 'error'));
    }
  }

  const rows = el('ul', undefined, 'rowlist');
  function addEdition(edition) {
    const row = el('li');
    row.append(button('第 ' + edition.version + ' 版', () => load('/api/program?version=' + edition.version, value => {
      const part = el('section');
      part.append(el('h3', '第 ' + value.version + ' 版节目安排'), rowlist(value.cards.map(cardSummary)));
      let offset = value.next;
      const more = button('加载后续展项', async () => {
        const turn = sequence;
        more.disabled = true;
        try {
          const result = await fetchJson('/api/program?version=' + value.version + '&after=' + offset);
          if (turn !== sequence || !active()) return;
          part.insertBefore(rowlist(result.cards.map(cardSummary)), more);
          offset = result.next;
          more.hidden = offset === null;
        } catch (error) {
          if (turn === sequence && active()) part.append(el('p', error.message, 'error'));
        } finally {
          more.disabled = false;
        }
      });
      more.hidden = offset === null;
      part.append(more);
      return part;
    })), el('span', ' · ' + edition.count + ' 项 · ' + edition.note));
    rows.append(row);
  }
  for (const edition of items) addEdition(edition);
  let before = initial.next;
  const moreEditions = button('读取更多历史版', async () => {
    moreEditions.disabled = true;
    try {
      const older = await fetchJson('/api/program/archive?before=' + before);
      if (!active()) return;
      for (const edition of older.records) addEdition(edition);
      before = older.next;
      moreEditions.hidden = before === null;
    } catch (error) {
      if (active()) root.append(el('p', error.message, 'error'));
    } finally {
      moreEditions.disabled = false;
    }
  });
  moreEditions.hidden = before === null;
  root.append(rows, moreEditions);
  if (items.length >= 2) {
    const labels = items.map(item => [item.version, '第 ' + item.version + ' 版']);
    const from = field('from', '基准版', items[1].version, labels);
    const to = field('to', '对照版', items[0].version, labels);
    root.append(from, to, button('对照两版', () => {
      const query = new URLSearchParams({
        from: from.querySelector('select').value, to: to.querySelector('select').value
      });
      load('/api/program/compare?' + query, report);
    }));
  }
  root.append(target);
  return root;
}
