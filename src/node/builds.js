import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { RunbackError, firstScene } from '../core/world.js';
import { hint } from '../core/schema.js';
import { Sim } from '../core/sim.js';
import { getSprite } from '../assets/sprite.js';
import { buildFrame } from '../render/frame.js';
import { renderSoft } from '../render/soft.js';
import { playersOf } from '../core/players.js';
import { JAVA_WORDS } from '../core/project.js';
import { exportHtml } from './bundle.js';
import { encodePng } from './png.js';
import { shrink } from './gltf-look.js';
import { tarball, ico, icns } from './packs.js';
import { worker, manifest, windows, macRun, macInfo, linuxRun, android } from './shells.js';
import { xcode } from './xcode.js';

const ICON = 512, STORE_ICON = 1024, SETTLE = 60, COMPILE_MS = 60000;
/** Everything a build needs to know about a game: names that are safe for files, programs and app stores. */
export function describe(bundle) {
  const { config } = bundle, name = config.name || 'Game', slug = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24) || `game${createHash('sha256').update(name).digest('hex').slice(0, 6)}`;
  const plain = name.replace(/[^\p{L}\p{N} _-]+/gu, '').replace(/\s+/g, ' ').trim(), file = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(plain) ? `${plain} game` : !plain || Buffer.byteLength(plain) > 40 ? slug : plain;
  const [w, h] = config.size || [960, 540], k = Math.max(1, 1280 / Math.max(w, h));
  return { name, slug, file, id: config.id || `game.runback.${/^\d/.test(slug) || JAVA_WORDS.has(slug) ? 'g' : ''}${slug}`, wide: w >= h, size: [Math.round(w * k), Math.round(h * k)], back: '#000000', online: playersOf(config) > 1 && !!config.server };
}
/** The picture for the app icon: the sprite named in runback.json, or the first scene after a second. */
export function iconOf(bundle, host, size = ICON) {
  if (bundle.config.icon) return enlarge(getSprite(bundle, bundle.config.icon), size);
  const sim = new Sim({ bundle, scene: firstScene(bundle), host });
  for (let i = 0; i < SETTLE; i++) sim.step({});
  return renderSoft(bundle, buildFrame(sim.world, { size: [size, size], ui: false }), { width: size, height: size });
}
/** Pixel art stays sharp: each pixel becomes a square, centred on a clear background. Of an animated sprite, it is the first picture. */
function enlarge({ w: strip, h, frames, data }, size) {
  const w = strip / (frames || 1), k = size / Math.max(w, h), out = new Uint8ClampedArray(size * size * 4), left = (size - w * k) / 2, top = (size - h * k) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = Math.floor((x - left) / k), v = Math.floor((y - top) / k);
    if (u >= 0 && v >= 0 && u < w && v < h) out.set(data.subarray((v * strip + u) * 4, (v * strip + u) * 4 + 4), (y * size + x) * 4);
  }
  return { w: size, h: size, data: out };
}
/** The App Store refuses icons with see-through parts, so these lie on black. */
const opaque = ({ w, h, data }) => ({ w, h, data: data.map((x, i) => (i % 4 === 3 ? 255 : Math.round(x * data[i - i % 4 + 3] / 255))) });
const png = (image, n) => encodePng(shrink(image, n));
const page = (bundle, image, app) => exportHtml(bundle, { icon: png(image, 64), app });

