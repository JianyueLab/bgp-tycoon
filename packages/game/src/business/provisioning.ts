/**
 * Provisioning state machine (M3 plan decision 4): signed → loaSent (Mail action) → xcOrdered (remote hands) →
 * cabled (DC link up to the customer router) → configured (session Established, prefixes received; billing
 * starts) → live (the customer confirms next morning). The import filter is checked by running the player's
 * import policy against a foreign prefix from the customer.
 */
import { formatIp, parsePrefix, prefixEq, runPolicy, type Af, type NetState, type PolicyRoute } from "@bgp-tycoon/net";
import { isWorkingDay } from "../calendar.ts";
import { contractOf, startBilling, type Contract } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import { HOME_DC } from "../physical.ts";
import type { GameState } from "../state.ts";
import { generateCustomerDevice, providerOf, refreshCustomer, xcIdOf } from "./customers.ts";
import { cabledMail, cancelMail, liveMail, loaMail } from "./mails.ts";
import { adjustReputation, REPUTATION, resolveTicket, setWaiting } from "./tickets.ts";
import type { Customer, ServiceTicket } from "./types.ts";

/** Prefixes inside upstream A's network: what a customer leaks in a mis-announcement, and what the filter check offers. */
export const FOREIGN: Record<4 | 6, string> = { 4: "192.0.2.0/25", 6: "2001:db8:aaaa::/49" };

export function customerByContract(s: GameState, contractId: string): Customer {
  const c = s.business.customers.find((x) => x.contract === contractId);
  if (!c) throw new Error(`no customer contract ${contractId}`);
  return c;
}

const provisioningTicket = (s: GameState, c: Customer): ServiceTicket | undefined =>
  s.business.tickets.find((t) => t.type === "provisioning" && t.customer === c.id && t.state !== "resolved");

/** Mail action: the LOA goes to the datacenter, which brings the customer's circuit into the meet-me room as a cross-connect. */
export function sendLoa(s: GameState, contractId: string): void {
  contractOf(s, contractId);
  const c = customerByContract(s, contractId);
  if (c.stage !== "signed") throw new Error(`the LOA for ${c.name} was already sent`);
  generateCustomerDevice(s, c);
  if (!s.dc.crossConnects.some((x) => x.id === xcIdOf(c))) s.dc.crossConnects.push({ id: xcIdOf(c), dc: HOME_DC, to: providerOf(c), panelPort: null });
  c.stage = "loaSent";
  c.state = "provisioning";
  const t = provisioningTicket(s, c);
  if (t) t.log.push({ day: s.day, text: "LOA sent to the datacenter" });
  send(s, loaMail(s, c));
}

/** Whether the customer's router has an up link to a player router. */
function cabled(s: GameState, c: Customer): boolean {
  const player = new Set(s.world.devices.map((d) => d.id));
  return s.world.topology.links.some((l) => l.up && ((l.a.dev === c.device && player.has(l.b.dev)) || (l.b.dev === c.device && player.has(l.a.dev))));
}

/** A player router has an Established session with the customer and has both of its prefixes from it. */
export function customerUp(s: GameState, net: NetState, c: Customer): boolean {
  const routers = s.world.devices.map((d) => d.id).filter((id) => net.sessions.some((x) => x.dev === id && x.peerDev === c.device && x.state === "Established"));
  return routers.some((id) =>
    [c.prefix4, c.prefix6].every((p) => {
      const prefix = parsePrefix(p)!;
      return (net.rib.get(id) ?? []).some((r) => r.source === "bgp" && r.bgp?.peerAs === c.asn && prefixEq(r.prefix, prefix));
    }),
  );
}

/** The player's session families with the customer (both link addresses). */
function customerFamilies(s: GameState, c: Customer) {
  if (!c.peer4 || !c.peer6) return [];
  const peers = new Set([c.peer4, c.peer6]);
  return s.world.devices.flatMap((d) => (d.applied?.bgp?.sessions ?? []).filter((x) => x.peerAs === c.asn && peers.has(formatIp(x.peer))).flatMap((x) => x.families));
}

