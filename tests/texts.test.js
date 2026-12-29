import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { sim, bundle, near } from './helpers.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { cells, wrap, pickLanguage, ADVANCE } from '../src/render/text.js';
import { checkProject } from '../src/core/project.js';
import { checkAll } from '../src/agent/check.js';
import { exportHtml } from '../src/node/bundle.js';
import { Workspace } from '../src/node/workspace.js';
import { tempProject } from './tmp.js';

const TEXTS = {
  en: { start: 'Start', coins: { by: 'coins', one: '{coins} coin', other: '{coins} coins' }, found: 'You found {thing}', sword: 'a sword', press: 'Press {@key}', key: 'Enter' },
  de: { start: 'Los geht’s', coins: { by: 'coins', one: '{coins} Münze', other: '{coins} Münzen' }, found: '{thing} gefunden', sword: 'Schwert', press: '{@key} drücken', key: 'Eingabe' },
  'pt-BR': { start: 'Começar' },
};
const said = (s, opts) => buildFrame(s.world, opts).ui.map((u) => u.text.map((l) => l.s).join('\n')), label = (text, more) => ({ ui: { text, ...more } });
const make = (entities, vars = {}) => sim(entities, { texts: TEXTS, vars });

test('a text that starts with @ comes from the language of whoever is looking', () => {
  const s = make({ a: label('@start') });
  assert.deepEqual(said(s), ['Start']); assert.deepEqual(said(s, { speaks: ['de-AT', 'en'] }), ['Los geht’s']); assert.deepEqual(said(s, { speaks: ['pt'] }), ['Começar']); assert.deepEqual(said(s, { speaks: ['ja', 'de'] }), ['Los geht’s']);
  assert.deepEqual(said(s, { speaks: ['ja'] }), ['Start'], 'the language the game was written in');
});
test('numbers choose between one and many, as each language does', () => {
  const s = make({ a: label('@coins') }, { coins: 1 });
  assert.deepEqual(said(s), ['1 coin']); s.world.vars.coins = 3;
  assert.deepEqual(said(s), ['3 coins']); assert.deepEqual(said(s, { speaks: ['de'] }), ['3 Münzen']);
});
test('texts can be put into texts, also ones that a script chose', () => {
  const s = make({ a: label('@found'), b: label('@press'), c: label('Now: {hint}') }, { thing: '@sword', hint: '@press' });
  assert.deepEqual(said(s), ['You found a sword', 'Press Enter', 'Now: Press Enter']); assert.deepEqual(said(s, { speaks: ['de'] }), ['Schwert gefunden', 'Eingabe drücken', 'Now: Eingabe drücken']);
});
test('what a language lacks is said in the one the game was written in', () => {
  assert.deepEqual(said(make({ a: label('@sword') }), { speaks: ['pt-BR'] }), ['a sword']);
});
test('a game can let the player choose, and that choice wins', () => {
  const s = make({ a: label('@start') });
  s.world.saved.language = 'de';
  assert.deepEqual(said(s, { speaks: ['en'] }), ['Los geht’s']); assert.deepEqual(said(s, { lang: 'en' }), ['Start']);
});
test('texts that go in a circle end, and an @ that means nothing is left alone', () => {
  const s = sim({ a: label('@loop'), b: label('@sam'), c: label('mail me @ home') }, { texts: { en: { loop: 'again {@loop}' } } });
  assert.ok(said(s)[0].length < 200); assert.deepEqual(said(s).slice(1), ['@sam', 'mail me @ home']);
  assert.deepEqual(said(sim({ a: label('@sam') })), ['@sam'], 'also without any languages');
});
test('the language is nothing the game itself can know, so everybody keeps the same world', () => {
  const s = make({ a: label('@start') }), before = s.world.hash();
  buildFrame(s.world, { speaks: ['de'] });
  assert.equal(s.world.hash(), before);
});
test('pickLanguage prefers the exact language, then its relatives', () => {
  const b = { config: { language: 'fr' }, texts: { fr: {}, de: {}, 'zh-TW': {}, zh: {} } };
  assert.equal(pickLanguage(b, ['zh-TW']), 'zh-TW'); assert.equal(pickLanguage(b, ['zh-HK']), 'zh'); assert.equal(pickLanguage(b, ['DE-ch']), 'de'); assert.equal(pickLanguage(b, []), 'fr'); assert.equal(pickLanguage({ config: {} }, ['de']), '');
});
test('wide and combining characters take the room they need', () => {
  assert.equal(cells('Hello'), 5); assert.equal(cells('Münze'), 5); assert.equal(cells('Mu\u0308nze'), 5); assert.equal(cells('開始'), 4); assert.equal(cells('Старт'), 5); assert.equal(cells('🙂'), 2); assert.equal(cells('👨‍👩‍👧'), 2, 'one picture made of three'); assert.equal(cells('👍🏽!'), 3);
});
test('text in an element of a given width goes on in the next line', () => {
  assert.deepEqual(wrap('the quick brown fox', 9), ['the quick', 'brown fox']); assert.deepEqual(wrap('a\n\nb', 9), ['a', '', 'b']); assert.deepEqual(wrap('unbreakable', 4), ['unbreakable']); assert.deepEqual(wrap('開始開始開始', 6), ['開始開', '始開始']); assert.deepEqual(wrap('hi 👨‍👩‍👧 👍🏽👍🏽', 5), ['hi 👨‍👩‍👧', '👍🏽👍🏽']); assert.deepEqual(wrap('ab👨‍👩‍👧', 3), ['ab', '👨‍👩‍👧']);
  const s = sim({ a: label('the quick brown fox', { size: [9.5 * 20 * ADVANCE, 0], font: 20 }) }), [u] = buildFrame(s.world).ui;
  assert.deepEqual(u.text.map((l) => l.s), ['the quick', 'brown fox']); assert.ok(near(u.h, 50));
});
test('the picture an agent sees has letters with accents, and a box for what its font lacks', () => {
  const ink = (text) => { const s = sim({ a: label(text, { font: 36, anchor: 'top-left', offset: [0, 0] }) }, { config: { size: [120, 60] }, settings: { sky: '#000000', mode: '2d' } }), out = renderSoft(s.bundle, buildFrame(s.world, { size: [120, 60] })); let n = 0; for (let i = 0; i < out.data.length; i += 4) if (out.data[i] > 200) n++; return n; };
  assert.ok(ink('é') > ink('e') && ink('Ä') > ink('A') && ink('ç') > ink('c')); assert.ok(ink('ı') < ink('i')); assert.equal(ink('“'), ink('"')); assert.ok(ink('開') > 20 && ink('開') !== ink('?'));
});

