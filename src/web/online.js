import { Sim } from '../core/sim.js';
import { playersOf } from '../core/players.js';
import { Online } from '../net/online.js';
import { Keep } from './keep.js';
import { Own } from './own.js';
import { Player, decodeSprites } from './player.js';

/** Time for the simulation in one picture while catching up: at least the first, at most the second, otherwise half the time between pictures. How often the room sign is brought up to date. In milliseconds. */
const BUDGET = 12, MOST = 250, SIGN_MS = 300;
/** The still behind the menu is taken after this many ticks, when everybody has appeared and things have settled. */
const STILL_TICKS = 45;

/** A player whose game is kept in step with everybody else's by a room. */
class OnlinePlayer extends Player {
  restart() {
    this.speaker.stop();
    const { bundle, host } = this;
    this.net = new Online({ config: bundle.config, start: (m) => new Sim({ bundle, host, ...m }), send: (m) => this.link.send(m), now: () => performance.now(), onSound: (l) => this.speaker.play(l) });
    this.sim = null; this.own ||= new Own(new Keep(this.device));
  }
  get playing() { return true; }
  /** What this person does. Their volume and language are nobody else's business. */
  hands() { const frame = this.controls.frame(), { sim } = this.net; return sim ? this.own.take(sim.world, frame) : frame; }
  advance(now) {
    const gap = now - this.last || 0, dt = Math.min(0.1, gap / 1000);
    this.net.budget = Math.max(BUDGET, Math.min(MOST, gap / 2));
    this.last = now; this.keepPace(dt); this.controls.pad?.show(!this.controls.inMenu);
    this.net.update(dt, () => this.hands());
    this.sim = this.net.sim;
    if (this.sim) this.own.over(this.sim.world, () => this.speaker.follow(this.sim.world, this.net.you));
    this.draw();
  }
  draw() { if (this.sim) this.own.over(this.sim.world, () => super.draw()); }
  between() { return { prev: this.net.prev, alpha: this.net.alpha, shift: this.net.shift, player: this.net.you }; }
}

const LOOK = `
.rb-door{position:absolute;inset:0;z-index:2;display:grid;align-content:end;justify-items:start;gap:14px;padding:clamp(20px,6vw,72px);color:#fff;font:500 17px/1.4 system-ui,sans-serif;background:linear-gradient(75deg,rgba(8,10,16,.9) 15%,rgba(8,10,16,.35) 70%)}
.rb-door h1{margin:0;max-width:12ch;font-size:clamp(44px,10vw,112px);line-height:.9;font-weight:800;letter-spacing:-.045em}
.rb-door p{margin:0 0 10px;color:#c9cfdd}
.rb-door button,.rb-door input,.rb-sign button{font:inherit;color:inherit;border-radius:3px;border:2px solid transparent}
.rb-door button{padding:13px 22px;font-weight:700;cursor:pointer;background:#fff;color:#0b0e16;transition:transform .15s}
.rb-door button:hover{transform:translateX(4px)}
.rb-door :focus-visible,.rb-sign :focus-visible{outline:3px solid #ffc83d;outline-offset:3px}
.rb-door form{display:flex;flex-wrap:wrap;gap:10px;align-items:end}
.rb-door label{display:grid;gap:4px;font-size:14px;color:#c9cfdd}
.rb-door input{width:9.6ch;padding:9px 12px;border-color:#8d97ad;background:rgba(0,0,0,.45);color:#fff;font:700 22px ui-monospace,Consolas,monospace;letter-spacing:.18em;text-transform:uppercase}
.rb-door .rb-ghost{background:none;color:#fff;border-color:#8d97ad}
.rb-door .rb-quiet{padding:8px 0;background:none;color:#fff;text-decoration:underline;text-underline-offset:4px;font-weight:500}
.rb-door [role=status]{min-height:1.4em;color:#ffc83d}
.rb-sign{position:absolute;z-index:2;top:0;left:50%;transform:translateX(-50%);display:flex;gap:12px;align-items:center;padding:5px 12px;background:rgba(8,10,16,.72);color:#fff;font:600 14px system-ui,sans-serif;border-radius:0 0 6px 6px;white-space:nowrap}
.rb-sign b{font:700 16px ui-monospace,Consolas,monospace;letter-spacing:.12em}
.rb-sign button{padding:3px 8px;background:none;border-color:#8d97ad;cursor:pointer}
@media (prefers-reduced-motion:reduce){.rb-door button{transition:none}}`;
const make = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };

