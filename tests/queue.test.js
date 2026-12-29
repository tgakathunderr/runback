import test from 'node:test';
import assert from 'node:assert/strict';
import { Queue } from '../src/web/queue.js';

/** A server that takes its time, and a page that notes what it does. */
function setup(refuse = () => false) {
  const log = [], on = {
    dragging: false, files: 0, seen: 0,
    post: async (path, data) => { await new Promise((r) => setTimeout(r, 2)); if (refuse(data)) throw new Error('no'); on.files = data.to; log.push(`saved ${data.to}`); },
    load: async () => { on.seen = on.files; }, show: () => log.push(`shown ${on.seen}`), say: (text, { bad } = {}) => log.push(bad ? `sorry: ${text}` : text), busy: () => on.dragging,
  };
  return { on, log, queue: new Queue(on) };
}

test('each change is made from what the one before left', async () => {
  const { on, log, queue } = setup(), add = () => ({ to: on.seen + 1 });
  const all = [queue.ask('/', add), queue.ask('/', add, 'done'), queue.ask('/', add, () => `now ${on.seen}`)];
  assert.equal(queue.waiting, 3); assert.deepEqual(await Promise.all(all), [true, true, true]);
  assert.deepEqual(log, ['saved 1', 'saved 2', 'done', 'saved 3', 'now 3', 'shown 3'], 'the picture follows once, at the end');
});
test('a refused change is explained, and the next one still goes out', async () => {
  const { on, log, queue } = setup((d) => d.to === 9), bad = queue.ask('/', () => ({ to: 9 })), good = queue.ask('/', () => ({ to: on.seen + 1 })), broken = queue.ask('/', () => { throw new Error('gone'); });
  assert.deepEqual([await bad, await good, await broken], [false, true, false]); assert.deepEqual(log, ['sorry: no', 'saved 1', 'sorry: gone', 'shown 1']);
});
test('nothing is sent when there is nothing to change', async () => {
  const { log, queue } = setup(); assert.equal(await queue.ask('/', () => null, 'done'), true); assert.deepEqual(log, ['shown 0']);
});
test('the picture waits while something is being dragged', async () => {
  const { on, log, queue } = setup(); on.dragging = true; await queue.ask('/', () => ({ to: 1 })); queue.changed(); assert.deepEqual(log, ['saved 1']);
  on.dragging = false; queue.settle(); queue.settle(); assert.deepEqual(log, ['saved 1', 'shown 1']);
});
test('waiting for all changes includes those made meanwhile', async () => {
  const { on, queue } = setup(); queue.ask('/', () => ({ to: 1 })).then(() => queue.ask('/', () => ({ to: 2 }))); await queue.idle(); assert.equal(queue.waiting, 0); assert.equal(on.files, 2);
});