const problems = (texts, entities, more = {}) => { const b = bundle(entities, { texts, ...more }), r = checkProject(b); return { errors: r.errors.map((e) => `${e.path}: ${e.msg}`), warnings: r.warnings.map((e) => `${e.path}: ${e.msg}`) }; };
test('check finds texts that do not exist, are not translated or lost a value', () => {
  const { errors } = problems(TEXTS, { a: label('@strat') });
  for (const l of ['en-12', 'english']) assert.match(problems({ [l]: { a: 'A' } }, {}).errors.join(), /after its language/);
  assert.match(errors.join(), /entities\.a\.ui\.text.*"strat".*start/);
  const { warnings } = problems({ en: { a: 'A {x}', b: 'B' }, de: { a: 'A', c: 'C' } }, { a: label('@a') });
  assert.match(warnings.join('\n'), /texts\/de\.json: not translated yet: b/); assert.match(warnings.join('\n'), /texts\/de\.json\.a.*\{x\}/); assert.match(warnings.join('\n'), /"c"/);
  assert.match(problems(TEXTS, {}, { scripts: { s: "export function start(self, w) { w.vars.msg = '@strat'; }" } }).warnings.join(), /scripts\/s\.js.*"strat"/);
  assert.match(problems({ en: { a: 3 } }, {}).errors.join(), /texts\/en\.json\.a/); assert.match(problems({ en: { a: { one: 'x' } } }, {}).errors.join(), /"by"/); assert.match(problems({ English: {} }, {}).errors.join(), /"en"/);
  assert.match(problems({ de: {} }, {}, { config: { language: 'fr' } }).errors.join(), /language/);
});
test('check says when a translation is too long for its place', () => {
  const b = bundle({ cam: { camera: {}, pos: [0, 1, 5] }, box: { mesh: 'box' }, go: { ui: { kind: 'button', text: '@go', size: [90, 30], font: 20, anchor: 'center' } } }, { texts: { en: { go: 'Go' }, de: { go: 'Weitermachen' } } });
  const { warnings } = checkAll(b, { tests: false });
  assert.equal(warnings.length, 1); assert.match(warnings[0].msg, /de.*Weitermachen.*go/);
});
test('agents can look at the game in another language, and exports carry them all', async (t) => {
  const root = tempProject(t), ws = new Workspace(root);
  await ws.call('edit', { changes: [{ file: 'texts/en.json', json: { hello: 'Hello' } }, { file: 'texts/de.json', json: { hello: 'Guten Tag' } }, { file: 'scenes/main.json', set: { 'entities.sign': { ui: { text: '@hello' } } } }] });
  assert.match((await ws.call('look', {})).text, /sign "Hello"/); assert.match((await ws.call('look', { lang: 'de' })).text, /sign "Guten Tag"/);
  await assert.rejects(async () => ws.call('look', { lang: 'xx' }), /texts\/xx\.json|en, de|de, en/);
  assert.match(exportHtml(ws.session.project.ready).html, /^<!doctype html>\n<html lang="en">[^]*Guten Tag/);
  assert.match(exportHtml(bundle({ cam: { camera: {} } }, { texts: { fr: { a: 'Bonjour' } } })).html, /<html lang="fr">/); assert.ok(path.isAbsolute(root));
});
