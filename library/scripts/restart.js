// For other scripts: begins a scene anew with what w.vars held when it began, so that nothing collected since is kept.
export function remember(self, w) { self.state.before = JSON.stringify(w.vars); }
export function restart(self, w) {
  const before = JSON.parse(self.state.before);
  for (const k of Object.keys(w.vars)) if (!(k in before)) delete w.vars[k];
  Object.assign(w.vars, before); w.load(w.scene);
}
