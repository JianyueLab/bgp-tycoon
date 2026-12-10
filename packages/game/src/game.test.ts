import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "./codec.ts";
import { COSTS, STARTING_CASH } from "./day.ts";
import { STATE_VERSION } from "./state.ts";
import { createGame, newState, type GameEngine } from "./engine.ts";
import { kit, namesOf } from "./playkit.ts";
import { AGGREGATES, isCabled, playerAddrs } from "./world.ts";
import { DEFAULT_COMPANY, type UpstreamSpec } from "./world/names.ts";

/** The first story router of the loaded game. */
const r1 = (g: GameEngine) => namesOf(g).routers[0]!;
const ups = (g: GameEngine) => namesOf(g).upstreams as [UpstreamSpec, UpstreamSpec];
const sh = (g: GameEngine, line: string) => g.shell(r1(g), "t1", line);
const step = (g: GameEngine) => (decodeState(g.save()).scenario.step);
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));

/** Writes files through the editor path and applies them from the shell. */
function apply(g: GameEngine, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) g.writeFile(r1(g), path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) {
    const out = sh(g, cmd).output;
    if (/error|not reloaded/i.test(out)) throw new Error(`${cmd}: ${out}`);
  }
}

function stepTwoDone(): GameEngine {
  const g = createGame();
  g.newGame(7);
  const k = kit(g);
  apply(g, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() });
  return g;
}

describe("new game", () => {
  test("same seed, same world; another seed may be another city; the company is the player's", () => {
    expect(encodeState(newState(42))).toBe(encodeState(newState(42)));
    const cities = new Set(Array.from({ length: 20 }, (_, i) => newState(i).names.city));
    expect(cities.size).toBeGreaterThan(1);
    expect(newState(1).company).toBe(DEFAULT_COMPANY);
    expect(newState(1, "  Kestrel   Fibre ").company).toBe("Kestrel Fibre");
  });

  test("day 1: the first router, welcome and first upstream mail, it is cabled on eth1, the second is not, remote Internet behind each upstream", () => {
    const s = newState(1);
    const n = s.names;
    const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
    const r = n.routers[0]!;
    expect(s.day).toBe(1);
    expect(s.cash).toBe(STARTING_CASH);
    expect(s.world.devices.map((d) => [d.id, d.hostname, d.persona, d.applied])).toEqual([[r, `${r}.${n.domain}`, "linux-bird", null]]);
    expect(s.mail.map((m) => [m.thread, m.read])).toEqual([
      ["welcome", false],
      [`upstream-${a.id}`, false],
    ]);
    expect(english(s.mail[1]!.body)).toContain(a.link4);
    expect(english(s.mail[1]!.body)).toContain(playerAddrs(a).v6);
    expect(english(s.mail[1]!.body)).toContain(`AS${a.asn}`);
    expect(s.world.topology.links.filter((l) => l.a.dev === r).map((l) => [l.a.iface, l.b.dev])).toEqual([[a.playerIface, a.id]]);
    expect(isCabled(s.world, a)).toBe(true);
    expect(isCabled(s.world, b)).toBe(false);
    expect(s.world.ai.filter((d) => d.role === "upstream" || d.role === "remote").map((d) => [d.id, d.role])).toEqual([
      [a.id, "upstream"],
      [a.remote, "remote"],
      [b.id, "upstream"],
      [b.remote, "remote"],
    ]);
    // each remote originates the aggregates, prefixes only it announces, and the IX members' prefixes (their transit)
    for (const id of [a.remote, b.remote]) expect(s.world.ai.find((d) => d.id === id)!.config.originate).toHaveLength(AGGREGATES.length + 2 + 2 * s.names.ix.members.length);
    expect(s.scenario.step).toBe(2);
  });

  test("view lists the player's devices, mail and unread count", () => {
    const g = createGame();
    const v = g.newGame(3);
    expect(v).toMatchObject({ day: 1, cash: STARTING_CASH, alert: false, unreadMail: 2, devices: [{ id: r1(g), hostname: `${r1(g)}.${namesOf(g).domain}` }] });
    g.readMail(v.mail[0]!.id);
    expect(g.view().unreadMail).toBe(1);
  });

  test("calls before a game exists fail clearly", () => {
    expect(() => createGame().view()).toThrow("no game loaded");
  });
});

