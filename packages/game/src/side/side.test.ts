/** Side stories (M5 Task 5): triggered by conditions, played out on the real network, declined or failed. */
import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit } from "../business/testkit.ts";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { m2Done } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { startSideStory, type SideStory, type SideStoryId } from "./index.ts";

/** Open play with two live customers, run by the cautious player; neither scheduled faults nor stories start by themselves. */
const FIXTURE = (() => {
  const g = m2Done(5);
  edit(g, (s) => {
    // Open play "starts" in the far future: no scheduled fault and no story begins by itself.
    s.faults.start = Number.MAX_SAFE_INTEGER;
    s.faults.nextDay = Number.MAX_SAFE_INTEGER;
  });
  const p = new Player(g, ARCHETYPES.cautious);
  for (let i = 0; i < 200 && g.businessView().customers.filter((c) => c.state === "live").length < 2; i++) p.day();
  return g.save();
})();

function game(): GameEngine {
  const g = createGame();
  g.load(FIXTURE);
  return g;
}

const state = (g: GameEngine): GameState => decodeState(g.save());
const begin = (g: GameEngine, id: SideStoryId): SideStory => {
  const st = edit(g, (s) => startSideStory(s, id));
  if (!st) throw new Error(`${id} did not start`);
  return st;
};
const story = (g: GameEngine, id: SideStoryId) => g.sideStories().find((x) => x.id === id)!;
const sh = (g: GameEngine, dev: string, line: string): string => {
  g.shell(dev, "t", "");
  return g.shell(dev, "t", line).output;
};
const lastSubject = (g: GameEngine) => english(g.view().mail.at(-1)!.subject);

describe("framework", () => {
  test("stories start by themselves once open play has run long enough, one at a time, each once", () => {
    const g = game();
    edit(g, (s) => {
      s.faults.start = s.day - 30;
    });
    g.endDay();
    if (g.view().day % 7 === 6 || g.view().day % 7 === 0) g.endDay();
    for (let i = 0; i < 3 && g.sideStories().length === 0; i++) g.endDay();
    expect(g.sideStories().map((x) => [x.id, x.state])).toEqual([["slow-internet", "active"]]);
    const s = state(g);
    expect(startSideStory(s, "slow-internet")).toBeNull();
  });

  test("declining ends a story; a second decline is refused; the save keeps it", () => {
    const g = game();
    begin(g, "slow-internet");
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "sideStory", story: "slow-internet" });
    g.declineSideStory("slow-internet");
    expect(story(g, "slow-internet").state).toBe("declined");
    expect(lastSubject(g)).toBe("Understood, we will look ourselves");
    expect(() => g.declineSideStory("slow-internet")).toThrow("side story slow-internet has ended");
    expect(() => g.declineSideStory("nope")).toThrow("no side story nope");
    const again = createGame();
    again.load(g.save());
    expect(again.sideStories()).toEqual(g.sideStories());
  });
});

