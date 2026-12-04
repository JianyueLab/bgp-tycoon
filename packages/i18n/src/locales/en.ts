/**
 * English, the source catalogue. Keys are `area.thing`; templates use `format.ts` syntax and never contain literal
 * braces. Networking terms stay English in every locale (GLOSSARY.md). Sections are merged into `en` at the bottom.
 */
import { businessMail } from "./en/business-mail.ts";
import { faults, tickets } from "./en/faults.ts";
import { hints } from "./en/hints.ts";
import { ledger } from "./en/ledger.ts";
import { m3Mail } from "./en/m3-mail.ts";
import { monitor } from "./en/monitor.ts";
import { okr } from "./en/okr.ts";
import { openPlayMail } from "./en/open-play-mail.ts";
import { systemMail } from "./en/system-mail.ts";
import { errors } from "./en/errors.ts";
import { senders } from "./en/senders.ts";
import { uiApps } from "./en/ui-apps.ts";
import { uiShell } from "./en/ui-shell.ts";
import { ix } from "./en/ix.ts";
import { ch4 } from "./en/ch4.ts";
import { todo } from "./en/todo.ts";
import { ipam } from "./en/ipam.ts";
import { calendar } from "./en/calendar.ts";
import { city } from "./en/city.ts";
import { ch6 } from "./en/ch6.ts";
import { sideM6 } from "./en/side-m6.ts";
import { ch5 } from "./en/ch5.ts";
import { acq } from "./en/acq.ts";
import { deal } from "./en/deal.ts";
import { board } from "./en/board.ts";
import { ch7 } from "./en/ch7.ts";

const common = {
  "common.day": "Day {day}",
  /** Text that is the same in every language: model names, protocol states, names. */
  "common.verbatim": "{text}",
} as const;

const settings = {
  "settings.display": "Display",
  "settings.scale": "Scale",
  "settings.fontSize": "Font size",
  "settings.px": "px",
  "settings.language": "Language",
  "settings.languageLabel": "Language",
  "settings.game": "Game",
  "settings.confirmEndDay": "Confirm before ending the day",
} as const;

const manual = {
  /** Shown above a manual page that has no translation in the current language. */
  "manual.fallback": "This page is not translated yet; it is shown in English.",
} as const;