describe("shell, files and completion", () => {
  test("a session's HOSTNAME is the device's short host name", () => {
    const g = createGame();
    g.newGame(1);
    expect(sh(g, "set").output).toContain(`HOSTNAME=${r1(g).split(".")[0]}`);
  });

  test("empty line opens a session and returns the prompt; vi opens the editor with the device id", () => {
    const g = createGame();
    g.newGame(1);
    expect(sh(g, "")).toEqual({ output: "", effects: [], prompt: `root@${r1(g).split(".")[0]}:~# `, history: [] });
    expect(sh(g, "cd /etc/bird").prompt).toBe(`root@${r1(g).split(".")[0]}:/etc/bird# `);
    expect(sh(g, "vi bird.conf").effects).toEqual([{ kind: "openEditor", devId: r1(g), path: "/etc/bird/bird.conf", name: "bird.conf", readOnly: false, editor: "vim", cwd: "/etc/bird" }]);
    expect(sh(g, "nano /var/log/bird.log").effects).toEqual([{ kind: "openEditor", devId: r1(g), path: "/var/log/bird.log", name: "/var/log/bird.log", readOnly: true, editor: "nano", cwd: "/etc/bird" }]);
    // sessions are independent
    expect(g.shell(r1(g), "t2", "pwd").output).toBe("/root");
    const a = ups(g)[0];
    expect(() => g.shell(a.id, "t1", "pwd")).toThrow(`no device ${a.id}`);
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
    expect(g.readFile(r1(g), "/etc/hostname")).toBe(`${r1(g)}.${namesOf(g).domain}\n`);
    expect(g.readFile(r1(g), "/etc/nope")).toBeNull();
    g.writeFile(r1(g), "/etc/systemd/network/10-eth1.network", kit(g).ETH1_NETWORK);
    expect(sh(g, "ls /etc/systemd/network").output).toBe("10-eth1.network");
    expect(() => g.writeFile(r1(g), "/var/log/bird.log", "x")).toThrow("Read-only file system");
    expect(() => g.writeFile(r1(g), "/nope/file", "x")).toThrow("No such file or directory");
    expect(() => g.writeFile(r1(g), "/etc/bird", "x")).toThrow("Is a directory");
  });

  test("completion: commands, then paths relative to the session's directory", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.complete(r1(g), "t1", "bi")).toEqual(["birdc"]);
    expect(g.complete(r1(g), "t1", "cat /etc/b")).toEqual(["/etc/bird/"]);
    expect(g.complete(r1(g), "t1", "cat /etc/bird/")).toEqual(["/etc/bird/bird.conf"]);
    sh(g, "cd /etc");
    expect(g.complete(r1(g), "t1", "vi ho")).toEqual(["hostname"]);
    expect(g.complete(r1(g), "t1", "vi nowhere/x")).toEqual([]);
  });

  test("echo -n: the result says the output has no final newline", () => {
    const g = createGame();
    g.newGame(1);
    expect(sh(g, "echo -n hi")).toMatchObject({ output: "hi", noNewline: true });
    expect(sh(g, "echo hi")).not.toHaveProperty("noNewline");
  });

  test("later commands on a line see the network after an earlier apply", () => {
    const g = createGame();
    g.newGame(7);
    const k = kit(g);
    for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() })) g.writeFile(r1(g), path, text);
    const out = sh(g, "networkctl reload && birdc configure && birdc show protocols && ip -br addr").output;
    expect(step(g)).toBe(3);
    const after = sh(g, "birdc show protocols && ip -br addr").output;
    expect(after).toMatch(new RegExp(`${ups(g)[0].id}6\\s+BGP\\s+---\\s+up`));
    expect(out.endsWith(`\n${after}`)).toBe(true);
  });

  test("an editor stops the line; shellContinue runs the rest once it is closed; a new line drops it", () => {
    const g = createGame();
    g.newGame(7);
    const prompt = `root@${r1(g).split(".")[0]}:~# `;
    const r = sh(g, "nano /etc/bird/bird.conf && birdc configure");
    expect(r).toEqual({ output: "", effects: [{ kind: "openEditor", devId: r1(g), path: "/etc/bird/bird.conf", name: "/etc/bird/bird.conf", readOnly: false, editor: "nano", cwd: "/root" }], prompt, more: true, history: ["nano /etc/bird/bird.conf && birdc configure"] });
    g.writeFile(r1(g), "/etc/bird/bird.conf", kit(g).birdA());
    expect(g.shellContinue(r1(g), "t1").output).toContain("Reconfigured");
    expect(g.shellContinue(r1(g), "t1")).toEqual({ output: "", effects: [], prompt });
    expect(sh(g, "man ls; echo late").more).toBe(true);
    sh(g, "pwd");
    expect(g.shellContinue(r1(g), "t1")).toEqual({ output: "", effects: [], prompt });
  });

  test("a command that throws leaves the applied config and the story in step", () => {
    const g = createGame();
    g.newGame(7);
    const k = kit(g);
    for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() })) g.writeFile(r1(g), path, text);
    // An unknown locale makes `--help` throw: a stand-in for any bug in a command.
    g.setLocale("xx" as "en");
    expect(() => sh(g, "networkctl reload; birdc configure; ls --help")).toThrow();
    g.setLocale("en");
    expect(step(g)).toBe(3);
    expect(sh(g, "birdc show protocols").output).toMatch(new RegExp(`${ups(g)[0].id}6\\s+BGP\\s+---\\s+up`));
  });

  test("date and uptime follow the game clock; saves without install days load as racked on day 1", () => {
    const g = createGame();
    g.newGame(1);
    expect(sh(g, "date").output).toBe("Mon Jan  5 09:00:00 UTC 2026");
    expect(sh(g, "uptime").output).toBe(" 09:00:00 up 0 min,  1 user,  load average: 0.00, 0.01, 0.00");
    g.endDay();
    expect(sh(g, "date +%F").output).toBe("2026-01-06");
    const upOneDay = " 09:00:00 up 1 day, 0 min,  1 user,  load average: 0.00, 0.01, 0.00";
    expect(sh(g, "uptime").output).toBe(upOneDay);
    const saved = JSON.parse(g.save()) as { world: { devices: { installedDay?: number }[] } };
    expect(saved.world.devices[0]!.installedDay).toBe(1);
    for (const d of saved.world.devices) delete d.installedDay;
    const old = createGame();
    old.load(JSON.stringify(saved));
    expect(old.shell(r1(old), "t1", "uptime").output).toBe(upOneDay);
    saved.world.devices[0]!.installedDay = 0;
    expect(() => createGame().load(JSON.stringify(saved))).toThrow();
  });

  test("a device's sessions share one history; results carry all of it; history -c clears it", () => {
    const g = createGame();
    g.newGame(1);
    const P = `root@${r1(g).split(".")[0]}:~# `;
    sh(g, "");
    expect(sh(g, "echo one").history).toEqual(["echo one"]);
    expect(sh(g, "!!")).toEqual({ output: "echo one\none", effects: [], prompt: P, history: ["echo one", "echo one"] });
    expect(g.shell(r1(g), "t2", "").history).toEqual(["echo one", "echo one"]);
    expect(sh(g, "history -c")).toEqual({ output: "", effects: [], prompt: P, history: [] });
    expect(g.shell(r1(g), "t2", "history").output).toBe("    1  history");
  });

  test("cp -i asks through a prompt effect; shellAnswer goes on; Ctrl+C (null) drops the rest of the line with status 130", () => {
    const g = createGame();
    g.newGame(1);
    const P = `root@${r1(g).split(".")[0]}:~# `;
    sh(g, "echo a > a; echo b > b");
    const r = sh(g, "cp -i a b && echo copied");
    expect(r).toEqual({ output: "", effects: [{ kind: "prompt", text: "cp: overwrite 'b'? " }], prompt: P, history: ["echo a > a; echo b > b", "cp -i a b && echo copied"] });
    expect(g.shellAnswer(r1(g), "t1", "yes")).toEqual({ output: "copied", effects: [], prompt: P });
    expect(g.readFile(r1(g), "/root/b")).toBe("a\n");
    sh(g, "echo b > b; cp -i a b; echo next");
    expect(g.shellAnswer(r1(g), "t1", null)).toEqual({ output: "", effects: [], prompt: P });
    expect(sh(g, "echo $?").output).toBe("130");
    expect(g.readFile(r1(g), "/root/b")).toBe("b\n");
    // Nothing pending: an answer does nothing.
    expect(g.shellAnswer(r1(g), "t1", "y")).toEqual({ output: "", effects: [], prompt: P });
  });

  test("shellClose ends a session", () => {
    const g = createGame();
    g.newGame(1);
    sh(g, "cd /etc");
    g.shellClose(r1(g), "t1");
    expect(sh(g, "pwd").output).toBe("/root");
  });
  test("ssh from a device pushes a session; exit pops it and the rest of the line runs below; unknown hosts fail; shellClose ends every level", () => {
    const g = createGame();
    g.newGame(1);
    const id = r1(g);
    const name = g.view().devices.find((d) => d.id === id)!.hostname;
    const short = id.split(".")[0]!;
    const host = { devId: id, hostname: name };
    sh(g, "");
    sh(g, "cd /etc");
    expect(sh(g, `ssh root@${short}; echo back`)).toEqual({
      output: "",
      effects: [],
      prompt: `root@${short}:~# `,
      host,
      history: ["cd /etc", `ssh root@${short}; echo back`],
    });
    expect(sh(g, "pwd").output).toBe("/root");
    expect(sh(g, "exit")).toEqual({
      output: `logout\nConnection to ${name} closed.`,
      effects: [],
      prompt: `root@${short}:/etc# `,
      host,
      history: ["cd /etc", `ssh root@${short}; echo back`, "pwd", "exit"],
      more: true,
    });
    expect(g.shellContinue(id, "t1")).toEqual({ output: "back", effects: [], prompt: `root@${short}:/etc# ` });
    expect(sh(g, "ssh nowhere || echo failed $?")).toMatchObject({ output: "ssh: Could not resolve hostname nowhere: Name or service not known", more: true });
    expect(g.shellContinue(id, "t1").output).toBe("failed 255");
    sh(g, `ssh ${id}`);
    sh(g, "cd /var");
    g.shellClose(id, "t1");
    expect(sh(g, "pwd").output).toBe("/root");
    expect(sh(g, "exit").effects).toEqual([{ kind: "exit" }]);
  });
});

