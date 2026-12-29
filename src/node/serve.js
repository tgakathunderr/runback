import { firstScene } from '../core/world.js';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import { formatPlan } from '../core/input.js';
import { playersOf } from '../core/players.js';
import { Room } from '../net/room.js';
import { Project } from './project.js';
import { exportHtml } from './bundle.js';
import { within, writeFile } from './files.js';
import { listen } from './http.js';
import { accept, refuse } from './websocket.js';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', CODE = /^[A-Z]{6}$/; // no vowels, so codes never spell anything
const MAX_ROOMS = 100, MAX_PEOPLE = 400, MAX_PER_ADDRESS = 32, MAX_MEMORY = 64 * 1024 * 1024, SILENT_MS = 30000, PING_MS = 10000, JOIN_MS = 10000, WRONG_CODE_MS = 1000, MAX_MESSAGE = 4096, BEAT_MS = 1000 / 60, KEEP_MATCHES = 20, WORTH_KEEPING = 5;
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' };

/** A short name for exactly this version of a game. Two different versions can't play together. */
export const versionOf = (bundle) => createHash('sha256').update(JSON.stringify({ ...bundle, tests: {}, sprites: Object.fromEntries(Object.entries(bundle.sprites).map(([k, { decoded, ...s }]) => [k, s])) })).digest('base64url').slice(0, 16);

/** The rooms of one game, apart from any network. A connection is {send(message), close(code, why)}. Wrong codes are answered after `delay` milliseconds, so that trying them all takes too long. */
export class Lobby {
  constructor(bundle, { onMatch = () => {}, delay = 0 } = {}) { Object.assign(this, { delay, bundle, config: bundle.config, version: versionOf(bundle), onMatch, rooms: new Map() }); }
  /** Handle one message. person is this connection's own memory: {conn, room, n}. */
  receive(person, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') { if (!person.asked) { person.asked = true; this.join(person, m); } return; }
    const { room, n } = person;
    if (!room) return;
    if (m.t === 'in') room.input(n, m.n, m.f);
    else if (m.t === 'ping' && Number.isFinite(m.at)) person.conn.send({ t: 'pong', sent: m.at, clock: room.clock });
    else if (m.t === 'hash') { const astray = room.mark(n, m.n, m.h); for (const p of room.members) if (astray.includes(p.n)) p.conn.send({ t: 'split', n: m.n }); }
  }
  /** Characters of match history in all rooms together. */
  get memory() { return [...this.rooms.values()].reduce((n, r) => n + r.chars, 0); }
  join(person, { room: code, game }) {
    const no = (why) => { person.conn.send({ t: 'no', why }); person.conn.close(1000, 'refused'); };
    if (typeof code !== 'string') { no('That is not a room code.'); return; }
    if (game !== this.version) { no('This page has a different version of the game than the server. Reload it.'); return; }
    if (playersOf(this.config) < 2) { no('This game is for one player.'); return; }
    let room = this.rooms.get(code);
    if (code && !room) {
      const why = `There is no room ${CODE.test(code) ? code : 'with that code'}. It may have ended.`;
      if (this.delay) setTimeout(() => no(why), this.delay).unref(); else no(why);
      return;
    }
    if (!code && (this.rooms.size >= MAX_ROOMS || this.memory > MAX_MEMORY)) { no('All rooms are taken. Try again later.'); return; }
    if (room?.closed()) { no(`${room.closed()[0].toUpperCase()}${room.closed().slice(1)}.`); return; }
    room ??= this.open();
    Object.assign(person, { room, n: room.join() });
    room.members.add(person);
    person.conn.send({ t: 'welcome', room: room.code, you: person.n, scene: room.scene, seed: room.seed, at: 0, runs: room.runs, clock: room.clock }, { long: true });
  }
  open() {
    let code;
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room = Object.assign(new Room(this.config, { seed: randomInt(1, 2 ** 31), scene: firstScene(this.bundle) }), { code, members: new Set() });
    this.rooms.set(code, room);
    return room;
  }
  leave(person) {
    const { room } = person;
    if (!room) return;
    person.room = null; room.members.delete(person); room.leave(person.n);
    if (!room.empty) return;
    this.rooms.delete(room.code);
    if (room.time > WORTH_KEEPING) this.onMatch(room.code, room.match());
  }
  /** Let time pass in every room and tell everybody what was agreed. */
  beat(seconds) {
    const crowded = this.memory > MAX_MEMORY;
    for (const room of this.rooms.values()) {
      if (crowded) room.full = true;
      room.update(seconds);
      const news = room.flush(), late = new Map(room.tardy());
      for (const p of room.members) {
        if (news) p.conn.send({ t: 'f', ...news });
        if (late.has(p.n)) p.conn.send({ t: 'late', by: late.get(p.n) });
      }
    }
  }
}

