import { expect, test } from "bun:test";
import { session, VIEW } from "../../test/map.ts";
import { cityPositions, dots, loadOf, logicalPositions, rate, sessionEdges, siteBox, TILE, unplacedSessions } from "./model.ts";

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
