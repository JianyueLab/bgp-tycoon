import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { golden, readText } from "../testing/golden.ts";
import { labNetwork, NET_FILES } from "../testing/network.ts";
import { newSession } from "./host.ts";
import { runShell } from "./shell.ts";

const DIR = join(import.meta.dir, "../golden/rpki");

/** `NET_FILES`' bird.conf with ROA tables, two caches on rema (one on the wrong port) and ROV on the upstream imports. */
export const RPKI_BIRD_CONF = `router id 203.0.113.1;

roa4 table r4;
roa6 table r6;

protocol device {}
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
