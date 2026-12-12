import { button, el, fetchJson, time } from '../ui.js';

const formNames = { brief: '短讲', full: '完整演示' };

export async function render(id, edition, active) {
  const source = '/api/program/' + encodeURIComponent(id);
  const query = '?version=' + edition;
  const entry = await fetchJson(source + query);
  const node = el('article');
  const content = el('div', undefined, 'pane');
  const shape = entry.form ? ' · ' + formNames[entry.form] : '';
  node.append(el('h2', entry.title),
    el('p', time(entry.start) + ' · ' + entry.location + shape + ' · 第 ' + edition + ' 版', 'hint'),
    el('p', entry.summary), el('h3', '获准公开的材料'));
  let selected = 0;
  const choices = el('div', undefined, 'line');
  for (const item of entry.materials) {
    choices.append(button(item.title, async () => {
      const turn = ++selected;
      content.replaceChildren(el('p', '正在读取公开材料'));
      try {
        const document = await fetchJson(source + '/materials/' + item.id + query);
        if (turn === selected && active()) {
          content.replaceChildren(el('h3', document.title), el('p', document.body));
        }
      } catch (error) {
        if (turn === selected && active()) content.replaceChildren(el('p', error.message, 'error'));
      }
    }));
  }
  node.append(choices, content);
  return node;
}
