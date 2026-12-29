import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', TEXT = 1, CLOSE = 8, PING = 9, PONG = 10;
const MAX_MESSAGE = 64 * 1024, MAX_WAITING = 4 * 1024 * 1024, MAX_PIECES = 32, GOODBYE_MS = 1000;
const has = (header, word) => String(header || '').toLowerCase().split(',').some((x) => x.trim() === word);

/** Turn down an upgrade request with an ordinary HTTP answer. */
export function refuse(socket, code, reason) {
  socket.end(`HTTP/1.1 ${code} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
/**
 * The server side of a WebSocket (RFC 6455), text messages only.
 * onFrame hears of every frame, whatever it is. A message whose handling fails
 * ends that connection only. Returns {send, ping, close}, or null when the request was not a proper one.
 */
export function accept(req, socket, head, { onMessage, onClose = () => {}, onFrame = () => {}, onError = () => {}, maxMessage = MAX_MESSAGE }) {
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || !has(req.headers.upgrade, 'websocket') || !has(req.headers.connection, 'upgrade') || req.headers['sec-websocket-version'] !== '13' || !/^[\w+/]{22}==$/.test(key || '')) {
    refuse(socket, 400, 'Bad Request');
    return null;
  }
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
  socket.setNoDelay(true);
  let open = true, buffer = Buffer.alloc(0), parts = [], size = 0, allowance = MAX_WAITING;
  const gone = () => { if (open) { open = false; onClose(); } };
  const write = (op, data) => {
    if (!open || socket.destroyed) return;
    if (socket.writableLength > allowance) { socket.destroy(); return; } // it stopped reading; keeping everything for it would fill the memory
    socket.write(Buffer.concat([header(op, data.length), data]));
  };
  const close = (code = 1000, reason = '') => {
    const data = Buffer.alloc(2 + Buffer.byteLength(reason));
    data.writeUInt16BE(code); data.write(reason, 2);
    write(CLOSE, data); gone(); socket.end();
    setTimeout(() => socket.destroy(), GOODBYE_MS).unref(); // the other side should hang up too, but may not
  };
  const take = (f) => {
    onFrame();
    if (!open) return;
    if (f.op === PING) { write(PONG, f.data); return; }
    if (f.op === PONG) return;
    if (f.op === CLOSE) { close(); return; }
    if (f.op !== TEXT && !(f.op === 0 && parts.length)) { close(1003, 'text only'); return; }
    if (f.op === TEXT && parts.length) { close(1002, 'message inside a message'); return; }
    parts.push(f.data); size += f.data.length;
    if (size > maxMessage || parts.length > MAX_PIECES) { close(1009, 'too long'); return; }
    if (!f.last) return;
    const whole = Buffer.concat(parts); parts = []; size = 0;
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(whole); } catch { close(1007, 'not text'); return; }
    try { onMessage(text); } catch (e) { close(1011, 'that message could not be handled'); onError(e); }
  };
  const feed = (data) => {
    if (!open) return;
    buffer = buffer.length ? Buffer.concat([buffer, data]) : data;
    while (open) {
      const f = parse(buffer, maxMessage);
      if (!f) return;
      if (f.wrong) { close(f.wrong, f.why); return; }
      buffer = buffer.subarray(f.length); take(f);
    }
  };
  socket.on('data', feed); socket.on('error', () => socket.destroy()); socket.on('close', gone); socket.on('end', () => { gone(); socket.end(); });
  if (head?.length) queueMicrotask(() => feed(head)); // the caller needs to have its connection first
  // A long message that was asked for may take a while to get through, so it doesn't count as not reading.
  return { send: (text, { long = false } = {}) => { const data = Buffer.from(text); if (long) allowance += data.length; write(TEXT, data); }, ping: () => write(PING, Buffer.alloc(0)), close };
}
function header(op, n) {
  if (n < 126) return Buffer.from([0x80 | op, n]);
  const b = Buffer.alloc(n < 65536 ? 4 : 10);
  b[0] = 0x80 | op;
  if (n < 65536) { b[1] = 126; b.writeUInt16BE(n, 2); } else { b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); }
  return b;
}
/** The first complete frame in a buffer, null if more has to arrive, or {wrong, why}. */
function parse(b, max) {
  if (b.length < 2) return null;
  const last = !!(b[0] & 0x80), op = b[0] & 15;
  let n = b[1] & 127, at = 2;
  if (b[0] & 0x70) return { wrong: 1002, why: 'unknown extension' };
  if (!(b[1] & 0x80)) return { wrong: 1002, why: 'frames from a client must be masked' };
  if (op >= CLOSE && (n > 125 || !last)) return { wrong: 1002, why: 'bad control frame' };
  if (n === 126) { if (b.length < 4) return null; n = b.readUInt16BE(2); at = 4; } else if (n === 127) { if (b.length < 10) return null; n = Number(b.readBigUInt64BE(2)); at = 10; }
  if (n > max) return { wrong: 1009, why: 'too long' };
  if (b.length < at + 4 + n) return null;
  const mask = b.subarray(at, at + 4), data = Buffer.from(b.subarray(at + 4, at + 4 + n));
  for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
  return { last, op, data, length: at + 4 + n };
}
