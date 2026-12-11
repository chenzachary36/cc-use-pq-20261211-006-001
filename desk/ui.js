export function el(tag, txt, className) {
  const item = document.createElement(tag);
  if (txt !== undefined) item.textContent = txt;
  if (className) item.className = className;
  return item;
}

export function button(txt, click) {
  const item = el('button', txt);
  item.type = 'button';
  item.addEventListener('click', click);
  return item;
}

export async function fetchJson(path, options) {
  const response = await fetch(path, options);
  const object = await response.json();
  if (!response.ok) throw Object.assign(new Error(object.message), object);
  return object;
}

export function time(minute) {
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
}

export function rowlist(values) {
  const ul = el('ul', undefined, 'rowlist');
  for (const value of values) ul.append(el('li', value));
  return ul;
}

export function field(name, title, initial = '', options, type = 'text') {
  const wrapper = el('label', title);
  const input = el(options ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  input.name = name;
  input.required = true;
  if (options) {
    for (const [key, label] of options) {
      const option = el('option', label);
      option.value = key;
      input.append(option);
    }
  } else if (type !== 'textarea') input.type = type;
  input.value = initial;
  wrapper.append(input);
  return wrapper;
}

export function form(title, controls, submit) {
  const root = el('form');
  const send = el('button', title);
  send.type = 'submit';
  const result = el('output');
  result.setAttribute('role', 'status');
  root.append(...controls, send, result);
  root.addEventListener('submit', async event => {
    event.preventDefault();
    send.disabled = true;
    result.className = '';
    result.textContent = '正在提交';
    try {
      await submit(Object.fromEntries(new FormData(root)));
      result.textContent = '已提交';
    } catch (error) {
      result.className = 'error';
      result.textContent = error instanceof SyntaxError ? '请检查材料 JSON 格式' : error.message;
    } finally {
      send.disabled = false;
    }
  });
  return root;
}