describe("1. slow internet: the customer's own MTU", () => {
  test("large pings to the customer vanish; matching the MTU on our side finishes the story", () => {
    const g = game();
    const st = begin(g, "slow-internet");
    expect(lastSubject(g)).toBe("Our subscribers say the Internet is slow");
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === st.customer)!;
    const link = s.world.topology.links.find((l) => l.b.dev === c.device)!;
    expect(sh(g, link.a.dev, `ping -c 2 -M do -s 1472 ${c.peer4}`)).toContain("100% packet loss");
    expect(sh(g, link.a.dev, `ping -c 2 -M do -s 1372 ${c.peer4}`)).toContain(" 0% packet loss");
    g.endDay();
    expect(story(g, "slow-internet").state).toBe("active");
    const file = `/etc/systemd/network/40-${link.a.iface}.network`;
    g.writeFile(link.a.dev, file, `${g.readFile(link.a.dev, file)}\n[Link]\nMTUBytes=1400\n`);
    sh(g, link.a.dev, "networkctl reload");
    expect(story(g, "slow-internet").state).toBe("done");
    expect(g.view().mail.some((m) => english(m.subject) === "Downloads are fast again")).toBe(true);
  });

  test("telling the customer (a supplier ticket) also finishes it; doing nothing fails it at the deadline", () => {
    const g = game();
    const st = begin(g, "slow-internet");
    g.raiseSupplierTicket(st.customer!, null, "Your new router's MTU looks like 1400; ours is 1500.");
    for (let i = 0; i < 4 && story(g, "slow-internet").state === "active"; i++) g.endDay();
    expect(story(g, "slow-internet").state).toBe("done");

    const idle = game();
    begin(idle, "slow-internet");
    const rep = idle.businessView().reputation;
    for (let i = 0; i < 14 && story(idle, "slow-internet").state === "active"; i++) idle.endDay();
    expect(story(idle, "slow-internet").state).toBe("failed");
    expect(idle.view().mail.some((m) => english(m.subject) === "Still slow: we are disappointed")).toBe(true);
    expect(idle.businessView().reputation).toBeLessThan(rep);
  });

  test("a customer who leaves ends it quietly: no success, no mail, no reputation change", () => {
    const g = game();
    const st = begin(g, "slow-internet");
    const mails = g.view().mail.length;
    edit(g, (s) => void (s.business.customers.find((c) => c.id === st.customer)!.state = "churned"));
    const rep = g.businessView().reputation;
    g.endDay();
    expect(story(g, "slow-internet").state).toBe("failed");
    expect(g.view().mail.slice(mails).some((m) => m.thread === `side-${st.id}`)).toBe(false);
    expect(g.businessView().reputation).toBe(rep);
  });

  test("the offer is the only report while the story runs; declining takes the cause away with it", () => {
    const g = game();
    const st = begin(g, "slow-internet");
    g.endDay();
    expect(state(g).business.tickets.filter((t) => t.type === "fault")).toEqual([]);
    g.declineSideStory("slow-internet");
    expect(state(g).faults.faults.find((f) => f.id === st.fault)!.state).toBe("expired");
    for (let i = 0; i < 3; i++) g.endDay();
    expect(state(g).business.tickets.filter((t) => t.type === "fault")).toEqual([]);
  });
});

