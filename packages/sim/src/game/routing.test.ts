import { expect, test } from "bun:test";
import { CONGESTION_MS_PER_PERMILLE, HOP_LATENCY_MS } from "../balance.ts";
import { computeRoutes } from "../bgp/compute.ts";
import { idiv } from "../fixed.ts";
import { bgpInputFor, forward, traceroute } from "./routing.ts";
import { createGame } from "./state.ts";

const base = createGame("route");
const baseRoutes = computeRoutes(bgpInputFor(base));
const player = base.world.playerAsn;
const others = base.world.ases.filter((a) => a.asn !== player);
const foreign = base.world.prefixes.filter((p) => p.owner !== player);

test("every non-player AS delivers to every non-player prefix", () => {
  for (const a of others) {
    for (const p of foreign) {
      const r = forward(base, baseRoutes, a.asn, p.id);
      expect(r.outcome).toBe("delivered");
      expect(r.asPath[0]).toBe(a.asn);
      expect(r.asPath[r.asPath.length - 1]).toBe(p.owner);
      expect(r.links.length).toBe(r.asPath.length - 1);
      r.links.forEach((id, i) => {
        const l = base.world.links[id];
        const pair = [l?.a, l?.b].sort();
        expect(pair).toEqual([r.asPath[i], r.asPath[i + 1]].sort());
      });
    }
  }
});

test("player without links drops foreign prefixes", () => {
  for (const p of foreign) expect(forward(base, baseRoutes, player, p.id).outcome).toBe("dropped");
});

test("down links are excluded from BGP input", () => {
  const s = structuredClone(base);
  const l = s.links[0];
  if (!l) throw new Error("no links");
  l.status = "down";
  s.routingVersion++;
  const input = bgpInputFor(s);
  expect(input.links.some((x) => x.id === 0)).toBe(false);
  expect(input.links.length).toBe(s.world.links.length - 1);
});

test("hijack origin yields hijacked outcome somewhere", () => {
  const s = structuredClone(base);
  const p = foreign[0];
  const h = others.find((a) => a.kind === "bad") ?? others.find((a) => a.asn !== p?.owner);
  if (!p || !h) throw new Error("setup");
  s.extraOrigins.push({ prefix: p.id, asn: h.asn });
  s.routingVersion++;
  const routes = computeRoutes(bgpInputFor(s));
  const outcomes = others.map((a) => forward(s, routes, a.asn, p.id).outcome);
  expect(outcomes).toContain("hijacked");
});

test("traceroute latency", () => {
  const zero = new Array<number>(base.world.links.length).fill(0);
  const from = others[0];
  const p = foreign.find((x) => x.owner !== from?.asn && forward(base, baseRoutes, from?.asn ?? 0, x.id).links.length >= 2);
  if (!from || !p) throw new Error("setup");
  const t = traceroute(base, baseRoutes, zero, from.asn, p.id);
  expect(t.outcome).toBe("delivered");
  let prev = 0;
  for (const h of t.hops) {
    expect(h.latencyMs - prev).toBe(HOP_LATENCY_MS * 1000);
    expect(h.city).toBe(base.world.links[h.link]?.city ?? -1);
    prev = h.latencyMs;
  }
  const first = t.hops[0];
  if (!first) throw new Error("no hops");
  const loads = [...zero];
  loads[first.link] = idiv((base.world.links[first.link]?.capacityMbps ?? 0) * 9, 10);
  const c = traceroute(base, baseRoutes, loads, from.asn, p.id);
  expect(c.hops[0]?.latencyMs).toBe(HOP_LATENCY_MS * 1000 + 200 * CONGESTION_MS_PER_PERMILLE);
  for (let i = 1; i < c.hops.length; i++) expect((c.hops[i]?.latencyMs ?? 0) > (c.hops[i - 1]?.latencyMs ?? 0)).toBe(true);
});
