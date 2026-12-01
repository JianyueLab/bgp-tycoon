import { describe, expect, test } from "bun:test";
import { asIndex, routesOf, type Route, type TraceHop } from "@bgp-tycoon/sim";
import { playedGame, type Played } from "./fixture.ts";
import { prefixOptions, roaState, routeRows, rpkiStatus, tracerouteLines } from "./routes.ts";

function candidates(g: Played, asn: number, prefix: number): Route[] {
  const r = routesOf(g.h.engine!);
  return r.candidates[asIndex(r).get(asn)!]![prefix]!;
}

describe("routeRows", () => {
  test("best first and marked, ranks, next-hop city, names in the path title", () => {
    const g = playedGame();
    const w = g.world;
    const P = w.playerAsn;
    // A prefix the player hears over both transit and peering, so there are several candidates.
    const prefix = w.prefixes.find((p) => p.owner === g.peer)!.id;
    const routes = candidates(g, P, prefix);
    expect(routes.length).toBeGreaterThan(1);

    const rows = routeRows(w, routes.slice().reverse());
    expect(rows.map((r) => r.rank)).toEqual(routes.map((_, i) => i + 1));
    expect(rows.map((r) => r.best)).toEqual(routes.map((_, i) => i === 0));
    expect(rows.map((r) => r.mark)).toEqual(routes.map((_, i) => (i === 0 ? "*" : "")));
    expect(rows[0]!.path).toEqual(routes[0]!.path);
    const top = rows[0]!;
    expect(top.via).toBe(g.peerLink);
    expect(top.nextHopCity).toBe(w.cities[g.city]!.name);
    expect(top.rel).toBe("peer");
    expect(top.localPref).toBe(routes[0]!.localPref);
    expect(top.med).toBe(routes[0]!.med);
    expect(top.pathText).toBe(routes[0]!.path.map((a) => `AS${a}`).join(" "));
    expect(top.pathTitle).toBe(routes[0]!.path.map((a) => `AS${a} ${w.ases.find((x) => x.asn === a)!.name}`).join(" → "));
  });

  test("RPKI status: valid, invalid, not-found; locally originated routes use the local ASN", () => {
    const g = playedGame();
    const w = g.world;
    const roa = w.roas[0]!;
    const unsigned = w.prefixes.find((p) => !w.roas.some((r) => r.prefix === p.id))!;
    const route = (prefix: number, path: number[], from = path[0] ?? roa.asn): Route => ({
      prefix,
      path,
      via: path.length === 0 ? -1 : g.transitLink,
      from,
      rel: path.length === 0 ? "self" : "provider",
      localPref: 50,
      med: 0,
    });
    const bad = w.ases.find((a) => a.kind === "bad")!.asn;
    expect(rpkiStatus(w, roa.prefix, roa.asn)).toBe("valid");
    expect(rpkiStatus(w, roa.prefix, bad)).toBe("invalid");
    expect(rpkiStatus(w, unsigned.id, bad)).toBe("not-found");

    const rows = routeRows(w, [route(roa.prefix, [g.provider, roa.asn]), route(roa.prefix, [g.provider, bad]), route(roa.prefix, [], roa.asn)]);
    expect(rows.map((r) => r.rpki).sort()).toEqual(["invalid", "valid", "valid"]);
    const local = rows.find((r) => r.rel === "self")!;
    expect(local.nextHopCity).toBe("local");
    expect(local.pathText).toBe("(local)");
    expect(routeRows(w, [route(unsigned.id, [g.provider, bad])])[0]!.rpki).toBe("not-found");
  });
});

describe("tracerouteLines", () => {
  test("one line per hop, then the outcome", () => {
    const g = playedGame();
    const w = g.world;
    const peer = w.ases.find((a) => a.asn === g.peer)!;
    const prov = w.ases.find((a) => a.asn === g.provider)!;
    const city = w.cities[g.city]!.name;
    const hops: TraceHop[] = [
      { asn: g.peer, link: g.peerLink, city: g.city, latencyMs: 3000 },
      { asn: g.provider, link: g.transitLink, city: g.city, latencyMs: 6250 },
    ];
    expect(tracerouteLines(w, { outcome: "delivered", hops })).toEqual([
      `1  AS${peer.asn} ${peer.name}  ${city}  3.0 ms`,
      `2  AS${prov.asn} ${prov.name}  ${city}  6.3 ms`,
      "delivered",
    ]);
    expect(tracerouteLines(w, { outcome: "dropped", hops: [] })).toEqual(["dropped"]);
    expect(tracerouteLines(w, { outcome: "hijacked", hops }).at(-1)).toBe(`hijacked by AS${prov.asn} ${prov.name}`);
  });
});

describe("prefixOptions and roaState", () => {
  test("prefix labels carry the owner name", () => {
    const g = playedGame();
    const w = g.world;
    const opts = prefixOptions(w);
    expect(opts.length).toBe(w.prefixes.length);
    const p = w.prefixes[0]!;
    expect(opts[0]).toEqual({ id: p.id, label: `${p.label} (${w.ases.find((a) => a.asn === p.owner)!.name})` });
  });

  test("ROA state follows unlock and the player's ROA", () => {
    const g = playedGame();
    const w = g.world;
    expect(roaState(w, g.view)).toBe("locked");
    const unlocked = { ...g.view, unlocked: { rov: true, roa: true, blackhole: false } };
    expect(roaState(w, unlocked)).toBe("missing");
    const mine = w.prefixes.find((p) => p.owner === w.playerAsn)!.id;
    expect(roaState({ ...w, roas: [...w.roas, { prefix: mine, asn: w.playerAsn }] }, unlocked)).toBe("published");
  });
});
