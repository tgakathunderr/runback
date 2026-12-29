/** Plain shapes that a formula bends need corners in between. With fewer triangles than FEW, each is split until there are ENOUGH. */
const FEW = 80, ENOUGH = 2000;
const PARTS = [['positions', 3], ['normals', 3], ['uvs', 2], ['colors', 3]];
const made = new WeakMap();

/** Splits every triangle into four, times times. Groups stay in their order, so each only grows. */
function split(mesh, times) {
  let tris = mesh.indices.length / 3, now = Object.fromEntries(PARTS.filter(([k]) => mesh[k]).map(([k, n]) => [k, Float32Array.from({ length: tris * 3 * n }, (_, i) => mesh[k][mesh.indices[Math.floor(i / n)] * n + i % n])]));
  for (; times > 0; times--, tris *= 4) {
    now = Object.fromEntries(PARTS.filter(([k]) => now[k]).map(([k, n]) => {
      const from = now[k], to = new Float32Array(from.length * 4), at = (t, c, j) => from[(t * 3 + c) * n + j], mid = (t, a, b, j) => (at(t, a, j) + at(t, b, j)) / 2;
      for (let t = 0, o = 0; t < tris; t++) for (const [p, q] of [[0, 0], [0, 1], [2, 0], [0, 1], [1, 1], [1, 2], [2, 0], [1, 2], [2, 2], [0, 1], [1, 2], [2, 0]]) for (let j = 0; j < n; j++) to[o++] = mid(t, p, q, j);
      return [k, to];
    }));
  }
  const grown = tris / (mesh.indices.length / 3);
  return { ...mesh, ...now, indices: Uint32Array.from({ length: tris * 3 }, (_, i) => i), ...(mesh.groups ? { groups: mesh.groups.map(([at, count, k]) => [at * grown, count * grown, k]) } : {}) };
}
/** The mesh with enough corners to bend. */
export function finer(mesh) {
  const tris = mesh.indices.length / 3;
  if (mesh.joints || tris >= FEW || !tris) return mesh;
  if (!made.has(mesh)) made.set(mesh, split(mesh, Math.ceil(Math.log2(ENOUGH / tris) / 2)));
  return made.get(mesh);
}
