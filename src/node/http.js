import { RunbackError } from '../core/world.js';

const FIRST_PORT = 4700, TRIES = 20;
/** Listen on the port asked for, or on the first free one. host decides who can reach it: 127.0.0.1 is this computer only. */
export async function listen(server, wanted, host = '127.0.0.1') {
  const attempt = (p) => new Promise((ok, fail) => {
    const no = (e) => { server.off('listening', yes); fail(e); }, yes = () => { server.off('error', no); ok(); };
    server.once('error', no);
    server.once('listening', yes);
    server.listen(p, host);
  });
  if (wanted !== undefined) { try { return await attempt(wanted); } catch (e) {
    throw new RunbackError(`can't use port ${wanted}: ${e.code === 'EADDRINUSE' ? 'something else is using it' : e.message}`);
  } }
  for (let i = 0; i < TRIES; i++) try { return await attempt(FIRST_PORT + i); } catch (e) {
    if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
  }
  return attempt(0);
}
