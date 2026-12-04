/** M4 Task 3: the game side of `vendor-x` devices: CLI sessions and the morning rollback of unconfirmed commits. */
import { tx } from "@bgp-tycoon/i18n";
import { vxMorning, type VxDevice } from "@bgp-tycoon/persona";
import { send } from "./mail.ts";
import { ACQ_USER, acqReadOnly } from "./acq/index.ts";
import type { GameState, PlayerDevice } from "./state.ts";

/**
 * A persona view of a player device: shares its `vx` state, so CLI changes land in the game state; the caller
 * copies `applied` back after a command. M7: an acquisition target's router logs in as the read-only due-diligence
 * account until ownership transfers.
 */
export function vxDevice(s: GameState, d: PlayerDevice): VxDevice {
  if (!d.vx) throw new Error(`${d.id} is not a vendor-x device`);
  const dev: VxDevice = { hostname: d.hostname, model: s.dc.devices.find((x) => x.id === d.id)?.model ?? "vx-edge", state: d.vx, applied: d.applied, fs: d.fs };
  return acqReadOnly(s, d.id) ? { ...dev, user: ACQ_USER, readOnly: true } : dev;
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
      from: tx("sender.named", { name: d.hostname, address: `noc@${d.hostname}` }),
      subject: tx("mail.vxRollback.subject", { dev: d.id }),
      body: tx("mail.vxRollback.body", { host: d.hostname }),
    });
  }
  return changed;
}
