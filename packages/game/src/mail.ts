import { tx } from "@bgp-tycoon/i18n";
import type { GameState, Mail } from "./state.ts";
import { PLAYER, playerAddrs, PROBE4, UPSTREAM_A, UPSTREAM_B, type UpstreamSpec } from "./world.ts";

export type MailDraft = Omit<Mail, "id" | "day" | "read" | "to">;

const NOC = "noc@city1.example";
export const cto = (s: GameState) => `Dana Okafor, CTO <cto@${s.company.toLowerCase().replace(/[^a-z]+/g, "")}.example>`;
const upstreamFrom = (u: UpstreamSpec) => `Upstream ${u.label} Provisioning <provisioning@upstream-${u.label.toLowerCase()}.example>`;

/** Delivers a message today. */
export function send(state: GameState, draft: MailDraft): Mail {
  const mail: Mail = { ...draft, id: `m${state.mail.length + 1}`, day: state.day, to: NOC, read: false };
  state.mail.push(mail);
  return mail;
}

export const welcome = (s: GameState): MailDraft => ({
  thread: "welcome",
  hint: "upstream-a",
  from: cto(s),
  subject: tx("mail.welcome.subject", { company: s.company }),
  body: tx("mail.welcome.body", { host: PLAYER.hostname, asn: PLAYER.asn, prefix4: PLAYER.prefix4, prefix6: PLAYER.prefix6, upAsn: UPSTREAM_A.asn, iface: UPSTREAM_A.playerIface }),
});

function provisioning(u: UpstreamSpec): MailDraft {
  const a = playerAddrs(u);
  return {
    thread: `upstream-${u.label.toLowerCase()}`,
    from: upstreamFrom(u),
    subject: tx("mail.provisioning.subject", { asn: u.asn }),
    body: tx("mail.provisioning.body", {
      label: u.label,
      iface: u.playerIface,
      link4: u.link4.padEnd(18),
      link6: u.link6,
      you4: a.v4.padEnd(18),
      you6: a.v6,
      us4: a.peer4.padEnd(18),
      us6: a.peer6,
      asn: u.asn,
      playerAsn: PLAYER.asn,
      prefix4: PLAYER.prefix4,
      prefix6: PLAYER.prefix6,
    }),
  };
}

export const upstreamA = (): MailDraft => provisioning(UPSTREAM_A);
export const upstreamB = (): MailDraft => provisioning(UPSTREAM_B);

export const tracerouteAsk = (s: GameState): MailDraft => ({
  thread: "welcome",
  hint: "traceroute",
  from: cto(s),
  subject: tx("mail.tracerouteAsk.subject"),
  body: tx("mail.tracerouteAsk.body", { host: PLAYER.hostname, target: UPSTREAM_A.target4 }),
});

export const tracerouteDone = (s: GameState): MailDraft => ({
  thread: "welcome",
  from: cto(s),
  subject: tx("mail.tracerouteDone.subject"),
  body: tx("mail.tracerouteDone.body", { iface: UPSTREAM_B.playerIface }),
});

export const secondUpstream = (s: GameState): MailDraft => ({
  thread: "redundancy",
  hint: "prefer-b",
  from: cto(s),
  subject: tx("mail.secondUpstream.subject"),
  body: tx("mail.secondUpstream.body", { asn: UPSTREAM_B.asn, iface: UPSTREAM_B.playerIface, probe: PROBE4 }),
});

export const finished = (s: GameState): MailDraft => ({
  thread: "redundancy",
  from: cto(s),
  subject: tx("mail.finished.subject"),
  body: tx("mail.finished.body"),
});

const DC_NOC = "City1 Datacenter <noc@dc.city1.example>";

export const secondRouter = (s: GameState): MailDraft => ({
  thread: "r2",
  hint: "r2-order",
  from: cto(s),
  subject: tx("mail.secondRouter.subject"),
  body: tx("mail.secondRouter.body"),
});

export const r2Racked = (s: GameState): MailDraft => ({
  thread: "r2",
  hint: "r2-core",
  from: cto(s),
  subject: tx("mail.r2Racked.subject"),
  body: tx("mail.r2Racked.body", { asn: PLAYER.asn }),
});

export const moveB = (s: GameState, dueDay: number): MailDraft => ({
  thread: "r2",
  hint: "move-b",
  from: cto(s),
  subject: tx("mail.moveB.subject"),
  body: tx("mail.moveB.body", { due: dueDay, probe: PROBE4 }),
});

export const maintenanceNotice = (day: number): MailDraft => ({
  thread: "pdu-maintenance",
  hint: "maintenance",
  from: DC_NOC,
  subject: tx("mail.maintenanceNotice.subject", { day }),
  body: tx("mail.maintenanceNotice.body", { day }),
});

export const maintenanceDone = (): MailDraft => ({
  thread: "pdu-maintenance",
  from: DC_NOC,
  subject: tx("mail.maintenanceDone.subject"),
  body: tx("mail.maintenanceDone.body"),
});

export const m2Finished = (s: GameState, hit: readonly string[]): MailDraft => ({
  thread: "r2",
  from: cto(s),
  subject: tx(hit.length ? "mail.m2Finished.hitSubject" : "mail.m2Finished.subject"),
  body: hit.length ? tx("mail.m2Finished.hitBody", { hit: [...hit], n: hit.length }) : tx("mail.m2Finished.body"),
});
