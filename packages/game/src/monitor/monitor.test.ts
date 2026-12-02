import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "../codec.ts";
import type { DcAction } from "../dc/index.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { birdA, ETH1_NETWORK, LO_NETWORK } from "../testing.ts";
import { SAMPLE_DAYS } from "./monitor.ts";

function sessionUp(): GameEngine {
  const g = createGame();
  g.newGame(7);
  const files = { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA() };
  for (const [path, text] of Object.entries(files)) g.writeFile("r1", path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell("r1", "t1", cmd);
  g.endDay();
  return g;
}

const firing = (g: GameEngine) => g.monitorView().alerts.filter((a) => a.state !== "resolved").map((a) => `${a.rule} ${a.target} ${a.state}`);
const UNCABLE: DcAction = { kind: "uncable", cable: "c-upa" };
const RECABLE: DcAction = { kind: "cable", id: "c-upa2", a: { kind: "port", dev: "r1", port: "eth1" }, b: { kind: "panel", panel: "p1", port: 1 }, fibre: "SMF", lengthM: 3 };

describe("monitor", () => {
  test("daily sample: link traffic both ways, sessions, feeds, rx; no alerts when healthy", () => {
    const g = sessionUp();
    const [s] = g.monitorView().samples;
    expect(s?.day).toBe(2);
    expect(s?.sessions["bgp:r1:upstream_a"]).toBe("Established");
    const link = s?.links["r1:eth1|upa:eth1"];
    expect(link?.capacity).toBe(1000);
    expect(link!.ab).toBeGreaterThan(0);
    expect(link!.ba).toBeGreaterThan(0);
    expect(s?.feeds["rack1:A"]).toEqual({ w: 90, maxW: 3680, live: true });
    expect(s?.rx).toEqual({ "r1:eth1": -2 });
    expect(firing(g)).toEqual([]);
    expect(g.view().alert).toBe(false);
  });

  test("session down fires critical, stops skip-days, acks, and resolves when fixed", () => {
    const g = sessionUp();
    g.order("city1", [{ item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 }]);
    g.dcAct(UNCABLE);
    const day = g.view().day;
    expect(g.skipDays(10).day).toBe(day + 1);
    expect(firing(g)).toEqual(["session-down bgp:r1:upstream_a firing", "session-down bgp:r1:upstream_a6 firing"]);
    expect(g.view().alert).toBe(true);
    for (const a of g.monitorView().alerts) g.ackAlert(a.id);
    expect(g.view().alert).toBe(false);
    expect(firing(g)).toEqual(["session-down bgp:r1:upstream_a acked", "session-down bgp:r1:upstream_a6 acked"]);
    // Acked alerts stay quiet: skip-days runs on until the cable delivery mail.
    expect(g.skipDays(10).day).toBe(5);
    g.dcAct(RECABLE);
    g.endDay();
    expect(firing(g)).toEqual([]);
    expect(g.monitorView().alerts.every((a) => a.state === "resolved" && a.resolvedDay === 6)).toBe(true);
    expect(() => g.ackAlert("a99")).toThrow("no alert a99");
  });

  test("optical LOS, single-fed and PDU trip", () => {
    const g = createGame();
    g.newGame(3);
    const s = decodeState(g.save());
    s.dc.inventory.push({ dc: "city1", item: { kind: "cable", fibre: "MMF", lengthM: 3 }, qty: 2 });
    s.dc.racks[0]!.pdus.B.maxW = 100;
    g.load(encodeState(s));
    // An LR optic over multi-mode fibre into a panel port that carries nothing; eth2 is not configured, so it is dark on purpose.
    g.dcAct({ kind: "cable", id: "x", a: { kind: "port", dev: "r1", port: "eth2" }, b: { kind: "panel", panel: "p1", port: 9 }, fibre: "MMF", lengthM: 3 });
    g.dcAct({ kind: "power", dev: "r1", psu: 0, feed: "B" });
    g.endDay();
    expect(firing(g).sort()).toEqual(["pdu-trip rack1:B firing", "single-fed r1 firing"]);
    g.dcAct({ kind: "power", dev: "r1", psu: 1, feed: "A" });
    // Both ports configured (admin up): eth2's cable leads nowhere, eth1 is re-patched over the wrong fibre.
    g.writeFile("r1", "/etc/systemd/network/10-eth1.network", ETH1_NETWORK);
    g.writeFile("r1", "/etc/systemd/network/20-eth2.network", "[Match]\nName=eth2\n");
    g.shell("r1", "t1", "networkctl reload");
    g.dcAct({ kind: "uncable", cable: "c-upa" });
    g.dcAct({ kind: "cable", id: "y", a: { kind: "port", dev: "r1", port: "eth1" }, b: { kind: "panel", panel: "p1", port: 1 }, fibre: "MMF", lengthM: 3 });
    g.endDay();
    const los = () => Object.fromEntries(g.monitorView().alerts.filter((a) => a.rule === "optical-los" && a.state === "firing").map((a) => [a.target, english(a.detail)]));
    expect(los()).toEqual({ "r1:eth1": "LOS (wrong fibre)", "r1:eth2": "LOS (nothing at the far end)" });
    expect(g.monitorView().samples.at(-1)?.rx).toEqual({ "r1:eth1": -40, "r1:eth2": -40 });
    // Shutting the port clears its alert.
    g.writeFile("r1", "/etc/systemd/network/20-eth2.network", "[Match]\nName=eth2\n\n[Link]\nActivationPolicy=down\n");
    g.shell("r1", "t1", "networkctl reload");
    g.endDay();
    expect(Object.keys(los())).toEqual(["r1:eth1"]);
  });

  test(`samples keep the last ${SAMPLE_DAYS} days`, () => {
    const g = createGame();
    g.newGame(1);
    for (let i = 0; i < SAMPLE_DAYS + 5; i++) g.endDay();
    const days = g.monitorView().samples.map((s) => s.day);
    expect(days).toHaveLength(SAMPLE_DAYS);
    expect(days[0]).toBe(7);
  });
});
