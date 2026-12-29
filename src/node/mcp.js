import { TOOLS } from './tools.js';
import { RunbackError } from '../core/world.js';
import { hint } from '../core/schema.js';

const MODERN = '2026-07-28', LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META = 'io.modelcontextprotocol/', DAY = 86400000, MAX_LINE = 32 * 1024 * 1024;
const INSTRUCTIONS = 'Runback is a game engine you operate through these tools. Call guide first, then read. Build with edit, test with play, look and check, rewind with runback, and prove levels are beatable with explore.';

class RpcError extends Error { constructor(code, message, data) { super(message); this.code = code; this.data = data; } }

/**
 * Model Context Protocol over stdio. Speaks the current stateless revision and
 * the older initialize handshake, choosing per request.
 */
export class McpServer {
  constructor({ call, version, send }) {
    this.call = call;
    this.info = { name: 'runback', title: 'Runback', version };
    this.send = send;
    this.cancelled = new Set();
  }

  /** Handle one line of input; replies go to send(). */
  async line(text) {
    const s = text.replace(/\r$/, '');
    if (!s.trim()) return;
    let msg;
    try { msg = JSON.parse(s); } catch { this.reply(null, null, new RpcError(-32700, 'not valid JSON')); return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
      const answer = kindOf(msg) === 'object' && ('result' in msg || 'error' in msg); // a reply to something we never asked
      if (!answer) this.reply(msg?.id ?? null, null, new RpcError(-32600, 'not a request'));
      return;
    }
    if (msg.id === undefined || msg.id === null) { if (msg.method === 'notifications/cancelled') this.cancelled.add(msg.params?.requestId); return; }
    try { this.reply(msg.id, await this.handle(msg.method, msg.params || {})); } catch (e) {
      this.reply(msg.id, null, e instanceof RpcError ? e : new RpcError(-32603, `internal error: ${e.message}`));
    }
  }
  reply(id, result, error) {
    if (this.cancelled.delete(id)) return;
    this.send(JSON.stringify({ jsonrpc: '2.0', ...(id === null ? { id: null } : { id }), ...(error ? { error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) } } : { result }) }));
  }
  /** True for the stateless protocol; throws when its required fields are missing or unsupported. */
  isModern(method, params) {
    const m = params._meta, version = m?.[`${META}protocolVersion`];
    if (version === undefined) {
      if (method === 'server/discover') throw new RpcError(-32602, `_meta["${META}protocolVersion"] is required`);
      return false;
    }
    if (version !== MODERN) throw new RpcError(-32022, 'Unsupported protocol version', { supported: [MODERN], requested: version });
    if (typeof m[`${META}clientCapabilities`] !== 'object' || m[`${META}clientCapabilities`] === null) throw new RpcError(-32602, `_meta["${META}clientCapabilities"] is required`);
    return true;
  }
  async handle(method, params) {
    const modern = this.isModern(method, params), done = (r) => (modern ? { resultType: 'complete', ...r, _meta: { [`${META}serverInfo`]: this.info } } : r);
    if (modern && method === 'server/discover') return done({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ttlMs: DAY, cacheScope: 'public' });
    if (!modern && method === 'initialize') return { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: this.info, instructions: INSTRUCTIONS };
    if (!modern && method === 'ping') return {};
    if (method === 'tools/list') return done({ tools: TOOLS, ...(modern ? { ttlMs: DAY, cacheScope: 'public' } : {}) });
    if (method === 'tools/call') return done(await this.tool(params));
    throw new RpcError(-32601, `unknown method ${method}`);
  }
  async tool({ name, arguments: args = {} }) {
    const def = TOOLS.find((t) => t.name === name);
    if (!def) throw new RpcError(-32602, `unknown tool "${name}": ${hint(name, TOOLS.map((t) => t.name))}`);
    const problem = checkArgs(def, args);
    if (problem) return { content: [{ type: 'text', text: problem }], isError: true };
    try {
      const r = await this.call(name, args);
      return { content: [{ type: 'text', text: r.text }, ...(r.png ? [{ type: 'image', data: r.png.toString('base64'), mimeType: 'image/png' }] : [])] };
    } catch (e) {
      if (!(e instanceof RunbackError)) process.stderr.write(`${e.stack || e}\n`);
      return { content: [{ type: 'text', text: e instanceof RunbackError ? e.message : `Runback itself failed (${e.message}). This is a bug in the engine, not in your game.` }], isError: true };
    }
  }
}
const kindOf = (x) => (Array.isArray(x) ? 'array' : x === null ? 'null' : typeof x);
/** Argument mistakes as advice. JSON sent as text is accepted by the callers that need it. */
function checkArgs(def, args) {
  const props = def.inputSchema.properties;
  if (kindOf(args) !== 'object') return 'arguments must be an object';
  for (const [k, x] of Object.entries(args)) {
    if (!props[k]) return `${def.name} has no argument "${k}": ${hint(k, Object.keys(props))}`;
    const want = props[k].type;
    if (want && kindOf(x) !== (want === 'integer' ? 'number' : want)) return `${def.name}: "${k}" must be ${want === 'array' ? 'a list' : `a ${want}`}`;
  }
  const missing = def.inputSchema.required.find((k) => args[k] === undefined);
  return missing ? `${def.name} needs "${missing}": ${props[missing].description}` : null;
}

/** Serve over stdin/stdout until the client closes the stream. Requests run one at a time, in order. */
export function serveStdio(opts, input = process.stdin, output = process.stdout) {
  const server = new McpServer({ ...opts, send: (s) => output.write(`${s}\n`) });
  let buf = '', chain = Promise.resolve(), dropping = null;
  const queue = (job) => { chain = chain.then(job).catch((e) => process.stderr.write(`${e.stack || e}\n`)); };
  input.setEncoding('utf8');
  input.on('data', (d) => {
    const lines = (buf + d).split('\n');
    buf = lines.pop();
    for (const l of lines) {
      if (dropping) {
        const { id } = dropping;
        dropping = null;
        queue(() => server.reply(id, null, new RpcError(-32600, `message over ${MAX_LINE / 1048576} MB; it was ignored`)));
        continue;
      }
      peekCancel(server, l); queue(() => server.line(l));
    }
    if (dropping || buf.length > MAX_LINE) { dropping ??= { id: idOf(buf) }; buf = ''; }
  });
  return new Promise((done) => input.on('end', () => chain.then(done)));
}
/** The id of a message too long to parse, if it comes early as it usually does. */
function idOf(text) {
  const m = /"id"\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+)/.exec(text.slice(0, 300));
  return m ? JSON.parse(m[1]) : null;
}
/** Cancellations must overtake the queue they apply to. */
function peekCancel(server, line) { if (line.includes('notifications/cancelled')) try {
  const m = JSON.parse(line);
  if (m.method === 'notifications/cancelled') server.cancelled.add(m.params?.requestId);
} catch { /* reported when the line is handled */ } }
