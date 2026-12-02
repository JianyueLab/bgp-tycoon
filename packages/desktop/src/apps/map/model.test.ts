import { expect, test } from "bun:test";
import { session, VIEW } from "../../test/map.ts";
import { cityPositions, clampLabelX, dots, edgeGeometry, labelWidth, loadOf, logicalLabels, logicalPositions, logicalText, rate, sessionEdges, siteBox, TILE, unplacedSessions } from "./model.ts";

test("city positions centre a site's devices on its tile, side by side", () => {
  const p = cityPositions(VIEW);
  expect(p.get("upa")).toEqual({ x: 10 * TILE + TILE / 2, y: 4 * TILE + TILE / 2 });
  const r1 = p.get("r1")!;
  const r2 = p.get("r2")!;
  expect(r1.y).toBe(r2.y);
  expect((r1.x + r2.x) / 2).toBe(22 * TILE + TILE / 2);
  expect(r2.x - r1.x).toBeGreaterThan(16);
  const box = siteBox(VIEW, VIEW.sites[0]!);
  expect(box.x).toBeLessThan(r1.x - 8);
  expect(box.x + box.w).toBeGreaterThan(r2.x + 8);
});

test("logical layout: upstreams above, player routers in the middle, customers below, IX to the side", () => {
  const p = logicalPositions(VIEW, 800, 500);
  expect(p.get("upa")!.y).toBeLessThan(p.get("r1")!.y);
  expect(p.get("r1")!.y).toBe(p.get("r2")!.y);
  expect(p.get("cust-c1")!.y).toBeGreaterThan(p.get("r1")!.y);
  expect(p.get("rs1")!.x).toBeGreaterThan(Math.max(p.get("r1")!.x, p.get("r2")!.x, p.get("upa")!.x));
  expect(p.get("r1")!.x).toBeLessThan(p.get("r2")!.x);
});

test("logical labels: centred and kept inside the drawing; a crowded customer row slants and grows the drawing", () => {
  const p = logicalPositions(VIEW, 768, 480);
  const { labels, size } = logicalLabels(VIEW, p, 768, 480);
  expect(size).toEqual({ w: 768, h: 480 });
  expect(labels.get("r1")).toEqual({ x: p.get("r1")!.x, y: p.get("r1")!.y + 18, anchor: "middle", rotate: 0 });
  // The route server sits near the right edge: its label moves left to stay whole.
  const rs = labels.get("rs1")!;
  expect(rs.x + labelWidth(logicalText(VIEW.devices[4]!)) / 2).toBeLessThanOrEqual(768);
  expect(clampLabelX(5, 100, 768)).toBe(52);

  const customers = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, label: `border1.customer-number-${i}`, site: "customer:c1", role: "customer" as const, asn: 65010 + i, model: null }));
  const many = { ...VIEW, devices: [...VIEW.devices, ...customers] };
  const q = logicalPositions(many, 768, 480);
  const crowded = logicalLabels(many, q, 768, 480);
  expect(customers.every((c) => crowded.labels.get(c.id)!.rotate === 35 && crowded.labels.get(c.id)!.anchor === "start")).toBe(true);
  expect(crowded.labels.get("r1")!.rotate).toBe(0);
  expect(crowded.size.h).toBeGreaterThan(480);
  expect(crowded.size.w).toBeGreaterThan(768);
});

test("an edge between routers with another router between them bows upwards", () => {
  const r3 = { id: "r3", label: "r3.city1", site: "city1", role: "player" as const, asn: 64512, model: "vx-edge" };
  const v = { ...VIEW, devices: [...VIEW.devices, r3] };
  const p = logicalPositions(v, 768, 480);
  expect(edgeGeometry(v, p, "r1", "r2").d).toBe(`M${p.get("r1")!.x} ${p.get("r1")!.y}L${p.get("r2")!.x} ${p.get("r2")!.y}`);
  const bowed = edgeGeometry(v, p, "r1", "r3");
  expect(bowed.d).toContain("Q");
  expect(bowed.label.y).toBeLessThan(p.get("r1")!.y);
  expect(bowed.label.x).toBeCloseTo(p.get("r2")!.x);
});

test("session edges group by router pair, colour by state and count prefixes once per iBGP pair", () => {
  const edges = sessionEdges(VIEW);
  expect(edges.map((e) => [e.key, e.state, e.received, e.sent, e.sessions.length])).toEqual([
    ["r1|upa", "partial", 18, 1, 2],
    ["r1|r2", "up", 3, 18, 2],
  ]);
  const down = sessionEdges({ ...VIEW, sessions: [session("r1", "upstream_a", "upa", "Connect")] });
  expect(down[0]!.state).toBe("down");
  expect(unplacedSessions(VIEW).map((s) => s.name)).toEqual(["lost"]);
});

test("load bands follow utilisation; down and idle links are told apart", () => {
  const l = VIEW.links[0]!;
  expect(loadOf(l)).toBe("low");
  expect(loadOf({ ...l, utilisation: 0.5 })).toBe("mid");
  expect(loadOf({ ...l, utilisation: 0.75 })).toBe("high");
  expect(loadOf({ ...l, utilisation: 0.95 })).toBe("full");
  expect(loadOf({ ...l, ab: 0, ba: 0, utilisation: 0 })).toBe("idle");
  expect(loadOf(VIEW.links[1]!)).toBe("down");
});

test("traffic dots: none without traffic, more and faster when busier", () => {
  expect(dots(0, 1000)).toEqual({ n: 0, dur: 0 });
  expect(dots(50, 1000)).toEqual({ n: 1, dur: 4.8 });
  expect(dots(1000, 1000)).toEqual({ n: 3, dur: 1.5 });
  expect(rate(380)).toBe("380 Mbps");
  expect(rate(1250)).toBe("1.3 Gbps");
});
