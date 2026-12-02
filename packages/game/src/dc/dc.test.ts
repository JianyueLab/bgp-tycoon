import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { rng } from "../world.ts";
import { actionSite, applyAction, type DcAction } from "./actions.ts";
import { LOS_DBM, OPTICS, PDU_MAX_W } from "./catalogue.ts";
import { linkKey, linkStates, portLinkState, resolvePath, rxDbm } from "./links.ts";
import { feedKey, resetFeed, settlePower } from "./power.ts";
import { completeTickets, mistakeFor, openTicket } from "./remote-hands.ts";
import type { DcState, End } from "./types.ts";

const pdus = () => ({ A: { maxW: PDU_MAX_W, tripped: false }, B: { maxW: PDU_MAX_W, tripped: false } });
const ports = (n: number, optic: "SFP+-10G-LR" | null = "SFP+-10G-LR") => Array.from({ length: n }, (_, i) => ({ name: `eth${i + 1}`, optic }));

/** r1 in rack1, r2 in rack2, a panel in each, upstream A delivered on panel p1 port 1. */
function world(): DcState {
  return {
    datacenters: [{ id: "city1", name: "City 1", remote: false }],
    racks: [
      { id: "rack1", dc: "city1", name: "Rack 1", units: 42, pdus: pdus() },
      { id: "rack2", dc: "city1", name: "Rack 2", units: 42, pdus: pdus() },
    ],
    devices: [
      { id: "r1", model: "r-small", rack: "rack1", u: 10, psus: ["A", "B"], ports: ports(8) },
      { id: "r2", model: "r-small", rack: "rack2", u: 10, psus: ["A", "B"], ports: ports(8) },
    ],
    inventory: [
      { dc: "city1", item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 5 },
      { dc: "city1", item: { kind: "optic", optic: "SFP+-10G-SR" }, qty: 2 },
      { dc: "city1", item: { kind: "device", model: "r-small" }, qty: 1 },
    ],
    panels: [
      { id: "p1", rack: "rack1", ports: 24 },
      { id: "p2", rack: "rack2", ports: 24 },
    ],
    cables: [],
    crossConnects: [{ id: "xc-a", dc: "city1", to: "upstream:A", panelPort: { panel: "p1", port: 1 } }],
  };
}

function act(dc: DcState, ...actions: DcAction[]): DcState {
  for (const a of actions) {
    const r = applyAction(dc, a);
    if (!r.ok) throw new Error(english(r.error));
    dc = r.dc;
  }
  return dc;
}

const cable = (id: string, a: End, b: End, fibre: "SMF" | "MMF" = "SMF"): DcAction => ({ kind: "cable", id, a, b, fibre, lengthM: 3 });
const port = (dev: string, p: string) => ({ kind: "port" as const, dev, port: p });
const panel = (id: string, p: number) => ({ kind: "panel" as const, panel: id, port: p });
const r1r2 = (dc: DcState) => act(dc, cable("c1", port("r1", "eth3"), panel("p1", 2)), cable("c2", panel("p1", 2), panel("p2", 2)), cable("c3", panel("p2", 2), port("r2", "eth3")));
const powered = (dc: DcState) => settlePower(dc).report.powered;
const state = (dc: DcState, dev = "r1", p = "eth3", adminUp?: (d: string, p: string) => boolean) => portLinkState(dc, dev, p, adminUp ? { powered: powered(dc), adminUp } : { powered: powered(dc) });

