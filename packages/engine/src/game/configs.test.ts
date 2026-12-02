import { describe, expect, test } from "bun:test";
import { formatPrefix, type World } from "@bgp-tycoon/core";
import { applyAction } from "./actions.ts";
import { CONFIG_HISTORY_CAP, RPKI_UNLOCK_DAY } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import type { ActionError } from "./errors.ts";
import { addOffer, cityOf, connectedRouterIn, downPlayerSessions, expectRejected, home, kindOf, playerRouters, routerIn, valleyFreeViolations } from "./testkit.ts";

const SEED = "configs-0";
const conf = (e: Engine, id: number) => e.state.world.routers[id]!.configs["bird.conf"]!;
/** Removes one leading "# " (or a lone "#") from every line: what the player does to a snippet. */
const uncomment = (text: string) => text.replace(/^# ?/gm, "");
const tier1Near = (w: World, city: number) => w.ases.find((a) => a.kind === "tier1" && w.routers.some((r) => r.asn === a.asn && cityOf(w, r) === city))!.asn;

const ROA_CONFIG = (base: string) => `${base}
roa4 table r4;
filter rov {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}
`;

describe("applyConfig and rollbackConfig", () => {
  test("a syntax error throws with diagnostics and keeps the old config", () => {
    const e = createEngine(SEED, "easy");
    const h = home(e);
    let error: ActionError | null = null;
    expectRejected(e, () => {
      try {
        applyAction(e, { type: "applyConfig", router: h.id, text: "protocol device {\n" });
      } catch (err) {
        error = err as ActionError;
        throw err;
      }
    }, /error/);
    expect(error!.diagnostics.length).toBeGreaterThan(0);
    expect(error!.diagnostics.some((d) => d.kind === "syntax" && d.severity === "error")).toBe(true);
  });

  test("success records history, sets the draft and bumps netVersion; rollback applies an older entry", () => {
    const e = createEngine(SEED, "easy");
    const h = home(e);
    const generated = conf(e, h.id);
    const text = `${generated}\n# my change\n`;
    const v = e.state.netVersion;
    applyAction(e, { type: "applyConfig", router: h.id, text });
    expect(conf(e, h.id)).toBe(text);
    expect(e.state.drafts[h.id]).toBe(text);
    expect(e.state.netVersion).toBe(v + 1);
    expect(e.state.history[h.id]!.map((x) => x.note)).toEqual(["Generated (Easy)", "Applied"]);
    expect(e.state.history[h.id]![1]).toEqual({ day: 0, text, note: "Applied" });
    applyAction(e, { type: "rollbackConfig", router: h.id, index: 0 });
    expect(conf(e, h.id)).toBe(generated);
    expect(e.state.history[h.id]!.at(-1)).toEqual({ day: 0, text: generated, note: "Rollback to day 0" });
    expectRejected(e, () => applyAction(e, { type: "rollbackConfig", router: h.id, index: 99 }), /no config history entry/);
    const ai = e.state.world.routers.find((r) => r.asn !== e.state.world.playerAsn)!;
    expectRejected(e, () => applyAction(e, { type: "applyConfig", router: ai.id, text: "" }), /not one of your routers/);
  });

  test(`history keeps the last ${CONFIG_HISTORY_CAP} entries`, () => {
    const e = createEngine(SEED, "hard");
    const h = home(e);
    for (let k = 0; k < CONFIG_HISTORY_CAP + 5; k++) applyAction(e, { type: "applyConfig", router: h.id, text: `# ${k}\nprotocol device {\n}\n` });
    const hist = e.state.history[h.id]!;
    expect(hist.length).toBe(CONFIG_HISTORY_CAP);
    expect(hist[0]!.text).toStartWith("# 5\n");
  });

  test("roa_check is locked before the unlock and accepted after it", () => {
    const e = createEngine(SEED, "easy");
    const h = home(e);
    const text = ROA_CONFIG(conf(e, h.id));
    let error: ActionError | null = null;
    try {
      applyAction(e, { type: "applyConfig", router: h.id, text });
    } catch (err) {
      error = err as ActionError;
    }
    expect(error!.diagnostics.filter((d) => d.severity === "error").map((d) => d.kind)).toEqual(["locked"]);
    e.state.unlocked.rpki = true;
    applyAction(e, { type: "applyConfig", router: h.id, text });
    expect(conf(e, h.id)).toBe(text);
  });

  test(`RPKI unlocks on day ${RPKI_UNLOCK_DAY}`, () => {
    const e = createEngine(SEED, "hard");
    e.state.day = RPKI_UNLOCK_DAY - 1;
    step(e);
    expect(e.state.unlocked.rpki).toBe(false);
    step(e);
    expect(e.state.unlocked.rpki).toBe(true);
    expect(e.state.log.at(-1)!.text).toContain("RPKI unlocked");
  });
});

describe("difficulty", () => {
  test("Easy regenerates the player's configs after each structural action", () => {
    const e = createEngine(SEED, "easy");
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    expect(conf(e, r.id)).toContain("generated for you");
    expect(e.state.history[r.id]!.map((x) => x.note)).toEqual(["Generated (Easy)"]);
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    for (const id of [h.id, r.id]) {
      expect(conf(e, id)).toContain('interface "eth0" { type ptp; cost 1; };');
      expect(e.state.history[id]!.at(-1)!.note).toBe("Generated (Easy)");
    }
    expect(conf(e, h.id)).toContain(`protocol bgp ibgp_${r.hostname.split(".").slice(0, 2).join("_")}_4`);
    expect(downPlayerSessions(e, netOf(e))).toEqual([]);
  });

  test("Normal appends snippets to drafts only; an uncommented transit snippet compiles and comes up", () => {
    const e = createEngine(SEED, "normal");
    const h = home(e);
    const minimal = e.state.drafts[h.id]!;
    const provider = tier1Near(e.state.world, cityOf(e.state.world, h));
    applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
    expect(conf(e, h.id)).toBe("");
    const draft = e.state.drafts[h.id]!;
    expect(draft.startsWith(minimal)).toBe(true);
    const snippet = draft.slice(minimal.length);
    expect(snippet).toContain(`## ---- Transit from AS${provider} on eth0 (day 0) ----`);
    expect(snippet.split("\n").filter((l) => l !== "" && !l.startsWith("#"))).toEqual([]);
    expect(snippet).toContain(`# protocol bgp up_${provider}_eth0_4 {`);
    applyAction(e, { type: "applyConfig", router: h.id, text: minimal + uncomment(snippet) });
    const net = netOf(e);
    expect(downPlayerSessions(e, net)).toEqual([]);
    expect(net.sessions.filter((x) => x.router === h.id).map((x) => `${x.proto} ${x.state}`)).toEqual([`up_${provider}_eth0_4 Established`, `up_${provider}_eth0_6 Established`]);
    const prov = e.state.world.ases.find((a) => a.asn === provider)!;
    expect(net.routers[h.id]!.fib[4].exact(prov.blocks4[0]!)?.source).toBe("bgp");
    const player = e.state.world.ases.find((a) => a.asn === e.state.world.playerAsn)!;
    const pr = e.state.world.links.at(-1)!.a.router;
    expect(net.routers[pr]!.fib[4].exact(player.blocks4[0]!)?.bgp?.path).toEqual([e.state.world.playerAsn]);
  });

  test("Normal: a new router gets the minimal draft; uncommented backbone snippets bring up OSPF and iBGP", () => {
    const e = createEngine(SEED, "normal");
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    const minimal = { [h.id]: e.state.drafts[h.id]!, [r.id]: e.state.drafts[r.id]! };
    expect(minimal[r.id]).toContain(`# ${r.hostname} (AS${e.state.world.playerAsn} `);
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    for (const id of [h.id, r.id]) {
      expect(conf(e, id)).toBe("");
      const snippet = e.state.drafts[id]!.slice(minimal[id]!.length);
      expect(snippet).toContain('#     interface "eth0" { type ptp; cost 1; };');
      applyAction(e, { type: "applyConfig", router: id, text: minimal[id] + uncomment(snippet) });
    }
    const net = netOf(e);
    const mine = net.sessions.filter((x) => x.ibgp && (x.router === h.id || x.router === r.id));
    const tag = (id: number) => e.state.world.routers[id]!.hostname.split(".").slice(0, 2).join("_");
    const expected = [r.id, h.id].flatMap((id) => [4, 6].map((af) => `ibgp_${tag(id)}_${af} Established`));
    expect(mine.map((x) => `${x.proto} ${x.state}`).sort()).toEqual(expected.sort());
    expect(downPlayerSessions(e, net)).toEqual([]);
  });

  test("Normal: route server and default-route customer snippets compile once uncommented and come up", () => {
    const e = createEngine("configs-ix", "normal");
    const w = e.state.world;
    const ix = w.ixes.find((x) => x.routeServer)!;
    const r = routerIn(e, ix.datacenter);
    const base = e.state.drafts[r.id]!;
    applyAction(e, { type: "joinIx", ix: ix.id, router: r.id, speedMbps: 10_000 });
    const cust = w.routers.find((x) => ["eyeball", "hosting"].includes(kindOf(w, x.asn)) && cityOf(w, x) === ix.city)!;
    const o = addOffer(e, cust.asn, ix.city, 1000, "default");
    applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
    const snippet = e.state.drafts[r.id]!.slice(base.length);
    expect(snippet).toContain(`# protocol bgp rs_64999_`);
    expect(snippet).toContain(`# protocol static default_cust_${cust.asn}_`);
    applyAction(e, { type: "applyConfig", router: r.id, text: base + uncomment(snippet) });
    const net = netOf(e);
    const protos = net.sessions.filter((x) => x.router === r.id && !x.ibgp).map((x) => `${x.proto.replace(/_eth\d+/, "")} ${x.state}`);
    expect(protos).toEqual([`rs_64999_4 Established`, `rs_64999_6 Established`, `cust_${cust.asn}_4 Established`, `cust_${cust.asn}_6 Established`]);
    expect(net.routers[cust.id]!.tables[6].get("::/0")?.[0]?.route.bgp?.path).toEqual([w.playerAsn]);
  });

  test("Hard leaves configs and drafts empty", () => {
    const e = createEngine(SEED, "hard");
    const h = home(e);
    const provider = tier1Near(e.state.world, cityOf(e.state.world, h));
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    applyAction(e, { type: "orderCircuit", a: h.id, b: playerRouters(e.state.world)[1]!.id, mbps: 10_000 });
    applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
    expect(e.state.drafts).toEqual({});
    expect(playerRouters(e.state.world).map((r) => conf(e, r.id))).toEqual(["", ""]);
  });
});

test("player mode: a 3-router network with transit, a peer and a customer has every session Established and no valley-free violations", () => {
  const e = createEngine("configs-net", "easy");
  const w0 = e.state.world;
  const h = home(e);
  applyAction(e, { type: "orderTransit", provider: tier1Near(w0, cityOf(w0, h)), router: h.id, portMbps: 10_000, commitMbps: 3000 });
  const member = w0.ixMembers.find((m) => {
    const as = w0.ases.find((a) => a.asn === w0.routers[m.router]!.asn)!;
    return as.policy === "open" && w0.ixes[m.ix]!.datacenter !== h.datacenter;
  })!;
  const ix = w0.ixes[member.ix]!;
  const r2 = connectedRouterIn(e, ix.datacenter);
  applyAction(e, { type: "joinIx", ix: ix.id, router: r2.id, speedMbps: 10_000 });
  const peer = w0.routers[member.router]!.asn;
  applyAction(e, { type: "requestPeering", asn: peer, via: { ix: ix.id } });
  const custRouter = w0.routers.find((r) => kindOf(w0, r.asn) === "eyeball" && r.datacenter !== h.datacenter && r.datacenter !== ix.datacenter && r.asn !== peer)!;
  const r3 = connectedRouterIn(e, custRouter.datacenter);
  const o = addOffer(e, custRouter.asn, cityOf(w0, custRouter), 1000, "full");
  applyAction(e, { type: "acceptOffer", offer: o.id, router: r3.id });

  const w = e.state.world;
  expect(playerRouters(w).length).toBe(3);
  const net = netOf(e);
  expect(downPlayerSessions(e, net)).toEqual([]);
  expect(valleyFreeViolations(e, net)).toEqual([]);
  expect(net.oscillating).toEqual([]);
  // The customer's block reaches the provider through the player; the peer's block does not.
  const provider = e.state.contracts[0]!.provider;
  const pr = w.links[e.state.contracts[0]!.link]!.a.router;
  const custBlock = formatPrefix(w.ases.find((a) => a.asn === custRouter.asn)!.blocks4[0]!);
  const peerBlock = formatPrefix(w.ases.find((a) => a.asn === peer)!.blocks4[0]!);
  const viaPlayer = (prefix: string) => (net.routers[pr]!.tables[4].get(prefix) ?? []).filter((x) => x.route.bgp?.path[0] === w.playerAsn);
  expect(viaPlayer(custBlock).map((x) => x.route.bgp!.path)).toEqual([[w.playerAsn, custRouter.asn]]);
  expect(viaPlayer(peerBlock)).toEqual([]);
  expect(w.ases.find((a) => a.asn === provider)!.kind).toBe("tier1");
});
