/** `birdc show route export P all` shows routes as P's export filter leaves them, as BIRD 2 does. */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { BIRD_CONF, fixtureHost, stubNet } from "../testing/fixture.ts";
import { golden } from "../testing/golden.ts";
import { newSession } from "./host.ts";
import { runShell } from "./shell.ts";

const PATH = join(import.meta.dir, "../golden/birdc/export-filter.txt");

test("export filter attributes show in show route export: a BLACKHOLE-tagged static, plain routes elsewhere", () => {
  const host = fixtureHost();
  host.fs["/etc/bird/bird.conf"] = BIRD_CONF.replace(
    "export where source = RTS_STATIC;",
    "export filter { if net = 203.0.113.0/24 then { bgp_community.add((65535, 666)); bgp_large_community.add((64512, 666, 0)); } accept; };",
  );
  const s = newSession();
  const net = stubNet();
  const out: string[] = [];
  for (const c of ["birdc configure", "birdc show route export upstream_a all", "birdc show route export upstream_a", "birdc show route all for 203.0.113.0/24"]) {
    const res = runShell(host, s, c, net);
    out.push(`$ ${c}`, ...(res.output === "" ? [] : [res.output]));
  }
  const actual = `${out.join("\n")}\n`;
  expect(actual).toContain("\tBGP.community: (65535,666)");
  expect(actual).toBe(golden(PATH, actual));
});
