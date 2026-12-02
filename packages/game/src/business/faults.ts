/**
 * Fault tickets (M3 plan decision 5): templates with a symptom, 2–4 handling options, the right one, the SLA cost
 * of the wrong ones and a troubleshooting hint for each. The template decides the outcome; checking the hints in
 * the terminal and Monitor is optional.
 */
import { addWorkingDays, streamRand } from "../calendar.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { UPSTREAM_A, UPSTREAM_B } from "../world.ts";
import { customerOf } from "./customers.ts";
import { customerFrom } from "./mails.ts";
import { openTicket, resolveTicket, slaDue, ticketOf } from "./tickets.ts";
import type { Customer, CustomerKind, Priority, ServiceTicket } from "./types.ts";

export interface FaultOption {
  id: string;
  label: string;
  hint: string;
  correct: boolean;
  /** Working days lost when this (wrong) option is tried: the customer reports back after them. */
  cost: number;
}

export interface FaultTemplate {
  id: string;
  priority: Priority;
  kinds: readonly CustomerKind[];
  subject: (c: Customer) => string;
  symptom: (c: Customer) => string;
  options: readonly FaultOption[];
  /** Whether the symptom can happen to this customer now (default: always). */
  applies?: (s: GameState, c: Customer) => boolean;
  /** What the customer says once the right option is taken. */
  fixed: string;
}

const MON = "Monitor";
const wrong = (id: string, label: string, hint: string, cost = 1): FaultOption => ({ id, label, hint, correct: false, cost });
const right = (id: string, label: string, hint: string): FaultOption => ({ id, label, hint, correct: true, cost: 0 });

