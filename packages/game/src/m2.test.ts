import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { decodeState } from "./codec.ts";
import { apply, core, coreUp, ETH3, kit, lastTicket, moveB, namesOf, r2Lo, r2Racked, step, subjects, toMaintenance, untilTicketDone } from "./playkit.ts";
import { loopback } from "./world.ts";

const RH = /^RH-\d{4}-\d{4}$/;

describe("M2 story", () => {
  test("the whole story: the second router, OSPF + iBGP, B moved by a wrong cross-connect found and fixed, maintenance passes", () => {
    const g = r2Racked(11);
    const n = namesOf(g);
    const [R1, R2] = n.routers as [string, string];
    expect(step(g)).toBe(7);
    expect(subjects(g).at(-1)).toBe(`Re: A second router: ${R2}`);
    expect(g.view().devices.map((d) => d.hostname)).toEqual([`${R1}.${n.domain}`, `${R2}.${n.domain}`]);

    coreUp(g);
    expect(step(g)).toBe(8);
    expect(subjects(g).at(-1)).toBe(`Re: A second router: ${R2} — move ${n.upstreams[1]!.short}`);
    expect(g.dcView().tickets).toEqual([expect.objectContaining({ id: expect.stringMatching(RH), done: false })]);

    moveB(g);
    untilTicketDone(g);
    expect(step(g)).toBe(8);
    // The alert: the second router's eth2 is patched to the second panel's port 1, where nothing arrived. The first router's sessions to the second upstream were removed on purpose: no alert.
    const firing = (rule: string) => g.monitorView().alerts.filter((a) => a.rule === rule && a.state === "firing").map((a) => a.target);
    expect(firing("optical-los")).toEqual([`${R2}:eth2`]);
    expect(firing("session-down")).toEqual([]);
    expect(g.view().alert).toBe(true);
    // DCIM shows where it really landed: port 2, while our patch is on port 1.
    const v = g.dcView();
    expect(v.dc.crossConnects.find((x) => x.id === n.upstreams[1]!.xc)?.panelPort).toEqual({ panel: n.panels[1]!, port: 2 });
    expect(v.links.some((l) => l.key.includes(`${R2}:eth2`))).toBe(false);

    const fix = g.dcAct({ kind: "crossConnect", xc: n.upstreams[1]!.xc, panelPort: { panel: n.panels[1]!, port: 1 } });
    expect(fix).toMatchObject({ kind: "ticket", id: lastTicket(g) });
    untilTicketDone(g);
    expect(g.dcView().links.find((l) => l.key === `${R2}:eth2|upstream:B`)).toMatchObject({ up: true });
    expect(step(g)).toBe(9);
    expect(firing("optical-los")).toEqual([]);
    expect(firing("session-down")).toEqual([]);
    const day = decodeState(g.save()).scenario.maintenanceDay!;
    expect(subjects(g).at(-1)).toBe(`Planned maintenance: PDU feed A, day ${day}`);
    expect(g.dcView().maintenance).toEqual([
      { rack: n.racks[0]!, feed: "A", day },
      { rack: n.racks[1]!, feed: "A", day },
    ]);

    toMaintenance(g);
    expect(g.dcView().links.every((l) => l.up)).toBe(true);
    expect(g.dcView().power.feeds.filter((f) => f.feed === "A").every((f) => f.maintenance && !f.live)).toBe(true);
    g.endDay();
    expect(step(g)).toBe(10);
    expect(subjects(g).slice(-2)).toEqual(["Re: Planned maintenance: PDU feed A — completed", "Two routers, two feeds, two upstreams"]);
    // DCIM lists only maintenance still to come.
    expect(g.dcView().maintenance).toEqual([]);
  });

  test("a single-fed second router is hit by the maintenance", () => {
    const g = r2Racked(11);
    const n = namesOf(g);
    const [R1, R2] = n.routers as [string, string];
    coreUp(g);
    moveB(g);
    untilTicketDone(g);
    g.dcAct({ kind: "crossConnect", xc: n.upstreams[1]!.xc, panelPort: { panel: n.panels[1]!, port: 1 } });
    untilTicketDone(g);
    expect(step(g)).toBe(9);
    g.dcAct({ kind: "power", dev: R2, psu: 1, feed: "A" });
    g.endDay();
    expect(g.monitorView().alerts.some((a) => a.rule === "single-fed" && a.target === R2 && a.state === "firing")).toBe(true);
    toMaintenance(g);
    expect(g.dcView().links.find((l) => l.key === `${R1}:eth3|${R2}:eth3`)).toMatchObject({ up: false, reason: "unpowered" });
    expect(g.monitorView().alerts.some((a) => a.rule === "session-down" && a.target === `bgp:${R1}:ibgp` && a.state === "firing")).toBe(true);
    g.endDay();
    expect(step(g)).toBe(10);
    expect(subjects(g).at(-1)).toBe("PDU maintenance took routers down");
    expect(english(g.view().mail.at(-1)!.body)).toContain(`took ${R2} offline`);
  });

  test("wrong setups keep steps open", () => {
    // A single-fed second router does not finish step 6; fixing the feed does.
    const g = r2Racked(11, ["A", "A"]);
    expect(step(g)).toBe(6);
    g.dcAct({ kind: "power", dev: namesOf(g).routers[1]!, psu: 1, feed: "B" });
    expect(step(g)).toBe(7);
    // iBGP between link addresses instead of loopbacks does not finish step 7.
    const n = namesOf(g);
    const k = kit(g);
    apply(g, k.r1, { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": k.birdAB(200) + core(n, 1, { loopbacks: false }) });
    apply(g, k.r2, { "/etc/systemd/network/05-lo.network": r2Lo(n), "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": k.base.replace(/router id [^;]+;/, `router id ${loopback(n, 2).v4};`) + core(n, 2, { loopbacks: false }) });
    expect(g.shell(k.r1, "t", "birdc show protocols").output).toMatch(/ibgp\s+BGP\s+---\s+up/);
    expect(step(g)).toBe(7);
  });
});
