import { FONT } from '../render/ui2d.js';

const LOOK = 'position:absolute;box-sizing:border-box;margin:0;padding:0 .3em;border:0;border-radius:4px;outline:2px solid #ffc857;outline-offset:1px;background:#0d0f1a;color:#fff;z-index:2;';

/** A real line of text laid over a field while someone writes in it, so that phones show their keyboard and every script can be typed. */
export class Line {
  /** u is the field as it was laid out, write hears every change. */
  constructor(root, u, write) {
    const el = root.appendChild(document.createElement('input'));
    Object.assign(this, { el, root, name: u.name, open: true });
    Object.assign(el, { type: 'text', value: u.set, maxLength: u.most * 2, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
    el.setAttribute('aria-label', u.label || u.name);
    el.style.cssText = LOOK;
    const cut = () => { const x = [...el.value].slice(0, u.most).join(''); if (x !== el.value) el.value = x; write(x); }; // some letters count twice in a page, but once in the game
    el.addEventListener('input', (e) => { if (!e.isComposing) cut(); });
    el.addEventListener('compositionend', cut);
    el.addEventListener('blur', () => this.close());
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation(); this.close(); // neither presses anything in the game
    });
    el.focus(); el.select();
  }
  /** Keeps it over its field. canvas shows a picture of width W; without the field there is nothing to write in. */
  place(f, canvas, W) {
    const u = f?.ui.find((i) => i.name === this.name && i.grip);
    if (!u) { this.close(); return; }
    const c = canvas.getBoundingClientRect(), r = this.root.getBoundingClientRect(), k = c.width / W, px = (x) => `${x * k}px`;
    Object.assign(this.el.style, { left: `${c.left - r.left + u.grip.x * k}px`, top: `${c.top - r.top + u.grip.y * k}px`, width: px(u.grip.w), height: px(u.grip.h), font: `600 ${px(u.font)} ${FONT}` });
  }
  /** Taking it out of the page makes it lose the focus, which would close it a second time. */
  close() { if (this.open) { this.open = false; this.el.remove(); } }
}