export const FAULTS: Readonly<Record<string, FaultTemplate>> = {
  "peak-loss": {
    id: "peak-loss",
    priority: "high",
    kinds: ["hosting", "eyeball", "enterprise"],
    subject: () => "Packet loss every evening",
    symptom: (c) => `Every evening between 19:00 and 23:00 we see 2–5% packet loss towards the Internet from ${c.prefix4}. Mornings are clean.`,
    options: [
      right("rebalance", "Check upstream port utilisation and move outbound traffic to the less loaded upstream", `Loss that comes only at the evening peak points at a full link somewhere. Ask the customer when it starts and compare with the busiest hours of your upstream ports in ${MON}.`),
      wrong("restart", "Restart BIRD on the customer's router", "A restart drops every route for a moment; it cannot fix loss that comes and goes with the traffic."),
      wrong("theirs", "Tell the customer the loss is on their servers", "Before blaming them, ask for an mtr from their side and compare it with one from your router: where the loss starts tells whose network it is.", 2),
    ],
    fixed: "Since your change last night the evening loss is gone. Thanks!",
  },
  "remote-unreachable": {
    id: "remote-unreachable",
    priority: "normal",
    kinds: ["hosting", "eyeball", "enterprise"],
    subject: () => `Cannot reach ${UPSTREAM_B.target4}`,
    symptom: () => `Since this morning we cannot reach ${UPSTREAM_B.target4} (and the rest of ${UPSTREAM_B.specific4}); everything else works.`,
    options: [
      right("upstream", `Compare traceroutes with the customer and open a ticket with Upstream ${UPSTREAM_B.label}`, `One remote network failing while everything else works points beyond your network. Ask the customer for a traceroute to ${UPSTREAM_B.target4} and compare it with one from your router.`),
      wrong("static", "Add a static route for the prefix towards the customer", "A static route towards the customer sends traffic for someone else's network to them; it cannot make that network answer.", 2),
      wrong("filter", "Remove the customer's import filter", "The import filter decides what you accept from the customer, not how you reach others."),
    ],
    fixed: `Upstream ${UPSTREAM_B.label} fixed a broken link on their side: ${UPSTREAM_B.target4} answers again. Thanks for chasing them.`,
  },
  "new-prefix": {
    id: "new-prefix",
    priority: "normal",
    kinds: ["hosting", "enterprise"],
    subject: () => "Our new prefix is not reachable",
    symptom: (c) => `We started announcing a new /24 to you yesterday, next to ${c.prefix4}, but nobody on the Internet can reach it.`,
    options: [
      right("irr", "Ask them to register a route object and ROA for it, then add it to their import filter", "RIR portal: only registered route objects pass your filter and your upstreams'; birdc show route filtered shows what you drop."),
      wrong("open", "Accept everything from the customer for now", "An open import filter lets any mistake of theirs into your network (and the Internet)."),
      wrong("static", "Originate the prefix yourself with a static route", "Your upstreams accept only route objects with the right origin; a route from your AS would fail RPKI.", 2),
    ],
    fixed: "The route object is in and the new prefix is reachable from everywhere now.",
  },
  "rpki-invalid": {
    id: "rpki-invalid",
    priority: "normal",
    kinds: ["hosting", "eyeball"],
    subject: () => "Some networks drop our prefix",
    symptom: (c) => `Some big networks cannot reach the /25 we split out of ${c.prefix4}. A looking glass says "RPKI invalid".`,
    options: [
      right("roa", "Explain their ROA's max length is /24: they must widen it to /25 or announce the /24", "RIR portal: a ROA with max length /24 makes a /25 announcement RPKI-invalid; valid routes need prefix length ≤ max length."),
      wrong("more", "Announce an even more specific /26 for them", "A /26 is just as invalid under that ROA.", 2),
      wrong("ignore", "Tell them RPKI is optional", "Networks that drop invalid routes will keep dropping it."),
    ],
    fixed: "We fixed our ROA and the /25 is valid everywhere now.",
  },
  flapping: {
    id: "flapping",
    priority: "high",
    kinds: ["hosting", "eyeball", "enterprise"],
    subject: () => "BGP session keeps flapping",
    symptom: () => "Our BGP session with you has dropped and come back a dozen times since last night.",
    options: [
      right("optic", "Ask remote hands to clean the fibre and replace the patch cable", `Ask whether the drops come with the link going down: then the physical path is the suspect. Received optical power in ${MON} is worth a look; a dirty connector costs dB.`),
      wrong("timers", "Raise the BGP hold timer", "Longer timers only hide drops of the link for a few seconds; they do not stop them.", 1),
      wrong("reset", "Reset the session", "A reset adds one more flap; it does not change why the session drops."),
    ],
    fixed: "The datacenter replaced the patch cable and the session has been stable since.",
  },
  mtu: {
    id: "mtu",
    priority: "normal",
    kinds: ["hosting", "enterprise"],
    subject: () => "Large transfers stall",
    symptom: () => "Web pages load, but large downloads and VPN tunnels stall after a few seconds.",
    options: [
      right("mtu", "Check the interface MTU on both ends of the customer link and set both to 1500", "Small packets working while large ones stall points at packet size. Ask the customer which MTU they use and compare it with ip link on your router."),
      wrong("bandwidth", "Raise their port speed", "Stalls after a few seconds while pages load fine are about packet size, not bandwidth.", 2),
      wrong("dns", "Tell them to change DNS servers", "DNS answers fine: pages start loading."),
    ],
    fixed: "With matching MTUs the large transfers work again.",
  },
  latency: {
    id: "latency",
    priority: "low",
    kinds: ["eyeball", "enterprise"],
    subject: () => "High latency to the other side of the world",
    symptom: () => "Our users complain about 250 ms to servers on another continent. Is your network slow?",
    options: [
      right("explain", "Explain with a traceroute that the delay comes from the distance, not from your network", "Light needs about 100 ms to cross an ocean and back. A traceroute shows where along the path the time is added; ask the customer for one too."),
      wrong("prepend", `Prepend your AS towards Upstream ${UPSTREAM_A.label}`, "Prepending changes how others reach you, not the speed of light.", 1),
      wrong("credit", "Offer an SLA credit", "Nothing in the SLA is breached; a credit does not make light faster."),
    ],
    fixed: "Thanks for the explanation; we've told our users.",
  },
  ddos: {
    id: "ddos",
    priority: "high",
    kinds: ["hosting", "enterprise"],
    subject: (c) => `Under attack: ${c.prefix4.replace("0/24", "10")}`,
    symptom: (c) => `One of our servers, ${c.prefix4.replace("0/24", "10")}, is being flooded and our port is saturated; everything else suffers.`,
    options: [
      right("blackhole", "Blackhole the attacked /32 at the upstreams with their blackhole community", `Dropping the one attacked address at the upstreams, before the flood reaches your ports, saves the customer's other traffic. ${MON}'s upstream graphs are where a flood would show.`),
      wrong("shut", "Shut the customer's session until it stops", "That finishes the attacker's job: the customer is offline completely.", 2),
      wrong("upgrade", "Upgrade their port", "The flood is bigger than any port you can sell; it would fill the new one too.", 1),
    ],
    fixed: "The blackhole worked: the attacked address is down, everything else is fine again.",
  },
  invoice: {
    id: "invoice",
    priority: "low",
    kinds: ["hosting", "eyeball", "enterprise"],
    subject: () => "Why is our invoice so high?",
    symptom: () => "Our last invoice has a burst charge on top of the commit. We thought we pay a flat price.",
    applies: (s, c) => s.finance.bills.filter((b) => b.contract === c.contract).at(-1)?.lines.some((l) => l.label.startsWith("Burst")) ?? false,
    options: [
      right("p95", "Explain 95th-percentile billing with their traffic graph", `Finance shows the burst line on their bill; ${MON}'s graph of their link draws the 95th percentile it was computed from.`),
      wrong("refund", "Refund the burst charge", "The bill follows the contract; refunding it every month is not a fix.", 1),
      wrong("lower", "Lower their commit", "A lower commit makes the burst charge bigger.", 1),
    ],
    fixed: "Understood, thanks; we will look at raising our commit.",
  },
  "default-only": {
    id: "default-only",
    priority: "low",
    kinds: ["enterprise", "eyeball"],
    subject: () => "Can we have only a default route?",
    symptom: () => "Our small router struggles with your full table. Can you send us only a default route?",
    options: [
      right("default", "Change the export filter on their sessions to send only 0.0.0.0/0 and ::/0", "birdc show route export <session>: see what you send them today; an export filter matching the default routes only is enough."),
      wrong("none", "Stop exporting anything to them", "Without a route out they cannot reach the Internet at all.", 2),
      wrong("upgrade", "Tell them to buy a bigger router", "That is not what they asked; the export filter is yours to change."),
    ],
    fixed: "Default only works fine; our router is happy again.",
  },
};

