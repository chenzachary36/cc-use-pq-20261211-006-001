import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ExhibitError, exists, choice } from '../entries/terms.js';
import { comparePrograms } from '../exhibition/compare.js';
import { publicCard, publicCards, publicMaterial } from '../exhibition/program.js';

const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html' };

function response(res, status, type, body, cache = 'no-store') {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'"
  });
  res.end(body);
}

async function input(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new ExhibitError(415, 'CONTENT_TYPE', '需使用 JSON');
  }
  const chunks = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes <= 28000) chunks.push(part);
  }
  if (bytes > 28000) throw new ExhibitError(413, 'SIZE', '请求体超过限制');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ExhibitError(400, 'JSON', '请求体不是合法 JSON');
  }
}

function numeric(url, name) {
  if (!url.searchParams.has(name)) return undefined;
  const raw = url.searchParams.get(name);
  if (!/^\d+$/.test(raw)) throw new ExhibitError(400, 'QUERY', name + ' 必须为数字');
  return Number(raw);
}

function readProgram(store, parts, url) {
  if (parts.length === 1 && parts[0] === 'archive') {
    return store.archive(numeric(url, 'before'), numeric(url, 'limit'));
  }
  if (parts.length === 1 && parts[0] === 'compare') {
    const from = numeric(url, 'from');
    const to = numeric(url, 'to');
    if (!from || !to) throw new ExhibitError(400, 'QUERY', '选择有效的两个历史展册');
    return comparePrograms(store.snapshot(from), store.snapshot(to));
  }
  const snapshot = store.snapshot(numeric(url, 'version'));
  const [id, section, material] = parts;
  if (parts.length === 3 && section === 'materials') return publicMaterial(snapshot, id, material);
  if (parts.length === 1) return publicCard(snapshot, id);
  if (parts.length) return exists(undefined, '公开接口');
  const venue = url.searchParams.get('venue') ?? '';
  choice(venue, ['', 'EAST', 'WEST', 'STAGE'], '展区');
  return publicCards(snapshot, venue, numeric(url, 'after'), numeric(url, 'limit'));
}

function readDesk(store, parts, url) {
  const [entry, view, argument] = parts;
  if (!parts.length) return store.page({ after: url.searchParams.get('after') ?? '', limit: numeric(url, 'limit') });
  if (entry === 'EXPO') {
    if (parts.length === 1) return store.plan();
    if (parts.length === 2 && view === 'versions') return store.versions();
    if (parts.length === 2 && view === 'activity') return store.activity(entry, numeric(url, 'before'));
    return exists(undefined, '展册管理接口');
  }
  if (parts.length === 3 && view === 'evidence') return store.evidence(entry, argument);
  if (parts.length === 1) return store.workspace(entry);
  if (parts.length !== 2) return exists(undefined, '展项管理接口');
  switch (view) {
    case 'editor': return store.editor(entry);
    case 'permissions': return store.permissions(entry);
    case 'reviews': return store.reviews(entry);
    case 'schedule': return store.schedule(entry);
    case 'activity': return store.activity(entry, numeric(url, 'before'));
    default: return exists(undefined, '展项管理接口');
  }
}

async function api(store, req, res, url) {
  const parts = url.pathname.slice('/api/'.length).split('/');
  const [area, ...rest] = parts;
  let value;
  let status = 200;
  if (area === 'command' && !rest.length && req.method === 'POST') {
    value = store.execute(await input(req));
    status = value.replay ? 200 : 201;
  } else {
    if (req.method !== 'GET') throw new ExhibitError(405, 'METHOD', '操作方法不可用');
    if (area === 'program') value = readProgram(store, rest, url);
    else if (area === 'desk') value = readDesk(store, rest, url);
    else return exists(undefined, '接口');
  }
  return response(res, status, 'application/json', JSON.stringify(value));
}

async function assets(res, dist, url) {
  const match = /^\/(single|split)(?:\/([\w.-]+)?)?$/.exec(url.pathname);
  const mode = match?.[1] ?? 'split';
  const item = match?.[2] ?? 'index.html';
  const extension = item.split('.').at(-1);
  if ((!match && url.pathname !== '/') || !Object.hasOwn(mime, extension)) return exists(undefined, '资源');
  try {
    const body = await readFile(join(dist, mode, item));
    const cache = /-[a-zA-Z0-9_-]{8}\.js$/.test(item) ? 'public, max-age=31536000, immutable' : 'no-cache';
    return response(res, 200, mime[extension], body, cache);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return exists(undefined, '资源');
  }
}

export function routes(store, dist) {
  return createServer({ requestTimeout: 12000 }, async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) return await api(store, req, res, url);
      if (req.method !== 'GET') throw new ExhibitError(405, 'METHOD', '页面只接受读取');
      return await assets(res, dist, url);
    } catch (error) {
      if (error instanceof ExhibitError) {
        return response(res, error.status, 'application/json',
          JSON.stringify({ code: error.code, message: error.message, facts: error.facts }));
      }
      console.error(error);
      return response(res, 500, 'application/json', JSON.stringify({ code: 'INTERNAL', message: '请求未确认' }));
    }
  });
}
