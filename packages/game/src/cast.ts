/**
 * The recurring cast (M5 plan decision 3). Names are data and stay the same in every language; roles, sender lines
 * and signatures are i18n keys (`cast.role.*`, `sender.person`, `cast.signature`), so each locale orders them its
 * own way. `voice` is guidance for whoever writes a character's mail.
 */
import { tx, type MessageKey, type Text } from "@bgp-tycoon/i18n";
import type { GameState } from "./state.ts";
import type { UpstreamSpec } from "./world/names.ts";

export type CastId =
  | "ceo"
  | "cto"
  | "finance"
  | "sales"
  | "intern"
  | "dcDuty"
  | "upstreamNoc"
  | "upstreamAm"
  | "ixOps"
  | "hostmaster"
  | "hostingCustomer"
  | "broadbandCustomer";

/** Where a character works: the player's company, the home datacenter, the main upstream, the IX, the RIR, or a recurring customer. */
export type CastOrg = "company" | "dc" | "upstream" | "ix" | "rir" | "hosting" | "eyeball";

export interface Character {
  id: CastId;
  name: string;
  org: CastOrg;
  /** Local part of the mail address. */
  mailbox: string;
  voice: string;
}

export const CAST: Readonly<Record<CastId, Character>> = {
  ceo: { id: "ceo", name: "Eleanor Whitfield", org: "company", mailbox: "eleanor", voice: "Big-picture and decisive; frames everything as strategy, asks for a clear recommendation and a number." },
  cto: { id: "cto", name: "Dana Okafor", org: "company", mailbox: "dana", voice: "Informal but polite; short paragraphs, numbered steps, trusts the player." },
  finance: { id: "finance", name: "Priya Raman", org: "company", mailbox: "priya", voice: "Precise and dry; leads with the number, then what it means." },
  sales: { id: "sales", name: "Tomás Reyes", org: "company", mailbox: "tomas", voice: "Upbeat, a little pushy; talks in deals and deadlines." },
  intern: { id: "intern", name: "Jun Park", org: "company", mailbox: "jun", voice: "Eager, apologetic, over-explains." },
  dcDuty: { id: "dcDuty", name: "Marta Kowalczyk", org: "dc", mailbox: "noc", voice: "Procedural; ticket numbers first, no small talk." },
  upstreamNoc: { id: "upstreamNoc", name: "Lars Eriksen", org: "upstream", mailbox: "noc", voice: "Terse NOC engineer; quotes prefixes and timestamps, expects the same back." },
  upstreamAm: { id: "upstreamAm", name: "Helen Achterberg", org: "upstream", mailbox: "provisioning", voice: "Friendly account manager; formal greetings, lists details in blocks." },
  ixOps: { id: "ixOps", name: "Kenji Mori", org: "ix", mailbox: "ops", voice: "Helpful and patient; explains the IX rules once, links the portal." },
  hostmaster: { id: "hostmaster", name: "Sofia Brandt", org: "rir", mailbox: "hostmaster", voice: "Formal registry tone; cites policy, never guesses." },
  hostingCustomer: { id: "hostingCustomer", name: "Wei Chen", org: "hosting", mailbox: "wei.chen", voice: "Technical customer; precise, impatient when traffic drops." },
  broadbandCustomer: { id: "broadbandCustomer", name: "Aisha Bello", org: "eyeball", mailbox: "aisha.bello", voice: "Non-technical customer; describes symptoms, worries about her subscribers." },
};

/** The company a character works for in this world: display name and mail domain. */
export function orgOf(s: GameState, org: CastOrg): { name: string; domain: string } {
  const n = s.names;
  switch (org) {
    case "company":
      return { name: s.company, domain: n.domain };
    case "dc":
      return { name: n.dc.operator, domain: n.dc.domain };
    case "upstream":
      return { name: n.upstreams[0]!.name, domain: n.upstreams[0]!.domain };
    case "ix":
      return { name: n.ix.name, domain: n.ix.domain };
    case "rir":
      return { name: n.rir.name, domain: n.rir.domain };
    case "hosting":
      return { name: n.recurring.hosting, domain: domainFor(n.recurring.hosting) };
    case "eyeball":
      return { name: n.recurring.eyeball, domain: domainFor(n.recurring.eyeball) };
  }
}

