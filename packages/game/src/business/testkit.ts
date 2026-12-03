/** Scripted-player helpers for business tests: what a player types and clicks. Not used by the game itself. */
import { computeNet, type NetState, type RunningConfig } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import type { GameEngine } from "../engine.ts";
import type { GameState } from "../state.ts";
import { customerLink, customerResources, newCustomer } from "./customers.ts";
import type { WorldNames } from "../world/names.ts";
import { openEnquiry } from "./sales.ts";
import type { CustomerKind } from "./types.ts";

/** Runs `f` on a decoded copy of the game state and loads the result back (a test seam; sessions reset). */
export function edit<T>(g: GameEngine, f: (s: GameState) => T): T {
  const s = decodeState(g.save());
  const out = f(s);
  g.load(encodeState(s));
  return out;
}

/** A prospect's enquiry arrives today; returns the enquiry id. */
export function injectEnquiry(g: GameEngine, kind: CustomerKind, demandMbps: number, opts = { requestedDays: 15, requestedTermMonths: 12 }): string {
  return edit(g, (s) => openEnquiry(s, newCustomer(s, kind, demandMbps, 0), opts).id);
}

/** The network as the engine computes it. */
export function netOf(g: GameEngine): NetState {
  const s = decodeState(g.save());
  const configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  return computeNet(s.world.topology, configs);
}

/** Writes files and applies them; throws on a configuration error. */
export function applyConfig(g: GameEngine, dev: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) g.writeFile(dev, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) {
    const out = g.shell(dev, "kit", cmd).output;
    if (/error|not reloaded/i.test(out)) throw new Error(`${dev} ${cmd}: ${out}`);
  }
}

/** networkd file for customer `n`'s link on `iface`: the player's side of both link nets. */
export function customerNetwork(n: number, iface: string): string {
  const r = customerLink(n);
  return `[Match]\nName=${iface}\n\n[Network]\nAddress=${r.link4}\nAddress=${r.link6}\n`;
}

/**
 * BIRD sessions with customer `n`, one per family: import limited to its prefixes (or everything, with
 * `filter: false`), full table out.
 */
export function customerBird(names: WorldNames, n: number, opts: { filter: boolean } = { filter: true }): string {
  const r = customerResources(names, n);
  const imp = (p: string) => (opts.filter ? `import where net ~ [ ${p} ]` : "import all");
  return `
protocol bgp cust_c${n} {
  local as ${names.asn};
  neighbor ${r.peer4} as ${r.asn};
  ipv4 { ${imp(r.prefix4)}; export all; };
}

protocol bgp cust_c${n}_6 {
  local as ${names.asn};
  neighbor ${r.peer6} as ${r.asn};
  ipv6 { ${imp(r.prefix6)}; export all; };
}
`;
}

/** `filter announce` that also sends customers `ns`' prefixes upstream. */
export function announceWith(names: WorldNames, ns: readonly number[]): string {
  const nets = ns.flatMap((n) => [customerResources(names, n).prefix4, customerResources(names, n).prefix6]);
  return `filter announce { if source = RTS_STATIC then accept; ${nets.map((p) => `if net ~ [ ${p} ] then accept; `).join("")}reject; }`;
}