describe("M1 story through the shell", () => {
  test("step 2 → 3: both sessions with A up and A receives both prefixes", () => {
    const g = stepTwoDone();
    expect(step(g)).toBe(3);
    expect(subjects(g).at(-1)).toBe("Re: Welcome — sessions are up");
    expect(sh(g, "birdc show protocols").output).toMatch(new RegExp(`${ups(g)[0].id}6\\s+BGP\\s+---\\s+up`));
  });

  test("wrong configs keep step 2 open", () => {
    const cases: ((k: ReturnType<typeof kit>) => Record<string, string>)[] = [
      // wrong peer AS
      (k) => ({ "/etc/bird/bird.conf": k.birdA({ peerAs: k.a.asn + 1 }) }),
      // RFC 8212: nothing exported
      (k) => ({ "/etc/bird/bird.conf": k.birdA({ exportFilter: "none" }) }),
      // IPv4 only
      (k) => ({ "/etc/bird/bird.conf": k.birdA({ v6: false }) }),
    ];
    for (const files of cases) {
      const g = createGame();
      g.newGame(7);
      const k = kit(g);
      apply(g, { "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, ...files(k) });
      expect(step(g)).toBe(2);
      expect(g.view().mail).toHaveLength(2);
    }
    // the BGP config is fine but eth1 has no addresses yet
    const g = createGame();
    g.newGame(7);
    g.writeFile(r1(g), "/etc/bird/bird.conf", kit(g).birdA());
    expect(sh(g, "birdc configure").output).toContain("Reconfigured");
    expect(step(g)).toBe(2);
    expect(sh(g, "birdc show protocols").output).toContain("Socket: No route to host");
  });

  test("step 3 → 4: only a traceroute from the first router that reaches the first upstream's target", () => {
    const g = stepTwoDone();
    const [a, b] = ups(g);
    sh(g, "traceroute 198.18.0.1");
    sh(g, `ping ${a.target4}`);
    expect(step(g)).toBe(3);
    const tr = sh(g, `traceroute ${a.target4}`).output.split("\n");
    expect(tr).toHaveLength(3 + a.synthetic.length);
    expect(tr.map((l) => l.split(/\s+/)[2])).toEqual([a.target4, playerAddrs(a).peer4, ...a.synthetic.map(([ip]) => ip), a.target4]);
    expect(step(g)).toBe(4);
    expect(subjects(g).at(-1)).toBe("Re: Welcome — we are on the Internet");
    // B arrives the next morning
    expect(isCabled(decodeState(g.save()).world, b)).toBe(false);
    g.endDay();
    const s = decodeState(g.save());
    expect(isCabled(s.world, b)).toBe(true);
    expect(s.mail.slice(-2).map((m) => [m.day, m.thread])).toEqual([
      [2, `upstream-${b.id}`],
      [2, "redundancy"],
    ]);
  });

  test("traceroute fails before the upstream announces anything back", () => {
    const g = createGame();
    g.newGame(7);
    apply(g, { "/etc/systemd/network/10-eth1.network": kit(g).ETH1_NETWORK });
    expect(sh(g, `traceroute ${ups(g)[0].target4}`).output).toBe("connect: Network is unreachable");
  });

  test("step 4 → 5: both upstreams up and B preferred by local-pref; wrong configs keep it open", () => {
    const g = stepTwoDone();
    const k = kit(g);
    sh(g, `traceroute ${k.a.target4}`);
    g.endDay();
    g.writeFile(k.r1, "/etc/systemd/network/20-eth2.network", k.ETH2_NETWORK);
    sh(g, "networkctl reload");
    for (const [prefB, prefA] of [
      [null, null],
      [100, null],
      [200, 300],
    ] as const) {
      g.writeFile(k.r1, "/etc/bird/bird.conf", k.birdAB(prefB, prefA));
      expect(sh(g, "birdc configure").output).toContain("Reconfigured");
      expect(step(g)).toBe(4);
    }
    // B up but A down
    g.writeFile(k.r1, "/etc/bird/bird.conf", k.birdAB(200).replace(`neighbor ${playerAddrs(k.a).peer4} as ${k.a.asn}`, `neighbor ${playerAddrs(k.a).peer4} as ${k.a.asn + 1}`));
    sh(g, "birdc configure");
    expect(step(g)).toBe(4);
    g.writeFile(k.r1, "/etc/bird/bird.conf", k.birdAB(200));
    sh(g, "birdc configure");
    expect(step(g)).toBe(5);
    expect(subjects(g).at(-1)).toBe(`Re: Second upstream: prefer ${k.b.short}`);
    expect(sh(g, "ip route show dev eth2").output).toContain(`8.0.0.0/4 via ${playerAddrs(k.b).peer4} dev ${k.b.playerIface} proto bird metric 32`);
  });
});

describe("day loop", () => {
  test("rack rent per day; transit billed on the first day of the month: A from day 1, B from the day it is cabled", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.endDay()).toMatchObject({ day: 2, cash: STARTING_CASH - COSTS.rack });
    expect(decodeState(g.save()).ledger.slice(1)).toEqual([{ day: 1, label: tx("ledger.rackRent", { rack: namesOf(g).racks[0]! }), amount: -50 }]);
    const h = stepTwoDone();
    const [a, b] = ups(h);
    sh(h, `traceroute ${a.target4}`);
    h.endDay();
    expect(h.financeView().contracts.map((c) => [c.counterparty, c.live])).toEqual([
      [a.name, 1],
      [b.name, 2],
    ]);
    while (h.view().day < 28) h.endDay();
    const cash = h.view().cash;
    const transit = 1110 + 1475;
    expect(h.financeView().forecast[0]!.cash).toBe(cash - COSTS.rack - transit);
    h.endDay();
    const f = h.financeView();
    // A carries about 300 Mbps in, within its commit (300 × $3.70); B carries nothing yet and bills 27 of 28 days of 300 × $5.10.
    expect(f.bills.map((b) => [b.counterparty, b.from, b.to, b.p95, b.total])).toEqual([
      [a.name, 1, 28, 300, 1110],
      [b.name, 2, 28, 0, 1475],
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
    sh(g, `traceroute ${ups(g)[0].target4}`);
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
    expect(sh(h, "birdc show protocols").output).toMatch(new RegExp(`${ups(h)[0].id}\\s+BGP\\s+---\\s+up`));
    sh(h, `traceroute ${ups(h)[0].target4}`);
    expect(step(h)).toBe(4);
  });

  test("a file containing a $bigint-looking string survives", () => {
    const g = createGame();
    g.newGame(1);
    g.writeFile(r1(g), "/root/notes.txt", '{"$bigint":"5"}');
    const h = createGame();
    h.load(g.save());
    expect(h.readFile(r1(h), "/root/notes.txt")).toBe('{"$bigint":"5"}');
  });

  test("bad saves are refused", () => {
    expect(() => decodeState("nope")).toThrow("not a bgp-tycoon save");
    expect(() => decodeState('{"version":99}')).toThrow("save version 99 is not supported");
    expect(() => decodeState('{"version":1}')).toThrow("save version 1 is not supported");
    expect(() => decodeState(`{"version":${STATE_VERSION}}`)).toThrow("save is incomplete");
  });

  test("damaged worlds are refused and a failed load keeps the current game", () => {
    const good = encodeState(newState(3));
    const dev = newState(3).names.routers[0]!;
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
      [`device ${dev} has a malformed file system`, (s) => (s.world.devices[0].fs["/etc/hostname"] = 7)],
      [`device ${dev} has a malformed running config`, (s) => (s.world.devices[0].applied = "up")],
      ["an AI device is malformed", (s) => (s.world.ai[0].config = null)],
      ["a mail message is malformed", (s) => (s.mail[0].read = "no")],
      ["the datacenter state is malformed", (s) => (s.dc.cables = null)],
      ["the remote hands stream is malformed", (s) => (s.rng.remoteHands = {})],
      ["the scenario step is malformed", (s) => (s.scenario.step = 11)],
      ["the scenario is malformed", (s) => (s.scenario.hit = null)],
      ["the scenario is malformed", (s) => (s.scenario.maintenanceDay = "soon")],
      ["a remote hands ticket is malformed", (s) => s.tickets.push({ id: "rh1", action: null, dueDay: 2, done: false, wrong: null })],
      ["an order is malformed", (s) => s.orders.push({ id: "o1", dc: s.names.site, lines: [{ qty: 1 }], total: 1, dueDay: 4, delivered: false })],
      ["a maintenance window is malformed", (s) => s.maintenance.push({ rack: s.names.racks[0]!, feed: "C", day: 5 })],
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
