/**
 * Real faults (game `faults/`): what customers report (`fault.<symptom>.{subject,body}`, symptoms only, never the
 * cause), what the responsible party found (`fault.cause.<kind>`), and tickets raised with suppliers and customers.
 */
export const faults = {
  "fault.linkDown.subject": "Our circuit to you is down",
  "fault.linkDown.body": "Our port towards you on circuit {xc} has had no link since this morning. Nothing changed on our side; the port lights are off.",
  "fault.linkErrors.subject": "Errors and packet loss on our link to you",
  "fault.linkErrors.body": "Our port on circuit {xc} counts more input errors every day and we see packet loss. The link is still up, but it is getting worse.",
  "fault.remote.subject": "Cannot reach {target}",
  "fault.remote.body": "Since this morning we cannot reach {target} (and the rest of {specific}); everything else on the Internet works.",
  "fault.inbound.subject": "Part of the Internet cannot reach us",
  "fault.inbound.body": "Our monitoring probe at {target} says our servers at {addr} stopped answering this morning. Probes elsewhere still reach us fine.",
  "fault.offline.subject": "We are offline",
  "fault.offline.body": "Our BGP session with you has not come up since our maintenance last night, and nobody can reach us.",
  "fault.offline.backbone.body": "Since this morning nobody can reach us and we cannot reach anything. Our router and our link to you look fine, and we changed nothing.",
  "fault.unreachable.subject": "Nobody can reach {addr}",
  "fault.unreachable.body": "Since this morning many users cannot reach our servers at {addr}. Our own network looks fine.",
  "fault.slow.subject": "Downloads from {probe} crawl",
  "fault.slow.body": "Transfers from {probe} have been painfully slow since this morning and pings to it are much higher than usual. Other sites are fine.",
  "fault.stall.subject": "Large transfers stall",
  "fault.stall.body": "Web pages load, but large downloads and VPN tunnels stall after a few seconds. It started after we replaced our router.",
  "fault.full.subject": "Everything is slow",
  "fault.full.body": "Our users complain that everything is slow, and our graphs show our port towards you full all day.",
  "fault.flood.subject": "Under attack: {addr}",
  "fault.flood.body": "One of our servers, {addr}, is getting a flood of traffic, and everything else on our connection suffers.",
  "fault.fixed": "It works again on our side. Thanks!",

  "fault.cause.upstream-session-reset": "A reset on our edge router left the BGP sessions with {company} administratively down. We brought them back up.",
  "fault.cause.upstream-filter": "A prefix-filter update on our side dropped {prefix} from your sessions. We corrected the filter.",
  "fault.cause.upstream-congestion": "An internal backbone link of ours ran at full capacity, adding delay and loss on traffic through it. We added capacity.",
  "fault.cause.customer-wrong-as": "Our new router was set up with AS{asn} instead of our own AS: a typo. We corrected it.",
  "fault.cause.customer-extra-prefix": "Our router announced {halves} by mistake: someone else's address space. We removed it.",
  "fault.cause.customer-mtu": "Our new router came with an MTU of {mtu} on the port towards you. We set it back to match yours.",
  "fault.cause.customer-saturation": "A backup job of ours sent far more traffic than our port can carry. We rescheduled it and capped it.",
  "fault.cause.remote-hijack": "{actor} (AS{actorAsn}) announced {halves}, which is not theirs, and we accepted it from them. We filter it now.",
  "fault.cause.route-leak": "{actor} (AS{actorAsn}) leaked {halves} to us and we passed it on. We filter the leak now.",
  "fault.cause.ddos": "We see the flood towards your address and now filter it at our edge, before it reaches your port.",

  // Side stories (game `side/`): offer, done, failed and declined mail per story.
  "error.side.none": "no side story {story}",
  "error.side.closed": "side story {story} has ended",
  "side.slow-internet.offer.subject": "Our subscribers say the Internet is slow",
  "side.slow-internet.offer.body": "Since we installed new equipment last week, our subscribers complain that big downloads and video calls hang, while web pages load fine. Our servers at {addr} look healthy. Could you check your side? We would like this sorted by day {day}.",
  "side.slow-internet.done.subject": "Downloads are fast again",
  "side.slow-internet.done.body": "Our subscribers are happy again: large downloads and video calls work. Thank you for digging into it.",
  "side.slow-internet.failed.subject": "Still slow: we are disappointed",
  "side.slow-internet.failed.body": "Day {day} has passed and our subscribers still complain. We will have to tell them it is our provider's fault.",
  "side.slow-internet.declined.subject": "Understood, we will look ourselves",
  "side.slow-internet.declined.body": "Understood. We will ask our equipment vendor instead.",
  "side.intern-change.offer.subject": "Something changed on {router} yesterday",
  "side.intern-change.offer.body": "{customer} cannot reach {target} since yesterday afternoon. Jun was logged in on {router} yesterday and may have tried something. His shell history and any backup he made are still on the box. Find what changed and roll it back by day {day}, please. If you would rather not, decline and I'll have Jun undo it.",
  "side.intern-change.done.subject": "Sorry about {router}",
  "side.intern-change.done.body": "I'm so sorry: I was testing a blackhole route for a ticket and forgot to remove it. Thank you for cleaning up after me. I will ask before I touch a production router again.",
  "side.intern-change.failed.subject": "I rolled back {router} myself",
  "side.intern-change.failed.body": "Day {day} came and {target} was still unreachable, so I took Jun's test route out myself. Let's not leave customers waiting like that again.",
  "side.intern-change.declined.subject": "OK, Jun will undo it",
  "side.intern-change.declined.body": "No problem: Jun has taken his test route out of {router} and left the rest of the config alone.",
  "side.intern-change.stuck.subject": "Jun's route on {router}: BIRD will not load the file",
  "side.intern-change.stuck.body": "I took Jun's test route out of /etc/bird/bird.conf on {router}, but birdc configure refuses the file:\n\n  {error}\n\nThat is not one of Jun's lines, so I have left it for whoever is editing it. Until the file loads, BIRD keeps running the old config, Jun's blackhole included, and {target} stays unreachable. Fix the error and run birdc configure.",
  "side.fibre-degrading.offer.subject": "Maintenance observation: falling light on {port}",
  "side.fibre-degrading.offer.body": "During this week's routine checks we logged the receive level on your port {port} at {rx} dBm, and it is lower each day. That usually means a dirty or damaged patch or optic. Please replace them before the link goes dark; we suggest by day {day}. If you would rather we handle it, decline and our remote hands will fit a new patch.",
  "side.fibre-degrading.done.subject": "Observation closed: {port}",
  "side.fibre-degrading.done.body": "The receive level on {port} is back to normal after your replacement. We have closed the observation. No further action needed.",
  "side.fibre-degrading.failed.subject": "Outage: LOS on {port}",
  "side.fibre-degrading.failed.body": "Your port {port} lost signal this morning: the receive level fell below the optic's sensitivity. The circuit is down until the patch is replaced. This was reported to you in advance.",
  "side.fibre-degrading.declined.subject": "Remote hands: patch replaced on {port}",
  "side.fibre-degrading.declined.body": "As requested, our remote hands fitted a new patch cable on {port}. The receive level is back to normal.",
} as const;