describe("link resolution", () => {
  test("panel path r1 → p1 → p2 → r2 is up with a LR rx reading", () => {
    const dc = r1r2(world());
    expect(resolvePath(dc, "r1", "eth3")?.far).toEqual(port("r2", "eth3"));
    expect(resolvePath(dc, "r1", "eth3")?.hops).toBe(2);
    expect(state(dc)).toEqual({ up: true, reason: null, rxDbm: rxDbm(OPTICS["SFP+-10G-LR"], 9, 2) });
    expect(state(dc).rxDbm).toBe(-2);
    expect([...linkStates(dc, { powered: powered(dc) }).keys()]).toEqual([linkKey("r1:eth3", "r2:eth3")]);
  });

  test("cross-connect on a panel port reaches the provider", () => {
    const dc = act(world(), cable("c1", port("r1", "eth1"), panel("p1", 1)));
    expect(resolvePath(dc, "r1", "eth1")?.far).toEqual({ kind: "xc", xc: "xc-a", to: "upstream:A" });
    expect(linkStates(dc, { powered: powered(dc) }).get(linkKey("r1:eth1", "upstream:A"))?.up).toBe(true);
  });

  test("moving the cross-connect breaks the old path", () => {
    let dc = act(world(), cable("c1", port("r1", "eth1"), panel("p1", 1)));
    dc = act(dc, { kind: "crossConnect", xc: "xc-a", panelPort: { panel: "p1", port: 5 } });
    expect(state(dc, "r1", "eth1").reason).toBe("no cable");
  });

  test("a cross-connect cannot land on a panel port patched on both sides", () => {
    const dc = r1r2(world());
    expect(applyAction(dc, { kind: "crossConnect", xc: "xc-a", panelPort: { panel: "p2", port: 2 } })).toEqual({ ok: false, error: tx("error.dc.patchedBoth", { panel: "p2", port: 2 }) });
    const half = act(world(), cable("c1", port("r2", "eth2"), panel("p2", 4)));
    expect(applyAction(half, { kind: "crossConnect", xc: "xc-a", panelPort: { panel: "p2", port: 4 } }).ok).toBe(true);
  });

  test("reason matrix", () => {
    expect(state(world())).toEqual({ up: false, reason: "no cable", rxDbm: LOS_DBM });
    // Half path: cable to a panel port with nothing behind it.
    expect(state(act(world(), cable("c1", port("r1", "eth3"), panel("p1", 2)))).reason).toBe("no cable");

    const noOptic = r1r2(world());
    noOptic.devices[1]!.ports[2]!.optic = null;
    expect(state(noOptic).reason).toBe("no optic");

    const mismatch = r1r2(world());
    mismatch.devices[1]!.ports[2]!.optic = "SFP+-10G-SR";
    expect(state(mismatch)).toEqual({ up: false, reason: "optic mismatch", rxDbm: LOS_DBM });

    const sr = r1r2(world());
    for (const d of sr.devices) d.ports[2]!.optic = "SFP+-10G-SR";
    expect(state(sr).reason).toBe("wrong fibre");

    const off = r1r2(world());
    off.devices[1]!.psus = [null, null];
    expect(state(off).reason).toBe("unpowered");

    expect(state(r1r2(world()), "r1", "eth3", (d) => d !== "r2").reason).toBe("admin down");
  });

  test("rx below sensitivity reads LOS", () => {
    expect(rxDbm(OPTICS["SFP+-10G-SR"], 5000, 0)).toBe(LOS_DBM);
    const long = r1r2(world());
    long.cables[1]!.lengthM = 40_000;
    expect(state(long)).toEqual({ up: false, reason: "low light", rxDbm: LOS_DBM });
  });
});

describe("actions", () => {
  test("install consumes inventory, checks U clashes and sizes PSUs and ports", () => {
    expect(applyAction(world(), { kind: "install", dev: "r3", model: "r-small", rack: "rack1", u: 10 })).toEqual({ ok: false, error: tx("error.dc.occupied", { u: 10, rack: "Rack 1" }) });
    const dc = act(world(), { kind: "install", dev: "r3", model: "r-small", rack: "rack1", u: 11 });
    expect(dc.devices.find((d) => d.id === "r3")).toMatchObject({ rack: "rack1", u: 11, psus: [null, null] });
    expect(dc.inventory.some((l) => l.item.kind === "device")).toBe(false);
  });

  test("optics must fit the port and come from inventory", () => {
    const dc = act(world(), { kind: "removeOptic", dev: "r1", port: "eth4" });
    expect(applyAction(dc, { kind: "insertOptic", dev: "r1", port: "eth4", optic: "QSFP28-100G-SR4" })).toEqual({ ok: false, error: tx("error.dc.opticFit", { optic: "QSFP28-100G-SR4", type: "SFP+" }) });
    const after = act(dc, { kind: "insertOptic", dev: "r1", port: "eth4", optic: "SFP+-10G-SR" });
    expect(after.devices[0]!.ports[3]!.optic).toBe("SFP+-10G-SR");
  });

  test("cables: one per device port, two per plain panel port, back to inventory on uncable", () => {
    const dc = r1r2(world());
    expect(applyAction(dc, cable("c9", port("r1", "eth3"), port("r2", "eth4"))).ok).toBe(false);
    expect(applyAction(dc, cable("c9", panel("p1", 2), port("r1", "eth5"))).ok).toBe(false);
    expect(applyAction(dc, cable("c9", panel("p1", 1), port("r1", "eth5"))).ok).toBe(true);
    expect(applyAction(act(dc, cable("c9", panel("p1", 1), port("r1", "eth5"))), cable("c10", panel("p1", 1), port("r1", "eth6"))).ok).toBe(false);
    const back = act(dc, { kind: "uncable", cable: "c2" });
    expect(back.inventory.find((l) => l.item.kind === "cable")?.qty).toBe(3);
    expect(actionSite(dc, { kind: "uncable", cable: "c1" })).toBe("city1");
  });
});

