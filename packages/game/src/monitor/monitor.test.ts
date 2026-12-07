import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { computeNet, type NetState } from "@bgp-tycoon/net";
import { Lab } from "@bgp-tycoon/net/lab";
import { decodeState, encodeState } from "../codec.ts";
import type { DcAction, DcState, PowerReport } from "../dc/index.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { kit, namesOf } from "../playkit.ts";
import type { WorldNames } from "../world/names.ts";
import { emptyMonitor, monitorDay, SAMPLE_DAYS } from "./monitor.ts";

function sessionUp(): GameEngine {
  const g = createGame();
  g.newGame(7);
  const n = namesOf(g);
  const k = kit(g);
  const files = { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() };
  for (const [path, text] of Object.entries(files)) g.writeFile(k.r1, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell(k.r1, "t1", cmd);
  g.endDay();
  return g;
}

const firing = (g: GameEngine) => g.monitorView().alerts.filter((a) => a.state !== "resolved").map((a) => `${a.rule} ${a.target} ${a.state}`);
/** Unplugs and re-plugs the first upstream's patch cable at the first router. */
const uncable = (g: GameEngine): DcAction => ({ kind: "uncable", cable: `c-${namesOf(g).upstreams[0]!.id}` });
const recable = (g: GameEngine): DcAction => {
  const n = namesOf(g);
  return { kind: "cable", id: "c-again", a: { kind: "port", dev: n.routers[0]!, port: "eth1" }, b: { kind: "panel", panel: n.panels[0]!, port: 1 }, fibre: "SMF", lengthM: 3 };
};

describe("monitor", () => {
  test("daily sample: link traffic both ways, sessions, feeds, rx; no alerts when healthy", () => {
    const g = sessionUp();
    const n = namesOf(g);
    const [s] = g.monitorView().samples;
    expect(s?.day).toBe(2);
    expect(s?.sessions[`bgp:${n.routers[0]!}:${n.upstreams[0]!.id}`]).toBe("Established");
    const link = s?.links[`${n.routers[0]!}:eth1|${n.upstreams[0]!.id}:eth1`];
    expect(link?.capacity).toBe(1000);
    expect(link!.ab).toBeGreaterThan(0);
    expect(link!.ba).toBeGreaterThan(0);
    expect(s?.feeds[`${n.racks[0]!}:A`]).toEqual({ w: 90, maxW: 3680, live: true });
    expect(s?.rx).toEqual({ [`${n.routers[0]!}:eth1`]: -2 });
    expect(firing(g)).toEqual([]);
    expect(g.view().alert).toBe(false);
  });

  test("session down fires critical, stops skip-days, acks, and resolves when fixed", () => {
    const g = sessionUp();
    const n = namesOf(g);
    g.order(n.site, [{ item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 }]);
    g.dcAct(uncable(g));
    const day = g.view().day;
    expect(g.skipDays(10).day).toBe(day + 1);
    expect(firing(g)).toEqual([`session-down bgp:${n.routers[0]!}:${n.upstreams[0]!.id} firing`, `session-down bgp:${n.routers[0]!}:${n.upstreams[0]!.id}6 firing`]);
    expect(g.view().alert).toBe(true);
    for (const a of g.monitorView().alerts) g.ackAlert(a.id);
    expect(g.view().alert).toBe(false);
    expect(firing(g)).toEqual([`session-down bgp:${n.routers[0]!}:${n.upstreams[0]!.id} acked`, `session-down bgp:${n.routers[0]!}:${n.upstreams[0]!.id}6 acked`]);
    // Acked alerts stay quiet: skip-days runs on until the cable delivery mail.
    expect(g.skipDays(10).day).toBe(5);
    g.dcAct(recable(g));
    g.endDay();
    expect(firing(g)).toEqual([]);
    expect(g.monitorView().alerts.every((a) => a.state === "resolved" && a.resolvedDay === 6)).toBe(true);
    expect(() => g.ackAlert("a99")).toThrow("no alert a99");
  });

  test("optical LOS, single-fed and PDU trip", () => {
    const g = createGame();
    g.newGame(3);
    const n = namesOf(g);
    const s = decodeState(g.save());
    s.dc.inventory.push({ dc: n.site, item: { kind: "cable", fibre: "MMF", lengthM: 3 }, qty: 2 });
    s.dc.racks[0]!.pdus.B.maxW = 100;
    g.load(encodeState(s));
    // An LR optic over multi-mode fibre into a panel port that carries nothing; eth2 is not configured, so it is dark on purpose.
    g.dcAct({ kind: "cable", id: "x", a: { kind: "port", dev: n.routers[0]!, port: "eth2" }, b: { kind: "panel", panel: n.panels[0]!, port: 9 }, fibre: "MMF", lengthM: 3 });
    g.dcAct({ kind: "power", dev: n.routers[0]!, psu: 0, feed: "B" });
    g.endDay();
    expect(firing(g).sort()).toEqual([`pdu-trip ${n.racks[0]!}:B firing`, `single-fed ${n.routers[0]!} firing`]);
    g.dcAct({ kind: "power", dev: n.routers[0]!, psu: 1, feed: "A" });
    // Both ports configured (admin up): eth2's cable leads nowhere, eth1 is re-patched over the wrong fibre.
    g.writeFile(n.routers[0]!, "/etc/systemd/network/10-eth1.network", kit(g).ETH1_NETWORK);
    g.writeFile(n.routers[0]!, "/etc/systemd/network/20-eth2.network", "[Match]\nName=eth2\n");
    g.shell(n.routers[0]!, "t1", "networkctl reload");
    g.dcAct(uncable(g));
    g.dcAct({ kind: "cable", id: "y", a: { kind: "port", dev: n.routers[0]!, port: "eth1" }, b: { kind: "panel", panel: n.panels[0]!, port: 1 }, fibre: "MMF", lengthM: 3 });
    g.endDay();
    const los = () => Object.fromEntries(g.monitorView().alerts.filter((a) => a.rule === "optical-los" && a.state === "firing").map((a) => [a.target, english(a.detail)]));
    expect(los()).toEqual({ [`${n.routers[0]!}:eth1`]: "LOS (wrong fibre)", [`${n.routers[0]!}:eth2`]: "LOS (nothing at the far end)" });
    expect(g.monitorView().samples.at(-1)?.rx).toEqual({ [`${n.routers[0]!}:eth1`]: -40, [`${n.routers[0]!}:eth2`]: -40 });
    // Shutting the port clears its alert.
    g.writeFile(n.routers[0]!, "/etc/systemd/network/20-eth2.network", "[Match]\nName=eth2\n\n[Link]\nActivationPolicy=down\n");
    g.shell(n.routers[0]!, "t1", "networkctl reload");
    g.endDay();
    expect(Object.keys(los())).toEqual([`${n.routers[0]!}:eth1`]);
  });

  test(`samples keep the last ${SAMPLE_DAYS} days`, () => {
    const g = createGame();
    g.newGame(1);
    const n = namesOf(g);
    for (let i = 0; i < SAMPLE_DAYS + 5; i++) g.endDay();
    const days = g.monitorView().samples.map((s) => s.day);
    expect(days).toHaveLength(SAMPLE_DAYS);
    expect(days[0]).toBe(7);
  });
});

describe("monitor: OSPF across a switch", () => {
  /** r1…r`count` on one switch in OSPF; router ids follow `n`, so the last two are DR and BDR. */
  function segment(count: number): NetState {
    const lab = new Lab();
    lab.device("sw", 0);
    lab.topology.devices[0]!.bridge = true;
    for (let n = 1; n <= count; n++) {
      lab.device(`r${n}`);
      lab.link(`sw:p${n}`, `r${n}:eth1`);
      lab.iface(`r${n}:eth1`, `10.0.0.${n}/24`);
      lab.ospf(`r${n}:eth1`, 2, 10);
    }
    delete lab.configs.sw;
    return computeNet(lab.topology, lab.configs);
  }
  const dc: DcState = { datacenters: [], racks: [], devices: [], inventory: [], panels: [], cables: [], crossConnects: [] };
  const power: PowerReport = { feeds: [], powered: new Set(), singleFed: [], tripped: [] };
  // No upstreams: no demand to route.
  const names = { prefix4: "203.0.113.0/24", ix: { members: [] }, upstreams: [], routers: [] } as unknown as WorldNames;

  test("one session per neighbour; a neighbour that drops to 2-Way when a new DR joins is not down", () => {
    const m = emptyMonitor();
    const day = (d: number, net: NetState) => monitorDay(m, { day: d, net, dc, power, devices: new Set(["r1"]), names });
    expect(day(1, segment(3))).toEqual([]);
    expect(m.samples[0]!.sessions).toEqual({ "ospf:r1:eth1:r2:v2": "Full", "ospf:r1:eth1:r3:v2": "Full" });
    expect(day(2, segment(4))).toEqual([]);
    expect(m.samples[1]!.sessions).toEqual({ "ospf:r1:eth1:r2:v2": "2-Way", "ospf:r1:eth1:r3:v2": "Full", "ospf:r1:eth1:r4:v2": "Full" });
  });
});