/** M1–M2 story mail (game `mail.ts`). */
const storyMail = {
  "mail.welcome.subject": "Welcome to {company}",
  "mail.welcome.body": `Welcome aboard!

You are running our first router, {host}, in {dc}. Our resources:

  AS number:     AS{asn}
  IPv4 prefix:   {prefix4}
  IPv6 prefix:   {prefix6}

{upstream} (AS{upAsn}) is already cabled to {iface} on {host}; their provisioning
mail with the link addresses should be in your inbox.

First job: bring up BGP with {upstream} over IPv4 and IPv6 and announce both of our prefixes to them.
Open a Terminal and run "ssh {host}". Interfaces live in /etc/systemd/network/*.network
(apply with "networkctl reload"); BGP lives in /etc/bird/bird.conf (apply with "birdc configure").
"birdc show protocols" and "birdc show route" tell you how it is going.

Every day costs money (rack, transit), so let's not take too long.

(Every company, person, network and address in this game is fictional.)`,
  "mail.provisioning.subject": "Your transit port is ready (AS{asn})",
  "mail.provisioning.body": `Hello,

Your transit port with {upstream} is live on your {iface} (cross-connect {xc}). BGP details:

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

Please run one BGP session per address family. We accept {prefix4} and {prefix6} from you and send
you a full table.`,
  "mail.tracerouteAsk.subject": "Re: Welcome — sessions are up",
  "mail.tracerouteAsk.body": `Nice work: {upstream} shows both sessions Established and they are receiving our prefixes.

Now prove we can reach the Internet through them: from {host}, run

  traceroute {target}

and check that it gets all the way there.`,
  "mail.tracerouteDone.subject": "Re: Welcome — we are on the Internet",
  "mail.tracerouteDone.body": `That traceroute made it. We are on the Internet!

One upstream is one failure away from an outage, so I have ordered a second one. {upstream} will cable it to
{iface} tomorrow and mail you the details.`,
  "mail.secondUpstream.subject": "Second upstream: prefer {short}",
  "mail.secondUpstream.body": `{upstream} (AS{asn}) is cabled to {iface} now; their provisioning mail has the addresses.

Bring up both sessions with {short}, IPv4 and IPv6, and keep {firstShort} running. {short} is cheaper per megabit, so I
want our outbound traffic to leave through {short} whenever it is up: give routes from {short} a higher local
preference than routes from {firstShort} (bgp_local_pref in an import filter). For example, {probe} should go out via {short}.`,
  "mail.finished.subject": "Re: Second upstream: prefer {short}",
  "mail.finished.body": `Both upstreams are up and outbound traffic prefers {short}. If {short} fails, we fall back to {firstShort} on our own.

That's our network on its feet. Tomorrow: a second router, so one box is not a single point of failure.

Thanks!`,
  "mail.secondRouter.subject": "A second router: {router}",
  "mail.secondRouter.body": `Everything still runs through one box. Let's add a second router, {router}, in another rack of the same datacenter.

1. Order it from the Catalogue: one r-small, SFP+-10G-LR optics (one for each end of the {first}–{router} link, and
   one for {router}'s eth2, where {upstream} will move later) and a few single-mode patch cables.
2. When it is delivered (3 working days), open DCIM: rack it in rack {rack2} as "{router}", feed one PSU from PDU A
   and the other from PDU B, insert the optics, and cable {first} eth3 to {router} eth3 through the patch panels
   ({panel1} in rack {rack1}, {panel2} in rack {rack2}).

The Manual has pages on optics, patch panels and power if you need them.`,
  "mail.r2Racked.subject": "Re: A second router: {router}",
  "mail.r2Racked.body": `{router} is racked, dual-fed, and the link to {first} is lit. Now make the two routers one network:

- Give {router} a loopback ({lo4}/32, {lo6}/128) and address the {first}–{router} link (e.g. 10.0.12.0/31).
- Run OSPF between {first} and {router} over eth3, with the loopbacks as stub interfaces.
- Run iBGP (AS{asn}) between the loopbacks: "source address" set to the local loopback, and
  "next hop self" so each router can reach the other's upstream.

"ssh {host}" works from the Terminal; "birdc show ospf neighbors" and "birdc show protocols" will tell you.`,
  "mail.moveB.subject": "Re: A second router: {router} — move {short}",
  "mail.moveB.body": `OSPF and iBGP are up. Last step: {upstream} should land on {router}, so losing {first} does not take both upstreams.

I have asked the datacenter to move their cross-connect {xc} to panel {panel} port 1 in rack {rack} (remote hands,
due day {due}). Patch {panel} port 1 to {router} eth2, move the eth2 addresses and the {short} sessions from {first} to
{router}, and keep preferring {short} (local-pref) with next hop self towards {first}. When {probe} from {first} goes out
through {router} and {short}, we are done.`,
  "mail.maintenanceNotice.subject": "Planned maintenance: PDU feed A, day {day}",
  "mail.maintenanceNotice.body": `Hello,

On day {day} we will service the A-feed PDUs in racks {racks, list}. Feed A will be off for the whole day.
Equipment with a power supply on feed B keeps running; equipment fed only from A will lose power.`,
  "mail.maintenanceDone.subject": "Re: Planned maintenance: PDU feed A — completed",
  "mail.maintenanceDone.body": `Hello,

The A-feed maintenance is complete and the feed is back on.`,
  "mail.m2Finished.hitSubject": "PDU maintenance took routers down",
  "mail.m2Finished.hitBody": `The A-feed maintenance took {hit, list} offline for the day: {n, plural, one {it was} other {they were}} fed only from A.
Check the PSUs in DCIM so both feeds are used — the next maintenance should be a non-event.`,
  "mail.m2Finished.subject": "Two routers, two feeds, two upstreams",
  "mail.m2Finished.body": `The A-feed maintenance came and went without a blip: every router stayed up on feed B.

Two routers in two racks, both dual-fed, each with its own upstream. Nice work.`,
  /** Any signed mail: the body, then the sender's signature (game `cast.ts`). */
  "mail.withSignature": `{body}

{signature}`,
} as const;

/** The cast (game `cast.ts`): roles, signatures and team mailboxes. Person and company names are never translated. */
const cast = {
  "cast.role.ceo": "CEO",
  "cast.role.cto": "CTO",
  "cast.role.finance": "Finance Lead",
  "cast.role.sales": "Head of Sales",
  "cast.role.intern": "Network Intern",
  "cast.role.dcDuty": "Duty Manager",
  "cast.role.upstreamNoc": "NOC Engineer",
  "cast.role.upstreamAm": "Account Manager",
  "cast.role.ixOps": "IX Operations",
  "cast.role.hostmaster": "Hostmaster",
  "cast.role.hostingCustomer": "Head of Infrastructure",
  "cast.role.broadbandCustomer": "Operations Manager",
  /** A person's signature under a mail. */
  "cast.signature": `{name}
{role}, {org}`,
  /** A team mailbox's signature. */
  "cast.signature.team": "{org} {team}",
  "cast.team.noc": "NOC",
  "cast.team.provisioning": "Provisioning",
  "cast.team.billing": "Billing",
  "cast.team.peering": "Peering",
  "cast.team.orders": "Orders",
  "cast.team.board": "Board of Directors",
} as const;

export const en = { ...common, ...settings, ...manual, ...storyMail, ...cast, ...businessMail, ...m3Mail, ...openPlayMail, ...systemMail, ...faults, ...tickets, ...ledger, ...okr, ...monitor, ...hints, ...uiShell, ...uiApps, ...senders, ...errors, ...ix, ...ch4, ...todo, ...ipam, ...calendar, ...city, ...ch6, ...sideM6, ...ch5, ...acq, ...deal, ...board, ...ch7 } as const;

export type MessageKey = keyof typeof en;
export type Messages = { readonly [K in MessageKey]: string };
