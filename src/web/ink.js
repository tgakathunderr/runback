/**
 * Text the way an editor reads it: which words get which colour, and where in
 * a JSON file something stands. Nothing here touches the page.
 */
const WORDS = new Set('as break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch throw true try typeof undefined var while'.split(' '));
const OWN = new Set(['self', 'w', 'dt', 'v']);
const JS = /(\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\[^]|[^`\\])*`?)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)|[^\w$"'`/]+|[^]/g;
const JSON_TEXT = /("(?:\\.|[^"\\\n])*"?)(?=(\s*:)?)|(-?\d[\w.+-]*)|([a-z]+)|[^\w"-]+|[^]/gi;

const jsClass = ([all, note, text, number, word], after) => (note ? 'note' : text ? 'text' : number ? 'number' : !word ? '' : WORDS.has(word) ? 'word' : OWN.has(word) ? 'own' : /^\s*\(/.test(after) ? 'call' : all && '');
const jsonClass = ([, text, colon, number, word]) => (text ? (colon ? 'own' : 'text') : number ? 'number' : word ? 'word' : '');

/** The lines of a text, each as a list of [class, words]. kind is "js" or "json"; anything else has no colours. */
export function colour(text, kind) {
  if (kind !== 'js' && kind !== 'json') return text.split('\n').map((l) => [['', l]]);
  const lines = [[]];
  for (const m of text.matchAll(kind === 'js' ? JS : JSON_TEXT)) {
    const name = kind === 'js' ? jsClass(m, m[4] ? text.slice(m.index + m[0].length, m.index + m[0].length + 8) : '') : jsonClass(m);
    m[0].split('\n').forEach((part, i) => { if (i) lines.push([]); if (part) lines.at(-1).push([name, part]); });
  }
  return lines;
}

const DEEPEST = 200;
/** Reads JSON only to know where things stand: {root, wrong}. A node is {at, kids}, by key; wrong is where it stops making sense, or null. */
export function readPlaces(text) {
  let i = 0; const STOP = {}, space = () => { while (/\s/.test(text[i] || '')) i++; }, need = (c) => { space(); if (text[i] !== c) throw STOP; i++; };
  const string = () => {
    const from = i; need('"');
    while (text[i] !== '"') { if (i >= text.length || text[i] === '\n') { i = from; throw STOP; } i += text[i] === '\\' ? 2 : 1; }
    i++;
    try { return JSON.parse(text.slice(from, i)); } catch { i = from; throw STOP; }
  };
  const value = (depth) => {
    space(); const at = i, c = text[i], kids = new Map();
    if (depth > DEEPEST) throw STOP;
    if (c === '"') string();
    else if (c === '{' || c === '[') {
      const end = c === '{' ? '}' : ']'; i++; space();
      for (let n = 0; text[i] !== end; n++) {
        if (n) { need(','); space(); }
        const start = i, key = c === '{' ? string() : String(n); if (c === '{') need(':');
        kids.set(key, { ...value(depth + 1), at: start }); space();
        if (text[i] !== end && text[i] !== ',') throw STOP;
      }
      i++;
    } else { const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(text.slice(i, i + 40)); if (!m) throw STOP; i += m[0].length; }
    return { at, kids };
  };
  try { const root = value(0); space(); return { root, wrong: i < text.length ? i : null }; } catch (e) { if (e !== STOP) throw e; return { root: null, wrong: Math.min(i, text.length) }; }
}
/** Keys of a path such as "parts[0].size" or "entities.hero.mesh". */
export const keysOf = (path) => [...String(path).matchAll(/\["([^"]+)"\]|\[(\d+)\]|([^.[\]]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
/** Offset of what a path leads to, or of the last part of it that is there. */
export function placeOf(root, path) {
  let node = root;
  for (const k of keysOf(path)) { const next = node?.kids.get(k); if (!next) break; node = next; }
  return node?.at ?? 0;
}
export const lineAt = (text, at) => text.slice(0, at).split('\n').length;
/** Problems, {path, msg, level}, of one file with the line each belongs to. Those of other files keep their place in words. */
export function onLines(file, text, problems) {
  const map = file.endsWith('.json') ? readPlaces(text) : null;
  return problems.map((p) => {
    const rest = p.path === file ? '' : p.path.startsWith(file) ? p.path.slice(file.length) : null, line = /^:(\d+)/.exec(rest || '')?.[1];
    if (rest === null) return { ...p, line: null };
    if (line || !map) return { ...p, line: Number(line) || 1 };
    return { ...p, line: lineAt(text, map.wrong ?? placeOf(map.root, rest)) };
  });
}

const TAB = '  ', CLOSES = { '{': '}', '[': ']', '(': ')' };
const lineStart = (text, at) => text.lastIndexOf('\n', at - 1) + 1;
/** Move the lines of a selection in or out by one step: {text, from, to}. Without a selection, going in writes spaces. */
export function shifted({ text, from, to }, out) {
  if (from === to && !out) return { text: text.slice(0, from) + TAB + text.slice(to), from: from + TAB.length, to: from + TAB.length };
  const start = lineStart(text, from), end = Math.max(start, to > from && text[to - 1] === '\n' ? to - 1 : to), lines = text.slice(start, end).split('\n');
  const next = lines.map((l) => (out ? l.replace(/^ {1,2}|^\t/, '') : l && TAB + l)), first = next[0].length - lines[0].length, all = next.join('\n').length - (end - start);
  return { text: text.slice(0, start) + next.join('\n') + text.slice(end), from: Math.max(start, from + first), to: Math.max(start, to + all) };
}
/** Turn the lines of a selection of a script into remarks, or back. */
export function remarked({ text, from, to }) {
  const start = lineStart(text, from), stop = text.indexOf('\n', to), end = stop < 0 ? text.length : stop, lines = text.slice(start, end).split('\n'), off = lines.every((l) => !l.trim() || /^\s*\/\//.test(l));
  const next = lines.map((l) => (off ? l.replace(/^(\s*)\/\/ ?/, '$1') : l.trim() ? l.replace(/^(\s*)/, '$1// ') : l)), first = next[0].length - lines[0].length, all = next.join('\n').length - (end - start);
  return { text: text.slice(0, start) + next.join('\n') + text.slice(end), from: Math.max(start, from + first), to: Math.max(start, to + all) };
}
/** Begin a new line as deep as this one, and deeper after an open bracket. */
export function broken({ text, from, to }) {
  const deep = /^[ \t]*/.exec(text.slice(lineStart(text, from), from))[0], before = text.slice(0, from).trimEnd().at(-1), opens = CLOSES[before] && !/\n[ \t]*$/.test(text.slice(0, from));
  const head = `\n${deep}${opens ? TAB : ''}`, tail = opens && text[to] === CLOSES[before] ? `\n${deep}` : '';
  return { text: text.slice(0, from) + head + tail + text.slice(to), from: from + head.length, to: from + head.length };
}
