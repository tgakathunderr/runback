/** Width of a letter as a multiple of its height, in both renderers. */
export const ADVANCE = 0.62;
/** Letters as wide as two others: Chinese, Japanese, Korean and pictures. */
const WIDE = '[\\u1100-\\u115f\\u2e80-\\ua4cf\\uac00-\\ud7a3\\uf900-\\ufaff\\ufe30-\\ufe6f\\uff00-\\uff60\\uffe0-\\uffe6\\u{1f300}-\\u{1faff}\\u{20000}-\\u{3fffd}]', PLAIN = /^[ -~]*$/;
/** What makes one picture out of several: a colour of skin, or a joiner and the next picture. */
const JOINED = `[\\ufe0f\\u{1f3fb}-\\u{1f3ff}]|\\u200d(?:${WIDE}|[\\u2600-\\u27bf])`;
const isWide = new RegExp(WIDE, 'u'), isMark = /\p{M}|\ufe0f|\u200d/u, joined = new RegExp(`(${WIDE})(?:${JOINED})+`, 'gu'), words = new RegExp(`(?:${WIDE}(?:${JOINED})*|(?:(?!${WIDE})\\S)+)\\s*`, 'gu');
/** How many letters wide one is. */
export const wideness = (ch) => (isMark.test(ch) ? 0 : isWide.test(ch) ? 2 : 1);
/** The letters of a line. What is joined to one picture is one letter. */
export const lettersOf = (s) => [...s.replace(joined, '$1')];
/** How many letters wide a line is. */
export const cells = (s) => (PLAIN.test(s) ? s.length : lettersOf(s).reduce((n, ch) => n + wideness(ch), 0));

/** Break lines that are wider than room between words, or between letters where a language has no spaces. */
export function wrap(text, room) {
  return text.split('\n').flatMap((line) => {
    if (cells(line) <= room) return [line];
    const out = [];
    let row = '';
    for (const word of line.match(words) || []) {
      if (row && cells(row + word.trimEnd()) > room) { out.push(row.trimEnd()); row = ''; }
      row += word;
    }
    return [...out, row.trimEnd()];
  });
}

/** The language a game was written in, which has every text. */
export const ownLanguage = ({ config, texts = {} }) => (Object.hasOwn(texts, config.language ?? '') ? config.language : Object.hasOwn(texts, 'en') ? 'en' : Object.keys(texts)[0] || '');
/** The first of these languages that a game has, or a close relative of it: "de-AT" is content with "de". Otherwise its own. */
export function pickLanguage(bundle, wishes) {
  const have = Object.keys(bundle.texts || {}), low = have.map((x) => x.toLowerCase()), main = (x) => x.split('-')[0];
  for (const wish of wishes) {
    if (typeof wish !== 'string' || !wish) continue;
    const w = wish.toLowerCase(), i = [(x) => x === w, (x) => x === main(w), (x) => main(x) === main(w)].map((is) => low.findIndex(is)).find((k) => k >= 0);
    if (i !== undefined) return have[i];
  }
  return ownLanguage(bundle);
}

/** A whole text that is only a name, such as "@start", stands for a text of that name. */
export const NAMED = /^@([\w.-]+)$/;
/** {score} puts in a value, {@start} another text. */
export const SLOTS = /\{(@?[\w.-]+)\}/g;
const DEEPEST = 4, plurals = new Map();
/**
 * What an interface text says to somebody. value(path) finds what to put in.
 * Only drawing uses this: the world itself is the same in every language.
 */
export function speak(bundle, lang, text, value, depth = 0) {
  const { texts = {} } = bundle, name = NAMED.exec(text)?.[1], own = ownLanguage(bundle), found = name && [lang, own].find((l) => Object.hasOwn(texts, l) && Object.hasOwn(texts[l], name));
  let say = found ? texts[found][name] : text;
  if (typeof say !== 'string') say = say[form(found, Number(value(say.by)) || 0)] ?? say.other ?? '';
  return say.replace(SLOTS, (_, k) => {
    const x = k[0] === '@' ? k : value(k);
    return depth < DEEPEST && NAMED.test(x) ? speak(bundle, lang, x, value, depth + 1) : x;
  });
}
/** Whether a language says a number with "one", "few", "many" or "other". */
function form(lang, n) {
  if (!plurals.has(lang)) plurals.set(lang, new Intl.PluralRules(lang));
  return plurals.get(lang).select(n);
}