/** What can be built, each as {doc, make(bundle, host) -> {files: [[path, data]], note}}. */
export const TARGETS = {
  page: { doc: 'one HTML file that runs anywhere, offline', make: (bundle) => { const { html, gzip } = exportHtml(bundle); return { files: [['index.html', html]], note: `${Math.round(gzip / 1024)} KB gzipped, no other files needed.` }; } },
  app: { doc: 'a web app for phones, tablets and computers that installs from the browser and works offline', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host), { html } = page(bundle, image, true), version = createHash('sha256').update(html).digest('hex').slice(0, 12);
    return { files: [['index.html', html], ['manifest.webmanifest', manifest(g)], ['sw.js', worker({ id: g.id, version })], ['icon-192.png', png(image, 192)], ['icon-512.png', png(image, 512)]], note: 'Put the folder on any web server with HTTPS. Phones then offer to install it ("Add to Home Screen" on iPhone and iPad).' };
  } },
  windows: { doc: 'a Windows program, one .exe', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host);
    return { files: [[`${g.file}.exe`, compile(windows(g), page(bundle, image).html, ico(image))]], note: 'It shows the game in its own window through Microsoft Edge, which is part of Windows. It is not signed, so Windows may warn people who download it.' };
  } },
  mac: { doc: 'a Mac app', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host), at = `${g.file}.app/Contents`;
    return { files: [[`${g.slug}-mac.tar.gz`, tarball([{ name: `${at}/Info.plist`, data: macInfo(g) }, { name: `${at}/MacOS/run`, data: macRun(g), run: true }, { name: `${at}/Resources/index.html`, data: page(bundle, image).html }, { name: `${at}/Resources/icon.icns`, data: icns(image) }])]], note: 'Experimental: nobody has run this on a real Mac yet. It is not signed: the first time, people have to allow it under System Settings, Privacy & Security. It opens in Chrome, Edge or Brave as a window, otherwise as a page in the default browser.' };
  } },
  linux: { doc: 'a Linux package', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host);
    return { files: [[`${g.slug}-linux.tar.gz`, tarball([{ name: `${g.slug}/${g.slug}`, data: linuxRun(g), run: true }, { name: `${g.slug}/index.html`, data: page(bundle, image).html }, { name: `${g.slug}/icon.png`, data: png(image, 256) }])]], note: `Experimental: nobody has run this on a real Linux desktop yet. Unpack it and run ${g.slug}/${g.slug}. It opens in Chrome, Chromium, Edge or Brave as a window, otherwise as a page in the default browser.` };
  } },
  android: { doc: 'an Android Studio project', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host);
    return { files: [...Object.entries(android(g)), ['app/src/main/assets/index.html', page(bundle, image).html], ['app/src/main/res/mipmap-xxxhdpi/icon.png', png(image, 192)]], note: `Experimental: nobody has compiled this yet. Open the folder in Android Studio and press Run. The app is called ${g.id}; set "id" in runback.json before you publish it, because it can't change afterwards.` };
  } },
  ios: { doc: 'an Xcode project for iPhone and iPad', make: (bundle, host) => {
    const g = describe(bundle), image = iconOf(bundle, host, STORE_ICON);
    return { files: [...Object.entries(xcode(g)), ['Game/index.html', page(bundle, image).html], ['Game/Assets.xcassets/AppIcon.appiconset/icon.png', encodePng(opaque(image))]], note: 'Experimental: nobody has compiled this yet. Open Game.xcodeproj in Xcode 15 or newer on a Mac, choose your team under Signing & Capabilities, and press Run. Set "id" in runback.json before you publish it, because it can\'t change afterwards.' };
  } },
};
/** What the maker of a game for several people should know about playing online. */
function online({ server, ...config }) {
  if (playersOf(config) < 2) return [];
  if (!server) return ['People can play together at one device. To play online, name your server in runback.json: {"server": "wss://play.example.com"}.'];
  return /^ws:\/\/(?!localhost|127\.)/.test(server) ? [`The connection to ${server} is unencrypted, which phones and pages with HTTPS refuse. Use a wss:// address before you give the game to people.`] : [];
}
export function build(bundle, as, host) {
  const t = Object.hasOwn(TARGETS, as) && TARGETS[as];
  if (!t) throw new RunbackError(`can't build "${as}": ${hint(as, Object.keys(TARGETS))}`);
  const { files, note } = t.make(bundle, host);
  return { files, note: [note, ...online(bundle.config)].join(' ') };
}
/** Compile the Windows program with the C# compiler that is part of Windows. */
function compile(source, html, icon) {
  const csc = ['Framework64', 'Framework'].map((f) => path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', f, 'v4.0.30319', 'csc.exe')).find((f) => fs.existsSync(f));
  if (process.platform !== 'win32' || !csc) throw new RunbackError('a Windows program can only be built on Windows. Build "app" instead: Windows can install it from the browser');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runback-build-')), at = (f) => path.join(dir, f);
  try {
    fs.writeFileSync(at('game.cs'), source); fs.writeFileSync(at('game.gz'), gzipSync(html, { level: 9 })); fs.writeFileSync(at('game.ico'), icon);
    execFileSync(csc, ['/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/codepage:65001', `/out:${at('game.exe')}`, `/win32icon:${at('game.ico')}`, `/resource:${at('game.gz')},game`, '/reference:System.Windows.Forms.dll', at('game.cs')], { cwd: dir, timeout: COMPILE_MS, windowsHide: true, stdio: 'pipe' });
    return fs.readFileSync(at('game.exe'));
  } catch (e) { throw new RunbackError(`the Windows program could not be compiled: ${(e.stdout?.toString() || e.message).trim()}`); } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}
