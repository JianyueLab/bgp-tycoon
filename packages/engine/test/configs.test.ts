import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Router, World } from "@bgp-tycoon/core";
import { bird2, formatDiagnostic } from "@bgp-tycoon/bird";
import { generateWorld } from "../src/index.ts";

/**
 * Every generated AI `bird.conf` must be clean BIRD 2 for the game's dialect: no errors, no warnings.
 * Two configs are kept as golden files for review; `UPDATE_GOLDEN=1 bun test` rewrites them.
 */
const SEEDS = Array.from({ length: 10 }, (_, k) => `configs-${k}`);
const UNLOCKED = { locked: { rpki: false, communities: false } };
const GOLDEN = join(import.meta.dir, "golden");
const UPDATE = process.env.UPDATE_GOLDEN === "1";

const conf = (r: Router) => r.configs["bird.conf"] ?? "";
const aiRouters = (w: World) => w.routers.filter((r) => r.asn !== w.playerAsn);

for (const seed of SEEDS) {
  test(`seed ${seed}: every AI bird.conf compiles without diagnostics`, () => {
    const w = generateWorld(seed);
    const problems = aiRouters(w).flatMap((r) => {
      const res = bird2.compile({ "bird.conf": conf(r) }, UNLOCKED);
      const lines = res.diagnostics.map((d) => `${r.hostname}: ${formatDiagnostic(d)} [${d.severity} ${d.kind}]`);
      if (res.config === null && lines.length === 0) lines.push(`${r.hostname}: no config`);
      return lines;
    });
    expect(problems).toEqual([]);
  });
}

function golden(name: string, text: string): void {
  const path = join(GOLDEN, name);
  if (UPDATE) writeFileSync(path, text);
  else {
    if (!existsSync(path)) throw new Error(`missing ${path}; run UPDATE_GOLDEN=1 bun test`);
    expect(text).toBe(readFileSync(path, "utf8"));
  }
}

test("golden: a tier-1 route reflector and an eyeball router", () => {
  const w = generateWorld(SEEDS[0]!);
  const kind = (r: Router) => w.ases.find((a) => a.asn === r.asn)!.kind;
  const rr = w.routers.find((r) => kind(r) === "tier1" && conf(r).includes("rr client"));
  // An eyeball border router: it has eBGP sessions, i.e. a `protocol bgp` that is not an iBGP one.
  const eyeball = w.routers.find((r) => kind(r) === "eyeball" && /^protocol bgp (?!ibgp_)/m.test(conf(r)));
  if (rr === undefined || eyeball === undefined) throw new Error("seed has no tier-1 route reflector or eyeball router");
  golden("tier1-rr.conf", conf(rr));
  golden("eyeball.conf", conf(eyeball));
});
