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
} as const;

const manual = {
  /** Shown above a manual page that has no translation in the current language. */
  "manual.fallback": "This page is not translated yet; it is shown in English.",
} as const;

/** M1–M2 story mail (game `mail.ts`). */
const storyMail = {
  "mail.welcome.subject": "Welcome to {company}",
  "mail.welcome.body": `Welcome aboard!

You are running our first router, {host}, in the city1 datacenter. Our resources:

  AS number:     AS{asn}
  IPv4 prefix:   {prefix4}
  IPv6 prefix:   {prefix6}

Upstream A (AS{upAsn}) is already cabled to {iface} on {host}; their provisioning
mail with the link addresses should be in your inbox.

First job: bring up BGP with Upstream A over IPv4 and IPv6 and announce both of our prefixes to them.
Open a Terminal and run "ssh {host}". Interfaces live in /etc/systemd/network/*.network
(apply with "networkctl reload"); BGP lives in /etc/bird/bird.conf (apply with "birdc configure").
"birdc show protocols" and "birdc show route" tell you how it is going.

Every day costs money (rack, transit), so let's not take too long.

Dana`,
  "mail.provisioning.subject": "Your transit port is ready (AS{asn})",
  "mail.provisioning.body": `Hello,

Your transit port with Upstream {label} is live on your {iface}. BGP details:

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

Please run one BGP session per address family. We accept {prefix4} and {prefix6} from you and send
you a full table.

Upstream {label} Provisioning`,
  "mail.tracerouteAsk.subject": "Re: Welcome — sessions are up",
  "mail.tracerouteAsk.body": `Nice work: Upstream A shows both sessions Established and they are receiving our prefixes.

Now prove we can reach the Internet through them: from {host}, run

  traceroute {target}

and check that it gets all the way there.

Dana`,
  "mail.tracerouteDone.subject": "Re: Welcome — we are on the Internet",
  "mail.tracerouteDone.body": `That traceroute made it. We are on the Internet!

One upstream is one failure away from an outage, so I have ordered a second one. Upstream B will cable it to
{iface} tomorrow and mail you the details.

Dana`,
  "mail.secondUpstream.subject": "Second upstream: prefer B",
  "mail.secondUpstream.body": `Upstream B (AS{asn}) is cabled to {iface} now; their provisioning mail has the addresses.

Bring up both sessions with B, IPv4 and IPv6, and keep A running. B is cheaper per megabit, so I want our
outbound traffic to leave through B whenever B is up: give routes from B a higher local preference than
routes from A (bgp_local_pref in an import filter). For example, {probe} should go out via B.

Dana`,
  "mail.finished.subject": "Re: Second upstream: prefer B",
  "mail.finished.body": `Both upstreams are up and outbound traffic prefers B. If B fails, we fall back to A on our own.

That's our network on its feet. Tomorrow: a second router, so one box is not a single point of failure.

Thanks!
Dana`,
  "mail.secondRouter.subject": "A second router: r2",
  "mail.secondRouter.body": `Everything still runs through one box. Let's add a second router, r2, in another rack of the same datacenter.

1. Order it from the Catalogue: one r-small, SFP+-10G-LR optics (one for each end of the r1–r2 link, and one
   for r2's eth2, where Upstream B will move later) and a few single-mode patch cables.
2. When it is delivered (3 working days), open DCIM: rack it in Rack 2 as "r2", feed one PSU from PDU A and
   the other from PDU B, insert the optics, and cable r1 eth3 to r2 eth3 through the patch panels
   (p1 in Rack 1, p2 in Rack 2).

The Manual has pages on optics, patch panels and power if you need them.

Dana`,
  "mail.r2Racked.subject": "Re: A second router: r2",
  "mail.r2Racked.body": `r2 is racked, dual-fed, and the link to r1 is lit. Now make the two routers one network:

- Give r2 a loopback (203.0.113.2/32, 2001:db8:100::2/128) and address the r1–r2 link (e.g. 10.0.12.0/31).
- Run OSPF between r1 and r2 over eth3, with the loopbacks as stub interfaces.
- Run iBGP (AS{asn}) between the loopbacks: "source address" set to the local loopback, and
  "next hop self" so each router can reach the other's upstream.

"ssh r2.city1" works from the Terminal; "birdc show ospf neighbors" and "birdc show protocols" will tell you.

Dana`,
  "mail.moveB.subject": "Re: A second router: r2 — move Upstream B",
  "mail.moveB.body": `OSPF and iBGP are up. Last step: Upstream B should land on r2, so losing r1 does not take both upstreams.

I have asked the datacenter to move B's cross-connect to panel p2 port 1 in Rack 2 (remote hands, due day
{due}). Patch p2 port 1 to r2 eth2, move the eth2 addresses and the B sessions from r1 to r2, and keep
preferring B (local-pref) with next hop self towards r1. When {probe} from r1 goes out through r2 and B, we are done.

Dana`,
  "mail.maintenanceNotice.subject": "Planned maintenance: PDU feed A, day {day}",
  "mail.maintenanceNotice.body": `Hello,

On day {day} we will service the A-feed PDUs in Rack 1 and Rack 2. Feed A will be off for the whole day.
Equipment with a power supply on feed B keeps running; equipment fed only from A will lose power.

City1 Datacenter NOC`,
  "mail.maintenanceDone.subject": "Re: Planned maintenance: PDU feed A — completed",
  "mail.maintenanceDone.body": `Hello,

The A-feed maintenance is complete and the feed is back on.

City1 Datacenter NOC`,
  "mail.m2Finished.hitSubject": "PDU maintenance took routers down",
  "mail.m2Finished.hitBody": `The A-feed maintenance took {hit, list} offline for the day: {n, plural, one {it was} other {they were}} fed only from A.
Check the PSUs in DCIM so both feeds are used — the next maintenance should be a non-event.

Dana`,
  "mail.m2Finished.subject": "Two routers, two feeds, two upstreams",
  "mail.m2Finished.body": `The A-feed maintenance came and went without a blip: every router stayed up on feed B.

Two routers in two racks, both dual-fed, each with its own upstream. Nice work.

Dana`,
} as const;

export const en = { ...common, ...settings, ...manual, ...storyMail, ...businessMail, ...m3Mail, ...openPlayMail, ...systemMail, ...faults, ...tickets, ...ledger, ...okr, ...monitor, ...hints, ...uiShell, ...uiApps, ...senders, ...errors } as const;

export type MessageKey = keyof typeof en;
export type Messages = { readonly [K in MessageKey]: string };
