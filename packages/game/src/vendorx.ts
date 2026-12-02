/** M4 Task 3: the game side of `vendor-x` devices: CLI sessions and the morning rollback of unconfirmed commits. */
import { vxMorning, type VxDevice } from "@bgp-tycoon/persona";
import { send } from "./mail.ts";
import type { GameState, PlayerDevice } from "./state.ts";

/**
 * A persona view of a player device: shares its `vx` state, so CLI changes land in the game state; the caller
 * copies `applied` back after a command.
 */
export function vxDevice(s: GameState, d: PlayerDevice): VxDevice {
  if (!d.vx) throw new Error(`${d.id} is not a vendor-x device`);
  return { hostname: d.hostname, model: s.dc.devices.find((x) => x.id === d.id)?.model ?? "vx-edge", state: d.vx, applied: d.applied, fs: d.fs };
}

/** Morning: rolls back each `commit confirmed` that was not confirmed by its last day, and says so by mail. */
export function vendorxMorning(s: GameState): boolean {
  let changed = false;
  for (const d of s.world.devices) {
    if (d.persona !== "vendor-x") continue;
    const dev = vxDevice(s, d);
    if (!vxMorning(dev, s.day)) continue;
    d.applied = dev.applied;
    changed = true;
    send(s, {
      thread: `vx-rollback-${d.id}`,
      from: `${d.hostname} <noc@${d.hostname}>`,
      subject: `${d.id}: commit confirmed was not confirmed, rolled back`,
      body: `The last commit on ${d.hostname} was a 'commit confirmed' that nobody confirmed in time.
The previous configuration is active again (rollback 1 holds the unconfirmed one).

To keep a change after 'commit confirmed', run 'commit' again before the deadline.`,
    });
  }
  return changed;
}
