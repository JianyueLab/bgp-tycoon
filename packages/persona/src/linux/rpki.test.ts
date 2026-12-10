import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { afOf, type NetMemory } from "@bgp-tycoon/net";
import { ip } from "@bgp-tycoon/net/lab";
import { golden, readText } from "../testing/golden.ts";
import { labNetwork, NET_FILES, VALIDATOR_ROAS } from "../testing/network.ts";
import { birdEvents } from "./birdlog.ts";
import { birdConfigure } from "./apply.ts";
import { newSession } from "./host.ts";
import { runShell } from "./shell.ts";

const DIR = join(import.meta.dir, "../golden/rpki");

/** `NET_FILES`' bird.conf with ROA tables, two caches on rema (one on the wrong port) and ROV on the upstream imports. */
export const RPKI_BIRD_CONF = `router id 203.0.113.1;

roa4 table r4;
roa6 table r6;

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 203.0.113.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }

protocol ospf v2 core { area 0 { interface "eth2"; interface "lo" { stub; }; }; }
protocol ospf v3 core6 { ipv6; area 0 { interface "eth2"; }; }

protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 192.0.2.1 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}

protocol rpki rpki2 {
  roa4 { table r4; };
  remote 192.0.2.1;
}

filter to_upstream { if source = RTS_STATIC then accept; reject; }

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 {
    import keep filtered;
    import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;
    export filter to_upstream;
  };
}
protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as 64600;
  ipv6 {
    import filter { if roa_check(r6) = ROA_INVALID then reject; accept; };
    export filter to_upstream;
  };
}
protocol bgp upstream_b { local as 64512; neighbor 198.51.100.2 as 64700; ipv4 { import all; export none; }; }
`;

describe("BIRD RPKI transcripts", () => {
  test("bird.txt", () => {
    const path = join(DIR, "bird.txt");
    const commands = readText(path)
      .split("\n")
      .filter((l) => l.startsWith("$ "))
      .map((l) => l.slice(2));
    const world = labNetwork();
    expect(world.host.fs["/etc/bird/bird.conf"]).toBe(NET_FILES["/etc/bird/bird.conf"]!);
    world.host.fs["/etc/bird/bird.conf"] = RPKI_BIRD_CONF;
    const session = newSession();
    let net = world.view();
    const out: string[] = [];
    for (const c of commands) {
      const res = runShell(world.host, session, c, net);
      out.push(`$ ${c}`, ...(res.output === "" ? [] : [res.output]));
      if (res.effects.some((e) => e.kind === "applied")) net = world.view();
    }
    const actual = `${out.join("\n")}\n`;
    expect(actual).toBe(golden(path, actual));
  });
});

/**
 * Runs the `$ ` lines of a transcript golden on the lab with `conf` as bird.conf; `birdc enable` releases a held
 * session, as the game does. `applied`: `conf` already runs before the first line.
 */
function transcript(name: string, conf: string, memory: NetMemory = {}, applied = false): void {
  const path = join(DIR, name);
  const commands = readText(path)
    .split("\n")
    .filter((l) => l.startsWith("$ "))
    .map((l) => l.slice(2));
  const world = labNetwork();
  world.host.fs["/etc/bird/bird.conf"] = conf;
  if (applied) birdConfigure(world.host, [], false);
  const session = newSession();
  let mem = memory;
  let net = world.view(mem);
  const out: string[] = [];
  for (const c of commands) {
    const res = runShell(world.host, session, c, net);
    out.push(`$ ${c}`, ...(res.output === "" ? [] : [res.output]));
    for (const e of res.effects) {
      if (e.kind === "enable" && mem.bgpLimits) mem = { ...mem, bgpLimits: mem.bgpLimits.map((m) => (m.name === e.proto ? { ...m, down: null, hold: false } : m)) };
    }
    if (res.effects.some((e) => e.kind === "applied" || e.kind === "enable")) net = world.view(mem);
  }
  const actual = `${out.join("\n")}\n`;
  expect(actual).toBe(golden(path, actual));
}

/** Route limits on the upstream sessions, two caches filling one table, and roa_check against a routing table. */
export const LIMITS_BIRD_CONF = `router id 203.0.113.1;

roa4 table r4;

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 203.0.113.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }

protocol ospf v2 core { area 0 { interface "eth2"; interface "lo" { stub; }; }; }
protocol ospf v3 core6 { ipv6; area 0 { interface "eth2"; }; }

protocol rpki rpki1 { roa4 { table r4; }; remote 192.0.2.1 port 3323; }
protocol rpki rpki3 { roa4 { table r4; }; remote 192.0.2.1 port 3323; }

filter to_upstream {
  if roa_check(master4, net, 64512) = ROA_INVALID then reject;
  if source = RTS_STATIC then accept;
  reject;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 {
    import keep filtered;
    import all;
    receive limit 10 action warn;
    import limit 3 action block;
    export filter to_upstream;
  };
}
protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as 64600;
  ipv6 { import all; import limit 1; export none; };
}
protocol bgp upstream_b { local as 64512; neighbor 198.51.100.2 as 64700; ipv4 { import all; export none; }; }
`;