/** Monthly chance of a fault ticket per live customer, by kind. */
export const FAULT_CHANCE: Record<CustomerKind, number> = { hosting: 0.5, eyeball: 0.6, enterprise: 0.4, "enterprise-vx": 0.4 };

const thread = (c: Customer) => `customer-${c.id}`;

/** Fisher–Yates with a seeded source, so the right option is not always in the same place. */
function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Opens a fault ticket from a template for a customer and mails its symptom. */
export function openFault(s: GameState, c: Customer, templateId: string): ServiceTicket {
  const f = FAULTS[templateId];
  if (!f) throw new Error(`no fault template ${templateId}`);
  const t = openTicket(s, {
    type: "fault",
    priority: f.priority,
    subject: `${c.name}: ${f.subject(c)}`,
    body: f.symptom(c),
    customer: c,
    dueDay: slaDue(s, f.priority),
    template: f.id,
    options: shuffled(f.options, streamRand(s.business.rng.faults)).map(({ id, label, hint }) => ({ id, label, hint })),
  });
  send(s, { thread: thread(c), from: customerFrom(c), subject: `[${t.id}] ${f.subject(c)}`, body: `${f.symptom(c)}\n\nPlease have a look (ticket ${t.id}).\n\n${c.name}`, action: { kind: "ticket", ticket: t.id } });
  return t;
}

export interface TicketActionResult {
  correct: boolean;
  text: string;
}

/** Takes a handling option on an open fault ticket: the right one resolves it, a wrong one costs SLA time. */
export function ticketAction(s: GameState, ticketId: string, optionId: string): TicketActionResult {
  const t = ticketOf(s, ticketId);
  if (t.type !== "fault" || !t.template) throw new Error(`${ticketId} has no handling options`);
  if (t.state === "resolved") throw new Error(`${ticketId} is resolved`);
  if (t.state === "waiting") throw new Error(`${ticketId} is waiting for the customer`);
  const o = t.options.find((x) => x.id === optionId);
  const f = FAULTS[t.template]!.options.find((x) => x.id === optionId);
  if (!o || !f) throw new Error(`${ticketId} has no option ${optionId}`);
  if (o.tried) throw new Error(`${optionId} was already tried`);
  o.tried = true;
  const c = customerOf(s, t.customer!);
  if (f.correct) {
    const text = FAULTS[t.template]!.fixed;
    resolveTicket(s, t, `${o.label}: fixed`);
    send(s, { thread: thread(c), from: customerFrom(c), subject: `Re: [${t.id}] ${FAULTS[t.template]!.subject(c)} — fixed`, body: `${text}\n\n${c.name}` });
    return { correct: true, text };
  }
  t.state = "waiting";
  t.waitUntil = addWorkingDays(s.day, f.cost);
  t.log.push({ day: s.day, text: `${o.label}: waiting for the customer to report back (day ${t.waitUntil})` });
  return { correct: false, text: `You tried: ${o.label}. ${c.name} will report back on day ${t.waitUntil}.` };
}

/** Morning: customers report back on wrong options (the ticket opens again). */
export function faultsMorning(s: GameState): void {
  for (const t of s.business.tickets) {
    if (t.state !== "waiting" || t.waitUntil === null || t.waitUntil > s.day || !t.template) continue;
    t.state = "open";
    t.waitUntil = null;
    t.log.push({ day: s.day, text: "The customer reports it is still broken" });
    const c = customerOf(s, t.customer!);
    send(s, { thread: thread(c), from: customerFrom(c), subject: `Re: [${t.id}] ${FAULTS[t.template]!.subject(c)} — still broken`, body: `That did not help, the problem is still there.\n\n${c.name}`, action: { kind: "ticket", ticket: t.id } });
  }
}
