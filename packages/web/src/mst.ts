export interface Point {
  x: number;
  y: number;
}

/**
 * Minimum spanning tree (Kruskal) over points by Euclidean distance.
 * Ties break by (a, b); edges are returned as [a, b] with a < b, ascending by (a, b).
 */
export function mst(points: readonly Point[]): [number, number][] {
  const n = points.length;
  const cand: { a: number; b: number; d: number }[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const p = points[a] as Point;
      const q = points[b] as Point;
      cand.push({ a, b, d: (p.x - q.x) ** 2 + (p.y - q.y) ** 2 });
    }
  }
  cand.sort((u, v) => u.d - v.d || u.a - v.a || u.b - v.b);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      const up = parent[parent[i] as number] as number;
      parent[i] = up;
      i = up;
    }
    return i;
  };
  const out: [number, number][] = [];
  for (const { a, b } of cand) {
    if (out.length === n - 1) break;
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) continue;
    parent[ra] = rb;
    out.push([a, b]);
  }
  return out.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
}