/** Service tickets, their log, fault mail and supplier tickets (game `business/tickets.ts`, `faults/`, `provisioning.ts`, `leaks.ts`). */
export const tickets = {
  "ticket.log.opened": "Opened",
  "ticket.log.breached": "SLA breached (due day {due})",
  "ticket.log.loaSent": "LOA sent to the datacenter",
  "ticket.log.xcOrdered": "Cross-connect ordered: waiting for the datacenter",
  "ticket.log.xcOrderedRh": "Cross-connect ordered (remote hands {rh}): waiting for the datacenter",
  "ticket.log.lit": "Customer circuit lit",
  "ticket.log.xcDelivered": "Cross-connect delivered on {panel} port {port}: patch it to a router port",
  "ticket.log.live": "BGP up, prefixes received{filtered, select, yes {, import filter in place} other {, NO import filter limiting the customer's prefixes}}; billing starts today",
  "ticket.log.cancelled": "Closed: {name} cancelled after {late} working days late",
  "ticket.log.left": "Closed: the customer has left",
  "ticket.log.leakGone": "The leaked prefix no longer reaches your routing table",
  "ticket.log.symptomGone": "The network shows the problem gone",
  "ticket.log.supplierRaised": "Ticket {id} raised with {party}; they answer by day {day}",
  "ticket.log.supplierFixed": "{party} found and fixed a fault on their side (ticket {id})",
  "ticket.log.supplierNff": "{party}: no fault found (ticket {id})",
  "ticket.log.partyFixed": "{party} found and fixed a problem on their side by themselves",
  "ticket.provision.subject": "Provision {name} ({port} Mbps, AS{asn})",
  "ticket.provision.body": "Deliver {name}'s {port} Mbps port by day {due}: send the LOA, order the cross-connect, cable it, then bring up BGP with an import filter limited to their prefixes.",
  "ticket.fault.subject": "{name}: {subject}",
  "ticket.leak.subject": "Route leak: AS{asn} announces {prefix}",
  "ticket.leak.body": "{name} (AS{asn}) announces {prefix}, which belongs to {upstream} (AS{upAsn}), and your routers accept it. Limit your import filter for the customer to its own prefixes ({prefix4}, {prefix6}). Resolved once the leak no longer reaches your routing table.",
  "credit.ticketBreach": "ticket {ticket} past its SLA",
  "mail.fault.subject": "[{ticket}] {subject}",
  "mail.fault.body": `{symptom}

Please have a look (ticket {ticket}).

{name}`,
  "mail.fault.fixedSubject": "Re: [{ticket}] {subject} — fixed",
  "mail.fault.fixedBody": `{text}

{name}`,
  "mail.supplierTicket.ackSubject": "[{id}] Ticket received",
  "mail.supplierTicket.ackBody": `We have your ticket {id}:

  {note}

We are looking into it and will answer by day {day}.`,
  "mail.supplierTicket.fixedSubject": "[{id}] Fault found and fixed",
  "mail.supplierTicket.fixedBody": `Ticket {id}: we found a problem on our side.

{cause}`,
  "mail.supplierTicket.nffSubject": "[{id}] No fault found",
  "mail.supplierTicket.nffBody": `Ticket {id}: we checked our side and found no fault. Please send traceroutes or other evidence if you still see a problem in our network.

As per our terms, a no-fault-found investigation is charged at {fee, money}.`,
  "mail.supplierTicket.nffCustomerBody": "Ticket {id}: we checked everything on our side and found nothing wrong. Are you sure the problem is with us?",
  "mail.supplierTicket.customerSigned": `{body}

{name}`,
  "mail.partyFixed.subject": "Reason for outage: problem on our side resolved",
  "mail.partyFixed.body": `Our own checks found a problem that may have affected you; it is resolved.

{cause}`,
  "ledger.nffFee": "No-fault-found fee: {party} ticket {id}",
} as const;