/** Families in which some player session with the customer accepts a foreign prefix originated by the customer. */
export function unfilteredFamilies(s: GameState, c: Customer): Af[] {
  const open = customerFamilies(s, c).filter((f) => {
    const route: PolicyRoute = {
      prefix: parsePrefix(FOREIGN[f.af])!,
      source: "bgp",
      attrs: { asPath: [c.asn], origin: "igp", localPref: 100, med: null, communities: [], nextHop: null, originatorId: null, clusterList: [] },
    };
    return runPolicy(f.import, route);
  });
  return ([4, 6] as const).filter((af) => open.some((f) => f.af === af));
}

/** Whether every player session with the customer rejects a foreign prefix originated by the customer. False when there is no such session. */
export function importFiltered(s: GameState, c: Customer): boolean {
  return customerFamilies(s, c).length > 0 && unfilteredFamilies(s, c).length === 0;
}

/** Advances every customer's provisioning as far as the world allows (after config, cabling or morning changes). */
export function provisionCheck(s: GameState, net: NetState): void {
  for (const c of s.business.customers) {
    const t = provisioningTicket(s, c);
    if (c.stage === "loaSent") {
      const ticket = s.tickets.find((x) => x.action.kind === "crossConnect" && x.action.xc === xcIdOf(c));
      if (ticket || s.dc.crossConnects.find((x) => x.id === xcIdOf(c))?.panelPort) {
        c.stage = "xcOrdered";
        if (t) setWaiting(s, t, true, `Cross-connect ordered${ticket ? ` (remote hands ${ticket.id})` : ""}: waiting for the datacenter`);
      }
    }
    if (c.stage === "xcOrdered" && cabled(s, c)) {
      c.stage = "cabled";
      if (t) setWaiting(s, t, false, "Customer circuit lit");
      send(s, cabledMail(s, c));
    } else if (c.stage === "xcOrdered" && t?.state === "waiting") {
      // The datacenter is done once the cross-connect sits on a panel port with no open job left: cabling is up to the player.
      const pp = s.dc.crossConnects.find((x) => x.id === xcIdOf(c))?.panelPort;
      const open = s.tickets.some((x) => !x.done && x.action.kind === "crossConnect" && x.action.xc === xcIdOf(c));
      if (pp && !open) setWaiting(s, t, false, `Cross-connect delivered on ${pp.panel} port ${pp.port}: patch it to a router port`);
    }
    if (c.stage === "cabled" && customerUp(s, net, c)) {
      c.stage = "configured";
      c.state = "live";
      c.filtered = importFiltered(s, c);
      startBilling(s, c.contract!);
      if (t) resolveTicket(s, t, `BGP up, prefixes received${c.filtered ? ", import filter in place" : ", NO import filter limiting the customer's prefixes"}; billing starts today`);
    } else if (c.state === "live") c.filtered = importFiltered(s, c);
  }
}

/** Working days late after which a customer that was never delivered cancels its contract. */
export const CANCEL_LATE_DAYS = 20;

/**
 * Morning: configured customers confirm (live); pending deliveries past due cost reputation each working day
 * until the contract's end; after `CANCEL_LATE_DAYS` late working days the customer cancels.
 */
export function provisioningMorning(s: GameState): void {
  for (const c of s.business.customers) {
    if (c.stage === "configured") {
      c.stage = "live";
      const contract = contractOf(s, c.contract!);
      if (contract.lateDays === 0) adjustReputation(s, c, REPUTATION.live);
      send(s, liveMail(s, c, contract));
    } else if (c.contract && c.state !== "churned" && c.stage !== "live") {
      const contract = contractOf(s, c.contract);
      if (contract.live !== null || s.day > contract.end) continue;
      if (contract.lateDays >= CANCEL_LATE_DAYS) cancel(s, c, contract);
      else if (s.day > contract.deliveryDue && isWorkingDay(s.day)) adjustReputation(s, c, REPUTATION.lateDay);
    }
  }
}

/** The customer gives up on a delivery: the contract ends yesterday, its circuit goes dark and its ticket closes. */
function cancel(s: GameState, c: Customer, contract: Contract): void {
  contract.end = s.day - 1;
  c.state = "churned";
  refreshCustomer(s, c);
  adjustReputation(s, c, REPUTATION.churn);
  const t = provisioningTicket(s, c);
  if (t) resolveTicket(s, t, `Closed: ${c.name} cancelled after ${contract.lateDays} working days late`);
  send(s, cancelMail(s, c, contract));
}
