/** The engine methods behind the Browser's RIR, supplier and IX portals. */
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { Af } from "@bgp-tycoon/net";
import { TRANSIT, type Quote } from "./finance/index.ts";
import { MIN_JUSTIFICATION, registryAct, RIR_LENS, RIR_POOLS, rov, type Allocation, type Application, type AsSet, type Holder, type RegistryAction, type Roa, type RouteObject, type RovStatus } from "./registry/index.ts";
import type { GameState } from "./state.ts";
import { isCabled } from "./world.ts";
import type { UpstreamSpec, WorldNames } from "./world/names.ts";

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
  label: "A" | "B";
  /** The counterparty name on its contracts and bills. */
  name: string;
  asn: number;
  /** Browser address of its portal. */
  site: string;
  quote: Quote;
  cabled: boolean;
}

/** One IX member as the IX portal lists it. */
export interface IxMember {
  name: string;
  asn: number;
  policy: "open" | "selective" | "restrictive";
  /** Whether it peers with the route servers. */
  routeServer: boolean;
  v4: string;
  v6: string;
}

/** The IX portal: the exchange, its route servers, members and port prices (read-only until the player has a port). */
export interface IxView {
  name: string;
  site: string;
  peeringLan4: string;
  peeringLan6: string;
  routeServers: { name: string; asn: number; v4: string; v6: string }[];
  members: IxMember[];
  ports: { speed: string; monthly: number; setup: number }[];
  /** Whether the player has a port. */
  member: boolean;
  /** Peering requests from members, oldest first (they arrive by mail). */
  requests: { day: number; name: string; asn: number }[];
}

/** Registry, supplier and IX methods of the engine (the desktop's `GameApi`). Each throws on a refused change. */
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
  ixView(): IxView;
}

/** IX port prices. */
const IX_PORTS = [
  { speed: "10G", monthly: 400, setup: 500 },
  { speed: "100G", monthly: 1800, setup: 1000 },
];

/** The IX member portal's address. */
export const ixSite = (n: WorldNames): string => `my.${n.ix.domain}`;
/** Host `k` of the IX peering LAN in each family. */
function lanHost(n: WorldNames, k: number): { v4: string; v6: string } {
  const [a, b, c] = n.ix.lan4.split(".");
  return { v4: `${a}.${b}.${c}.${k}`, v6: `${n.ix.lan6.replace(/\/64$/, "")}${k.toString(16)}:1` };
}

function ixView(s: GameState): IxView {
  const n = s.names;
  // The generator's peering request mails: thread `ix-<day>`, subject `mail.peering.subject` with the member's name.
  const names: string[] = [];
  const asnOf = (name: string) => n.ix.joiners.find((j) => j.name === name)?.asn ?? 0;
  const requests = s.mail.flatMap((m) => {
    const name = m.thread.startsWith("ix-") && m.subject.key === "mail.peering.subject" ? m.subject.params?.name : undefined;
    if (typeof name !== "string" || !name) return [];
    if (!names.includes(name)) names.push(name);
    return [{ day: m.day, name, asn: asnOf(name) }];
  });
  const joined = names.map((name) => ({ name, asn: asnOf(name), policy: "open" as const, routeServer: true }));
  const upstreams = n.upstreams.map((u) => ({ name: u.name, asn: u.asn, policy: u.policy, routeServer: false }));
  const members = [...upstreams, ...n.ix.members, ...joined].sort((a, b) => a.asn - b.asn).map((m, i) => ({ ...m, ...lanHost(n, 10 + i) }));
  const rs = (k: number) => {
    const [a, b, c] = n.ix.lan4.split(".");
    return { name: `rs${k}.${n.ix.domain}`, asn: n.ix.rsAsn, v4: `${a}.${b}.${c}.${k}`, v6: `${n.ix.lan6.replace(/\/64$/, "")}fffc:${k}` };
  };
  return { name: `${n.ix.name} (${n.ix.short})`, site: ixSite(n), peeringLan4: n.ix.lan4, peeringLan6: n.ix.lan6, routeServers: [rs(1), rs(2)], members, ports: IX_PORTS.map((p) => ({ ...p })), member: false, requests };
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
  /** Customers maintain their own objects. */
  const own = (holder: Holder | undefined, what: string) => {
    if (holder !== undefined && holder !== "self") throw new TextError(tx("error.rir.maintainedBy", { what, holder }));
  };
  return {
    registryView() {
      const s = current();
      const reg = s.registry;
      const maintainer = (h: Holder) => (h === "self" ? "you" : (s.business.customers.find((c) => c.id === h)?.name ?? h));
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
    roaRemove(prefix, maxLen, asn) {
      own(current().registry.roas.find((r) => r.prefix === prefix && r.maxLen === maxLen && r.asn === asn)?.holder, `the ROA for ${prefix}`);
      act({ kind: "removeRoa", prefix, maxLen, asn });
    },
    routeAdd: (prefix, origin) => act({ kind: "addRoute", prefix, origin }),
    routeRemove(prefix, origin) {
      own(current().registry.routes.find((r) => r.prefix === prefix && r.origin === origin)?.holder, `the route object for ${prefix}`);
      act({ kind: "removeRoute", prefix, origin });
    },
    asSetSet: (members) => act({ kind: "setAsSet", members }),
    suppliersView: () =>
      current().names.upstreams.map((u) => ({ label: u.label, name: u.name, asn: u.asn, site: supplierSite(u), quote: { ...TRANSIT[u.label] }, cabled: isCabled(current().world, u) })),
    ixView: () => ixView(current()),
  };
}
