import { replay, SIM_VERSION, type ActionLogEntry } from "@bgp-tycoon/sim";
import type { ReplayInput, WorkerResult } from "./replay.ts";

declare const self: Worker;

function run({ seed, actions, simVersion }: ReplayInput): WorkerResult {
  if (simVersion !== SIM_VERSION) {
    return { ok: false, code: "version_mismatch", message: `Sim version ${simVersion} does not match ${SIM_VERSION}` };
  }
  try {
    // Structure of `actions` is checked by `replay`; any throw means the log is invalid.
    const r = replay(seed, actions as ActionLogEntry[], simVersion);
    return { ok: true, score: r.score, hash: r.hash, endReason: r.state.endReason ?? "", ended: r.state.ended };
  } catch (err) {
    return { ok: false, code: "invalid_action", message: err instanceof Error ? err.message : String(err) };
  }
}

self.onmessage = (e: MessageEvent<ReplayInput>) => {
  self.postMessage(run(e.data));
};
