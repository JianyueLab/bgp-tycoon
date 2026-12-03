import { tx, type Text } from "@bgp-tycoon/i18n";
import { byCast, byUpstream } from "./cast.ts";
import type { GameState, Mail } from "./state.ts";
import { fqdn, loopback, playerAddrs, playerOf } from "./world.ts";
import type { UpstreamSpec } from "./world/names.ts";

export type MailDraft = Omit<Mail, "id" | "day" | "read" | "to">;

/** The CTO's mail: sender and signed body. */
export const fromCto = (s: GameState, body: Text) => byCast(s, "cto", body);

/** Delivers a message today, to the player's NOC mailbox. */
export function send(state: GameState, draft: MailDraft): Mail {
  const mail: Mail = { ...draft, id: `m${state.mail.length + 1}`, day: state.day, to: `noc@${state.names.domain}`, read: false };
  state.mail.push(mail);
  return mail;
}

/** The story's first and second upstream. */
const first = (s: GameState) => s.names.upstreams[0]!;
const second = (s: GameState) => s.names.upstreams[1]!;

export const welcome = (s: GameState): MailDraft => {
  const p = playerOf(s.names);
  const u = first(s);
  return {
    thread: "welcome",
    hint: "upstream-a",
    subject: tx("mail.welcome.subject", { company: s.company }),
    ...fromCto(s, tx("mail.welcome.body", { host: p.hostname, dc: s.names.dc.name, asn: p.asn, prefix4: p.prefix4, prefix6: p.prefix6, upstream: u.name, upAsn: u.asn, iface: u.playerIface })),
  };
};

/** An upstream's provisioning mail: the main upstream's account manager, the other upstream's provisioning team. */
export function provisioning(s: GameState, u: UpstreamSpec): MailDraft {
  const a = playerAddrs(u);
  const body = tx("mail.provisioning.body", {
    upstream: u.name,
    iface: u.playerIface,
    xc: u.xc,
    link4: u.link4.padEnd(18),
    link6: u.link6,
    you4: a.v4.padEnd(18),
    you6: a.v6,
    us4: a.peer4.padEnd(18),
    us6: a.peer6,
    asn: u.asn,
    playerAsn: s.names.asn,
    prefix4: s.names.prefix4,
    prefix6: s.names.prefix6,
  });
  return {
    thread: `upstream-${u.id}`,
    subject: tx("mail.provisioning.subject", { asn: u.asn }),
    ...byUpstream(s, u, "upstreamAm", body),
  };
}

export const tracerouteAsk = (s: GameState): MailDraft => ({
  thread: "welcome",
  hint: "traceroute",
  subject: tx("mail.tracerouteAsk.subject"),
  ...fromCto(s, tx("mail.tracerouteAsk.body", { upstream: first(s).name, host: playerOf(s.names).hostname, target: first(s).target4 })),
});

export const tracerouteDone = (s: GameState): MailDraft => ({
  thread: "welcome",
  subject: tx("mail.tracerouteDone.subject"),
  ...fromCto(s, tx("mail.tracerouteDone.body", { upstream: second(s).name, iface: second(s).playerIface })),
});

export const secondUpstream = (s: GameState): MailDraft => ({
  thread: "redundancy",
  hint: "prefer-b",
  subject: tx("mail.secondUpstream.subject", { short: second(s).short }),
  ...fromCto(s, tx("mail.secondUpstream.body", { upstream: second(s).name, short: second(s).short, firstShort: first(s).short, asn: second(s).asn, iface: second(s).playerIface, probe: s.names.probe4 })),
});

export const finished = (s: GameState): MailDraft => ({
  thread: "redundancy",
  subject: tx("mail.finished.subject", { short: second(s).short }),
  ...fromCto(s, tx("mail.finished.body", { short: second(s).short, firstShort: first(s).short })),
});

export const secondRouter = (s: GameState): MailDraft => {
  const n = s.names;
  return {
    thread: "second-router",
    hint: "r2-order",
    subject: tx("mail.secondRouter.subject", { router: n.routers[1]! }),
    ...fromCto(s, tx("mail.secondRouter.body", { router: n.routers[1]!, first: n.routers[0]!, upstream: second(s).name, rack1: n.racks[0]!, rack2: n.racks[1]!, panel1: n.panels[0]!, panel2: n.panels[1]! })),
  };
};

export const r2Racked = (s: GameState): MailDraft => {
  const n = s.names;
  const lo = loopback(n, 2);
  return {
    thread: "second-router",
    hint: "r2-core",
    subject: tx("mail.r2Racked.subject", { router: n.routers[1]! }),
    ...fromCto(s, tx("mail.r2Racked.body", { router: n.routers[1]!, first: n.routers[0]!, asn: n.asn, lo4: lo.v4, lo6: lo.v6, host: fqdn(n, n.routers[1]!) })),
  };
};

export const moveB = (s: GameState, dueDay: number): MailDraft => {
  const n = s.names;
  const u = second(s);
  return {
    thread: "second-router",
    hint: "move-b",
    subject: tx("mail.moveB.subject", { router: n.routers[1]!, short: u.short }),
    ...fromCto(
      s,
      tx("mail.moveB.body", { upstream: u.name, short: u.short, router: n.routers[1]!, first: n.routers[0]!, xc: u.xc, panel: n.panels[1]!, rack: n.racks[1]!, due: dueDay, probe: n.probe4 }),
    ),
  };
};

export const maintenanceNotice = (s: GameState, day: number): MailDraft => ({
  thread: "pdu-maintenance",
  hint: "maintenance",
  subject: tx("mail.maintenanceNotice.subject", { day }),
  ...byCast(s, "dcDuty", tx("mail.maintenanceNotice.body", { day, racks: [...s.names.racks] })),
});

export const maintenanceDone = (s: GameState): MailDraft => ({
  thread: "pdu-maintenance",
  subject: tx("mail.maintenanceDone.subject"),
  ...byCast(s, "dcDuty", tx("mail.maintenanceDone.body")),
});

export const m2Finished = (s: GameState, hit: readonly string[]): MailDraft => ({
  thread: "second-router",
  subject: tx(hit.length ? "mail.m2Finished.hitSubject" : "mail.m2Finished.subject"),
  ...fromCto(s, hit.length ? tx("mail.m2Finished.hitBody", { hit: [...hit], n: hit.length }) : tx("mail.m2Finished.body")),
});
