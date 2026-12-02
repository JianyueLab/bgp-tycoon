/** Business mail: enquiries, answers to quotes, provisioning (M3 spec §8). */
import type { Contract } from "../finance/contracts.ts";
import type { MailDraft } from "../mail.ts";
import type { GameState } from "../state.ts";
import { PLAYER } from "../world.ts";
import { customerVxSnippet, linkText, xcIdOf } from "./customers.ts";
import type { Customer, Enquiry } from "./types.ts";

export const DC_NOC = "City1 Datacenter <noc@dc.city1.example>";
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const slug = (c: Customer) => c.name.toLowerCase().replace(/[^a-z]+/g, "");
export const customerFrom = (c: Customer): string => `${c.name} <noc@${slug(c)}.example>`;
const thread = (c: Customer) => `customer-${c.id}`;

const WHAT: Record<Customer["kind"], string> = {
  hosting: "We run a few racks of web and application servers and most of our traffic goes out to visitors.",
  eyeball: "We sell home broadband in the city; most of our traffic comes in from the Internet to our subscribers.",
  enterprise: "We need dependable Internet access for our offices and a few public services.",
  "enterprise-vx": "We need dependable Internet access for our offices and a few public services.",
};

export const enquiryMail = (s: GameState, c: Customer, e: Enquiry): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: `Enquiry: ${e.demandMbps} Mbps IP transit with BGP`,
  body: `Hello ${s.company},

${WHAT[c.kind]} We are looking for IP transit in City1 Datacenter:

  Expected traffic:   about ${e.demandMbps} Mbps at peak
  BGP:                yes, we have our own AS (AS${c.asn}) and prefixes
  Delivery:           within ${e.requestedDays} working days of signing
  Term:               ${e.requestedTermMonths} months

Could you send us a quote (port speed, commit, commit and burst price per Mbps, term, delivery time)?
We would like an answer by day ${e.dueDay}.

${c.name}`,
  action: { kind: "quote", enquiry: e.id },
});

export function answerMail(s: GameState, c: Customer, e: Enquiry, kind: "counter" | "decline" | "expired"): MailDraft {
  const base = { thread: thread(c), from: customerFrom(c) };
  if (kind === "counter") {
    const q = e.counter!;
    return {
      ...base,
      subject: `Re: Enquiry: ${e.demandMbps} Mbps IP transit — counter-offer`,
      body: `Thank you for the quote. It is a little above what we hoped for. We can sign today at:

  Commit:  ${q.commitMbps} Mbps at ${money(q.commitRate)} per Mbps
  Burst:   ${money(q.burstRate)} per Mbps over commit (95th percentile)
  Port ${q.portMbps} Mbps, ${q.termMonths} months, delivery in ${q.deliveryDays} working days.

Accept it, or send us a new quote by day ${e.dueDay}.

${c.name}`,
      action: { kind: "acceptCounter", enquiry: e.id },
    };
  }
  return {
    ...base,
    subject: `Re: Enquiry: ${e.demandMbps} Mbps IP transit`,
    body:
      kind === "decline"
        ? `Thank you for the quote, but we have decided to go with another provider.\n\n${c.name}`
        : `We did not hear back from you in time and have signed with another provider.\n\n${c.name}`,
  };
}

export const signedMail = (s: GameState, c: Customer, k: Contract, ticket: string): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: `Signed: ${k.portMbps} Mbps transit (${k.id})`,
  body: `Good news: we accept your quote. Contract ${k.id} is signed:

  Port ${k.portMbps} Mbps, commit ${k.commitMbps} Mbps at ${money(k.commitRate)}, burst ${money(k.burstRate)}
  Term ${k.termMonths} months, delivery due day ${k.deliveryDue} (late delivery: ${money(k.penaltyPerDay)} per working day)

Please send the Letter of Authorisation to the datacenter so our cross-connect to you can be ordered.
Your provisioning ticket is ${ticket}.

${c.name}`,
  action: { kind: "sendLoa", contract: k.id },
});

export const loaMail = (s: GameState, c: Customer): MailDraft => ({
  thread: thread(c),
  from: DC_NOC,
  subject: `LOA received: ${c.name}, cross-connect ${xcIdOf(c)}`,
  body: `Hello,

We received ${s.company}'s Letter of Authorisation for ${c.name}. Their circuit is in our meet-me room as
cross-connect ${xcIdOf(c)}, not yet delivered to you.

Order it onto a free patch panel port in your racks from DCIM (a remote hands job). Then insert an optic in a
router port and patch it to that panel port.

City1 Datacenter NOC`,
});

export function cabledMail(s: GameState, c: Customer): MailDraft {
  const l = linkText(c);
  return {
    thread: thread(c),
    from: customerFrom(c),
    subject: `Our BGP details (AS${c.asn})`,
    body: `Hello,

Our side of the cross-connect is lit. BGP details:

            IPv4               IPv6
  Link net  ${`${l.ours4}/31`.padEnd(18)} ${l.ours6}/127
  You       ${l.ours4.padEnd(18)} ${l.ours6}
  Us        ${l.peer4.padEnd(18)} ${l.peer6}

  Our AS:        AS${c.asn}
  Your AS:       AS${PLAYER.asn}
  Our prefixes:  ${c.prefix4}, ${c.prefix6}

Our route objects and ROAs for both prefixes are in the IRR (origin AS${c.asn}). Please send us a full table
(or at least a default route) and announce our prefixes onwards.
${c.kind === "enterprise-vx" ? `\n${vxSnippetText(c)}\n` : ""}
${c.name}`,
  };
}

/** The vendor-x customer's own configuration, as its engineers paste it into mail. */
function vxSnippetText(c: Customer): string {
  const lines = customerVxSnippet({ ...c, misannounce: null }).trimEnd().split("\n");
  return `Our router is a vx-edge (vendor-x). For reference, our side of the session:\n\n${lines.map((l) => `  ${l}`).join("\n")}\n\nThe policy names are ours; yours will differ.`;
}

export const liveMail = (s: GameState, c: Customer, k: Contract): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: `We are live (${k.id})`,
  body: `Our sessions with you are up and we see your routes. Thank you!

We count the service as delivered from day ${k.live}; billing starts then.${k.lateDays ? ` That was ${k.lateDays} working day${k.lateDays > 1 ? "s" : ""} late.` : ""}

${c.name}`,
});

export const cancelMail = (s: GameState, c: Customer, k: Contract): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: `Cancelled: ${k.id}`,
  body: `Our port was due on day ${k.deliveryDue} and is still not working ${k.lateDays} working days later. We cannot wait any longer:
we cancel contract ${k.id} and have signed with another provider.

${c.name}`,
});
