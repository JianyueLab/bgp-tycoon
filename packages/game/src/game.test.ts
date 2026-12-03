import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "./codec.ts";
import { COSTS, STARTING_CASH } from "./day.ts";
import { STATE_VERSION } from "./state.ts";
import { createGame, newState, type GameEngine } from "./engine.ts";
import { birdA, birdAB, ETH1_NETWORK, ETH2_NETWORK, LO_NETWORK } from "./testing.ts";
import { AGGREGATES, isCabled, UPSTREAM_A, UPSTREAM_B } from "./world.ts";

const sh = (g: GameEngine, line: string) => g.shell("r1", "t1", line);
const step = (g: GameEngine) => (decodeState(g.save()).scenario.step);
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));

/** Writes files through the editor path and applies them from the shell. */
function apply(g: GameEngine, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) g.writeFile("r1", path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) {
    const out = sh(g, cmd).output;
    if (/error|not reloaded/i.test(out)) throw new Error(`${cmd}: ${out}`);
  }
}

function stepTwoDone(): GameEngine {
  const g = createGame();
  g.newGame(7);
  apply(g, { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA() });
  return g;
}

describe("new game", () => {
  test("same seed, same world; another seed may rename the company", () => {
    expect(encodeState(newState(42))).toBe(encodeState(newState(42)));
    const names = new Set(Array.from({ length: 20 }, (_, i) => newState(i).company));
    expect(names.size).toBeGreaterThan(1);
  });

  test("day 1: r1.city1, welcome and upstream A mail, A cabled on eth1, B not cabled, remote Internet behind each upstream", () => {
    const s = newState(1);
    expect(s.day).toBe(1);
    expect(s.cash).toBe(STARTING_CASH);
    expect(s.world.devices.map((d) => [d.id, d.hostname, d.persona, d.applied])).toEqual([["r1", "r1.city1", "linux-bird", null]]);
    expect(s.mail.map((m) => [m.thread, m.read])).toEqual([
      ["welcome", false],
      ["upstream-a", false],
    ]);
    expect(english(s.mail[1]!.body)).toContain("198.51.100.0/31");
    expect(english(s.mail[1]!.body)).toContain("2001:db8:ffff::1");
    expect(english(s.mail[1]!.body)).toContain("AS64600");
    expect(s.world.topology.links.filter((l) => l.a.dev === "r1").map((l) => [l.a.iface, l.b.dev])).toEqual([["eth1", "upa"]]);
    expect(isCabled(s.world, UPSTREAM_A)).toBe(true);
    expect(isCabled(s.world, UPSTREAM_B)).toBe(false);
    expect(s.world.ai.map((d) => [d.id, d.role])).toEqual([
      ["upa", "upstream"],
      ["rema", "remote"],
      ["upb", "upstream"],
      ["remb", "remote"],
    ]);
    // each remote originates the aggregates plus prefixes only it announces
    for (const id of ["rema", "remb"]) expect(s.world.ai.find((d) => d.id === id)!.config.originate).toHaveLength(AGGREGATES.length + 2);
    expect(s.scenario.step).toBe(2);
  });

  test("view lists the player's devices, mail and unread count", () => {
    const g = createGame();
    const v = g.newGame(3);
    expect(v).toMatchObject({ day: 1, cash: STARTING_CASH, alert: false, unreadMail: 2, devices: [{ id: "r1", hostname: "r1.city1" }] });
    g.readMail(v.mail[0]!.id);
    expect(g.view().unreadMail).toBe(1);
  });

  test("calls before a game exists fail clearly", () => {
    expect(() => createGame().view()).toThrow("no game loaded");
  });
});