describe("2. the intern's change: find it in the history and roll it back", () => {
  test("the shell history and backup show the change; restoring the backup finishes the story", () => {
    const g = game();
    const st = begin(g, "intern-change");
    const s = state(g);
    const target = s.names.upstreams[1]!.target4;
    expect(lastSubject(g)).toBe(`Something changed on ${st.device} yesterday`);
    expect(sh(g, st.device!, "cat /root/.bash_history")).toContain("cp bird.conf bird.conf.bak");
    expect(sh(g, st.device!, `birdc show route for ${target}`)).toContain("blackhole");
    expect(g.readFile(st.device!, "/etc/bird/bird.conf")).toContain("protocol static intern_test");
    // Looking is not fixing.
    g.endDay();
    expect(story(g, "intern-change").state).toBe("active");
    sh(g, st.device!, "cp /etc/bird/bird.conf.bak /etc/bird/bird.conf");
    sh(g, st.device!, "birdc configure");
    expect(story(g, "intern-change").state).toBe("done");
    expect(lastSubject(g)).toBe(`Sorry about ${st.device}`);
    expect(sh(g, st.device!, `birdc show route for ${target}`)).not.toContain("blackhole");
  });

  test("declining or running out of time: Jun's change is taken out again", () => {
    const g = game();
    const st = begin(g, "intern-change");
    const before = state(g).world.devices.find((d) => d.id === st.device)!.fs["/etc/bird/bird.conf.bak"]!;
    g.declineSideStory("intern-change");
    expect(lastSubject(g)).toBe("OK, Jun will undo it");
    expect(g.readFile(st.device!, "/etc/bird/bird.conf")).toBe(before);
    const late = game();
    begin(late, "intern-change");
    for (let i = 0; i < 8 && story(late, "intern-change").state === "active"; i++) late.endDay();
    expect(story(late, "intern-change").state).toBe("failed");
    expect(late.view().mail.some((m) => english(m.subject) === `I rolled back ${st.device} myself`)).toBe(true);
    // The network the game shows that day already has the rollback.
    expect(sh(late, st.device!, `birdc show route for ${state(late).names.upstreams[1]!.target4}`)).not.toContain("blackhole");
  });

  const PLAYER_BLOCK = "\n# ours: discard a documentation prefix\nprotocol static ours {\n  ipv4;\n  route 198.51.100.0/24 blackhole;\n}\n";

  test("the rollback takes out only Jun's lines: config the player added after his change stays, running", () => {
    for (const end of ["decline", "deadline"] as const) {
      const g = game();
      const st = begin(g, "intern-change");
      const conf = "/etc/bird/bird.conf";
      const before = state(g).world.devices.find((d) => d.id === st.device)!.fs["/etc/bird/bird.conf.bak"]!;
      g.writeFile(st.device!, conf, g.readFile(st.device!, conf)! + PLAYER_BLOCK);
      sh(g, st.device!, "birdc configure");
      if (end === "decline") g.declineSideStory("intern-change");
      else for (let i = 0; i < 8 && story(g, "intern-change").state === "active"; i++) g.endDay();
      expect(story(g, "intern-change").state).toBe(end === "decline" ? "declined" : "failed");
      expect(g.readFile(st.device!, conf)).toBe(before + PLAYER_BLOCK);
      expect(sh(g, st.device!, "birdc show route for 198.51.100.1")).toContain("blackhole");
      expect(sh(g, st.device!, `birdc show route for ${state(g).names.upstreams[1]!.target4}`)).not.toContain("blackhole");
    }
  });

  test("a file without Jun's lines that BIRD still runs: Dana only reconfigures, so BIRD runs the file as it is", () => {
    for (const end of ["decline", "deadline"] as const) {
      const g = game();
      const st = begin(g, "intern-change");
      const conf = "/etc/bird/bird.conf";
      const target = state(g).names.upstreams[1]!.target4;
      // The player took the block out and added their own, but has not run birdc configure yet.
      const edited = g.readFile(st.device!, conf)!.replace(/\n# jun:[^]*$/, "") + PLAYER_BLOCK;
      g.writeFile(st.device!, conf, edited);
      expect(sh(g, st.device!, `birdc show route for ${target}`)).toContain("blackhole");
      if (end === "decline") g.declineSideStory("intern-change");
      else for (let i = 0; i < 8 && story(g, "intern-change").state === "active"; i++) g.endDay();
      expect(story(g, "intern-change").state).toBe(end === "decline" ? "declined" : "failed");
      expect(lastSubject(g)).toBe(end === "decline" ? "OK, Jun will undo it" : `I rolled back ${st.device} myself`);
      expect(g.readFile(st.device!, conf)).toBe(edited);
      expect(g.readFile(st.device!, "/run/bird/bird.conf")).toBe(edited);
      expect(sh(g, st.device!, `birdc show route for ${target}`)).not.toContain("blackhole");
      expect(sh(g, st.device!, "birdc show route for 198.51.100.1")).toContain("blackhole");
    }
  });

  test("the player's half-done edit breaks the file: Dana takes Jun's lines out, BIRD refuses it, and her mail says so", () => {
    const g = game();
    const st = begin(g, "intern-change");
    const conf = "/etc/bird/bird.conf";
    const target = state(g).names.upstreams[1]!.target4;
    g.writeFile(st.device!, conf, `${g.readFile(st.device!, conf)!}\nprotocol static broken {\n`);
    g.declineSideStory("intern-change");
    expect(g.readFile(st.device!, conf)).not.toContain("intern_test");
    expect(lastSubject(g)).toBe(`Jun's route on ${st.device}: BIRD will not load the file`);
    expect(english(g.view().mail.at(-1)!.body)).toContain(`${conf}:`);
    expect(sh(g, st.device!, `birdc show route for ${target}`)).toContain("blackhole");
  });
});

describe("3. fibre slowly degrading: replace the patch before LOS", () => {
  const STOCK = (s: GameState) => s.dc.inventory.push({ dc: s.names.site, item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 4 }, { dc: s.names.site, item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 4 });
  const rxOf = (g: GameEngine, port: string) => g.monitorView().samples.at(-1)!.rx[port]!;
  const alert = (g: GameEngine, rule: string, port: string) => g.monitorView().alerts.some((a) => a.rule === rule && a.target === port && a.state === "firing");

  test("rx falls daily, Monitor warns, and a new patch before LOS finishes it", () => {
    const g = game();
    edit(g, STOCK);
    const st = begin(g, "fibre-degrading");
    expect(lastSubject(g)).toBe(`Maintenance observation: falling light on ${st.device}`);
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "sideStory", story: "fibre-degrading" });
    const rx: number[] = [];
    for (let i = 0; i < 20 && !alert(g, "optical-abnormal", st.device!); i++) {
      g.endDay();
      rx.push(rxOf(g, st.device!));
    }
    expect(rx.every((x, i) => i === 0 || x < rx[i - 1]!)).toBe(true);
    expect(alert(g, "optical-abnormal", st.device!)).toBe(true);
    expect(alert(g, "optical-los", st.device!)).toBe(false);
    expect(story(g, "fibre-degrading").state).toBe("active");
    const [dev, p] = st.device!.split(":") as [string, string];
    // A new optic alone is not the fix: the dirt is in the patch.
    g.dcAct({ kind: "removeOptic", dev, port: p });
    g.dcAct({ kind: "insertOptic", dev, port: p, optic: "SFP+-10G-LR" });
    expect(story(g, "fibre-degrading").state).toBe("active");
    const cableId = state(g).faults.faults.find((f) => f.id === st.fault)!.cable!;
    const old = g.dcView().dc.cables.find((c) => c.id === cableId)!;
    g.dcAct({ kind: "uncable", cable: old.id });
    expect(story(g, "fibre-degrading").state).toBe("active");
    g.dcAct({ kind: "cable", id: old.id, a: old.a, b: old.b, fibre: old.fibre, lengthM: old.lengthM });
    expect(story(g, "fibre-degrading").state).toBe("done");
    expect(lastSubject(g)).toBe(`Observation closed: ${st.device}`);
    g.endDay();
    expect(rxOf(g, st.device!)).toBeGreaterThan(rx[0]!);
  });

  test("left alone, the warning fires days before LOS; LOS fails it with an outage and a reputation hit", () => {
    const g = game();
    const st = begin(g, "fibre-degrading");
    const rep = g.businessView().reputation;
    let warned = -1;
    let day = 0;
    for (; day < 30 && story(g, "fibre-degrading").state === "active"; day++) {
      g.endDay();
      if (warned < 0 && alert(g, "optical-abnormal", st.device!)) warned = day;
    }
    expect(story(g, "fibre-degrading").state).toBe("failed");
    expect(warned).toBeGreaterThanOrEqual(0);
    expect(day - 1 - warned).toBeGreaterThanOrEqual(2);
    expect(story(g, "fibre-degrading").endDay!).toBeLessThanOrEqual(story(g, "fibre-degrading").deadline);
    expect(alert(g, "optical-los", st.device!)).toBe(true);
    expect(g.view().mail.some((m) => english(m.subject) === `Outage: LOS on ${st.device}`)).toBe(true);
    expect(g.businessView().reputation).toBeLessThan(rep);
  });

  test("declining: remote hands replace the patch and the light comes back", () => {
    const g = game();
    const st = begin(g, "fibre-degrading");
    g.endDay();
    const before = rxOf(g, st.device!);
    g.declineSideStory("fibre-degrading");
    expect(story(g, "fibre-degrading").state).toBe("declined");
    expect(lastSubject(g)).toBe(`Remote hands: patch replaced on ${st.device}`);
    g.endDay();
    expect(state(g).faults.faults.find((f) => f.id === st.fault)!.state).toBe("fixed");
    expect(rxOf(g, st.device!)).toBeGreaterThan(before);
  });

  test("moving the circuit onto a clean port and binning the dirty patch also finishes it", () => {
    const g = game();
    edit(g, STOCK);
    const st = begin(g, "fibre-degrading");
    const [dev, p] = st.device!.split(":") as [string, string];
    const free = g.dcView().dc.devices.find((d) => d.id === dev)!.ports.find((x) => x.name !== p && !x.optic && !g.dcView().dc.cables.some((c) => [c.a, c.b].some((e) => e.kind === "port" && e.dev === dev && e.port === x.name)))!;
    const cableId = state(g).faults.faults.find((f) => f.id === st.fault)!.cable!;
    const old = g.dcView().dc.cables.find((c) => c.id === cableId)!;
    const far = old.a.kind === "port" && old.a.dev === dev ? old.b : old.a;
    g.dcAct({ kind: "uncable", cable: old.id });
    g.dcAct({ kind: "insertOptic", dev, port: free.name, optic: "SFP+-10G-LR" });
    g.dcAct({ kind: "cable", id: "c-moved", a: { kind: "port", dev, port: free.name }, b: far, fibre: old.fibre, lengthM: old.lengthM });
    expect(story(g, "fibre-degrading").state).toBe("done");
  });
});

describe("saves", () => {
  test("a running story whose fault, customer or router is gone is refused on load", () => {
    const g = game();
    begin(g, "slow-internet");
    const s = state(g);
    s.faults.faults = [];
    expect(() => decodeState(encodeState(s))).toThrow("a side story's reference is missing");
    const t = state(g);
    t.side.stories[0]!.customer = null;
    expect(() => decodeState(encodeState(t))).toThrow("a side story's reference is missing");
    const h = game();
    const st = begin(h, "intern-change");
    const u = state(h);
    u.side.stories.find((x) => x.id === "intern-change")!.device = `${st.device}-gone`;
    expect(() => decodeState(encodeState(u))).toThrow("a side story's reference is missing");
  });
});