describe("BIRD route limits", () => {
  test("limits.txt", () => transcript("limits.txt", LIMITS_BIRD_CONF));

  test("the log lines BIRD writes for the limits and the runtime error", () => {
    const world = labNetwork();
    world.host.fs["/etc/bird/bird.conf"] = LIMITS_BIRD_CONF;
    runShell(world.host, newSession(), "birdc configure", world.view());
    expect(birdEvents(world.host.applied, world.view())).toEqual({
      state: ["<WARN> Protocol upstream_a hits route import limit (3), action: block", "<ERR> filters, line 19: Table type must be either ROA4 or ROA6"],
      events: ["<WARN> Protocol upstream_a6 hits route import limit (1), action: disable", "<WARN> upstream_a6: Route limit exceeded, shutting down"],
      prints: [],
    });
  });

  test("a session held down from before logs nothing new; one tripped again after a night logs each trip", () => {
    const world = labNetwork();
    world.host.fs["/etc/bird/bird.conf"] = LIMITS_BIRD_CONF;
    runShell(world.host, newSession(), "birdc configure", world.view());
    const held = { dev: "r1", name: "upstream_a6", flaps: 1, down: { dir: "import" as const, action: "disable" as const, trips: 1 }, hold: true };
    expect(birdEvents(world.host.applied, world.view({ bgpLimits: [held] })).events).toEqual([]);
    world.host.fs["/etc/bird/bird.conf"] = LIMITS_BIRD_CONF.replace("import limit 1;", "import limit 1 action restart;");
    runShell(world.host, newSession(), "birdc configure", world.view());
    const night = { ...held, down: { ...held.down, action: "restart" as const }, hold: false, cycles: 3 };
    expect(birdEvents(world.host.applied, world.view({ bgpLimits: [night] })).events).toEqual(
      Array.from({ length: 3 }, () => ["<WARN> Protocol upstream_a6 hits route import limit (1), action: restart", "<WARN> upstream_a6: Route limit exceeded, shutting down"]).flat(),
    );
  });

  test("held.txt: a disabled protocol stays down until birdc enable", () => {
    const held = { dev: "r1", name: "upstream_a6", flaps: 1, down: { dir: "import" as const, action: "disable" as const, trips: 1 }, hold: true };
    transcript("held.txt", LIMITS_BIRD_CONF.replace("import limit 1;", "import limit 5;"), { bgpLimits: [held] }, true);
  });

  test("configure.txt: any birdc configure, the file unchanged, enables a protocol its limit disabled (BIRD 2.15 protos_commit)", () => {
    const held = { dev: "r1", name: "upstream_a6", flaps: 1, down: { dir: "import" as const, action: "disable" as const, trips: 1 }, hold: true };
    transcript("configure.txt", LIMITS_BIRD_CONF.replace("import limit 1;", "import limit 5;"), { bgpLimits: [held] }, true);
  });

  test("restart.txt: a restart limit waits its error wait, longer after each trip in a row", () => {
    const conf = LIMITS_BIRD_CONF.replace("import limit 1;", "import limit 1 action restart;");
    transcript("restart.txt", conf, { bgpLimits: [{ dev: "r1", name: "upstream_a6", flaps: 3, down: { dir: "import", action: "restart", trips: 3 }, hold: true }] });
  });
});

describe("birdc show route count on ROA tables", () => {
  test("networks count every ROA in the table, whichever cache is named", () => {
    const world = labNetwork();
    world.host.fs["/etc/bird/bird.conf"] = RPKI_BIRD_CONF;
    const session = newSession();
    runShell(world.host, session, "birdc configure", world.view());
    expect(runShell(world.host, session, "birdc show route table r4 count", world.view()).output).toBe("BIRD 2.15 ready.\n3 of 3 routes for 3 networks in table r4");
    // rpki2 is on the wrong port and supplied nothing.
    expect(runShell(world.host, session, "birdc show route protocol rpki2 count", world.view()).output).toBe("BIRD 2.15 ready.\n0 of 3 routes for 3 networks in table r4");
  });
});

describe("RPKI cache expiry", () => {
  test("stale.txt: a lost cache's ROAs stay until they expire", () => {
    const conf = RPKI_BIRD_CONF.replace("remote 192.0.2.1 port 3323;", "remote 192.0.2.99 port 3323;");
    const roas = VALIDATOR_ROAS.filter((r) => afOf(r.prefix.addr) === 4);
    transcript("stale.txt", conf, { rpkiCarry: [{ dev: "r1", name: "rpki1", remote: ip("192.0.2.99"), port: 3323, sessionId: 27341, serial: 11, roas, age: 1800 }] });
  });
});