describe("shell, files and completion", () => {
  test("empty line opens a session and returns the prompt; vi opens the editor with the device id", () => {
    const g = createGame();
    g.newGame(1);
    expect(sh(g, "")).toEqual({ output: "", effects: [], prompt: "root@r1:~# " });
    expect(sh(g, "cd /etc/bird").prompt).toBe("root@r1:/etc/bird# ");
    expect(sh(g, "vi bird.conf").effects).toEqual([{ kind: "openEditor", devId: "r1", path: "/etc/bird/bird.conf", readOnly: false }]);
    expect(sh(g, "vi /var/log/bird.log").effects).toEqual([{ kind: "openEditor", devId: "r1", path: "/var/log/bird.log", readOnly: true }]);
    // sessions are independent
    expect(g.shell("r1", "t2", "pwd").output).toBe("/root");
    expect(() => g.shell("upa", "t1", "pwd")).toThrow("no device upa");
  });

  test("exit ends the session", () => {
    const g = createGame();
    g.newGame(1);
    sh(g, "cd /etc");
    expect(sh(g, "exit").effects).toEqual([{ kind: "exit" }]);
    expect(sh(g, "pwd").output).toBe("/root");
  });

  test("man passes the pager effect through", () => {
    const g = createGame();
    g.newGame(1);
    const r = sh(g, "man ospf");
    expect(r.output).toBe("");
    expect(r.effects).toHaveLength(1);
    const e = r.effects[0]!;
    expect(e.kind).toBe("pager");
    if (e.kind !== "pager") return;
    expect(e.title).toBe("OSPF");
    expect(e.text.split("\n")[0]).toBe("OSPF");
  });

  test("setLocale works before a game and reaches open terminals; untranslated pages fall back to en", () => {
    const g = createGame();
    g.setLocale("ja");
    g.newGame(1);
    const e = sh(g, "man ospf").effects[0]!;
    expect(e.kind === "pager" && e.title).toBe("OSPF");
    g.setLocale("zh-CN");
    expect(sh(g, "birdc --help").output).toStartWith("Usage: birdc");
  });

  test("readFile and writeFile; read-only paths are refused", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.readFile("r1", "/etc/hostname")).toBe("r1.city1\n");
    expect(g.readFile("r1", "/etc/nope")).toBeNull();
    g.writeFile("r1", "/etc/systemd/network/10-eth1.network", ETH1_NETWORK);
    expect(sh(g, "ls /etc/systemd/network").output).toBe("10-eth1.network");
    expect(() => g.writeFile("r1", "/var/log/bird.log", "x")).toThrow("read-only");
    expect(() => g.writeFile("r1", "/nope/file", "x")).toThrow("read-only");
  });

  test("completion: commands, then paths relative to the session's directory", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.complete("r1", "t1", "bi")).toEqual(["birdc"]);
    expect(g.complete("r1", "t1", "cat /etc/b")).toEqual(["/etc/bird/"]);
    expect(g.complete("r1", "t1", "cat /etc/bird/")).toEqual(["/etc/bird/bird.conf"]);
    sh(g, "cd /etc");
    expect(g.complete("r1", "t1", "vi ho")).toEqual(["hostname"]);
    expect(g.complete("r1", "t1", "vi nowhere/x")).toEqual([]);
  });
});

