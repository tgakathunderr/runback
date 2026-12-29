/** w.saved between visits, in the browser's own storage. Without a key nothing is kept. */
export class Keep {
  constructor(key) { this.key = key && `runback:${key}`; this.text = '{}'; }
  read() {
    if (!this.key) return {};
    try {
      const x = JSON.parse(this.text = localStorage.getItem(this.key) || '{}');
      return x && typeof x === 'object' && !Array.isArray(x) ? x : {};
    } catch (e) { console.warn(`the saved game can't be read, so this is a new one: ${e.message}`); return {}; }
  }
  write(saved) {
    if (!this.key) return;
    const text = JSON.stringify(saved);
    if (text === this.text) return;
    this.text = text;
    try { localStorage.setItem(this.key, text); } catch (e) { console.warn(`the game can't be saved here: ${e.message}`); }
  }
}
