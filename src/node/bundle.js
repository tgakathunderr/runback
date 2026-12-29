import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { transformModule, SCRIPT_GLOBALS } from '../core/script.js';
import { animatorRules } from '../core/project.js';
import { COMPONENTS } from '../core/components.js';
import { AREA } from '../core/areas.js';
import { MATERIAL } from '../assets/material.js';
import { RULE_PARAMS } from '../systems/systems.js';
import { usedButtons } from '../core/input.js';
import { playersOf } from '../core/players.js';
import { ownLanguage } from '../render/text.js';
import { RunbackError } from '../core/world.js';

export const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Characters that never need a space next to them. */
const TIGHT = /[,;:{}()[\]=?<>&|*%^]/;
/** After these a statement can't end by itself, so the end of the line says nothing. */
const OPEN = /[\n;{,([=?:&|]$/;
/** Remove comments, indentation and needless spaces without touching strings, templates or regular expressions. */
export const strip = (code) => scan(code, 0, false)[0];
/** Copies code from i on: all of it, or up to the brace that closes a ${...}. Returns what is left of it, and where it stopped. */
function scan(code, i, inside) {
  let out = '', last = '', depth = 0;
  const n = code.length, regexAfter = /[=(,:[!&|?{};>+\-*%~^]|^$/;
  while (i < n) {
    const c = code[i], d = code[i + 1];
    if (c === '/' && d === '/') { while (i < n && code[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i = code.indexOf('*/', i + 2) + 2; continue; }
    if (inside && c === '}' && !depth--) return [out.trim(), i];
    if (c === '{') depth++;
    if (c === '"' || c === "'") { const j = endOf(code, i, c); out += code.slice(i, j); i = j; last = c; continue; }
    if (c === '`') { const [text, j] = template(code, i); out += text; i = j; last = c; continue; }
    if (c === '/' && (regexAfter.test(last) || /\b(return|typeof|case)\s*$/.test(out.slice(-12)))) {
      let j = i + 1, set = false;
      for (; code[j] !== '/' || set; j++) {
        if (code[j] === '\\') j++;
        else if (code[j] === '[') set = true;
        else if (code[j] === ']') set = false;
      }
      out += code.slice(i, j + 1);
      i = j + 1;
      last = '/x';
      continue;
    }
    if (c === '\n') {
      out = out.replace(/[ \t]+$/, '');
      if (!OPEN.test(out)) out += '\n';
      i++;
      while (code[i] === ' ' || code[i] === '\t') i++;
      continue;
    }
    if (c === ' ' && (TIGHT.test(d || '') || TIGHT.test(out.at(-1) || ''))) { i++; continue; }
    out += c; if (c !== ' ') last = c;
    i++;
  }
  if (inside) throw new Error(`\${ is never closed in: ${code.slice(-60)}`);
  return [out.trim(), i];
}
const endOf = (s, i, q) => { let j = i + 1; while (s[j] !== q) { if (j >= s.length) throw new Error(`${q} is never closed in: ${s.slice(i, i + 60)}`); j += s[j] === '\\' ? 2 : 1; } return j + 1; };
/** Copy a template literal, stripping only the code inside ${...}. */
function template(s, i) {
  let j = i + 1, out = '`';
  while (s[j] !== '`') {
    if (j >= s.length) throw new Error(`\` is never closed in: ${s.slice(i, i + 60)}`);
    if (s[j] === '\\') { out += s.slice(j, j + 2); j += 2; continue; }
    if (s[j] !== '$' || s[j + 1] !== '{') { out += s[j++]; continue; }
    const [code, end] = scan(s, j + 2, true);
    out += `\${${code}}`; j = end + 1;
  }
  return [`${out}\``, j + 1];
}

/** Help texts are for whoever makes a game. Those who play it don't need to download them. */
const HELP = [AREA, MATERIAL, ...Object.values(COMPONENTS).map((c) => c.fields)].flatMap(Object.values).concat(Object.values(COMPONENTS)).map((x) => x.doc).filter(Boolean).map((t) => `'${t.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`);
const DOCUMENTED = ['core/components.js', 'core/areas.js', 'assets/material.js'];
const withoutHelp = (code) => HELP.reduce((c, t) => c.replaceAll(t, "''"), code);

/** Join engine modules into one script, starting from an entry file. Returns code that defines $import(). */
export function bundleEngine(entry) {
  const mods = new Map(), offered = new Map(), wanted = [];
  const visit = (file, via = []) => {
    if (via.includes(file)) throw new Error(`engine modules import each other in a circle: ${[...via, file].join(' > ')}`);
    if (mods.has(file)) return;
    mods.set(file, null);
    const source = fs.readFileSync(path.join(SRC, file), 'utf8'), { code, imports, names } = transformModule(DOCUMENTED.includes(file) ? withoutHelp(source) : source);
    const at = (p) => path.posix.normalize(path.posix.join(path.posix.dirname(file), p));
    offered.set(file, names);
    for (const [, list, p] of code.matchAll(/const \{ ([^}]*) \} = \$import\("([^"]+)"\)/g)) wanted.push(...list.split(', ').map((x) => [file, at(p), x.split(':')[0]]));
    mods.set(file, strip(code.replace(/\$import\("([^"]+)"\)/g, (_, p) => `$import("${at(p)}")`)));
    for (const p of imports) visit(at(p), [...via, file]);
  };
  visit(entry);
  for (const [file, from, name] of wanted) if (!offered.get(from).includes(name)) throw new Error(`${file} imports ${name}, which ${from} doesn't offer to the bundler; give it an export line of its own`);
  return `const $mods={},$defs={${[...mods].map(([f, c]) => `\n"${f}":($export)=>{${c}\n}`).join(',')}};
const $import=(f)=>{if(!$mods[f]){$mods[f]={};$defs[f]($mods[f]);}return $mods[f];};`;
}
const json = (x) => JSON.stringify(x).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One HTML file holding the engine and the game. Scripts are compiled in, so it needs no eval and makes no requests. */
export function exportHtml(bundle, { version = '', icon, app = false } = {}) {
  const game = { ...bundle, tests: {}, sprites: Object.fromEntries(Object.entries(bundle.sprites).map(([k, { decoded, ...s }]) => [k, s])) };
  const scripts = Object.entries(bundle.scripts).map(([n, src]) => `${JSON.stringify(n)}:function(${SCRIPT_GLOBALS.join(',')},$import,$export){"use strict";${transformModule(src).code}\n}`);
  const rules = animatorRules(bundle).map((r) => `${JSON.stringify(r)}:(${RULE_PARAMS.join(',')})=>(${r})`);
  const together = playersOf(bundle.config) > 1, [start, entry] = together ? ['Meeting', 'web/online.js'] : ['Player', 'web/player.js'], { server } = bundle.config;
  const boot = `const {${start},decodeSprites}=$import("${entry}"),{presetRules}=$import("systems/systems.js"),game=${json({ ...game, scripts: Object.fromEntries(Object.keys(bundle.scripts).map((n) => [n, ''])) })};
presetRules({${rules.join(',')}});
decodeSprites(game).then(()=>new ${start}(document.querySelector("main"),game,{seed:game.config.seed,keep:${json(bundle.config.id || bundle.config.name || 'game')},version:${json(version)},buttons:${json(usedButtons(bundle))},host:{precompiled:{${scripts.join(',\n')}}}})).catch((e)=>{document.querySelector("main").textContent=e.message;});${app ? '\nif(navigator.serviceWorker&&isSecureContext)navigator.serviceWorker.register("sw.js").catch((e)=>console.warn(`playing offline won\'t work: ${e.message}`));' : ''}`;
  // Browsers read \r\n as \n before checking the hash, so it has to be taken of the same text.
  const code = `"use strict";(()=>{${bundleEngine(entry)}\n${boot}})();`.replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '<\\!--')
    .replace(/\r\n?/g, '\n'), hash = createHash('sha256').update(code).digest('base64');
  const html = `<!doctype html>
<html lang="${esc(ownLanguage(bundle) || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:${app ? " 'self'; manifest-src 'self'; worker-src 'self'" : ''}${together ? `; connect-src 'self'${server ? ` ${esc(new URL(server).origin)}` : ''}` : ''}">
<title>${esc(bundle.config.name || 'Game')}</title>${icon ? `\n<link rel="icon" href="data:image/png;base64,${icon.toString('base64')}">` : ''}${app ? '\n<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-192.png"><meta name="theme-color" content="#000000"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : ''}
<style>html,body{height:100%;margin:0;background:#000}main{position:fixed;inset:0;color:#ccc;font:16px system-ui}</style></head>
<body><main aria-label="${esc(bundle.config.name || 'Game')}"></main><script>${code}</script></body></html>
`;
  try { new Function(code); } catch (e) { throw new RunbackError(`the exported code doesn't parse: ${e.message}`); }
  return { html, bytes: Buffer.byteLength(html), gzip: gzipSync(html, { level: 9 }).length };
}
