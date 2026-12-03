import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { decodeState } from "./codec.ts";
import { apply, core, coreUp, ETH3, moveB, r2Racked, R2_LO, step, subjects, toMaintenance, until } from "./playkit.ts";
import { birdA, birdAB } from "./testing.ts";

describe("M2 story", () => {
  test("the whole story: r2, OSPF + iBGP, B moved by a wrong cross-connect found and fixed, maintenance passes", () => {
    const g = r2Racked(11);
    expect(step(g)).toBe(7);
    expect(subjects(g).at(-1)).toBe("Re: A second router: r2");
    expect(g.view().devices.map((d) => d.hostname)).toEqual(["r1.city1", "r2.city1"]);

    coreUp(g);
    expect(step(g)).toBe(8);
    expect(subjects(g).at(-1)).toBe("Re: A second router: r2 — move Upstream B");
    expect(g.dcView().tickets).toEqual([expect.objectContaining({ id: "rh1", done: false })]);

    moveB(g);
    until(g, "Remote hands rh1: done");
    expect(step(g)).toBe(8);
    // The alert: r2's eth2 is patched to p2 port 1, where nothing arrived. r1's B sessions were removed on purpose: no alert.
    const firing = (rule: string) => g.monitorView().alerts.filter((a) => a.rule === rule && a.state === "firing").map((a) => a.target);
    expect(firing("optical-los")).toEqual(["r2:eth2"]);
    expect(firing("session-down")).toEqual([]);
    expect(g.view().alert).toBe(true);
    // DCIM shows where it really landed: p2 port 2, while our patch is on port 1.
    const v = g.dcView();
    expect(v.dc.crossConnects.find((x) => x.id === "xc-upb")?.panelPort).toEqual({ panel: "p2", port: 2 });
    expect(v.links.some((l) => l.key.includes("r2:eth2"))).toBe(false);

    const fix = g.dcAct({ kind: "crossConnect", xc: "xc-upb", panelPort: { panel: "p2", port: 1 } });
    expect(fix).toMatchObject({ kind: "ticket", id: "rh2" });
    until(g, "Remote hands rh2: done");
    expect(g.dcView().links.find((l) => l.key === "r2:eth2|upstream:B")).toMatchObject({ up: true });
    expect(step(g)).toBe(9);
    expect(firing("optical-los")).toEqual([]);
    expect(firing("session-down")).toEqual([]);
    const day = decodeState(g.save()).scenario.maintenanceDay!;
    expect(subjects(g).at(-1)).toBe(`Planned maintenance: PDU feed A, day ${day}`);
    expect(g.dcView().maintenance).toEqual([
      { rack: "rack1", feed: "A", day },
      { rack: "rack2", feed: "A", day },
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

  test("a single-fed r2 is hit by the maintenance", () => {
    const g = r2Racked(11);
    coreUp(g);
    moveB(g);
    until(g, "Remote hands rh1: done");
    g.dcAct({ kind: "crossConnect", xc: "xc-upb", panelPort: { panel: "p2", port: 1 } });
    until(g, "Remote hands rh2: done");
    expect(step(g)).toBe(9);
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "A" });
    g.endDay();
    expect(g.monitorView().alerts.some((a) => a.rule === "single-fed" && a.target === "r2" && a.state === "firing")).toBe(true);
    toMaintenance(g);
    expect(g.dcView().links.find((l) => l.key === "r1:eth3|r2:eth3")).toMatchObject({ up: false, reason: "unpowered" });
    expect(g.monitorView().alerts.some((a) => a.rule === "session-down" && a.target === "bgp:r1:ibgp" && a.state === "firing")).toBe(true);
    g.endDay();
    expect(step(g)).toBe(10);
    expect(subjects(g).at(-1)).toBe("PDU maintenance took routers down");
    expect(english(g.view().mail.at(-1)!.body)).toContain("took r2 offline");
  });

  test("wrong setups keep steps open", () => {
    // Single-fed r2 does not finish step 6; fixing the feed does.
    const g = r2Racked(11, ["A", "A"]);
    expect(step(g)).toBe(6);
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "B" });
    expect(step(g)).toBe(7);
    // iBGP between link addresses instead of loopbacks does not finish step 7.
    apply(g, "r1", { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": birdAB(200) + core(1, { loopbacks: false }) });
    apply(g, "r2", { "/etc/systemd/network/05-lo.network": R2_LO, "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": birdA().replace("router id 203.0.113.1;", "router id 203.0.113.2;").replace(/protocol bgp upstream_a[\s\S]*$/, "") + core(2, { loopbacks: false }) });
    expect(g.shell("r1", "t", "birdc show protocols").output).toMatch(/ibgp\s+BGP\s+---\s+up/);
    expect(step(g)).toBe(7);
  });
});
