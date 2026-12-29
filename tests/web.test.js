import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPONENTS } from '../src/core/components.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { startStudio } from '../src/node/studio.js';
import { strip, exportHtml, bundleEngine } from '../src/node/bundle.js';
import { Project } from '../src/node/project.js';
import { Session } from '../src/node/session.js';
import { createProject, examples } from '../src/node/create.js';
import { checkAll } from '../src/agent/check.js';
import { makeHost } from '../src/node/host.js';
import { Controls } from '../src/web/controls.js';
import { Player } from '../src/web/player.js';
import { usedButtons } from '../src/core/input.js';
import { manual } from '../src/agent/manual.js';
import { bundle, GROUND, fakePage, pointAt } from './helpers.js';
import { tempDir, tempProject } from './tmp.js';

function ask(url, { method = 'GET', headers = {}, body, raw } = {}) {
  const u = new URL(url);
  return new Promise((ok, fail) => {
    const q = http.request({ host: u.hostname, port: u.port, path: raw || u.pathname, method, headers }, (r) => {
      let s = '';
      r.on('data', (d) => { s += d; });
      r.on('end', () => ok({ code: r.statusCode, headers: r.headers, text: s }));
    });
    q.on('error', fail);
    q.end(body);
  });
}
async function studio(t, kind) {
  const root = tempProject(t, kind), s = await startStudio(root, { port: 0 });
  t.after(() => s.close());
  return { root, url: s.url };
}