/** Where people choose how to play: together online, or everybody on this device. */
export class Meeting {
  constructor(root, bundle, { version, ...options }) {
    Object.assign(this, { bundle, version, options });
    const style = make('style'), stage = make('div'); style.textContent = LOOK; stage.style.cssText = 'position:absolute;inset:0';
    root.replaceChildren(style, stage);
    Object.assign(this, { root, stage });
    const code = location.hash.slice(1).toUpperCase();
    if (/^[A-Z]{6}$/.test(code) && this.online) this.connect(code); else this.home();
    addEventListener('visibilitychange', () => { if (document.hidden) this.player?.net?.rest(); });
  }
  /** A page opened from a file has no server to talk to, unless the game names one. */
  get online() { return !!this.bundle.config.server || location.protocol.startsWith('http'); }
  get address() {
    const { server } = this.bundle.config;
    return server ? `${server.replace(/\/$/, '')}/room` : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/room`;
  }
  clear() { this.sign?.remove(); this.door?.remove(); clearInterval(this.clock); this.player?.dispose(); this.player = this.sign = this.door = null; }
  home(message = '') {
    this.clear();
    this.player = new Player(this.stage, this.bundle, { ...this.options, keep: '' }); // a still of the game to stand in front of
    for (let i = 0; i < STILL_TICKS; i++) this.player.sim.step({});
    this.player.paused = true; this.player.controls.dispose();
    const most = playersOf(this.bundle.config), input = make('input', { maxLength: 6, required: true, autocomplete: 'off', spellcheck: false, pattern: '[A-Za-z]{6}', title: 'Six letters' });
    const form = make('form', {}, make('label', {}, 'Room code', input), make('button', { className: 'rb-ghost', textContent: 'Join' }));
    form.addEventListener('submit', (e) => { e.preventDefault(); this.connect(input.value.toUpperCase()); });
    const local = make('button', { type: 'button', className: this.online ? 'rb-quiet' : '', textContent: 'Play on this device' }), open = make('button', { type: 'button', textContent: 'Open a room' });
    open.addEventListener('click', () => this.connect('')); local.addEventListener('click', () => this.alone());
    this.door = make('section', { className: 'rb-door' }, make('h1', { textContent: this.bundle.config.name || 'Game' }), make('p', { textContent: `For up to ${most} players` }), ...(this.online ? [open, form] : []), local, make('p', { role: 'status', textContent: message }));
    this.root.append(this.door); (this.online ? open : local).focus();
  }
  alone() { this.clear(); this.player = new Player(this.stage, this.bundle, this.options); this.player.canvas.focus(); }
  connect(code) {
    const say = (text) => { const s = this.door?.querySelector('[role=status]'); if (s) s.textContent = text; };
    say('Connecting');
    const ws = new WebSocket(this.address), link = { send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); } };
    let why = 'The server can’t be reached. Is it running?', inside = false;
    ws.addEventListener('open', () => link.send({ t: 'join', room: code, game: this.version }));
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'no') { why = m.why; return; }
      if (m.t === 'welcome') { inside = true; why = 'The connection was lost.'; this.enter(m, link, ws); }
      this.player.net.receive(m);
    });
    ws.addEventListener('close', () => { if (inside || !this.door) this.home(why); else say(why); });
  }
  enter(m, link, ws) {
    this.clear();
    this.player = new OnlinePlayer(this.stage, this.bundle, { ...this.options, keep: '', device: this.options.keep, link }); // online, what one person saved would make their world differ from everybody else's
    history.replaceState(null, '', `#${m.room}`);
    const text = make('span', { role: 'status' }), copy = make('button', { type: 'button', textContent: 'Copy link' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.href); copy.textContent = 'Copied'; } catch { copy.textContent = 'Copy it from the address bar'; } copy.blur(); setTimeout(() => { copy.textContent = 'Copy link'; }, 2000); });
    this.sign = make('div', { className: 'rb-sign' }, make('b', { textContent: m.room }), text, copy); this.root.append(this.sign);
    this.clock = setInterval(() => {
      const { net } = this.player, here = net.sim?.world.players.length || 0, now = net.busy ? 'Catching up' : net.waiting ? 'Waiting for the connection' : `${here} of ${playersOf(this.bundle.config)} here`;
      if (text.textContent !== now) text.textContent = now;
      if (net.error) { const { error } = net; ws.close(); this.home(`${error[0].toUpperCase()}${error.slice(1)}.`); }
    }, SIGN_MS);
  }
}
export { decodeSprites };
