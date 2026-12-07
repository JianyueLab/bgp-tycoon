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

describe("RPKI cache loss and route limits in the game", () => {
  test("a lost cache's ROAs stay for the rest of the day and expire overnight; a longer expire survives a night", () => {
    const { g, r1 } = validating();
    const n = namesOf(g);
    const own = roaText(n.prefix4, parsePrefix(n.prefix4)!.len, n.asn);
    const conf = g.readFile(r1, "/etc/bird/bird.conf")!;
    // Blackhole the cache: the session drops, the router keeps what it had.
    const block = `protocol static rtr_block { ipv4; route ${rtrAddress(kit(g).a).v4}/32 blackhole; }\n`;
    apply(g, r1, { "/etc/bird/bird.conf": conf + block });
    expect(run(g, r1, "birdc show protocols rpki1")).not.toContain("Established");
    expect(run(g, r1, "birdc show route table r4")).toContain(own);
    expect(run(g, r1, "birdc show protocols all rpki1")).toContain("Serial number:    1");
    g.endDay();
    expect(run(g, r1, "birdc show route table r4")).not.toContain(own);
    expect(run(g, r1, "birdc show protocols all rpki1")).toContain("Serial number:    ---");
    // Up again, then lost with a two-day expire: the ROAs outlive one night, not two.
    apply(g, r1, { "/etc/bird/bird.conf": conf.replace(`port ${RTR_PORT};`, `port ${RTR_PORT};\n  expire 172800;`) });
    expect(run(g, r1, "birdc show route table r4")).toContain(own);
    apply(g, r1, { "/etc/bird/bird.conf": conf.replace(`port ${RTR_PORT};`, `port ${RTR_PORT};\n  expire 172800;`) + block });
    g.endDay();
    expect(run(g, r1, "birdc show route table r4")).toContain(own);
    g.endDay();
    expect(run(g, r1, "birdc show route table r4")).not.toContain(own);
  });

  test("an import limit blocks the excess routes and BIRD logs it once", () => {
    const g = m1Done(3);
    const k = kit(g);
    apply(g, k.r1, { "/etc/bird/bird.conf": k.birdA().replace("ipv4 { import all;", "ipv4 { import all; import limit 1 action block;") });
    expect(run(g, k.r1, "birdc show protocols all")).toContain("Import limit:   1 [HIT]");
    const line = `<WARN> Protocol ${namesOf(g).upstreams[0]!.id} hits route import limit (1), action: block`;
    const log = () => g.readFile(k.r1, "/var/log/bird.log")!.split("\n");
    expect(log()).toContain(line);
    g.endDay();
    expect(log().filter((l) => l === line)).toHaveLength(1);
  });

  test("a disable limit keeps the protocol down through a night until birdc enable or any birdc configure", () => {
    const g = m1Done(3);
    const k = kit(g);
    const up = namesOf(g).upstreams[0]!.id;
    const conf = k.birdA().replace("ipv4 { import all;", "ipv4 { import all; import limit 1;");
    apply(g, k.r1, { "/etc/bird/bird.conf": conf });
    const row = () => run(g, k.r1, `birdc show protocols ${up}`);
    const log = () => g.readFile(k.r1, "/var/log/bird.log")!.split("\n");
    const shutdowns = () => log().filter((l) => l === `<WARN> ${up}: Route limit exceeded, shutting down`).length;
    expect(row()).toMatch(/down +00:00:00 +Automatic shutdown: Route limit exceeded/);
    expect(shutdowns()).toBe(1);
    // A night changes nothing.
    g.endDay();
    expect(row()).toContain("down");
    expect(shutdowns()).toBe(1);
    // Enabled, it comes up, still gets too many routes and goes down again.
    expect(run(g, k.r1, `birdc enable ${up}`)).toContain(`${up}: enabled`);
    expect(row()).toContain("down");
    expect(shutdowns()).toBe(2);
    expect(log()).toContain(`<INFO> Enabling protocol ${up}`);
    // The same file again: BIRD 2.15 restarts a down protocol on every configure, so it trips once more.
    expect(run(g, k.r1, "birdc configure")).toContain("Reconfigured");
    const at = log().lastIndexOf("<INFO> Reconfiguring");
    expect(log().slice(at, at + 3)).toEqual(["<INFO> Reconfiguring", `<INFO> Enabling protocol ${up}`, "<INFO> Reconfigured"]);
    expect(shutdowns()).toBe(3);
    // A higher limit brings it back for good.
    apply(g, k.r1, { "/etc/bird/bird.conf": conf.replace("import limit 1;", "import limit 1000;") });
    expect(row()).toMatch(/up +09:00:00 +Established/);
    expect(run(g, k.r1, `birdc enable ${up}`)).toContain(`${up}: already enabled`);
  });

  test("a restart limit flaps: down for the day, cycling all night, back once under the limit", () => {
    const g = m1Done(3);
    const k = kit(g);
    const up = namesOf(g).upstreams[0]!.id;
    const conf = k.birdA().replace("ipv4 { import all;", "ipv4 { import all; import limit 1 action restart;");
    apply(g, k.r1, { "/etc/bird/bird.conf": conf });
    const hits = () => g.readFile(k.r1, "/var/log/bird.log")!.split("\n").filter((l) => l === `<WARN> Protocol ${up} hits route import limit (1), action: restart`).length;
    expect(run(g, k.r1, `birdc show protocols ${up}`)).toMatch(/start +00:00:00 +Idle +Automatic shutdown: Route limit exceeded/);
    expect(run(g, k.r1, `birdc show protocols all ${up}`)).toContain("Error wait:       30.000/60");
    expect(hits()).toBe(1);
    g.endDay();
    // A night of 60, 120, 240 and 300 s waits: 480 more trips; the log keeps its last 200 lines.
    expect(hits()).toBe(100);
    expect(run(g, k.r1, `birdc show protocols all ${up}`)).toContain("Error wait:       30.000/60");
    expect(decodeState(g.save()).bgpLimits).toEqual([{ dev: k.r1, name: up, flaps: 481, down: expect.objectContaining({ action: "restart", trips: 481 }) }]);
    apply(g, k.r1, { "/etc/bird/bird.conf": conf.replace("import limit 1 ", "import limit 1000 ") });
    expect(run(g, k.r1, `birdc show protocols ${up}`)).toContain("Established");
    expect(decodeState(g.save()).bgpLimits).toEqual([{ dev: k.r1, name: up, flaps: 481, down: null }]);
  });

  test("disable after error: a restart limit logs its trip, then keeps the protocol down until birdc enable", () => {
    const g = m1Done(3);
    const k = kit(g);
    const up = namesOf(g).upstreams[0]!.id;
    apply(g, k.r1, { "/etc/bird/bird.conf": k.birdA().replace("ipv4 { import all;", "disable after error; ipv4 { import all; import limit 1 action restart;") });
    const count = (line: string) => g.readFile(k.r1, "/var/log/bird.log")!.split("\n").filter((l) => l === line).length;
    const hit = `<WARN> Protocol ${up} hits route import limit (1), action: restart`;
    const shutdown = `<WARN> ${up}: Route limit exceeded, shutting down`;
    expect(run(g, k.r1, `birdc show protocols ${up}`)).toMatch(/down +00:00:00 +Automatic shutdown: Route limit exceeded/);
    expect([count(hit), count(shutdown)]).toEqual([1, 1]);
    // Disabled, it no longer waits to restart: the trip is counted, not held.
    expect(decodeState(g.save()).bgpLimits).toEqual([{ dev: k.r1, name: up, flaps: 1, down: null }]);
    // Enabled the same day, it still gets too many routes: one more trip, disabled again.
    run(g, k.r1, `birdc enable ${up}`);
    expect(run(g, k.r1, `birdc show protocols ${up}`)).toMatch(/down +09:00:00 +Automatic shutdown: Route limit exceeded/);
    expect([count(hit), count(shutdown)]).toEqual([2, 2]);
    expect(decodeState(g.save()).bgpLimits).toEqual([{ dev: k.r1, name: up, flaps: 2, down: null }]);
    // A night changes nothing.
    g.endDay();
    expect(run(g, k.r1, `birdc show protocols ${up}`)).toContain("down");
    expect(count(shutdown)).toBe(2);
  });
});
