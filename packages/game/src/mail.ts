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
  hint: "traceroute",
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
  hint: "prefer-b",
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

That's our network on its feet. Tomorrow: a second router, so one box is not a single point of failure.

Thanks!
Dana`,
});

const DC_NOC = "City1 Datacenter <noc@dc.city1.example>";

export const secondRouter = (s: GameState): MailDraft => ({
  thread: "r2",
  hint: "r2-order",
  from: cto(s),
  subject: "A second router: r2",
  body: `Everything still runs through one box. Let's add a second router, r2, in another rack of the same datacenter.

1. Order it from the Catalogue: one r-small, SFP+-10G-LR optics (one for each end of the r1–r2 link, and one
   for r2's eth2, where Upstream B will move later) and a few single-mode patch cables.
2. When it is delivered (3 working days), open DCIM: rack it in Rack 2 as "r2", feed one PSU from PDU A and
   the other from PDU B, insert the optics, and cable r1 eth3 to r2 eth3 through the patch panels
   (p1 in Rack 1, p2 in Rack 2).

The Manual has pages on optics, patch panels and power if you need them.

Dana`,
});

export const r2Racked = (s: GameState): MailDraft => ({
  thread: "r2",
  hint: "r2-core",
  from: cto(s),
  subject: "Re: A second router: r2",
  body: `r2 is racked, dual-fed, and the link to r1 is lit. Now make the two routers one network:

- Give r2 a loopback (203.0.113.2/32, 2001:db8:100::2/128) and address the r1–r2 link (e.g. 10.0.12.0/31).
- Run OSPF between r1 and r2 over eth3, with the loopbacks as stub interfaces.
- Run iBGP (AS${PLAYER.asn}) between the loopbacks: "source address" set to the local loopback, and
  "next hop self" so each router can reach the other's upstream.

"ssh r2.city1" works from the Terminal; "birdc show ospf neighbors" and "birdc show protocols" will tell you.

Dana`,
});

export const moveB = (s: GameState, dueDay: number): MailDraft => ({
  thread: "r2",
  hint: "move-b",
  from: cto(s),
  subject: "Re: A second router: r2 — move Upstream B",
  body: `OSPF and iBGP are up. Last step: Upstream B should land on r2, so losing r1 does not take both upstreams.

I have asked the datacenter to move B's cross-connect to panel p2 port 1 in Rack 2 (remote hands, due day
${dueDay}). Patch p2 port 1 to r2 eth2, move the eth2 addresses and the B sessions from r1 to r2, and keep
preferring B (local-pref) with next hop self towards r1. When ${PROBE4} from r1 goes out through r2 and B, we are done.

Dana`,
});

export const maintenanceNotice = (day: number): MailDraft => ({
  thread: "pdu-maintenance",
  hint: "maintenance",
  from: DC_NOC,
  subject: `Planned maintenance: PDU feed A, day ${day}`,
  body: `Hello,

On day ${day} we will service the A-feed PDUs in Rack 1 and Rack 2. Feed A will be off for the whole day.
Equipment with a power supply on feed B keeps running; equipment fed only from A will lose power.

City1 Datacenter NOC`,
});

export const maintenanceDone = (): MailDraft => ({
  thread: "pdu-maintenance",
  from: DC_NOC,
  subject: "Re: Planned maintenance: PDU feed A — completed",
  body: `Hello,

The A-feed maintenance is complete and the feed is back on.

City1 Datacenter NOC`,
});

export const m2Finished = (s: GameState, hit: readonly string[]): MailDraft => ({
  thread: "r2",
  from: cto(s),
  subject: hit.length ? "PDU maintenance took routers down" : "Two routers, two feeds, two upstreams",
  body: hit.length
    ? `The A-feed maintenance took ${hit.join(" and ")} offline for the day: ${hit.length > 1 ? "they were" : "it was"} fed only from A.
Check the PSUs in DCIM so both feeds are used — the next maintenance should be a non-event.

Dana`
    : `The A-feed maintenance came and went without a blip: every router stayed up on feed B.

Two routers in two racks, both dual-fed, each with its own upstream. Nice work.

Dana`,
});
