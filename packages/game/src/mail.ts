import type { GameState, Mail } from "./state.ts";
import { PLAYER, playerAddrs, PROBE4, UPSTREAM_A, UPSTREAM_B, type UpstreamSpec } from "./world.ts";

export type MailDraft = Omit<Mail, "id" | "day" | "read" | "to">;

const NOC = "noc@city1.example";
const cto = (s: GameState) => `Dana Okafor, CTO <cto@${s.company.toLowerCase().replace(/[^a-z]+/g, "")}.example>`;
const upstreamFrom = (u: UpstreamSpec) => `Upstream ${u.label} Provisioning <provisioning@upstream-${u.label.toLowerCase()}.example>`;

/** Delivers a message today. */
export function send(state: GameState, draft: MailDraft): Mail {
  const mail: Mail = { ...draft, id: `m${state.mail.length + 1}`, day: state.day, to: NOC, read: false };
  state.mail.push(mail);
  return mail;
}

export const welcome = (s: GameState): MailDraft => ({
  thread: "welcome",
  from: cto(s),
  subject: `Welcome to ${s.company}`,
  body: `Welcome aboard!

You are running our first router, ${PLAYER.hostname}, in the city1 datacenter. Our resources:

  AS number:     AS${PLAYER.asn}
  IPv4 prefix:   ${PLAYER.prefix4}
  IPv6 prefix:   ${PLAYER.prefix6}

Upstream A (AS${UPSTREAM_A.asn}) is already cabled to ${UPSTREAM_A.playerIface} on ${PLAYER.hostname}; their provisioning
mail with the link addresses should be in your inbox.

First job: bring up BGP with Upstream A over IPv4 and IPv6 and announce both of our prefixes to them.
Open a Terminal and run "ssh ${PLAYER.hostname}". Interfaces live in /etc/systemd/network/*.network
(apply with "networkctl reload"); BGP lives in /etc/bird/bird.conf (apply with "birdc configure").
"birdc show protocols" and "birdc show route" tell you how it is going.

Every day costs money (rack, transit), so let's not take too long.

Dana`,
});

function provisioning(u: UpstreamSpec): MailDraft {
  const a = playerAddrs(u);
  return {
    thread: `upstream-${u.label.toLowerCase()}`,
    from: upstreamFrom(u),
    subject: `Your transit port is ready (AS${u.asn})`,
    body: `Hello,

Your transit port with Upstream ${u.label} is live on your ${u.playerIface}. BGP details:

            IPv4               IPv6
  Link net  ${u.link4.padEnd(18)} ${u.link6}
  You       ${a.v4.padEnd(18)} ${a.v6}
  Us        ${a.peer4.padEnd(18)} ${a.peer6}

  Our AS:   AS${u.asn}
  Your AS:  AS${PLAYER.asn}

Please run one BGP session per address family. We accept ${PLAYER.prefix4} and ${PLAYER.prefix6} from you and send
you a full table.

Upstream ${u.label} Provisioning`,
  };
}

export const upstreamA = (): MailDraft => provisioning(UPSTREAM_A);
export const upstreamB = (): MailDraft => provisioning(UPSTREAM_B);

export const tracerouteAsk = (s: GameState): MailDraft => ({
  thread: "welcome",
  from: cto(s),
  subject: "Re: Welcome — sessions are up",
  body: `Nice work: Upstream A shows both sessions Established and they are receiving our prefixes.

Now prove we can reach the Internet through them: from ${PLAYER.hostname}, run

  traceroute ${UPSTREAM_A.target4}

and check that it gets all the way there.

Dana`,
});

export const tracerouteDone = (s: GameState): MailDraft => ({
  thread: "welcome",
  from: cto(s),
  subject: "Re: Welcome — we are on the Internet",
  body: `That traceroute made it. We are on the Internet!

One upstream is one failure away from an outage, so I have ordered a second one. Upstream B will cable it to
${UPSTREAM_B.playerIface} tomorrow and mail you the details.

Dana`,
});

export const secondUpstream = (s: GameState): MailDraft => ({
  thread: "redundancy",
  from: cto(s),
  subject: "Second upstream: prefer B",
  body: `Upstream B (AS${UPSTREAM_B.asn}) is cabled to ${UPSTREAM_B.playerIface} now; their provisioning mail has the addresses.

Bring up both sessions with B, IPv4 and IPv6, and keep A running. B is cheaper per megabit, so I want our
outbound traffic to leave through B whenever B is up: give routes from B a higher local preference than
routes from A (bgp_local_pref in an import filter). For example, ${PROBE4} should go out via B.

Dana`,
});

export const finished = (s: GameState): MailDraft => ({
  thread: "redundancy",
  from: cto(s),
  subject: "Re: Second upstream: prefer B",
  body: `Both upstreams are up and outbound traffic prefers B. If B fails, we fall back to A on our own.

That's our network on its feet. Next up: racks, cabling and monitoring (coming in M2).

Thanks!
Dana`,
});
