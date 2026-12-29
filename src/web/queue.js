/**
 * Changes to files on their way to the server, one after the other, and the
 * moment when the picture may follow. Nothing here touches the page.
 */
export class Queue {
  /** on: {post(path, data), load() gets the files as they are, show() draws them, say(text, options), busy() is true while the picture must stay}. */
  constructor(on) { Object.assign(this, { on, last: Promise.resolve(), waiting: 0, stale: false }); }

  /** make gives the data of a request from the files as the one before it left them, or null for none. Says whether it was done; one that is refused is explained. */
  ask(path, make, done) {
    this.waiting++;
    this.last = this.last.then(() => this.run(path, make, done)).finally(() => { this.waiting--; this.changed(); });
    return this.last;
  }
  async run(path, make, done) {
    try {
      const data = make(); if (!data) return true;
      await this.on.post(path, data); await this.on.load();
      if (done) this.on.say(typeof done === 'string' ? done : done());
      return true;
    } catch (e) { this.on.say(e.message, { bad: true, hold: true }); return false; }
  }
  /** The files may say something else than the picture shows. */
  changed() { this.stale = true; this.settle(); }
  /** Show the files as they are, once nothing is on its way and the picture is free. */
  settle() { if (!this.stale || this.waiting || this.on.busy()) return; this.stale = false; this.on.show(); }
  /** Wait for all that is on its way. */
  async idle() { while (this.waiting) await this.last; }
}
