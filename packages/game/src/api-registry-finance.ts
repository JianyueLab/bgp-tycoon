/** The engine methods behind the Browser's RIR and supplier portals (the IX portal is `ix/`). */
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { Af } from "@bgp-tycoon/net";
import { TRANSIT, type Quote } from "./finance/index.ts";
import { MIN_JUSTIFICATION, registryAct, RIR_LENS, RIR_POOLS, rov, type Allocation, type Application, type AsSet, type Holder, type RegistryAction, type Roa, type RouteObject, type RovStatus } from "./registry/index.ts";
import type { GameState } from "./state.ts";
import { isCabled } from "./world.ts";
import { allUpstreams } from "./city/index.ts";
import type { UpstreamSpec } from "./world/names.ts";

/** A ROA with who maintains it as people read it: `you` or the customer's name. */
export interface RoaView extends Roa {
  maintainer: string;
}

/** An IRR route / route6 object with its RPKI origin validation and maintainer name. */
export interface RouteObjectView extends RouteObject {
  rov: RovStatus;
  maintainer: string;
}

/** What the RIR portal shows. */
export interface RegistryView {
  asn: number;
  allocations: Allocation[];
  applications: Application[];
  roas: RoaView[];
  routes: RouteObjectView[];
  asSet: AsSet;
  /** The application rules: allowed prefix lengths per family and the shortest justification. */
  lens: Record<Af, { min: number; max: number }>;
  pools: Record<Af, string>;
  minJustification: number;
}

/** A transit supplier's portal: its price list and whether its port is cabled. */
export interface SupplierView {
  /** Upstream id (`orderScrubbing`). */
  id: string;
  label: UpstreamSpec["label"];
  /** The counterparty name on its contracts and bills. */
  name: string;
  asn: number;
  /** Browser address of its portal. */
  site: string;
  quote: Quote;
  cabled: boolean;
}

/** Registry and supplier methods of the engine (the desktop's `GameApi`). Each throws on a refused change. */
export interface RegistryFinanceApi {
  registryView(): RegistryView;
  /** Applies for a prefix; the RIR answers by mail in 3–5 working days. */
  rirApply(af: Af, len: number, justification: string): Application;
  /** Answers a request for more information, optionally asking for another length. */
  rirReply(id: string, justification: string, len?: number): Application;
  roaAdd(prefix: string, maxLen: number, asn: number): Roa;
  roaRemove(prefix: string, maxLen: number, asn: number): void;
  routeAdd(prefix: string, origin: number): RouteObject;
  routeRemove(prefix: string, origin: number): void;
  /** Replaces the members of the player's as-set. */
  asSetSet(members: number[]): AsSet;
  suppliersView(): SupplierView[];
}

/** A transit supplier's portal address. */
export const supplierSite = (u: UpstreamSpec): string => `portal.${u.domain}`;

/**
 * `current` gives the loaded game; `changed` runs after IRR or ROA data changed the AI filters
 * (the engine recomputes the network).
 */
export function registryFinanceApi(current: () => GameState, changed: () => void): RegistryFinanceApi {
  const act = <T>(a: RegistryAction): T => {
    const r = registryAct(current(), a);
    if (!r.ok) throw new TextError(r.error);
    if (a.kind !== "apply" && a.kind !== "reply") changed();
    return structuredClone(r.value) as T;
  };
  /** Customers maintain their own route objects (ROAs for their space the player signs as sponsoring LIR). */
  const own = (holder: Holder | undefined, what: string) => {
    if (holder !== undefined && holder !== "self") throw new TextError(tx("error.rir.maintainedBy", { what, holder }));
  };
  return {
    registryView() {
      const s = current();
      const reg = s.registry;
      const maintainer = (h: Holder) => (h === "self" ? "you" : (s.business.customers.find((c) => c.id === h)?.name ?? s.acq?.customers.find((c) => c.id === h)?.name ?? h));
      return structuredClone({
        asn: reg.asn,
        allocations: reg.allocations,
        applications: reg.applications,
        roas: reg.roas.map((r) => ({ ...r, maintainer: maintainer(r.holder) })),
        routes: reg.routes.map((r) => ({ ...r, rov: rov(reg, r.prefix, r.origin), maintainer: maintainer(r.holder) })),
        asSet: reg.asSet,
        lens: { 4: { min: RIR_LENS[4].min, max: RIR_LENS[4].max }, 6: { min: RIR_LENS[6].min, max: RIR_LENS[6].max } },
        pools: RIR_POOLS,
        minJustification: MIN_JUSTIFICATION,
      });
    },
    rirApply: (af, len, justification) => act({ kind: "apply", af, len, justification }),
    rirReply: (id, justification, len) => act({ kind: "reply", id, justification, ...(len !== undefined && { len }) }),
    roaAdd: (prefix, maxLen, asn) => act({ kind: "addRoa", prefix, maxLen, asn }),
    // The player signs customers' ROAs as their sponsoring LIR, so it may remove them too.
    roaRemove: (prefix, maxLen, asn) => act({ kind: "removeRoa", prefix, maxLen, asn }),
    routeAdd: (prefix, origin) => act({ kind: "addRoute", prefix, origin }),
    routeRemove(prefix, origin) {
      own(current().registry.routes.find((r) => r.prefix === prefix && r.origin === origin)?.holder, `the route object for ${prefix}`);
      act({ kind: "removeRoute", prefix, origin });
    },
    asSetSet: (members) => act({ kind: "setAsSet", members }),
    suppliersView: () =>
      allUpstreams(current()).map((u) => ({ id: u.id, label: u.label, name: u.name, asn: u.asn, site: supplierSite(u), quote: { ...TRANSIT[u.label] }, cabled: isCabled(current().world, u) })),
  };
}
