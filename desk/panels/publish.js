import { button, el, field, form, rowlist } from '../ui.js';

const formLabels = { brief: '短讲', full: '完整演示' };

function publishReady(item) {
  if (!item.forms) return item.clearance.ready;
  return Boolean(item.bookingForm && item.clearance.forms[item.bookingForm].ready);
}

function activity(context) {
  const outer = el('section', undefined, 'pane');
  const listing = el('div');
  const message = el('output');
  let cursor;
  const more = button('读取发布记录', async () => {
    more.disabled = true;
    try {
      const page = await context.get('activity' + (cursor ? '?before=' + cursor : ''));
      if (!context.active()) return;
      listing.append(rowlist(page.events.map(item =>
        '第 ' + item.program + ' 版 · ' + item.stamp)));
      cursor = page.next;
      more.hidden = !cursor;
      message.textContent = page.events.length ? '' : '没有发布操作';
      more.textContent = '读取更早记录';
    } catch (error) {
      if (context.active()) message.textContent = error.message;
    } finally {
      more.disabled = false;
    }
  });
  outer.append(more, listing, message);
  return outer;
}

export async function render(context) {
  const plan = await context.get('');
  const root = el('div');
  const blocked = plan.entries.filter(item => !publishReady(item));
  const labels = plan.entries.map(item => item.id + ' · ' + item.slot
    + (item.bookingForm ? ' · ' + formLabels[item.bookingForm] : '')
    + (publishReady(item) ? ' · 审阅授权齐备' : ' · 尚不能发布'));
  root.append(el('h3', '管理展册'), el('p', '当前公开版 ' + plan.version),
    labels.length ? rowlist(labels) : el('p', '还没有预留展项', 'hint'));
  if (!blocked.length && labels.length) root.append(form('发布新展册', [
    field('note', '发布说明')
  ], data => context.submit('publish', plan.epoch, data)));
  const previous = el('div');
  const versions = button('读取历史版本', async () => {
    versions.disabled = true;
    previous.textContent = '正在读取历史版本';
    try {
      const data = await context.get('versions');
      if (context.active()) {
        previous.replaceChildren(data.length ? rowlist(data.map(item =>
          '第 ' + item.version + ' 版 · ' + item.count + ' 项 · ' + item.note))
          : el('p', '未发布展册', 'hint'));
      }
    } catch (error) {
      if (context.active()) previous.replaceChildren(el('p', error.message, 'error'));
    } finally {
      versions.disabled = false;
    }
  });
  root.append(versions, previous, activity(context));
  return root;
}
