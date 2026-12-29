import { hint } from './schema.js';
import { NAMED, SLOTS, ownLanguage } from '../render/text.js';

const CODE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'], SHOWN = 8;
const forms = (x) => (typeof x === 'string' ? [x] : Object.entries(x).filter(([k]) => k !== 'by').map(([, s]) => s));
/** The names of the texts and of the values that a text puts in. */
const slots = (s) => [...s.matchAll(SLOTS)].map((m) => m[1]);
const named = (s) => [NAMED.exec(s)?.[1], ...slots(s).filter((x) => x[0] === '@').map((x) => x.slice(1))].filter(Boolean);

/** Whether a browser knows what to do with it too: some that look right, such as "en-12", are none. */
const isLanguage = (l) => { try { return CODE.test(l) && Intl.getCanonicalLocales(l).length === 1; } catch { return false; } };

/** Find mistakes in what a game says: texts that don't exist, are missing in a language or lost a value on the way. */
export function checkTexts(bundle, errors, warnings) {
  const { texts = {}, config } = bundle, langs = Object.keys(texts), own = ownLanguage(bundle), all = texts[own] || {};
  if (!langs.length) return;
  if (config.language && !texts[config.language]) errors.push({ path: 'runback.json.language', msg: `there is no texts/${config.language}.json: ${hint(config.language, langs)}` });
  for (const l of langs) {
    if (!isLanguage(l)) errors.push({ path: `texts/${l}.json`, msg: 'name the file after its language, such as "en", "de" or "pt-BR"' });
    for (const [k, x] of Object.entries(texts[l])) checkText(k, x, `texts/${l}.json.${k}`, errors);
  }
  if (errors.some((e) => e.path.startsWith('texts/'))) return;
  const missing = (path, s, list) => { for (const k of named(s)) if (!Object.hasOwn(all, k)) list.push({ path, msg: `texts/${own}.json has no "${k}": ${hint(k, Object.keys(all))}` }); };
  for (const [path, d] of entities(bundle)) if (d.ui) missing(`${path}.ui.text`, String((typeof d.ui === 'string' ? d.ui : d.ui.text) ?? ''), errors);
  for (const [n, src] of Object.entries(bundle.scripts)) for (const [, , s] of src.matchAll(/(['"`])(@[\w.-]+)\1/g)) missing(`scripts/${n}.js`, s, warnings);
  for (const l of langs) {
    for (const [k, x] of Object.entries(texts[l])) for (const s of forms(x)) missing(`texts/${l}.json.${k}`, s, warnings);
    if (l !== own) compare(all, texts[l], `texts/${l}.json`, own, warnings);
  }
}
function checkText(k, x, path, errors) {
  if (!/^[\w.-]+$/.test(k)) errors.push({ path, msg: 'names of texts use letters, digits, dots, - and _' });
  if (typeof x === 'string') return;
  const odd = x && typeof x === 'object' && Object.keys(x).find((f) => f !== 'by' && !FORMS.includes(f));
  if (!x || typeof x !== 'object' || Array.isArray(x) || Object.values(x).some((s) => typeof s !== 'string')) errors.push({ path, msg: 'write a text, or {"by": "coins", "one": "{coins} coin", "other": "{coins} coins"} where a number decides' });
  else if (odd) errors.push({ path, msg: `no form "${odd}": ${hint(odd, FORMS)}` });
  else if (!x.by || !x.other) errors.push({ path, msg: 'needs "by", the name of the number in w.vars that decides, and "other" for all numbers without a form of their own' });
}
/** What a translation lacks or has too much of. */
function compare(all, mine, path, own, warnings) {
  const gone = Object.keys(all).filter((k) => !Object.hasOwn(mine, k));
  if (gone.length) warnings.push({ path, msg: `not translated yet: ${gone.slice(0, SHOWN).join(', ')}${gone.length > SHOWN ? ` and ${gone.length - SHOWN} more` : ''}` });
  for (const [k, x] of Object.entries(mine)) {
    if (!Object.hasOwn(all, k)) { warnings.push({ path, msg: `texts/${own}.json has no "${k}", so nothing uses it: ${hint(k, Object.keys(all))}` }); continue; }
    const want = new Set(forms(all[k]).flatMap(slots)), got = new Set(forms(x).flatMap(slots)), lost = [...want].filter((s) => !got.has(s)), odd = [...got].filter((s) => !want.has(s));
    if (lost.length || odd.length) warnings.push({ path: `${path}.${k}`, msg: [lost.length && `leaves out ${lost.map((s) => `{${s}}`).join(', ')}`, odd.length && `asks for ${odd.map((s) => `{${s}}`).join(', ')}, which the text in "${own}" doesn't`].filter(Boolean).join('; ') });
  }
}
/** Every entity definition in a project with the place where it is written, children included. */
function* entities({ scenes, prefabs }) {
  const walk = function* (path, d) {
    if (!d || typeof d !== 'object') return;
    yield [path, d];
    for (const [n, k] of Object.entries(d.children || {})) yield* walk(`${path}.children.${n}`, k);
  };
  for (const [s, x] of Object.entries(scenes)) for (const [n, d] of Object.entries(x.entities || {})) yield* walk(`scenes/${s}.json.entities.${n}`, d);
  for (const [n, d] of Object.entries(prefabs)) yield* walk(`prefabs/${n}.json`, d);
}
