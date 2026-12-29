import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { McpServer, serveStdio } from '../src/node/mcp.js';
import { Workspace } from '../src/node/workspace.js';
import { RunbackError } from '../src/index.js';
import { tempDir } from './tmp.js';

const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
function server(call = async () => ({ text: 'ok' })) {
  const sent = [], s = new McpServer({ call, version: '1.2.3', send: (x) => sent.push(JSON.parse(x)) });
  return { ask: async (method, params, id = 1) => {
    sent.length = 0;
    await s.line(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    return sent[0];
  }, raw: async (x) => { sent.length = 0; await s.line(x); return sent[0]; }, s };
}
test('the older handshake works: initialize, initialized, list, call, ping', async () => {
  const { ask, raw } = server(), hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
  assert.deepEqual([hello.result.protocolVersion, hello.result.serverInfo.version], ['2025-06-18', '1.2.3']);
  assert.equal(await raw('{"jsonrpc":"2.0","method":"notifications/initialized"}'), undefined);
  const { tools } = (await ask('tools/list', {})).result;
  assert.equal(tools.length, 16); assert.ok(tools.every((t) => t.inputSchema.type === 'object' && t.description.length > 20));
  assert.deepEqual((await ask('tools/call', { name: 'guide', arguments: {} })).result, { content: [{ type: 'text', text: 'ok' }] });
  assert.deepEqual((await ask('ping')).result, {});
  assert.equal((await ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
});
test('the stateless protocol works without a handshake', async () => {
  const { ask } = server(), d = (await ask('server/discover', { _meta: META })).result;
  assert.deepEqual([d.supportedVersions, d.resultType], [['2026-07-28'], 'complete']);
  assert.equal((await ask('tools/list', { _meta: META })).result.cacheScope, 'public');
  assert.equal((await ask('tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2030-01-01' } })).error.code, -32022);
  assert.equal((await ask('server/discover', {})).error.code, -32602);
});
test('malformed messages get the right error, never silence or a crash', async () => {
  const { ask, raw } = server();
  assert.equal((await raw('{oops')).error.code, -32700); assert.equal((await raw('{"id":4}')).error.code, -32600);
  assert.equal((await ask('nope')).error.code, -32601); assert.match((await ask('tools/call', { name: 'lok' })).error.message, /"look"/);
  assert.equal(await raw(''), undefined);
});
test('wrong arguments come back as advice the model can act on', async () => {
  const { ask } = server(), call = async (name, args) => (await ask('tools/call', { name, arguments: args })).result;
  for (const [name, args, why] of [['play', { inputs: 'x' }, /"input"/], ['play', { input: 5 }, /must be a string/], ['create', {}, /needs "folder"/], ['edit', { changes: 'x' }, /a list/]]) {
    const r = await call(name, args);
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, why);
  }
});
test('game mistakes and engine faults are told apart', async (t) => {
  t.mock.method(process.stderr, 'write', () => true);
  const text = async (e) => (await server(async () => { throw e; }).ask('tools/call', { name: 'look', arguments: {} })).result.content[0].text;
  assert.equal(await text(new RunbackError('no camera')), 'no camera'); assert.match(await text(new TypeError('x')), /bug in the engine/);
});
test('a whole session over streams: build, break, fix, look', async (t) => {
  const ws = new Workspace(tempDir(t)), input = new PassThrough(), output = new PassThrough(), replies = [];
  output.on('data', (d) => replies.push(...String(d).trim().split('\n').map((l) => JSON.parse(l))));
  const done = serveStdio({ call: (n, a) => ws.call(n, a), version: '1' }, input, output), calls = [['play', { input: 'right' }], ['create', { folder: 'g' }], ['edit', { changes: [{ file: 'scripts/x.js', text: 'export function update( {' }] }], ['play', { input: 'right:30' }], ['look', { size: [64, 36] }], ['read', {}]];
  const body = calls.map(([name, args], id) => `${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })}\n`).join('');
  input.write(body.slice(0, 50)); input.write(body.slice(50)); // messages may arrive in pieces
  input.write('{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":5}}\n'); input.end();
  await done;
  assert.deepEqual(replies.map((r) => r.id), [0, 1, 2, 3, 4]);
  assert.match(replies[0].result.content[0].text, /create/);
  assert.match(replies[2].result.content[0].text, /scripts\/x\.js/);
  assert.match(replies[3].result.content[0].text, /tick 30/);
  assert.equal(Buffer.from(replies[4].result.content[1].data, 'base64').toString('latin1', 1, 4), 'PNG');
});
