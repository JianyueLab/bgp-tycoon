import type { Af } from "@bgp-tycoon/net";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { regenerateFilters } from "./filters.ts";
import { addRoa, addRoute, apply, removeRoa, removeRoute, reply, rirMorning, setAsSetMembers, type Result } from "./registry.ts";

export * from "./registry.ts";
export { irrImportPolicy, regenerateFilters } from "./filters.ts";

const RIR = "RIR Hostmaster <hostmaster@rir.example>";

/** What the RIR portal can do. Every change to IRR or ROA data regenerates the AI filters. */
export type RegistryAction =
  | { kind: "apply"; af: Af; len: number; justification: string }
  | { kind: "reply"; id: string; justification: string; len?: number }
  | { kind: "addRoa"; prefix: string; maxLen: number; asn: number }
  | { kind: "removeRoa"; prefix: string; maxLen: number; asn: number }
  | { kind: "addRoute"; prefix: string; origin: number }
  | { kind: "removeRoute"; prefix: string; origin: number }
  | { kind: "setAsSet"; members: number[] };

export function registryAct(state: GameState, a: RegistryAction): Result<unknown> {
  const reg = state.registry;
  let r: Result<unknown>;
  switch (a.kind) {
    case "apply":
      r = apply(reg, state.day, a);
      break;
    case "reply":
      r = reply(reg, state.day, a.id, a);
      break;
    case "addRoa":
      r = addRoa(reg, a);
      break;
    case "removeRoa":
      r = removeRoa(reg, a) ? { ok: true, value: null } : { ok: false, error: "no such ROA" };
      break;
    case "addRoute":
      r = addRoute(reg, a);
      break;
    case "removeRoute":
      r = removeRoute(reg, a) ? { ok: true, value: null } : { ok: false, error: "no such route object" };
      break;
    case "setAsSet":
      r = setAsSetMembers(reg, a.members);
      break;
  }
  if (r.ok) regenerateFilters(state.world, reg);
  return r;
}

/** Morning: the RIR answers due applications by mail. */
export function registryMorning(state: GameState): void {
  for (const e of rirMorning(state.registry, state.day)) {
    const { app } = e;
    if (e.kind === "approved") {
      send(state, {
        thread: `rir-${app.id}`,
        from: RIR,
        subject: `[${app.id}] IPv${app.af} assignment approved: ${app.prefix}`,
        body: `Your request ${app.id} has been approved. ${app.prefix} is now registered to AS${state.registry.asn}.

Before announcing it, create a route${app.af === 6 ? "6" : ""} object and a ROA in the RIR portal:
upstreams and route servers build their prefix filters from IRR data and drop RPKI-invalid routes.

RIR Hostmaster`,
      });
    } else {
      send(state, {
        thread: `rir-${app.id}`,
        from: RIR,
        subject: `[${app.id}] More information needed`,
        body: `We cannot approve request ${app.id} (an IPv${app.af} /${app.len}) as submitted.

Please reply in the RIR portal with a fuller justification (what the addresses are for, at least
40 characters), or ask for a smaller block: we assign at most twice what you already hold plus one
block (/${app.af === 4 ? 24 : 48}).

RIR Hostmaster`,
      });
    }
  }
}