describe("M1 story through the shell", () => {
  test("step 2 → 3: both sessions with A up and A receives both prefixes", () => {
    const g = stepTwoDone();
    expect(step(g)).toBe(3);
    expect(subjects(g).at(-1)).toBe("Re: Welcome — sessions are up");
    expect(sh(g, "birdc show protocols").output).toMatch(/upstream_a6\s+BGP\s+---\s+up/);
  });

  test("wrong configs keep step 2 open", () => {
    const cases: Record<string, string>[] = [
      // wrong peer AS
      { "/etc/bird/bird.conf": birdA({ peerAs: 64601 }) },
      // RFC 8212: nothing exported
      { "/etc/bird/bird.conf": birdA({ exportFilter: "none" }) },
      // IPv4 only
      { "/etc/bird/bird.conf": birdA({ v6: false }) },
    ];
    for (const files of cases) {
      const g = createGame();
      g.newGame(7);
      apply(g, { "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, ...files });
      expect(step(g)).toBe(2);
      expect(g.view().mail).toHaveLength(2);
    }
    // the BGP config is fine but eth1 has no addresses yet
    const g = createGame();
    g.newGame(7);
    g.writeFile("r1", "/etc/bird/bird.conf", birdA());
    expect(sh(g, "birdc configure").output).toContain("Reconfigured");
    expect(step(g)).toBe(2);
    expect(sh(g, "birdc show protocols").output).toContain("Socket: No route to host");
  });

  test("step 3 → 4: only a traceroute from r1 that reaches 192.0.2.1", () => {
    const g = stepTwoDone();
    sh(g, "traceroute 198.18.0.1");
    sh(g, "ping 192.0.2.1");
    expect(step(g)).toBe(3);
    const tr = sh(g, "traceroute 192.0.2.1").output.split("\n");
    expect(tr).toHaveLength(5);
    expect(tr.map((l) => l.split(/\s+/)[2])).toEqual(["192.0.2.1", "198.51.100.0", "100.64.10.1", "100.64.10.5", "192.0.2.1"]);
    expect(step(g)).toBe(4);
    expect(subjects(g).at(-1)).toBe("Re: Welcome — we are on the Internet");
    // B arrives the next morning
    expect(isCabled(decodeState(g.save()).world, UPSTREAM_B)).toBe(false);
    g.endDay();
    const s = decodeState(g.save());
    expect(isCabled(s.world, UPSTREAM_B)).toBe(true);
    expect(s.mail.slice(-2).map((m) => [m.day, m.thread])).toEqual([
      [2, "upstream-b"],
      [2, "redundancy"],
    ]);
  });

  test("traceroute fails before the upstream announces anything back", () => {
    const g = createGame();
    g.newGame(7);
    apply(g, { "/etc/systemd/network/10-eth1.network": ETH1_NETWORK });
    expect(sh(g, "traceroute 192.0.2.1").output).toBe("connect: Network is unreachable");
  });

  test("step 4 → 5: both upstreams up and B preferred by local-pref; wrong configs keep it open", () => {
    const g = stepTwoDone();
    sh(g, "traceroute 192.0.2.1");
    g.endDay();
    g.writeFile("r1", "/etc/systemd/network/20-eth2.network", ETH2_NETWORK);
    sh(g, "networkctl reload");
    for (const [prefB, prefA] of [
      [null, null],
      [100, null],
      [200, 300],
    ] as const) {
      g.writeFile("r1", "/etc/bird/bird.conf", birdAB(prefB, prefA));
      expect(sh(g, "birdc configure").output).toContain("Reconfigured");
      expect(step(g)).toBe(4);
    }
    // B up but A down
    g.writeFile("r1", "/etc/bird/bird.conf", birdAB(200).replace("neighbor 198.51.100.0 as 64600", "neighbor 198.51.100.0 as 64601"));
    sh(g, "birdc configure");
    expect(step(g)).toBe(4);
    g.writeFile("r1", "/etc/bird/bird.conf", birdAB(200));
    sh(g, "birdc configure");
    expect(step(g)).toBe(5);
    expect(subjects(g).at(-1)).toBe("Re: Second upstream: prefer B");
    expect(sh(g, "ip route show dev eth2").output).toContain("8.0.0.0/4 via 198.51.100.2 dev eth2 proto bird metric 32");
  });
});

describe("day loop", () => {
  test("rack rent per day; transit billed on the first day of the month: A from day 1, B from the day it is cabled", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.endDay()).toMatchObject({ day: 2, cash: STARTING_CASH - COSTS.rack });
    expect(decodeState(g.save()).ledger.slice(1)).toEqual([{ day: 1, label: tx("ledger.rackRent", { rack: "Rack 1" }), amount: -50 }]);
    const h = stepTwoDone();
    sh(h, "traceroute 192.0.2.1");
    h.endDay();
    expect(h.financeView().contracts.map((c) => [c.counterparty, c.live])).toEqual([
      ["Upstream A", 1],
      ["Upstream B", 2],
    ]);
    while (h.view().day < 28) h.endDay();
    const cash = h.view().cash;
    const transit = 1110 + 1475;
    expect(h.financeView().forecast[0]!.cash).toBe(cash - COSTS.rack - transit);
    h.endDay();
    const f = h.financeView();
    // A carries about 300 Mbps in, within its commit (300 × $3.70); B carries nothing yet and bills 27 of 28 days of 300 × $5.10.
    expect(f.bills.map((b) => [b.counterparty, b.from, b.to, b.p95, b.total])).toEqual([
      ["Upstream A", 1, 28, 300, 1110],
      ["Upstream B", 2, 28, 0, 1475],
    ]);
    expect(h.view().cash).toBe(cash - COSTS.rack - transit);
    expect(f.pnl[0]).toEqual({ month: 1, revenue: 0, costs: 28 * COSTS.rack + transit, net: -(28 * COSTS.rack + transit) });
  });

  test("bankruptcy ends the game: the day loop stops", () => {
    const g = createGame();
    g.newGame(1);
    const s = decodeState(g.save());
    s.cash = -1_000_000;
    g.load(encodeState(s));
    expect(g.skipDays(40)).toMatchObject({ day: 31, gameOver: true });
    expect(english(g.view().mail.at(-1)!.subject)).toBe("We are bankrupt");
    expect(g.endDay().day).toBe(31);
    expect(g.skipDays(5).day).toBe(31);
    expect(g.financeView().gameOver).toEqual({ day: 31, reason: tx("gameOver.cash", { days: 30 }) });
  });

  test("skipDays stops on new mail", () => {
    const g = stepTwoDone();
    expect(g.skipDays(5).day).toBe(6);
    sh(g, "traceroute 192.0.2.1");
    expect(g.skipDays(5).day).toBe(7);
  });
});

