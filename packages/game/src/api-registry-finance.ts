/** The engine methods behind the Browser's RIR, supplier and IX portals. */
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { Af } from "@bgp-tycoon/net";
import { TRANSIT, type Quote } from "./finance/index.ts";
import { MIN_JUSTIFICATION, registryAct, RIR_LENS, RIR_POOLS, rov, type Allocation, type Application, type AsSet, type Holder, type RegistryAction, type Roa, type RouteObject, type RovStatus } from "./registry/index.ts";
import type { GameState } from "./state.ts";
import { isCabled, UPSTREAMS } from "./world.ts";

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

const IX_SITE = "my.city1-ix.net";

/** City1-IX: route servers and the members other than the upstreams (which come from the world). */
export const IX = {
  name: "City1-IX",
  peeringLan4: "185.0.10.0/24",
  peeringLan6: "2001:7f8:a10::/64",
  routeServers: [
    { name: "rs1.city1-ix.net", asn: 65500, v4: "185.0.10.1", v6: "2001:7f8:a10::fffc:1" },
    { name: "rs2.city1-ix.net", asn: 65500, v4: "185.0.10.2", v6: "2001:7f8:a10::fffc:2" },
  ],
  members: [
    { name: "Metro Fibre", asn: 65010, policy: "open", routeServer: true },
    { name: "CloudNorth", asn: 65020, policy: "open", routeServer: true },
    { name: "City1 University", asn: 65030, policy: "selective", routeServer: true },
    { name: "StreamBox CDN", asn: 65040, policy: "open", routeServer: false },
  ] as const,
  ports: [
    { speed: "10G", monthly: 400, setup: 500 },
    { speed: "100G", monthly: 1800, setup: 1000 },
  ],
};

/** First ASN given to members that joined during the game (their peering request mails introduce them). */
const NEW_MEMBER_ASN = 65100;

function ixView(s: GameState): IxView {
  // The generator's peering request mails: thread `ix-<day>`, subject `mail.peering.subject` with the member's name.
  const names: string[] = [];
  const requests = s.mail.flatMap((m) => {
    const name = m.thread.startsWith("ix-") && m.subject.key === "mail.peering.subject" ? m.subject.params?.name : undefined;
    if (typeof name !== "string" || !name) return [];
    if (!names.includes(name)) names.push(name);
    return [{ day: m.day, name, asn: NEW_MEMBER_ASN + names.indexOf(name) }];
  });
  const joined = names.map((name, i) => ({ name, asn: NEW_MEMBER_ASN + i, policy: "open" as const, routeServer: true }));
  const upstreams = UPSTREAMS.map((u) => ({ name: `Upstream ${u.label}`, asn: u.asn, policy: u.label === "A" ? ("selective" as const) : ("restrictive" as const), routeServer: false }));
  const members = [...upstreams, ...IX.members, ...joined].sort((a, b) => a.asn - b.asn).map((m, i) => ({ ...m, v4: `185.0.10.${10 + i}`, v6: `2001:7f8:a10::${(10 + i).toString(16)}:1` }));
  return { name: IX.name, site: IX_SITE, peeringLan4: IX.peeringLan4, peeringLan6: IX.peeringLan6, routeServers: IX.routeServers.map((r) => ({ ...r })), members, ports: IX.ports.map((p) => ({ ...p })), member: false, requests };
}

export const supplierSite = (label: "A" | "B"): string => `portal.upstream-${label.toLowerCase()}.net`;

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
      UPSTREAMS.map((u) => ({ label: u.label, name: `Upstream ${u.label}`, asn: u.asn, site: supplierSite(u.label), quote: { ...TRANSIT[u.label] }, cabled: isCabled(current().world, u) })),
    ixView: () => ixView(current()),
  };
}