/** Serve a game to other people: the page, and the rooms they meet in. */
export async function startHost(root, { port, open = false } = {}) {
  const project = new Project(root), bundle = project.ready, { config } = bundle, page = exportHtml(bundle, { version: versionOf(bundle) }).html;
  const lobby = new Lobby(bundle, { delay: WRONG_CODE_MS, onMatch: (code, m) => keep(project.root, code, m, config) }), people = new Set();
  // A page elsewhere can point its own name at this computer; unless the network is let in, only this computer's names count.
  const mine = (req) => open || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '') || (!!config.server && new URL(config.server).host === req.headers.host);
  const server = http.createServer((req, res) => {
    const known = req.method === 'GET' && req.url.split('?')[0] === '/' && mine(req);
    res.writeHead(known ? 200 : 404, { ...HEADERS, 'Content-Type': known ? 'text/html; charset=utf-8' : 'text/plain' });
    res.end(known ? page : 'not found');
  });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.url !== '/room') { refuse(socket, 404, 'Not Found'); return; }
    // Pages from elsewhere may only connect if the game names this server as the one its copies use.
    if (!mine(req) || (!config.server && !sameSite(req))) { refuse(socket, 403, 'Forbidden'); return; }
    const from = req.socket.remoteAddress || '', near = /^(::1|(::ffff:)?127\.)/.test(from); // a proxy on this computer speaks for many people
    if (people.size >= MAX_PEOPLE || (!near && [...people].filter((p) => p.from === from).length >= MAX_PER_ADDRESS)) { refuse(socket, 503, 'Service Unavailable'); return; }
    const limit = (config.fps || 60) * 4, person = { from, came: Date.now(), heard: Date.now(), credit: limit * 2 };
    const conn = accept(req, socket, head, {
      maxMessage: MAX_MESSAGE,
      onFrame: () => {
        const now = Date.now();
        person.credit = Math.min(limit * 2, person.credit + (now - person.heard) / 1000 * limit) - 1;
        person.heard = now;
        if (person.credit <= 0) conn.close(1008, 'too many messages');
      },
      onError: (e) => process.stderr.write(`a player's message could not be handled: ${e.stack}\n`),
      onClose: () => { people.delete(person); lobby.leave(person); },
      onMessage: (text) => {
        let m;
        try { m = JSON.parse(text); } catch { conn.close(1007, 'not JSON'); return; }
        lobby.receive(person, m);
      },
    });
    if (!conn) return;
    person.conn = { send: (m, how) => conn.send(JSON.stringify(m), how), ping: conn.ping, close: conn.close }; people.add(person);
  });
  let last = performance.now(), next = 0;
  const timer = setInterval(() => {
    const now = performance.now(), old = Date.now() - SILENT_MS;
    lobby.beat((now - last) / 1000); last = now;
    if (now < next) return;
    next = now + PING_MS; // browsers answer these by themselves, also for a tab in the background
    for (const p of [...people]) if (p.heard < old) p.conn.close(1001, 'no sign of life'); else if (!p.room && p.came < Date.now() - JOIN_MS) p.conn.close(1001, 'nobody joined'); else p.conn.ping();
  }, BEAT_MS);
  await listen(server, port, open ? '0.0.0.0' : '127.0.0.1');
  const at = server.address().port;
  return { url: `http://127.0.0.1:${at}/`, others: open ? addresses().map((a) => `http://${a}:${at}/`) : [], players: playersOf(config), lobby, close: () => new Promise((done) => {
    clearInterval(timer);
    for (const p of [...people]) p.conn.close(1001, 'the server is closing');
    server.close(done); server.closeAllConnections?.();
  }) };
}
/** Browsers always say which page is asking. Programs, such as an agent that plays along, have no page to be misled by. */
function sameSite(req) {
  if (!req.headers.origin) return true;
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
}
const addresses = () => Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
/** Keep a finished match where the agent's session finds it. Only the latest few stay. */
function keep(root, code, { scene, seed, runs }, config) {
  try {
    writeFile(root, path.join('.runback', 'takes', `match-${code}.json`), JSON.stringify({ scene, seed, plan: formatPlan(runs, config) }));
    const dir = within(root, path.join('.runback', 'takes')), age = (f) => fs.statSync(path.join(dir, f)).mtimeMs;
    const old = fs.readdirSync(dir).filter((f) => /^match-[A-Z]{6}\.json$/.test(f)).sort((a, b) => age(b) - age(a)).slice(KEEP_MATCHES);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
  } catch (e) { process.stderr.write(`the match in room ${code} could not be saved: ${e.message}\n`); }
}