describe("saves", () => {
  test("codec round trip keeps bigints and the game continues after load", () => {
    const g = stepTwoDone();
    const data = g.save();
    expect(data).toContain('{"$bigint":');
    const s = decodeState(data);
    expect(typeof s.world.devices[0]!.applied!.interfaces.find((i) => i.name === "eth1")!.addrs[1]!.addr).toBe("bigint");
    expect(encodeState(s)).toBe(data);
    const h = createGame();
    expect(h.load(data)).toEqual(g.view());
    expect(sh(h, "birdc show protocols").output).toMatch(/upstream_a\s+BGP\s+---\s+up/);
    sh(h, "traceroute 192.0.2.1");
    expect(step(h)).toBe(4);
  });

  test("a file containing a $bigint-looking string survives", () => {
    const g = createGame();
    g.newGame(1);
    g.writeFile("r1", "/root/notes.txt", '{"$bigint":"5"}');
    const h = createGame();
    h.load(g.save());
    expect(h.readFile("r1", "/root/notes.txt")).toBe('{"$bigint":"5"}');
  });

  test("bad saves are refused", () => {
    expect(() => decodeState("nope")).toThrow("not a bgp-tycoon save");
    expect(() => decodeState('{"version":99}')).toThrow("save version 99 is not supported");
    expect(() => decodeState('{"version":1}')).toThrow("save version 1 is not supported");
    expect(() => decodeState(`{"version":${STATE_VERSION}}`)).toThrow("save is incomplete");
  });

  test("damaged worlds are refused and a failed load keeps the current game", () => {
    const good = encodeState(newState(3));
    const damage = (f: (s: Record<string, any>) => void): string => {
      const s = JSON.parse(good);
      f(s);
      return JSON.stringify(s);
    };
    const cases: [string, (s: Record<string, any>) => void][] = [
      ["topology is malformed", (s) => (s.world.topology = null)],
      ["a topology device is malformed", (s) => (s.world.topology.devices[0].ifaces = "eth1")],
      ["a topology link is malformed", (s) => delete s.world.topology.links[0].a],
      ["no player devices", (s) => (s.world.devices = [])],
      ["device r1 has a malformed file system", (s) => (s.world.devices[0].fs["/etc/hostname"] = 7)],
      ["device r1 has a malformed running config", (s) => (s.world.devices[0].applied = "up")],
      ["an AI device is malformed", (s) => (s.world.ai[0].config = null)],
      ["a mail message is malformed", (s) => (s.mail[0].read = "no")],
      ["the datacenter state is malformed", (s) => (s.dc.cables = null)],
      ["the remote hands stream is malformed", (s) => (s.rng.remoteHands = {})],
      ["the scenario step is malformed", (s) => (s.scenario.step = 11)],
      ["the scenario is malformed", (s) => (s.scenario.hit = null)],
      ["the scenario is malformed", (s) => (s.scenario.maintenanceDay = "soon")],
      ["a remote hands ticket is malformed", (s) => s.tickets.push({ id: "rh1", action: null, dueDay: 2, done: false, wrong: null })],
      ["an order is malformed", (s) => s.orders.push({ id: "o1", dc: "city1", lines: [{ qty: 1 }], total: 1, dueDay: 4, delivered: false })],
      ["a maintenance window is malformed", (s) => s.maintenance.push({ rack: "rack1", feed: "C", day: 5 })],
    ];
    const g = createGame();
    g.newGame(1);
    sh(g, "cd /etc");
    const before = g.save();
    for (const [problem, f] of cases) expect(() => g.load(damage(f))).toThrow(`save is damaged: ${problem}`);
    // A save that decodes but whose world cannot be built is refused without switching either.
    expect(() => g.load(damage((s) => (s.world.topology.links[0].a.dev = "nowhere")))).toThrow();
    expect(g.save()).toBe(before);
    expect(sh(g, "pwd").output).toBe("/etc");
  });
});
