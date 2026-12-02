/** Business mail: enquiries, answers to quotes, provisioning (M3 spec §8). */
import { tx, type Text } from "@bgp-tycoon/i18n";
import type { Contract } from "../finance/contracts.ts";
import type { MailDraft } from "../mail.ts";
import type { GameState } from "../state.ts";
import { PLAYER } from "../world.ts";
import { customerVxSnippet, linkText, xcIdOf } from "./customers.ts";
import type { Customer, Enquiry } from "./types.ts";

export const DC_NOC = tx("sender.dcNoc");
const slug = (c: Customer) => c.name.toLowerCase().replace(/[^a-z]+/g, "");
export const customerFrom = (c: Customer): Text => tx("sender.named", { name: c.name, address: `noc@${slug(c)}.example` });
const thread = (c: Customer) => `customer-${c.id}`;

export const enquiryMail = (s: GameState, c: Customer, e: Enquiry): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: tx("mail.enquiry.subject", { mbps: e.demandMbps }),
  body: tx("mail.enquiry.body", {
    company: s.company,
    what: tx(`mail.enquiry.what.${c.kind === "enterprise-vx" ? "enterprise" : c.kind}`),
    mbps: e.demandMbps,
    asn: c.asn,
    days: e.requestedDays,
    months: e.requestedTermMonths,
    due: e.dueDay,
    name: c.name,
  }),
  action: { kind: "quote", enquiry: e.id },
});

export function answerMail(s: GameState, c: Customer, e: Enquiry, kind: "counter" | "decline" | "expired"): MailDraft {
  const base = { thread: thread(c), from: customerFrom(c) };
  if (kind === "counter") {
    const q = e.counter!;
    return {
      ...base,
      subject: tx("mail.counter.subject", { mbps: e.demandMbps }),
      body: tx("mail.counter.body", { commit: q.commitMbps, commitRate: q.commitRate, burstRate: q.burstRate, port: q.portMbps, months: q.termMonths, days: q.deliveryDays, due: e.dueDay, name: c.name }),
      action: { kind: "acceptCounter", enquiry: e.id },
    };
  }
  return {
    ...base,
    subject: tx("mail.answer.subject", { mbps: e.demandMbps }),
    body: tx(kind === "decline" ? "mail.answer.decline" : "mail.answer.expired", { name: c.name }),
  };
}

export const signedMail = (s: GameState, c: Customer, k: Contract, ticket: string): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: tx("mail.signed.subject", { port: k.portMbps, contract: k.id }),
  body: tx("mail.signed.body", {
    contract: k.id,
    port: k.portMbps,
    commit: k.commitMbps,
    commitRate: k.commitRate,
    burstRate: k.burstRate,
    months: k.termMonths,
    due: k.deliveryDue,
    penalty: k.penaltyPerDay,
    ticket,
    name: c.name,
  }),
  action: { kind: "sendLoa", contract: k.id },
});

export const loaMail = (s: GameState, c: Customer): MailDraft => ({
  thread: thread(c),
  from: DC_NOC,
  subject: tx("mail.loa.subject", { name: c.name, xc: xcIdOf(c) }),
  body: tx("mail.loa.body", { company: s.company, name: c.name, xc: xcIdOf(c) }),
});

export function cabledMail(s: GameState, c: Customer): MailDraft {
  const l = linkText(c);
  return {
    thread: thread(c),
    from: customerFrom(c),
    subject: tx("mail.cabled.subject", { asn: c.asn }),
    body: tx("mail.cabled.body", {
      link4: `${l.ours4}/31`.padEnd(18),
      link6: `${l.ours6}/127`,
      you4: l.ours4.padEnd(18),
      you6: l.ours6,
      us4: l.peer4.padEnd(18),
      us6: l.peer6,
      asn: c.asn,
      playerAsn: PLAYER.asn,
      prefix4: c.prefix4,
      prefix6: c.prefix6,
      vx: c.kind === "enterprise-vx" ? tx("mail.cabled.vx", { snippet: vxSnippet(c) }) : "",
      name: c.name,
    }),
  };
}

/** The vendor-x customer's own configuration, as its engineers paste it into mail. */
function vxSnippet(c: Customer): string {
  const lines = customerVxSnippet({ ...c, misannounce: null }).trimEnd().split("\n");
  return lines.map((l) => `  ${l}`).join("\n");
}

export const liveMail = (s: GameState, c: Customer, k: Contract): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: tx("mail.live.subject", { contract: k.id }),
  body: tx("mail.live.body", { live: k.live!, late: k.lateDays, name: c.name }),
});

export const cancelMail = (s: GameState, c: Customer, k: Contract): MailDraft => ({
  thread: thread(c),
  from: customerFrom(c),
  subject: tx("mail.cancel.subject", { contract: k.id }),
  body: tx("mail.cancel.body", { due: k.deliveryDue, late: k.lateDays, contract: k.id, name: c.name }),
});
