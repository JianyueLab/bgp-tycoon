import { expect, test } from "bun:test";
import { mst } from "./mst.ts";

test("square corners give 3 edges of total length 3 sides, in ascending order", () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const edges = mst(pts);
  expect(edges.length).toBe(3);
  const len = edges.reduce((s, [a, b]) => s + Math.hypot(pts[a]!.x - pts[b]!.x, pts[a]!.y - pts[b]!.y), 0);
  expect(len).toBe(30);
  for (const [a, b] of edges) expect(a).toBeLessThan(b);
  const sorted = [...edges].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  expect(edges).toEqual(sorted);
  expect(mst(pts)).toEqual(edges);
});

test("one point or none gives no edges", () => {
  expect(mst([{ x: 3, y: 4 }])).toEqual([]);
  expect(mst([])).toEqual([]);
});
