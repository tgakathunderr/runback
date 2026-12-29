import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { build, describe, iconOf, TARGETS } from '../src/node/builds.js';
import { tarball, ico, icns } from '../src/node/packs.js';
import { worker, windows, android, linuxRun, macRun } from '../src/node/shells.js';
import { xcode } from '../src/node/xcode.js';
import { decodePng, encodePng } from '../src/node/png.js';
import { createProject } from '../src/node/create.js';
import { checkProject } from '../src/core/project.js';
import { Workspace } from '../src/node/workspace.js';
import { bundle, GROUND } from './helpers.js';
import { tempDir } from './tmp.js';

const GAME = (config = {}, more = {}) => bundle({ ground: GROUND, cam: { camera: {}, pos: [0, 4, 8] }, sun: { light: {} } }, { config: { name: 'Sky & Sand', size: [960, 540], ...config }, ...more });
const get = ({ files }, end) => files.find(([f]) => f.endsWith(end))?.[1];
/** Read a .tar.gz back with the rules of the format, not with the code that wrote it. */
function untar(data) {
  const b = gunzipSync(data), out = {}, text = (at, n) => b.toString('utf8', at, at + n).replace(/\0.*$/s, '');
  for (let at = 0; b[at];) {
    const size = parseInt(text(at + 124, 12), 8), sum = parseInt(text(at + 148, 8), 8), head = Buffer.from(b.subarray(at, at + 512)).fill(' ', 148, 156);
    assert.equal(head.reduce((x, y) => x + y, 0), sum, 'checksum');
    out[text(at, 100)] = { mode: parseInt(text(at + 100, 8), 8), data: b.subarray(at + 512, at + 512 + size) };
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

test('names become safe for files, programs and stores', () => {
  const of = (name, config = {}) => { const { slug, file, id } = describe(GAME({ name, ...config })); return [slug, file, id]; };
  assert.deepEqual(of('Sky & Sand'), ['skysand', 'Sky Sand', 'game.runback.skysand']);
  assert.deepEqual(of('../..\\evil"; rm -rf /'), ['evilrmrf', 'evil rm -rf', 'game.runback.evilrmrf']);
  assert.deepEqual(of('Élan 2').slice(0, 2), ['elan2', 'Élan 2']); assert.deepEqual(of('3 Pigs', { id: 'com.pigs.three' }), ['3pigs', '3 Pigs', 'com.pigs.three']); assert.equal(of('3 Pigs')[2], 'game.runback.g3pigs');
  for (const odd of ['con', '???', '星の旅']) { const [slug, file, id] = of(odd); assert.match(slug, /^[a-z0-9]+$/); assert.ok(file && !/^con$/i.test(file), 'Windows keeps the name con for itself'); assert.match(id, /^[a-z][a-z0-9.]+$/); }
});
test('words that Java keeps for itself never end up in an app id', () => {
  for (const name of ['New', 'Switch', 'final', 'Class', 'True', '_']) for (const part of describe(GAME({ name })).id.split('.')) assert.ok(!['new', 'switch', 'final', 'class', 'true', '_'].includes(part), `${name}: ${part}`);
  assert.match(checkProject(GAME({ id: 'com.new.game' })).errors[0].msg, /"new" is a word that Java keeps for itself/); assert.deepEqual(checkProject(GAME({ id: 'com.news.game' })).errors, []);
});
test('a build never lands among the files of the project', async (t) => {
  const dir = path.join(tempDir(t), 'g'); createProject(dir, '2d'); const ws = new Workspace(dir), own = /own folder/;
  for (const out of ['.', 'scripts', 'sprites/new', './sounds', 'Scripts', '.runback']) await assert.rejects(ws.call('export', { as: 'app', out }), own, out);
  await assert.rejects(ws.call('export', { out: 'scenes/index.html' }), own); assert.ok(!fs.existsSync(path.join(dir, 'scripts', 'sw.js')));
  assert.match((await ws.call('export', { out: 'index.html' })).text, /wrote/);
});
test('an unencrypted server is pointed out, because phones and secure pages refuse it', () => {
  const note = (server, as = 'app') => build(GAME({ players: 2, server }), as).note; assert.match(note('ws://play.example.com'), /wss:\/\//); assert.doesNotMatch(note('wss://play.example.com'), /unencrypted/); assert.doesNotMatch(note('ws://localhost:4720', 'page'), /unencrypted/);
});
test('an installable app has everything browsers ask for', () => {
  const b = build(GAME(), 'app'), m = JSON.parse(get(b, 'manifest.webmanifest')), html = get(b, 'index.html');
  assert.deepEqual([m.name, m.start_url, m.display, m.orientation], ['Sky & Sand', '.', 'fullscreen', 'landscape']); assert.equal(JSON.parse(get(build(GAME({ size: [540, 960] }), 'app'), 'manifest.webmanifest')).orientation, 'portrait');
  for (const { src, sizes } of m.icons) { const { w, h } = decodePng(get(b, src)); assert.equal(`${w}x${h}`, sizes); }
  assert.match(html, /manifest-src 'self'; worker-src 'self'/); assert.match(html, /rel="manifest"/); assert.match(html, /register\("sw\.js"\)/);
  assert.doesNotMatch(get(build(GAME(), 'page'), 'index.html'), /serviceWorker|rel="manifest"/);
});
test('an installed app plays without a connection and drops the files of older versions', async () => {
  const stores = new Map([['runback:game.x:old', new Map()], ['runback:game.y:1', new Map()], ['other', new Map()]]), on = {}, waits = [];
  const open = async (k) => { if (!stores.has(k)) stores.set(k, new Map()); const s = stores.get(k); return { addAll: async (all) => { for (const { url, cache } of all) { assert.equal(cache, 'reload', 'never from the memory of the browser'); s.set(new URL(url, 'https://x/g/').href, `saved ${url}`); } }, match: async (r) => s.get(r.url.split('?')[0]) }; };
  vm.runInNewContext(worker({ id: 'game.x', version: 'new' }), { URL, Request: class { constructor(url, o) { Object.assign(this, { url }, o); } }, location: { origin: 'https://x' }, caches: { open, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) }, fetch: async (r) => `net ${r.url}`, self: { addEventListener: (k, f) => { on[k] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } } });
  on.install({ waitUntil: (p) => waits.push(p) }); await waits[0]; on.activate({ waitUntil: (p) => waits.push(p) }); await waits[1];
  assert.deepEqual([...stores.keys()], ['runback:game.y:1', 'other', 'runback:game.x:new']);
  const ask = (url, method = 'GET') => { let got; on.fetch({ request: { url, method }, respondWith: (p) => { got = p; } }); return got; };
  assert.equal(await ask('https://x/g/?from=home'), 'saved ./'); assert.equal(await ask('https://x/g/new.png'), 'net https://x/g/new.png'); assert.equal(ask('https://elsewhere/a'), undefined); assert.equal(ask('https://x/g/', 'POST'), undefined);
});
test('the icon shows the first scene, or the sprite the game names', () => {
  const pic = iconOf(GAME()); assert.deepEqual([pic.w, pic.h], [512, 512]); assert.ok(new Set(pic.data).size > 20, 'something can be seen');
  const own = iconOf(GAME({ icon: 'face' }, { sprites: { face: { palette: { r: '#ff0000' }, rows: ['r.', '.r'] } } })), at = (x, y) => [...own.data.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)];
  assert.deepEqual([at(10, 10), at(255, 255), at(500, 10)[3], at(500, 500)], [[255, 0, 0, 255], [255, 0, 0, 255], 0, [255, 0, 0, 255]]);
});
test('icons for Windows and Mac hold readable pictures', () => {
  const image = { w: 256, h: 256, data: new Uint8Array(256 * 256 * 4).map((_, i) => [10, 20, 30, 255][i % 4]) }, i = ico(image), n = i.readUInt16LE(4), big = 6 + (n - 1) * 16;
  assert.equal(i[big], 0, '256 is written as 0'); assert.deepEqual([...decodePng(i.subarray(i.readUInt32LE(big + 12), i.readUInt32LE(big + 12) + i.readUInt32LE(big + 8))).data.slice(0, 4)], [10, 20, 30, 255]);
  const small = i.readUInt32LE(18); assert.deepEqual([i.readUInt32LE(small), i.readInt32LE(small + 4), i.readInt32LE(small + 8), ...i.subarray(small + 40, small + 44)], [40, 16, 32, 30, 20, 10, 255]);
  const m = icns(image); assert.equal(m.readUInt32BE(4), m.length); assert.equal(decodePng(m.subarray(16)).w, 256);
});
test('packages for Mac and Linux keep their start scripts runnable', () => {
  const mac = untar(get(build(GAME(), 'mac'), '.tar.gz')), linux = untar(get(build(GAME(), 'linux'), '.tar.gz'));
  assert.equal(mac['Sky Sand.app/Contents/MacOS/run'].mode, 0o755); assert.equal(mac['Sky Sand.app/Contents/Resources/index.html'].mode, 0o644); assert.match(String(mac['Sky Sand.app/Contents/Info.plist'].data), /<string>Sky &#38; Sand<\/string>/);
  assert.equal(linux['skysand/skysand'].mode, 0o755); assert.match(String(linux['skysand/index.html'].data), /^<!doctype html>/); assert.throws(() => tarball([{ name: 'x'.repeat(101), data: '' }]), /too long/);
  for (const script of [linuxRun, macRun]) assert.match(script(describe(GAME())), /game\.runback\.skysand/);
});
test('no game name can become code in a program', () => {
  const nasty = '"); System.Exit(1); //\\u0022\n${x}', g = { ...describe(GAME({ name: nasty })), name: nasty };
  assert.doesNotMatch(windows(g), /System\.Exit\(1\); \/\//); assert.match(windows(g), /AssemblyTitle\("\\u0022\\u0029/);
  const strings = android(g)['app/src/main/res/values/strings.xml']; assert.equal((strings.match(/"/g) || []).length, 8); assert.doesNotMatch(strings, /[$\\]x|\)/);
});
test('the Android project is named after the game and asks for the network only when it plays online', () => {
  const file = (config, end) => String(get(build(GAME(config), 'android'), end));
  assert.match(file({ id: 'com.sky.sand' }, 'com/sky/sand/MainActivity.java'), /^package com\.sky\.sand;/); assert.match(file({}, 'app/build.gradle'), /applicationId 'game\.runback\.skysand'/);
  assert.doesNotMatch(file({}, 'AndroidManifest.xml'), /INTERNET/); assert.match(file({ players: 2, server: 'wss://play.example.com' }, 'AndroidManifest.xml'), /INTERNET/);
  assert.match(build(GAME({ players: 2 }), 'android').note, /name your server/); assert.equal(decodePng(get(build(GAME(), 'android'), 'icon.png')).w, 192);
});
/** Read a project file with the rules of Apple's old property lists, not with the code that wrote it. */
function readPbx(text) {
  let at = 0;
  const skip = () => { for (;;) { while (/\s/.test(text[at] ?? '')) at++; if (!text.startsWith('//', at)) return; at = text.indexOf('\n', at); } }, eat = (c) => { skip(); assert.equal(text[at], c, `at ${at}: ${text.slice(at, at + 40)}`); at++; };
  const word = () => { skip(); if (text[at] === '"') { let s = ''; for (at++; text[at] !== '"'; at++) s += text[at] === '\\' ? text[++at] : text[at]; at++; return s; } const [w] = /^[\w.$/]+/.exec(text.slice(at)) ?? []; assert.ok(w, `a word at ${at}: ${text.slice(at, at + 40)}`); at += w.length; return w; };
  const value = () => {
    skip();
    if (text[at] === '{') { const o = {}; for (at++, skip(); text[at] !== '}'; skip()) { const k = word(); eat('='); assert.ok(!(k in o), `${k} twice`); o[k] = value(); eat(';'); } at++; return o; }
    if (text[at] === '(') { const a = []; for (at++, skip(); text[at] !== ')'; skip()) { a.push(value()); eat(','); } at++; return a; }
    return word();
  };
  const all = value(); skip(); assert.equal(at, text.length); return all;
}
test('the Xcode project holds together: every part it names is there, and every file it names is written', () => {
  const b = build(GAME({ id: 'com.sky_team.sand' }), 'ios'), { objects, rootObject } = readPbx(String(get(b, 'project.pbxproj'))), names = b.files.map(([f]) => f), ids = Object.keys(objects), used = new Set([rootObject]);
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') Object.values(x).forEach(walk); else if (/^[0-9A-F]{24}$/.test(x)) { assert.ok(objects[x], `${x} exists`); used.add(x); } };
  walk(objects); assert.deepEqual(ids.filter((i) => !used.has(i)), []); assert.equal(objects[rootObject].isa, 'PBXProject');
  const group = Object.values(objects).find((o) => o.path === 'Game'); for (const { path: p } of group.children.map((i) => objects[i])) assert.ok(names.some((n) => n === `Game/${p}` || n.startsWith(`Game/${p}/`)), p);
  const settings = Object.values(objects).filter((o) => o.isa === 'XCBuildConfiguration').map((o) => o.buildSettings); assert.equal(settings.length, 4);
  assert.deepEqual([...new Set(settings.map((x) => x.PRODUCT_BUNDLE_IDENTIFIER).filter(Boolean))], ['com.sky-team.sand']); assert.ok(names.includes(settings.find((x) => x.INFOPLIST_FILE).INFOPLIST_FILE));
});
test('an iPhone game keeps its name, its direction and an icon the App Store takes', () => {
  const info = (config) => String(get(build(GAME(config), 'ios'), 'Info.plist')), wide = info({}), icon = decodePng(get(build(GAME(), 'ios'), 'icon.png'));
  assert.match(wide, /<key>CFBundleDisplayName<\/key><string>Sky &#38; Sand<|<key>CFBundleDisplayName<\/key><string>Sky &amp; Sand</); assert.match(wide, /LandscapeLeft/); assert.doesNotMatch(wide, /OrientationPortrait/); assert.match(info({ size: [540, 960] }), /OrientationPortrait/);
  assert.deepEqual([icon.w, icon.h, icon.data.some((x, i) => i % 4 === 3 && x !== 255)], [1024, 1024, false]);
  const clear = { config: { icon: 'dot' } }, dot = decodePng(get(build(GAME(clear.config, { sprites: { dot: { rows: ['r.', '.r'], palette: { r: '#ff0000' } } } }), 'ios'), 'icon.png')); assert.deepEqual([...dot.data.subarray(0, 4)], [255, 0, 0, 255]); assert.deepEqual([...dot.data.subarray(1023 * 4, 1024 * 4)], [0, 0, 0, 255]);
  const nasty = xcode({ ...describe(GAME()), name: '</string><true/>$(HOME)$${HOME}"' }); assert.doesNotMatch(nasty['Game/Info.plist'], /<string><\/string><true|\$[({]HOME/); assert.match(nasty['Game/GameApp.swift'], /WKWebView/);
});
test('an animated sprite gives its first picture as the icon', () => {
  const spin = { frames: [['rr', 'rr'], ['bb', 'bb']], palette: { r: '#ff0000', b: '#0000ff' } }, { w, h, data } = iconOf(GAME({ icon: 'spin' }, { sprites: { spin } }));
  for (const [x, y] of [[0, 0], [w - 1, 0], [w >> 1, h - 1]]) assert.deepEqual([...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)], [255, 0, 0, 255]);
});
test('Windows programs are real programs, and other systems say what to do instead', () => {
  if (process.platform !== 'win32') { assert.throws(() => build(GAME(), 'windows'), /only be built on Windows/); return; }
  const { files: [[name, exe]] } = build(GAME(), 'windows'); assert.equal(name, 'Sky Sand.exe'); assert.equal(exe.toString('latin1', 0, 2), 'MZ'); assert.ok(exe.length < 600000);
});
test('the export command writes each kind to its own place', async (t) => {
  const dir = tempDir(t); createProject(path.join(dir, 'g'), '2d'); const ws = new Workspace(path.join(dir, 'g')), has = (f) => fs.existsSync(path.join(dir, 'g', f));
  await ws.call('export', {}); assert.ok(has('dist/index.html')); assert.match((await ws.call('export', { as: 'app' })).text, /5 files[\s\S]*HTTPS/); assert.ok(has('dist/app/sw.js'));
  await ws.call('export', { as: 'linux', out: 'out/penguins' }); assert.equal(fs.readdirSync(path.join(dir, 'g', 'out/penguins')).length, 1); await ws.call('export', { out: 'game.html' }); assert.ok(has('game.html'));
  await assert.rejects(ws.call('export', { as: 'app', out: 'x.html' }), /must be a folder/); await assert.rejects(ws.call('export', { as: 'app', out: '../..' }), /not inside the project/); await assert.rejects(ws.call('export', { as: 'playstation' }), /can't build "playstation"/);
  assert.deepEqual(Object.keys(TARGETS), ['page', 'app', 'windows', 'mac', 'linux', 'android', 'ios']);
});

const SHELLS = ['dash', 'sh'].filter((x) => spawnSync(x, ['-c', 'exit 0']).status === 0);
/** Unpack the Linux build in a folder with an awkward name, and start it where only the given programs exist. */
function startOnLinux(t, shell, programs) {
  const dir = path.join(tempDir(t), 'my games #1 100%'), slash = (p) => p.replaceAll('\\', '/'), bin = path.join(dir, 'bin'), home = path.join(dir, 'home'), windows = process.platform === 'win32';
  fs.mkdirSync(path.join(bin, 'snap/bin'), { recursive: true }); fs.mkdirSync(home);
  // A real browser must not be found, so on Linux and Mac only the tools that the script needs are.
  if (!windows) for (const tool of ['sh', 'sed', 'dirname', 'mkdir', 'readlink', shell]) if (!fs.existsSync(path.join(bin, tool))) fs.symlinkSync(spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim(), path.join(bin, tool));
  for (const [name, file] of Object.entries(untar(get(build(GAME(), 'linux'), '.tar.gz')))) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), file.data, { mode: file.mode }); }
  for (const name of programs) { fs.mkdirSync(path.dirname(path.join(bin, name)), { recursive: true }); fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nfor x in "$@"; do printf \'%s\\n\' "$x"; done\n', { mode: 0o755 }); }
  const start = spawnSync(shell, ['-c', `PATH="$(cd "$1" && pwd)"; PATH="$PATH:$PATH/snap/bin${windows ? ':/usr/bin:/bin' : ''}"; export PATH; exec "$2" "$3" --extra`, 'x', slash(bin), shell, slash(path.join(dir, 'skysand/skysand'))], { encoding: 'utf8', env: { ...process.env, HOME: slash(home), XDG_DATA_HOME: '' } });
  assert.equal(start.stderr, ''); assert.equal(start.status, 0);
  return { args: start.stdout.trim().split('\n'), dir, home, saved: fs.existsSync(path.join(home, '.local/share/runback-games/game.runback.skysand')) };
}
for (const shell of SHELLS) test(`the Linux start script opens the page in its own window (${shell})`, (t) => {
  const { args, saved } = startOnLinux(t, shell, ['chromium', 'xdg-open']), app = args.find((x) => x.startsWith('--app='));
  assert.ok(app.startsWith('--app=file:///')); assert.match(app, /my%20games%20%231%20100%25\/skysand\/index\.html$/);
  assert.ok(args.some((x) => /^--user-data-dir=.*\/home\/\.local\/share\/runback-games\/game\.runback\.skysand\/profile$/.test(x)), args.join('\n'));
  assert.equal(args.at(-1), '--extra'); assert.equal(saved, true);
});
for (const shell of SHELLS) test(`a browser from a snap package keeps its files where it may write (${shell})`, (t) => {
  const { args, home, saved } = startOnLinux(t, shell, ['snap/bin/chromium']);
  assert.ok(args.some((x) => /^--user-data-dir=.*\/home\/snap\/chromium\/common\/runback-games\/game\.runback\.skysand\/profile$/.test(x)), args.join('\n'));
  assert.equal(saved, false); assert.ok(fs.existsSync(path.join(home, 'snap/chromium/common/runback-games/game.runback.skysand')));
});
for (const shell of SHELLS) test(`without such a browser the Linux script opens the page in the default one (${shell})`, (t) => {
  const { args } = startOnLinux(t, shell, ['xdg-open']);
  assert.equal(args.length, 1); assert.match(args[0], /my games #1 100%\/skysand\/index\.html$/);
});
for (const shell of SHELLS) test(`the Mac start script finds a browser in the person's own programs (${shell})`, (t) => {
  const dir = tempDir(t), slash = (p) => p.replaceAll('\\', '/'), own = path.join(dir, 'home/Applications/Brave Browser.app/Contents/MacOS'), run = path.join(dir, 'Sky Sand.app/Contents/MacOS/run');
  for (const [name, file] of Object.entries(untar(get(build(GAME(), 'mac'), '.tar.gz')))) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), file.data, { mode: file.mode }); }
  fs.mkdirSync(own, { recursive: true }); fs.writeFileSync(path.join(own, 'Brave Browser'), '#!/bin/sh\nfor x in "$@"; do printf \'%s\\n\' "$x"; done\n', { mode: 0o755 });
  if (['Google Chrome', 'Microsoft Edge', 'Brave Browser'].some((x) => fs.existsSync(`/Applications/${x}.app`))) return t.skip('a real browser would open');
  const start = spawnSync(shell, [slash(run), '--extra'], { encoding: 'utf8', env: { ...process.env, HOME: slash(path.join(dir, 'home')) } }), args = start.stdout.trim().split('\n');
  assert.equal(start.stderr, ''); assert.match(args[0], /^--app=file:\/\/\/.*Sky%20Sand\.app\/Contents\/Resources\/index\.html$/); assert.equal(args.at(-1), '--extra');
  assert.ok(fs.existsSync(path.join(dir, 'home/Library/Application Support/Runback games/game.runback.skysand')));
});
