// Tells everybody when the van stands on the deck.
export function onEnter(self, w, other) { if (other.root.is('van')) w.emit('aboard'); }
