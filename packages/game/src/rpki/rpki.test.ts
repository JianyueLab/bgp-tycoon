import { describe, expect, test } from "bun:test";
import { formatPrefix, parsePrefix } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { newState, type GameEngine } from "../engine.ts";
import { apply, kit, m1Done, namesOf } from "../playkit.ts";
import { addRoa } from "../registry/index.ts";
import { currentRoas, RTR_PORT, rtrAddress, worldRoas } from "./index.ts";

const roaText = (prefix: string, maxLen: number, asn: number) => `${formatPrefix(parsePrefix(prefix)!)}-${maxLen} AS${asn}`;

describe("RPKI feed", () => {
  test("day 1: every upstream's cache serves the registry's and other networks' ROAs on its remote's loopback", () => {
    const s = newState(5);
    const n = s.names;
    const own = parsePrefix(n.prefix4)!;
    for (const u of n.upstreams) {
      const remote = s.world.ai.find((d) => d.id === u.remote)!.config;
      expect(remote.rtrServer).toMatchObject({ port: RTR_PORT, serial: 1 });
      expect(remote.rtrServer!.roas).toEqual(currentRoas(s));
      expect(remote.interfaces.find((i) => i.name === "lo")!.addrs.map((a) => a.addr)).toContain(parsePrefix(`${rtrAddress(u).v4}/32`)!.addr);
    }
    const roas = currentRoas(s);
    expect(roas).toContainEqual({ prefix: own, maxLen: own.len, asn: n.asn });
    for (const r of worldRoas(n)) expect(roas).toContainEqual(r);
    // Upstreams sign their own prefixes; half the IX members sign theirs; the aggregates have no ROA.
    expect(worldRoas(n)).toHaveLength(2 * n.upstreams.length + 2 * Math.ceil(n.ix.members.length / 2));
    expect(roas.some((r) => r.prefix.len < 8)).toBe(false);
  });
});

/** M1 done, then r1 runs RPKI against the first upstream's cache and drops invalid IPv4 routes, keeping them filtered. */
function validating(): { g: GameEngine; r1: string } {
  const g = m1Done(3);
  const k = kit(g);
  const rtr = rtrAddress(k.a);
  const conf = `roa4 table r4;
roa6 table r6;
${k.birdA().replace("ipv4 { import all;", "ipv4 { import keep filtered; import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;")}
protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote ${rtr.v4} port ${RTR_PORT};
}
`;
  apply(g, k.r1, { "/etc/bird/bird.conf": conf });
  return { g, r1: k.r1 };
}

const run = (g: GameEngine, dev: string, cmd: string) => g.shell(dev, "t", cmd).output;

describe("RPKI in the game", () => {
  test("a router reaches its upstream's cache over BGP; a ROA created today reaches it tomorrow", () => {
    const { g, r1 } = validating();
    const n = namesOf(g);
    expect(run(g, r1, "birdc show protocols rpki1")).toContain("rpki1      RPKI       ---        up     00:00:00      Established");
    const own = parsePrefix(n.prefix4)!;
    expect(run(g, r1, "birdc show route table r4")).toContain(roaText(n.prefix4, own.len, n.asn));
    expect(run(g, r1, "birdc show protocols all rpki1")).toContain("Serial number:    1");
    // A second origin for our prefix (say, a customer we will announce it for).
    const asn = n.customers[0]!.asn;
    g.roaAdd(n.prefix4, own.len, asn);
    expect(run(g, r1, "birdc show route table r4")).not.toContain(roaText(n.prefix4, own.len, asn));
    g.endDay();
    expect(run(g, r1, "birdc show route table r4")).toContain(roaText(n.prefix4, own.len, asn));
    expect(run(g, r1, "birdc show protocols all rpki1")).toContain("Serial number:    2");
  });

  test("a route a published ROA makes invalid is filtered, and kept for show route filtered", () => {
    const { g, r1 } = validating();
    const n = namesOf(g);
    // An IX member without ROAs, reached through the upstream; someone else signs its prefix.
    const m = n.ix.members[1]!;
    const net = formatPrefix(parsePrefix(m.prefix4)!);
    expect(run(g, r1, "birdc show route")).toContain(`${net.padEnd(20)} unicast`);
    const s = decodeState(g.save());
    expect(addRoa(s.registry, { prefix: m.prefix4, maxLen: parsePrefix(m.prefix4)!.len, asn: 64999, holder: "test" }).ok).toBe(true);
    g.load(encodeState(s));
    expect(run(g, r1, "birdc show route filtered")).not.toContain(net);
    g.endDay();
    expect(run(g, r1, "birdc show route")).not.toContain(`${net.padEnd(20)} unicast`);
    expect(run(g, r1, "birdc show route filtered")).toContain(`${net.padEnd(20)} unicast [${n.upstreams[0]!.id}`);
    expect(run(g, r1, "birdc show protocols all")).toMatch(/Routes: +\d+ imported, 1 filtered, /);
  });
});