describe("power", () => {
  test("draw splits across live PSUs", () => {
    const { report } = settlePower(world());
    expect(report.feeds.find((f) => f.rack === "rack1" && f.feed === "A")?.w).toBe(90);
    expect(report.singleFed).toEqual([]);
  });

  test("single-fed detection and maintenance", () => {
    const dc = world();
    dc.devices[1]!.psus = ["A", "A"];
    const { report } = settlePower(dc, new Set([feedKey("rack1", "A"), feedKey("rack2", "A")]));
    expect(report.singleFed).toEqual(["r2"]);
    expect([...report.powered]).toEqual(["r1"]);
    expect(report.feeds.find((f) => f.rack === "rack1" && f.feed === "B")?.w).toBe(180);
    expect(report.feeds.find((f) => f.rack === "rack1" && f.feed === "A")).toMatchObject({ live: false, maintenance: true, tripped: false });
  });

  test("overload trips, cascades to the other feed, persists until reset", () => {
    let dc = world();
    dc.racks[0]!.pdus = { A: { maxW: 150, tripped: false }, B: { maxW: 100, tripped: false } };
    dc.devices[0]!.psus = ["A", "A"];
    let { dc: next, report } = settlePower(dc);
    expect(report.tripped).toEqual(["rack1:A"]);
    expect(next.racks[0]!.pdus.A.tripped).toBe(true);
    expect(report.powered.has("r1")).toBe(false);
    // Move load to both feeds: A still tripped, so B takes 180 W and trips too.
    next.devices[0]!.psus = ["A", "B"];
    ({ dc: next, report } = settlePower(next));
    expect(report.tripped).toEqual(["rack1:B"]);
    // Raise B, reset both: the load splits 90/90 and holds.
    next.racks[0]!.pdus.B.maxW = 1000;
    dc = resetFeed(resetFeed(next, "rack1", "A"), "rack1", "B");
    ({ report } = settlePower(dc));
    expect(report.tripped).toEqual([]);
    expect(report.powered.has("r1")).toBe(true);
  });
});

describe("remote hands", () => {
  const job: DcAction = cable("rh1", port("r1", "eth3"), port("r2", "eth3"));

  test("same seed, same outcome; due in 1–2 working days (Friday → Mon/Tue)", () => {
    const a = Array.from({ length: 50 }, () => openTicket(world(), "t", job, 5, rng(42)));
    const r = rng(7);
    const b = Array.from({ length: 200 }, (_, i) => openTicket(world(), `t${i}`, job, 5, r));
    expect(a.every((t) => JSON.stringify(t) === JSON.stringify(a[0]))).toBe(true);
    expect(new Set(b.map((t) => t.dueDay))).toEqual(new Set([8, 9]));
    const wrong = b.filter((t) => t.wrong).length;
    expect(wrong).toBeGreaterThan(5);
    expect(wrong).toBeLessThan(45);
  });

  test("mistakes: adjacent port, other PSU feed, adjacent panel port", () => {
    expect(mistakeFor(world(), job, 0.1)).toMatchObject({ a: port("r1", "eth4") });
    expect(mistakeFor(world(), job, 0.6)).toMatchObject({ b: port("r2", "eth2") });
    expect(mistakeFor(world(), { kind: "power", dev: "r1", psu: 1, feed: "B" }, 0)).toMatchObject({ feed: "A" });
    expect(mistakeFor(world(), { kind: "crossConnect", xc: "xc-a", panelPort: { panel: "p1", port: 1 } }, 0.9)).toMatchObject({ panelPort: { port: 2 } });
  });

  test("completion applies the wrong action and the link then finds no far end", () => {
    const t = { id: "t1", action: job, dueDay: 3, done: false, wrong: mistakeFor(world(), job, 0.1) };
    const early = completeTickets(world(), [t], 2);
    expect(early.completed).toEqual([]);
    const done = completeTickets(world(), [t], 3);
    expect(done.completed[0]?.error).toBeNull();
    expect(done.tickets[0]?.done).toBe(true);
    expect(state(done.dc).reason).toBe("no cable");
    expect(state(done.dc, "r1", "eth4").up).toBe(true);
  });
});
