import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { RunbackError } from '../core/world.js';
import { parsePlan } from '../core/input.js';
import { Project, parseFile } from './project.js';
import { History } from './history.js';
import { Desk } from './desk.js';
import { Library } from './library.js';
import { startOf } from '../agent/timeline.js';
import { SRC } from './bundle.js';
import { within, writeFile } from './files.js';
import { listen } from './http.js';

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml' };
const POLL_MS = 400, MAX_BODY = 2 * 1024 * 1024;
// Game scripts are compiled from text, which needs unsafe-eval. Everything else is limited to this server.
const POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const HEADERS = { 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' };

/** Local web page for the person working with the agent. Listens on this computer only. */
export async function startStudio(root, { port } = {}) {
  const project = new Project(root), token = randomBytes(24).toString('base64url'), state = path.join(project.root, '.runback'), clients = new Set(), history = new History(project), desk = new Desk(project, history), shelves = new Library();
  const mtime = () => { try { return String(fs.statSync(path.join(state, 'session.json')).mtimeMs); } catch { return ''; } };
  let session = mtime();
  const tell = (kind) => { for (const c of clients) c.write(`event: ${kind}\ndata: 1\n\n`); };
  const poll = setInterval(() => {
    if (!clients.size) return;
    try { if (project.refresh()) tell('project'); } catch { return; } // a file is mid-write; look again next time
    const now = mtime();
    if (now !== session) { session = now; tell('session'); }
  }, POLL_MS);
  poll.unref();

  /** What the page may ask for, always with the token. Other open pages hear of changes at once. */
  const changed = (result) => { tell('project'); return result; };
  const actions = {
    '/api/takes': (take) => saveTake(project, take), '/api/edit': (x) => changed(history.edit(arranging(x?.changes), { together: x.together === true })),
    '/api/try': (x) => desk.trial(x), '/api/write': (x) => changed(desk.write(x)), '/api/remove': (x) => changed(desk.remove(x)),
    '/api/take': (x) => {
      project.refresh();
      const { items: [{ name }], changes } = shelves.planFor(project, String(x?.name));
      if (changes.length) changed(history.edit(changes, { together: false }));
      return { name };
    },
    '/api/undo': () => changed(history.undo()), '/api/redo': () => changed(history.redo()),
  };
  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      const known = e instanceof RunbackError;
      if (!known) process.stderr.write(`${e.stack || e}\n`);
      send(res, known ? 400 : 500, 'text/plain', known ? e.message : 'internal error');
    });
  });
  async function route(req, res) {
    const own = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
    // Another website can point its own domain at 127.0.0.1; only answer to our own name.
    if (!own.includes(req.headers.host)) return send(res, 403, 'text/plain', 'forbidden');
    const url = new URL(req.url, `http://${own[0]}`), p = url.pathname;
    if (req.method === 'POST' && Object.hasOwn(actions, p)) {
      if (!same(req.headers['x-runback'], token)) return send(res, 403, 'text/plain', 'forbidden');
      return send(res, 200, 'application/json', JSON.stringify(actions[p](await body(req))));
    }
    if (req.method !== 'GET') return send(res, 405, 'text/plain', 'method not allowed');
    if (p === '/') return send(res, 200, TYPES['.html'], fs.readFileSync(path.join(SRC, 'web', 'studio.html'), 'utf8').replace('{{token}}', token));
    if (p.startsWith('/src/')) return file(res, p.slice(5));
    if (p === '/api/project') {
      project.refresh();
      const b = project.bundle;
      return send(res, 200, 'application/json', JSON.stringify({ problems: project.problems, bundle: { ...b, sprites: Object.fromEntries(Object.entries(b.sprites).map(([k, { decoded, ...s }]) => [k, s])) } }));
    }
    if (p === '/api/library') return send(res, 200, 'application/json', JSON.stringify(shelves.items.filter((i) => i.dir === 'prefabs').map(({ name, about, group, flat }) => ({ name, about, group, flat }))));
    if (p === '/api/files') return send(res, 200, 'application/json', JSON.stringify(desk.list()));
    if (p === '/api/file') return send(res, 200, 'application/json', JSON.stringify(desk.read(url.searchParams.get('name'))));
    if (p === '/api/session') {
      let s = '{}';
      try {
        s = fs.readFileSync(path.join(state, 'session.json'), 'utf8');
      } catch { /* nothing has been played yet */ } return send(res, 200, 'application/json', s);
    }
    if (p === '/api/events') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' });
      res.write(': hello\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    return send(res, 404, 'text/plain', 'not found');
  }
  await listen(server, port);
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((done) => {
    clearInterval(poll);
    for (const c of clients) c.end();
    server.close(done);
    server.closeAllConnections?.();
  }) };
}
function send(res, code, type, text) {
  if (res.headersSent) { res.end(); return; } res.writeHead(code, { ...HEADERS, 'Content-Type': type });
  res.end(text);
}
/** Engine sources, and nothing outside them. */
function file(res, rel) {
  let full = '';
  try { full = path.resolve(SRC, decodeURIComponent(rel)); } catch { /* not a valid address: nothing is there */ }
  const type = TYPES[path.extname(full)];
  if (!full.startsWith(SRC + path.sep) || !type || !fs.existsSync(full)) return send(res, 404, 'text/plain', 'not found');
  return send(res, 200, type, fs.readFileSync(full));
}
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
function body(req) {
  return new Promise((done, fail) => {
    let n = 0; const parts = [];
    req.on('data', (d) => { n += d.length; if (n > MAX_BODY) { fail(new RunbackError('too large')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { done(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { fail(new RunbackError('not JSON')); } });
    req.on('error', fail);
  });
}
/** Arranging a scene writes data into scenes and prefabs, and nothing else. Whole files are up to desk.js. */
function arranging(changes) {
  if (!Array.isArray(changes) || !changes.length) throw new RunbackError('expected {changes: [{file, set}]}');
  for (const c of changes) {
    const { dir } = parseFile(c?.file ?? ''), other = Object.keys(c).find((k) => !['file', 'set', 'off', 'json'].includes(k));
    if (dir !== 'scenes' && dir !== 'prefabs') throw new RunbackError(`${c.file} can't be changed by arranging, only scenes and prefabs`);
    if (other) throw new RunbackError(`the studio changes files with set, off or json, not ${other}`);
  }
  return changes;
}
/** Keep a person's recorded inputs where the agent's session will find them. */
function saveTake(project, take) {
  if (!project.bundle.scenes[take?.scene] || !Number.isInteger(take.seed) || typeof take.plan !== 'string') throw new RunbackError('a take needs a scene, seed and plan');
  parsePlan(take.plan, project.bundle.config);
  const dir = within(project.root, path.join('.runback', 'takes'));
  const used = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).map((f) => Number(/^take(\d+)\.json$/.exec(f)?.[1] || 0)), name = `take${Math.max(0, ...used) + 1}`;
  writeFile(project.root, path.join('.runback', 'takes', `${name}.json`), JSON.stringify({ ...startOf(take), plan: take.plan }));
  return { name };
}
