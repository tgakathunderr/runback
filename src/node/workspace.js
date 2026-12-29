import fs from 'node:fs';
import path from 'node:path';
import { RunbackError } from '../core/world.js';
import { KINDS } from '../core/project.js';
import { guide } from '../agent/guide.js';
import { Project } from './project.js';
import { Session } from './session.js';
import { createProject } from './create.js';
import { build } from './builds.js';
import { startStudio } from './studio.js';
import { startHost } from './serve.js';
import { importGltf } from './gltf.js';
import { encodePng } from './png.js';
import { within, writeFiles } from './files.js';
import { Library, usage } from './library.js';

/** Folders that hold a project's own files, where a build must not go. */
const OWN = new Set([...Object.values(KINDS).map((k) => k.dir), '.runback']);

/** Every command by name, working on whichever project is open. Shared by the CLI and the MCP server. */
export class Workspace {
  constructor(dir) { this.dir = path.resolve(dir); this.open = null; this.studioServer = null; this.gameServer = null; this.shelves = null; }
  get session() { return (this.open ??= new Session(Project.find(this.dir))); }

  async call(name, args = {}) {
    switch (name) {
      case 'guide': return { text: guide(args.topic || 'start') };
      case 'create': return this.create(args);
      case 'export': return this.export(args);
      case 'import': return this.import(args);
      case 'library': return this.library(args);
      case 'studio': return this.studio(args);
      case 'host': return this.host(args);
      default: return this.session[name](args);
    }
  }
  create({ folder, kind }) {
    const to = path.resolve(this.dir, folder || '.'), rel = path.relative(this.dir, to);
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new RunbackError(`"${folder}" is outside ${this.dir}`);
    const root = createProject(to, kind);
    this.open = new Session(new Project(root)); this.dir = root;
    return { text: `created ${root}\n${this.open.read().text}` };
  }
  export({ as = 'page', out } = {}) {
    const { project, host } = this.session, dir = out?.replace(/[^\\/]*\.html$/, '') || (out ? '.' : as === 'page' ? 'dist' : `dist/${as}`);
    if (out && (as === 'page') !== out.endsWith('.html')) throw new RunbackError(as === 'page' ? 'out must be an .html path inside the project' : 'out must be a folder inside the project');
    within(project.root, out || dir);
    const [top] = path.posix.normalize((out || dir).replaceAll('\\', '/')).split('/');
    if (OWN.has(top.toLowerCase()) || (as !== 'page' && top === '.')) throw new RunbackError(`"${out}" is the project's own folder, and the game's files would mix with it; leave out away for ${as === 'page' ? 'dist/index.html' : `dist/${as}`}`);
    project.refresh();
    const { errors } = project.check(host);
    if (errors.length) throw new RunbackError(`fix these before exporting:\n${errors.map((e) => `${e.path}: ${e.msg}`).join('\n')}`);
    const { files, note } = build(project.ready, as, host), list = files.map(([f, data]) => [as === 'page' && out ? out : path.posix.join(as === 'page' ? dir : out || dir, f), data]);
    writeFiles(project.root, list);
    const size = list.reduce((n, [, data]) => n + Buffer.byteLength(data), 0), main = list.length > 3 ? path.resolve(project.root, out || dir) : path.resolve(project.root, list[0][0]);
    return { text: `wrote ${main}${list.length > 1 ? ` (${list.length} files)` : ''}, ${Math.round(size / 1024)} KB\n${note}` };
  }
  /** Ready-made things: search them, see them, or copy them into the open project. */
  library({ find, look, take, as } = {}) {
    const shelves = (this.shelves ??= new Library());
    if (take?.length) return this.take(shelves, take, as);
    if (as) throw new RunbackError('"as" is the new name of something you take');
    if (!look?.length) return { text: shelves.text(find) };
    const { png, text, left } = shelves.picture(look);
    return { png, text: left > 0 ? `${text}\n${left} more were left out; look at fewer at a time` : text };
  }
  take(shelves, names, as) {
    const { project } = this.session; project.refresh();
    const { items, changes, kept } = shelves.plan(project, names, as);
    if (changes.length) this.session.edit({ changes });
    const lines = [changes.length ? `wrote ${changes.map((c) => c.file).join(', ')}` : 'the project has all of this already', ...items.map((i) => `${i.about}\n  ${usage(i, project.ready)}`)];
    if (kept.length) lines.push(`note: the project has its own ${kept.join(', ')}, which stayed as they are`);
    return { text: lines.join('\n') };
  }
  import({ file, name, textureSize } = {}) {
    if (!file) throw new RunbackError('give the model to import: a .glb or .gltf file');
    const from = path.resolve(this.dir, file);
    if (!fs.existsSync(from)) throw new RunbackError(`no file ${from}`);
    const id = name || path.basename(from).replace(/\.\w+$/, '').replace(/[^\w-]+/g, '_'), r = importGltf(from, { name: id, textureSize }), clips = Object.entries(r.clips), images = r.images.map((i) => [`sprites/${i.name}.png`, encodePng(i)]);
    this.session.project.edit([{ file: `meshes/${id}.json`, json: r.mesh }, ...clips.map(([n, json]) => ({ file: `clips/${n}.json`, json }))], this.session.host, null, images);
    const bones = Object.keys(r.mesh.bones || {}), lines = [`meshes/${id}.json: ${r.vertices} vertices, ${r.triangles} triangles${bones.length ? `, ${bones.length} bones (${bones.slice(0, 12).join(', ')}${bones.length > 12 ? ', ...' : ''})` : ''}`,
      ...images.map(([f], i) => `${f}: ${r.images[i].w}x${r.images[i].h}`), ...clips.map(([n, c]) => `clips/${n}.json: ${c.length} seconds`), `Use it with ${JSON.stringify({ mesh: id, ...(clips.length ? { animator: clips[0][0] } : {}) })}`, ...r.notes.map((x) => `note: ${x}`)];
    return { text: lines.join('\n') };
  }
  /** Let people play, together if the game is for several. Starting it again serves the files as they are now. */
  async host({ port, open } = {}) {
    const { project, host } = this.session;
    project.refresh();
    const { errors } = project.check(host);
    if (errors.length) throw new RunbackError(`fix these before letting people in:\n${errors.map((e) => `${e.path}: ${e.msg}`).join('\n')}`);
    await this.gameServer?.close(); this.gameServer = null;
    const s = this.gameServer = await startHost(project.root, { port, open }), many = s.players > 1;
    const reach = open ? `Others on the same network can use ${s.others.join(' or ') || "this computer's address"}. For the internet, put it behind an HTTPS proxy or tunnel.` : 'Only this computer can reach it. Start it with open to let others on the network in.';
    return { text: `the game is running at ${s.url}\n${many ? `Up to ${s.players} people can play together: one opens a room and sends the others the link. Finished matches come back as branches named match-<room> that you can replay and rewind.` : 'It is for one player; set "players" in runback.json to let people play together.'}\n${reach}` };
  }
  async studio({ port } = {}) {
    this.session.sync(); this.session.save();
    this.studioServer ??= await startStudio(this.session.project.root, { port });
    return { text: `studio is running at ${this.studioServer.url}` };
  }
  async close() { await Promise.all([this.studioServer?.close(), this.gameServer?.close()]); this.studioServer = this.gameServer = null; }
}