test('the studio serves its page, the engine and the project', async (t) => {
  const { url } = await studio(t), page = await ask(url);
  assert.equal(page.code, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.doesNotMatch(page.text, /\{\{token\}\}/);
  assert.match((await ask(`${url}src/web/studio.js`)).headers['content-type'], /javascript/);
  assert.ok(JSON.parse((await ask(`${url}api/project`)).text).bundle.scenes.main); assert.equal((await ask(`${url}api/session`)).text, '{}');
});
test('the studio keeps out other sites, paths and methods', async (t) => {
  const { url } = await studio(t);
  assert.equal((await ask(url, { headers: { host: 'evil.example' } })).code, 403);
  assert.equal((await ask(`${url}api/takes`, { method: 'POST', body: '{}' })).code, 403);
  assert.equal((await ask(url, { method: 'DELETE' })).code, 405);
  for (const raw of ['/src/../../package.json', '/src/%2e%2e/%2e%2e/package.json', '/src/..%2f..%2fpackage.json', '/src/%', '/nope']) assert.equal((await ask(url, { raw })).code, 404, raw);
});
test("a person's take reaches the agent's session", async (t) => {
  const { url, root } = await studio(t), token = /name="runback" content="([^"]+)"|data-token="([^"]+)"/.exec((await ask(url)).text), headers = { 'x-runback': token[1] || token[2] };
  const post = (body) => ask(`${url}api/takes`, { method: 'POST', headers, body });
  assert.deepEqual(JSON.parse((await post('{"scene":"main","seed":1,"plan":"right:30"}')).text), { name: 'take1' });
  for (const bad of ['nonsense', '{"scene":"zz","seed":1,"plan":""}', '{"scene":"main","seed":1,"plan":"zz:1"}']) assert.equal((await post(bad)).code, 400);
  assert.match(new Session(new Project(root)).runback({ branch: 'take1' }).text, /tick 30/);
});
test('open studios hear about edits', async (t) => {
  const { url, root } = await studio(t);
  const heard = new Promise((ok, fail) => {
    const q = http.get(`${url}api/events`, (r) => {
      let s = '';
      r.on('data', (d) => {
        s += d;
        if (s.includes('hello') && !s.includes('event')) setTimeout(() => fs.writeFileSync(path.join(root, 'scripts-note.txt'), ''), 0);
        if (s.includes('hello')) fs.writeFileSync(path.join(root, 'scenes', 'two.json'), '{"entities":{}}');
        if (s.includes('event: project')) { q.destroy(); ok(true); }
      });
    });
    q.on('error', (e) => (e.code === 'ECONNRESET' ? null : fail(e)));
  });
  assert.equal(await heard, true);
});

test('stripping code never changes what it does', () => {
  const src = "// a\nconst a = '// not a comment', b = `x ${ /* gone */ 1 + 1 } // stays`; /* b */\nconst r = /[/]\\/\\//.test('//'); const q = 8 / 2 / 2;\nreturn [a, b, r, q, 'it\\'s'];";
  const out = strip(src);
  assert.deepEqual(new Function(out)(), new Function(src)()); assert.ok(!out.includes('gone') && out.length < src.length);
});
test('the bundled engine plays exactly like the engine it came from', async () => {
  const code = bundleEngine('core/sim.js'), { Sim } = vm.runInThisContext(`(()=>{"use strict";${code}\nreturn $import("core/sim.js");})()`), { Sim: Real } = await import('../src/index.js');
  const b = bundle({ ground: GROUND, hero: { character: {}, pos: [0, 1, 0] }, ...Object.fromEntries([1, 2, 3].map((i) => [`c${i}`, { mesh: 'box', body: {}, pos: [2, i * 1.1, 0] }])) });
  const play = (S) => { const s = new S({ bundle: b }); for (let i = 0; i < 90; i++) s.step({ move: [1, 0] }); return s.world.hash(); };
  assert.equal(play(Sim), play(Real));
});
test('every module offers exactly the same things in an export as in the source', async () => {
  for (const entry of ['web/player.js', 'web/online.js']) {
    const code = bundleEngine(entry), files = [...code.matchAll(/^"([\w/-]+\.js)":\(\$export\)/gm)].map((m) => m[1]), get = vm.runInThisContext(`(()=>{"use strict";${code}\nreturn $import;})()`);
    assert.ok(files.length > 30);
    for (const f of files) {
      const real = await import(`../src/${f}`), copy = get(f), plain = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => ['string', 'number', 'undefined'].includes(typeof v)).sort());
      assert.deepEqual([f, Object.keys(copy).sort()], [f, Object.keys(real).sort()]); assert.deepEqual([f, plain(copy)], [f, plain(real)]);
    }
  }
});
test('an export is one self-contained file that game text cannot break out of', () => {
  const nasty = '</script><script>alert(1)</script><!--<script>', b = bundle({ t: { ui: { text: nasty }, script: 's' }, cam: { camera: {} } }, { scripts: { s: `export const x = ${JSON.stringify(nasty)};` } });
  b.config.name = nasty;
  const { html, gzip } = exportHtml(b), body = html.slice(html.indexOf('<body>'));
  assert.equal(html.match(/<\/script/gi).length, 1); assert.ok(!body.includes('<!--'));
  assert.ok(!/(src|href)=["']?(https?:)?\/\//i.test(html)); assert.ok(gzip < 147000, `${gzip} bytes to download`);
});

test('an export leaves the help texts at home', () => {
  const { html } = exportHtml(bundle({ cam: { camera: {} } })), texts = Object.values(COMPONENTS).flatMap((c) => [c.doc, ...Object.values(c.fields).map((x) => x.doc)]).filter((t) => t?.length > 20);
  assert.ok(texts.length > 100); assert.deepEqual(texts.filter((t) => html.includes(t.replaceAll("'", "\\'"))), []);
});

test('every template and example is healthy from the start', (t) => {
  const dir = tempDir(t);
  for (const kind of ['3d', '2d', ...examples()]) {
    const r = checkAll(new Project(createProject(path.join(dir, kind), kind)).bundle, { host: makeHost(), tests: false });
    assert.deepEqual([kind, r.errors, r.warnings], [kind, [], []]);
  }
  assert.throws(() => createProject(path.join(dir, 'x'), '4d'), /"3d"|use one of/);
  assert.throws(() => createProject(path.join(dir, '2d')), /already/);
});
test('a coarser picture on a slow device keeps its text sharp', (t) => {
  const had = globalThis.window; globalThis.window = { devicePixelRatio: 2 }; t.after(() => { globalThis.window = had; });
  const layer = () => ({ style: {} }), p = { bundle: { config: { size: [400, 200] } }, root: { getBoundingClientRect: () => ({ width: 800, height: 600 }) }, pace: { sharp: 0.5 }, canvas: layer(), over: layer(), draw() {} };
  Player.prototype.resize.call(p);
  assert.deepEqual([p.canvas.width, p.canvas.height, p.over.width, p.over.height], [800, 400, 1600, 800]);
  assert.deepEqual([p.canvas.style.width, p.over.style.width, p.canvas.style.top, p.over.style.top], ['800px', '800px', '100px', '100px']);
});
test('keyboard and pointer input become plan frames', (t) => {
  const { win, el, key } = fakePage(t), c = new Controls(el, () => null, {});
  key('KeyD'); key('Space'); assert.deepEqual(c.frame(), { move: [1, 0], jump: true });
  key('KeyD', 'keyup'); assert.deepEqual(c.frame(), { jump: true });
  el.on.pointerdown(pointAt(300, 50, { target: el })); assert.deepEqual(c.frame(), { jump: true, fire: true, pointer: [0.5, 0.5] });
  win.on.blur(); assert.deepEqual(c.frame(), { pointer: [0.5, 0.5] });
  c.dispose(); assert.deepEqual([Object.keys(win.on), Object.keys(el.on)], [[], []]);
});
test('a game takes keys from its page only while somebody plays it', (t) => {
  const { win, el } = fakePage(t); let playing = false, kept = 0; const c = new Controls(el, () => null, {}, { listens: () => playing }), press = () => win.on.keydown({ code: 'Escape', target: {}, preventDefault() { kept++; } });
  press(); assert.deepEqual([kept, c.frame()], [0, {}]); playing = true; press(); assert.deepEqual([kept, c.frame()], [1, { pause: true }]);
});
test('a tap shorter than a tick still counts, once', (t) => {
  const { win, el, key } = fakePage(t), ui = [{ kind: 'button', name: 'go', x: 0, y: 0, w: 960, h: 270 }], c = new Controls(el, () => ({ ui }), {});
  key('Space'); key('Space', 'keyup'); assert.deepEqual([c.frame(), c.frame()], [{ jump: true }, {}]);
  el.on.pointerdown(pointAt(200, 50, { target: el })); win.on.pointerup(pointAt(200, 50)); assert.deepEqual([c.frame().ui, c.frame().ui], ['go', undefined]);
});
test('touch gets a stick on the left and a button for each action', (t) => {
  const { win, el, root } = fakePage(t), c = new Controls(el, () => null, {}, { root, buttons: ['jump'] }), finger = (x, y, id) => pointAt(x, y, { pointerType: 'touch', pointerId: id });
  root.on.pointerdown(finger(100, 100, 7)); root.on.pointermove(finger(400, 100, 7)); assert.deepEqual(c.frame().move, [1, 0]);
  root.on.pointermove(finger(100, 77, 7)); assert.deepEqual(c.frame().move, [0, 0.5]);
  const jump = c.pad.buttons.get('jump');
  jump.on.pointerdown(finger(380, 180, 8));
  assert.equal(c.frame().jump, true);
  jump.on.pointerup(finger(380, 180, 8));
  win.on.pointerup(finger(100, 77, 7)); assert.deepEqual([c.frame().move, c.frame().jump], [undefined, undefined]);
  c.dispose(); assert.equal(c.pad.box.gone, true);
});
test('only the buttons a game reacts to are offered', () => {
  const b = bundle({ hero: { character: {} } }, { scripts: { a: "export function update(self, w) { if (w.pressed('use')) w.log('x'); }" } });
  assert.deepEqual(usedButtons(b), ['jump', 'use']); assert.match(exportHtml(b).html, /buttons:\["jump","use"\]/);
});
test('the manual page in docs is up to date', () => {
  assert.equal(fs.readFileSync(new URL('../docs/manual.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), manual());
});

test('code inside templates is read like any other when it is packed', () => {
  const code = 'const f = (s) => `<${s.replace(/["`}]/g, (c) => ({ "`": "{" })[c] ?? "}")}  ${`in ${ { a: 1 }.a }`}>`; // done';
  const packed = strip(code); assert.equal(new Function(`${packed} return f('a}b')`)(), new Function(`${code}\nreturn f('a}b')`)()); assert.ok(packed.length < code.length); assert.match(packed, /\}  \$\{/, 'what is shown keeps its spaces');
  assert.throws(() => strip('const a = `never ${closed'), /never closed/); assert.throws(() => strip('const a = `never'), /never closed/);
});
