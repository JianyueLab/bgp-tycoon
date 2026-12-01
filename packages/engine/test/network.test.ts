import { describe, expect, test } from "bun:test";
import { bird2 } from "@bgp-tycoon/bird";
import { formatPrefix, ipAdd, type CompiledConfig, type IpAddr, type World } from "@bgp-tycoon/core";
import { computeNetwork, forward, generateWorld, type NetState } from "../src/index.ts";

/**
 * `computeNetwork` on generated worlds with every AI config compiled. Failures name the router and prefix or
 * session so they point at the generator (`src/world/configs/ai.ts`) or the engine.
 */
const SEEDS = Array.from({ length: 5 }, (_, k) => `net-${k}`);
const UNLOCKED = { locked: { rpki: false, communities: false } };
/** CI-safe bound; the target on the dev machine is 300 ms (spec "Scale target"). */
const MAX_MS = 1500;

function compileWorld(w: World): (CompiledConfig | null)[] {
  return w.routers.map((r) => (r.asn === w.playerAsn ? null : bird2.compile(r.configs, UNLOCKED).config));
}

const cases = SEEDS.map((seed) => {
  const world = generateWorld(seed);
  const configs = compileWorld(world);
  let net: NetState | null = null;
  return { seed, world, configs, net: () => (net ??= computeNetwork(world, configs)) };
});

const ai = (w: World) => w.routers.filter((r) => r.asn !== w.playerAsn);
const aiPrefixes = (w: World) => w.ases.filter((a) => a.asn !== w.playerAsn).flatMap((a) => [...a.blocks4, ...a.blocks6]);

for (const c of cases) {
  describe(`seed ${c.seed}`, () => {
    test("every AI config compiles", () => {
      expect(ai(c.world).filter((r) => c.configs[r.id] === null).map((r) => r.hostname)).toEqual([]);
    });

    test("every AI–AI BGP session is Established", () => {
      const net = c.net();
      const isAi = new Set(ai(c.world).map((r) => r.id));
      const failures = net.sessions
        .filter((s) => isAi.has(s.router) && (s.peerRouter === null || isAi.has(s.peerRouter)) && s.state !== "Established")
        .map((s) => `${c.world.routers[s.router]!.hostname} ${s.proto}: ${s.state} ${s.info}`);
      expect(failures).toEqual([]);
      expect(net.sessions.length).toBeGreaterThan(0);
    });

    test("every AI router has a FIB route for every AI prefix, both families", () => {
      const net = c.net();
      const prefixes = aiPrefixes(c.world);
      expect(new Set(prefixes.map((p) => p.af))).toEqual(new Set([4, 6]));
      const missing = ai(c.world).flatMap((r) => prefixes.filter((p) => !net.routers[r.id]!.fib[p.af].exact(p)).map((p) => `${r.hostname} ${formatPrefix(p)}`));
      expect(missing).toEqual([]);
    });

    test("forwarding from every AI router to the first host of every AI prefix is delivered", () => {
      const net = c.net();
      const failures: string[] = [];
      for (const r of ai(c.world)) {
        for (const p of aiPrefixes(c.world)) {
          const dst = ipAdd({ af: p.af, v: p.v } as IpAddr, 1);
          const f = forward(net, r.id, dst);
          if (f.outcome !== "delivered") failures.push(`${r.hostname} → ${formatPrefix(p)}: ${f.outcome} after ${f.hops.length} hops`);
        }
      }
      expect(failures.slice(0, 20)).toEqual([]);
    });

    test("no oscillating prefixes", () => {
      expect(c.net().oscillating.map(formatPrefix)).toEqual([]);
    });
  });
}

describe("performance and determinism", () => {
  test(`computeNetwork ≤ ${MAX_MS} ms (target 300 ms)`, () => {
    const c = cases[0]!;
    computeNetwork(c.world, c.configs);
    const times = [0, 1, 2].map(() => computeNetwork(c.world, c.configs).computeMs);
    console.log(`computeNetwork on ${c.seed} (${c.world.routers.length} routers): ${times.map((t) => t.toFixed(0)).join(" / ")} ms`);
    expect(Math.min(...times)).toBeLessThanOrEqual(MAX_MS);
  });

  test("two runs are deep-equal (ignoring computeMs)", () => {
    const c = cases[1]!;
    const view = (n: NetState) => ({
      sessions: n.sessions,
      oscillating: n.oscillating,
      routers: n.routers.map((r) => ({ ...r, fib: { 4: r.fib[4].entries(), 6: r.fib[6].entries() } })),
    });
    expect(view(computeNetwork(c.world, c.configs))).toEqual(view(computeNetwork(c.world, c.configs)));
  });
});
