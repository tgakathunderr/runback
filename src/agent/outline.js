import { COMPONENT_NAMES, normalizeScripts } from '../core/components.js';
import { HOOKS } from '../core/lint.js';
import { transformModule } from '../core/script.js';
import { vec } from './observe.js';

const parts = (d) => [d.prefab && `prefab ${d.prefab}`, ...COMPONENT_NAMES.filter((c) => d[c] !== undefined).map((c) => {
  const x = d[c], main = typeof x === 'string' ? x : x?.shape || x?.kind || x?.image;
  return main ? `${c}:${main}` : c;
}), d.script !== undefined && `script ${normalizeScripts(d.script).map((s) => s.use).join(',')}`, d.children && `children ${Object.keys(d.children).join(',')}`].filter(Boolean).join(' ');

/** The whole project at a glance: what exists and how it fits together, not the contents. */
export function outline(bundle, { max = 40 } = {}) {
  const c = bundle.config, out = [`${c.name || 'untitled'}  first scene ${c.main || 'main'}  ${(c.size || [960, 540]).join('x')}  ${c.fps || 60} ticks/s`];
  for (const [n, s] of Object.entries(bundle.scenes)) {
    const all = Object.entries(s.entities || {});
    out.push(`scenes/${n}.json  ${s.settings?.mode || '3d'}  ${all.length} entities${Object.keys(s.vars || {}).length ? `  vars ${Object.keys(s.vars).join(', ')}` : ''}`);
    for (const [e, d] of all.slice(0, max)) out.push(`  ${e}${d.pos ? ` ${vec([].concat(d.pos))}` : ''} ${parts(d)}`);
    if (all.length > max) out.push(`  ... ${all.length - max} more`);
    for (const [a, d] of Object.entries(s.areas || {})) out.push(`  area ${a}${d.pos ? ` ${vec(d.pos)}` : ''} ${d.map ? `map ${Math.max(...d.map.map((r) => r.length))}x${d.map.length} of ${Object.values(d.legend || {}).join(', ')}` : `scene ${d.scene}`}`);
  }
  for (const [n, d] of Object.entries(bundle.prefabs)) out.push(`prefabs/${n}.json  ${parts(d)}`);
  for (const [n, src] of Object.entries(bundle.scripts)) {
    const { names } = transformModule(src);
    out.push(`scripts/${n}.js  ${src.split('\n').length} lines  ${names.filter((x) => HOOKS[x]).join(', ') || 'no hooks'}${names.includes('props') ? '  has props' : ''}${names.includes('on') ? '  handles events' : ''}`);
  }
  for (const dir of ['sprites', 'meshes', 'sounds', 'clips', 'texts', 'tests']) if (Object.keys(bundle[dir] || {}).length) out.push(`${dir}/  ${Object.keys(bundle[dir]).join(', ')}`);
  return out.join('\n');
}
