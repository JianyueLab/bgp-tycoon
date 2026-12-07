/**
 * M6: route limits that take BGP sessions down (BIRD `action restart|disable`, vendor-x `prefix-limit teardown`)
 * remember it across network computations, which have no clock of their own. Time inside a day stands still; each
 * morning a whole day has passed.
 * - BIRD `disable`: down until `birdc enable` or any successful `birdc configure` (BIRD 2.15 restarts a down protocol
 *   on every reconfiguration, changed or not).
 * - vendor-x `teardown idle-timeout forever`: down until `clear bgp neighbor`, whatever is committed.
 * - BIRD `restart`: down for its error wait (60–300 s), then it reconnects and trips again while the neighbour still
 *   sends too many. Inside a day it stays down; each morning it has cycled all night.
 * - vendor-x bare `teardown`: re-established a short time later, which the game counts as the next morning, once.
 * - vendor-x `teardown idle-timeout N`: down for N minutes, then the same.
 * A changed configuration (BIRD: any `birdc configure` with a changed file; vendor-x: the session's own) brings a
 * `restart` session back at once; `clear bgp neighbor` brings back any vendor-x session.
 */
import type { BgpLimitMemory, NetState } from "@bgp-tycoon/net";
import { BIRD_ERROR_WAIT, RUN_BIRD_CONF, RUN_BIRD_INCLUDE_DIR } from "@bgp-tycoon/persona";
import type { BgpLimitHeld, GameState } from "./state.ts";

const DAY_SECONDS = 86_400;

/** FNV-1a: a short fingerprint, so a save does not keep whole configurations. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/**
 * What brings a `restart` session back when it changes: for BIRD the whole running configuration (any `birdc
 * configure` with a changed file), for vendor-x the session's own configuration.
 */
function fingerprint(s: GameState, dev: string, name: string): string {
  const d = s.world.devices.find((x) => x.id === dev);
  if (!d) return "";
  if (d.persona === "linux-bird") {
    return hash(
      Object.keys(d.fs)
        // The configuration snapshots only: disabled protocols and start times are state, not configuration.
        .filter((k) => k === RUN_BIRD_CONF || k.startsWith(`${RUN_BIRD_INCLUDE_DIR}/`))
        .sort()
        .map((k) => `${k}\0${d.fs[k]}`)
        .join("\0"),
    );
  }
  const session = d.applied?.bgp?.sessions.find((x) => x.name === name) ?? null;
  return hash(JSON.stringify(session, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)));
}

/** Trips of a BIRD restart limit in `seconds` after trip number `trips`: each follows the error wait of the one before. */
function birdCycles(trips: number, seconds: number): number {
  const period = BIRD_ERROR_WAIT.reduce((a, b) => a + b, 0);
  let n = Math.floor(seconds / period) * BIRD_ERROR_WAIT.length;
  let left = seconds % period;
  for (let k = trips + n; left >= BIRD_ERROR_WAIT[(k - 1) % BIRD_ERROR_WAIT.length]!; k++, n++) left -= BIRD_ERROR_WAIT[(k - 1) % BIRD_ERROR_WAIT.length]!;
  return Math.max(1, n);
}

/** The route-limit memory for `computeNet`: which sessions stay down now, and how many trips a retry counts for. */
export function bgpLimitMemory(s: GameState): BgpLimitMemory[] {
  return s.bgpLimits.map((h): BgpLimitMemory => {
    const d = h.down;
    if (!d || (d.action === "restart" && d.conf !== fingerprint(s, h.dev, h.name))) return { dev: h.dev, name: h.name, flaps: h.flaps, down: null, hold: false };
    const elapsed = (s.day - d.day) * DAY_SECONDS;
    const hold = d.action === "disable" || (d.idle === null ? elapsed === 0 : elapsed < d.idle);
    // A bare vendor-x teardown has no modelled retry period: it comes back once a morning.
    const vx = s.world.devices.find((x) => x.id === h.dev)?.persona === "vendor-x";
    const cycles = hold ? 1 : d.idle === null ? (vx ? 1 : birdCycles(d.trips, elapsed)) : Math.max(1, Math.floor(elapsed / d.idle));
    return { dev: h.dev, name: h.name, flaps: h.flaps, down: { dir: d.dir, action: d.action, trips: d.trips }, hold, cycles };
  });
}

/**
 * Records, after each computation, the player's sessions' flap counts and those their limits keep down. A disabled
 * protocol (`birdc disable`, `disable after error`) is not waiting to restart: `birdc enable` starts it at once.
 */
export function syncBgpLimits(s: GameState, net: NetState): void {
  const next: BgpLimitHeld[] = [];
  for (const d of s.world.devices) {
    for (const ses of net.sessions) {
      if (ses.dev !== d.id) continue;
      const prev = s.bgpLimits.find((h) => h.dev === d.id && h.name === ses.name);
      const info = ses.info;
      const session = d.applied?.bgp?.sessions.find((x) => x.name === ses.name);
      if (info.code === "limit" && info.side === "local" && !(info.action === "restart" && session?.disabled)) {
        if (info.fresh === 0 && prev?.down) {
          next.push(prev);
          continue;
        }
        const limit = session?.families.find((f) => f.limits?.[info.dir])?.limits?.[info.dir];
        next.push({ dev: d.id, name: ses.name, flaps: ses.flaps, down: { dir: info.dir, action: info.action, trips: info.trips, day: s.day, idle: limit?.idle ?? null, conf: fingerprint(s, d.id, ses.name) } });
      } else if (ses.flaps > 0) next.push({ dev: d.id, name: ses.name, flaps: ses.flaps, down: null });
    }
  }
  s.bgpLimits = next;
}

/** `birdc enable NAME`: a protocol its limit disabled runs again. */
export function enableProtocol(s: GameState, dev: string, name: string): void {
  const h = s.bgpLimits.find((x) => x.dev === dev && x.name === name);
  if (h?.down?.action === "disable") h.down = null;
}

/** vendor-x `clear bgp neighbor`: a session its limit took down reconnects at once. */
export function clearSession(s: GameState, dev: string, name: string): void {
  const h = s.bgpLimits.find((x) => x.dev === dev && x.name === name);
  if (h) h.down = null;
}