const roleKey = (id: CastId) => `cast.role.${id}` as MessageKey;

/** A character's sender line. */
export function castFrom(s: GameState, id: CastId): Text {
  const c = CAST[id];
  const org = orgOf(s, c.org);
  return tx("sender.person", { name: c.name, org: org.name, address: `${c.mailbox}@${org.domain}` });
}

/** `body` signed by a character, in the locale's signature style. */
export function signed(s: GameState, id: CastId, body: Text): Text {
  const c = CAST[id];
  return tx("mail.withSignature", { body, signature: tx("cast.signature", { name: c.name, role: tx(roleKey(id)), org: orgOf(s, c.org).name }) });
}

/** Sender and signed body of a character's mail. */
export const byCast = (s: GameState, id: CastId, body: Text): { from: Text; body: Text } => ({ from: castFrom(s, id), body: signed(s, id, body) });

export type Mailbox = "noc" | "provisioning" | "billing" | "peering" | "orders" | "board";

/** A mailbox's display name in the From header. The sending company sets it, so it stays English in every locale. */
const MAILBOX_NAMES: Record<Mailbox, string> = { noc: "NOC", provisioning: "Provisioning", billing: "Billing", peering: "Peering", orders: "Orders", board: "Board of Directors" };

/** A team mailbox of an organisation (no named person) as a sender line. */
export const teamFrom = (org: { name: string; domain: string }, box: Mailbox): Text =>
  tx("sender.team", { org: org.name, team: MAILBOX_NAMES[box], address: `${box}@${org.domain}` });

/** A team mailbox's mail: sender line and body signed by the team. */
export function byTeam(org: { name: string; domain: string }, box: Mailbox, body: Text): { from: Text; body: Text } {
  return { from: teamFrom(org, box), body: tx("mail.withSignature", { body, signature: tx("cast.signature.team", { org: org.name, team: tx(`cast.team.${box}` as MessageKey) }) }) };
}

/** The IX members' peering coordinators (M5 Task 4), by member order. Names are data. */
const COORDINATORS: readonly string[] = ["Ingrid Halvorsen", "Mateo Silva", "Yuki Tanaka", "Grace Mwangi", "Oskar Lindqvist", "Leila Haddad", "Ravi Menon", "Chloé Martin", "Daniel Novak", "Amara Osei", "Henrik Dahl", "Sun Li"];

/** Mail from the peering coordinator of IX member number `index` (its order in the world's member list). */
export function byCoordinator(org: { name: string; domain: string }, index: number, body: Text): { from: Text; body: Text } {
  const name = COORDINATORS[index % COORDINATORS.length]!;
  return {
    from: tx("sender.person", { name, org: org.name, address: `peering@${org.domain}` }),
    body: tx("mail.withSignature", { body, signature: tx("cast.signature", { name, role: tx("cast.role.peeringCoordinator"), org: org.name }) }),
  };
}

/** The mail domain of a company known only by name. */
export const domainFor = (name: string): string => `${name.toLowerCase().replace(/[^a-z]+/g, "")}.net`;

/** Mail from an upstream: the main upstream's cast member, the other upstream's team mailbox. */
export function byUpstream(s: GameState, u: UpstreamSpec, role: "upstreamNoc" | "upstreamAm", body: Text): { from: Text; body: Text } {
  return u.id === s.names.upstreams[0]!.id ? byCast(s, role, body) : byTeam(u, role === "upstreamNoc" ? "noc" : "provisioning", body);
}

/** The sender line of a customer's NOC, or the recurring character for a recurring customer. */
export function customerSender(s: GameState, name: string): Text {
  if (name === s.names.recurring.hosting) return castFrom(s, "hostingCustomer");
  if (name === s.names.recurring.eyeball) return castFrom(s, "broadbandCustomer");
  return teamFrom({ name, domain: domainFor(name) }, "noc");
}
