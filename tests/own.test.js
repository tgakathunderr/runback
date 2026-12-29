import test from 'node:test';
import assert from 'node:assert/strict';
import { sim } from './helpers.js';
import { buildFrame } from '../src/render/frame.js';
import { levels } from '../src/render/ears.js';
import { Own } from '../src/web/own.js';

const MENU = {
  cam: { camera: {} }, volume: { ui: { kind: 'slider', value: 'saved.volume' } }, tongue: { ui: { kind: 'choice', value: 'saved.language', options: ['en', 'de'] } },
  best: { ui: { kind: 'slider', value: 'saved.best' } }, title: { ui: { text: '@hello', anchor: 'top' } }, go: { ui: { kind: 'button', text: 'Go' } }, gone: { ui: { kind: 'slider', value: 'saved.music', visible: false } },
};
/** What a device keeps, as if in a browser. */
const store = (saved = {}) => ({ saved, read() { return structuredClone(this.saved); }, write(x) { this.saved = x; } });
const game = () => sim(MENU, { texts: { en: { hello: 'Hello' }, de: { hello: 'Hallo' } } }).world;

test('volume and language are everybody\'s own in a game for several', () => {
  const w = game(), before = w.hash(), keep = store({ level: 4 }), own = new Own(keep);
  assert.deepEqual(own.take(w, { move: [1, 0], ui: 'volume=0.25' }), { move: [1, 0] }, 'the others never hear of it'); assert.deepEqual(own.take(w, { ui: 'tongue=de' }), {});
  assert.equal(w.hash(), before, 'and the world stays the same for all'); assert.equal(levels(w).all, 1); assert.equal(own.over(w, () => levels(w).all), 0.25);
  const says = () => buildFrame(w).ui.find((u) => u.name === 'title').text[0].s; assert.equal(says(), 'Hello'); assert.equal(own.over(w, says), 'Hallo');
  assert.deepEqual(keep.saved, { level: 4, volume: 0.25, language: 'de' }); assert.equal(new Own(keep).over(w, () => levels(w).all), 0.25, 'kept for the next time');
});
test('everything else is for the whole room', () => {
  const w = game(), own = new Own(store()); for (const ui of ['best=0.5', 'go', 'nothing', 'gone=0.5', 'volume=loud']) assert.deepEqual(own.take(w, { ui }), { ui }); assert.deepEqual(own.take(w, { jump: true }), { jump: true });
});
test('a picture that can\'t be made leaves the world as it was', () => {
  const w = game(), { saved } = w, own = new Own(store({ volume: 0.5 })); assert.throws(() => own.over(w, () => { throw new Error('no'); }), /no/); assert.equal(w.saved, saved);
});
