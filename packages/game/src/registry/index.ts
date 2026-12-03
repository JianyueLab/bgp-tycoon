import { tx } from "@bgp-tycoon/i18n";
import type { Af } from "@bgp-tycoon/net";
import { byCast } from "../cast.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { regenerateFilters } from "./filters.ts";
import { addRoa, addRoute, apply, removeRoa, removeRoute, reply, rirMorning, setAsSetMembers, type Result } from "./registry.ts";

export * from "./registry.ts";
export { irrImportPolicy, regenerateFilters } from "./filters.ts";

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
      r = removeRoa(reg, a) ? { ok: true, value: null } : { ok: false, error: tx("error.rir.noRoa") };
      break;
    case "addRoute":
      r = addRoute(reg, a);
      break;
    case "removeRoute":
      r = removeRoute(reg, a) ? { ok: true, value: null } : { ok: false, error: tx("error.rir.noRoute") };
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
        subject: tx("mail.rir.approved.subject", { app: app.id, af: app.af, prefix: app.prefix ?? "" }),
        ...byCast(state, "hostmaster", tx("mail.rir.approved.body", { app: app.id, prefix: app.prefix ?? "", asn: state.registry.asn, route: app.af === 6 ? "route6" : "route" })),
      });
    } else {
      send(state, {
        thread: `rir-${app.id}`,
        subject: tx("mail.rir.info.subject", { app: app.id }),
        ...byCast(state, "hostmaster", tx("mail.rir.info.body", { app: app.id, af: app.af, len: app.len, block: app.af === 4 ? 24 : 48 })),
      });
    }
  }
}
