---
title: Tickets
section: Apps
order: 12
topics: tickets, ticket, sla
---
Tickets lists the work customers are waiting for. Each ticket has a type, a priority, the customer, a state and an SLA: the last working day it must be resolved by.

|Type|Opened when|Resolved when|
|---|---|---|
|provisioning|a customer signs|the customer's BGP session is up with its prefixes received. See [Provisioning a customer](provisioning.md)|
|fault|a live customer notices a problem|the problem is gone, as the network shows it. See [Fault tickets](#fault-tickets)|
|security|a customer's route leak gets into your network|the leaked prefix no longer reaches your routing table. See [Route leaks](leaks.md)|

## The list

**Show** picks open and waiting tickets (the default), one state, or all; **Type** picks one type. The **SLA** column counts the working days left. A ticket past its SLA is shown in red. The toolbar shows your reputation and any security marks.

Click a ticket to see its description, its log, any supplier tickets raised for it, and for a provisioning ticket a checklist of the steps done and to do with the customer's link addresses. **Open ticket** on a mail opens the Tickets app on that ticket.

## States

1. **Open:** waiting for you.
2. **Waiting:** waiting for someone else: the datacenter (a cross-connect on order) or a supplier you raised a ticket with, until the day they promised to answer.
3. **Resolved.**

## Fault tickets

A fault ticket says only what the customer sees: a circuit with no link, errors on a link, a part of the Internet they cannot reach, servers nobody can reach, slow downloads, large transfers that stall, a full port, a flood of traffic. It never says why. Finding the cause is your job: [Troubleshooting faults](troubleshooting.md) shows where to look for each kind of symptom.

The ticket closes by itself as soon as the symptom is gone in the simulation, whoever fixed it and however. A fix on your side, a fix by the party at fault, or a change that routes around the problem all count, as long as the customer no longer sees the symptom. A change that only hides part of it does not close the ticket. When it closes, the customer mails to say it works again.

The cause can sit in four places:

- **your own network or datacenter:** only you can fix it,
- **an upstream's network:** the upstream fixes it once you raise a supplier ticket,
- **the customer's own router:** the customer fixes it once you raise a supplier ticket,
- **elsewhere on the Internet**, arriving through an upstream: that upstream can filter it once you raise a supplier ticket.

A party at fault notices by itself in the end and sends a "Reason for outage" mail, but usually only after your SLA has run out.

## Supplier tickets

A supplier ticket asks an upstream or a connected customer to look at a problem on their side. Raise one from the **Supplier tickets** section of the Tickets app, where you pick the party, or from the form under a party's answer to an earlier supplier ticket, where the party is already set. Choose the fault ticket it is for, if any, and describe what you see on their side: they read the note, so give the addresses and what your tests show.

- The party acknowledges by mail with the day it will answer.
- The fault ticket it is for goes to **Waiting** until that day. Its SLA keeps running while it waits.
- If the problem is theirs, they fix it in one or two working days and mail you the cause.
- If it is not, they answer "no fault found" the next working day. An upstream bills $150 for the investigation; a customer thinks a little less of you (−1% reputation).

You can have one open supplier ticket with each party at a time. The **Supplier tickets** section lists every ticket raised, with its party, day, the fault ticket it belongs to and its outcome. Test before you raise one: a wrong guess costs money or goodwill, and a day of SLA.

Once the second city is open, its upstream and the long-haul carriers take supplier tickets too. A carrier splices a cut circuit the next working day after your ticket, and bills $150 like an upstream when it finds nothing wrong.

## SLA

|Priority|SLA|
|---|---|
|high|2 working days|
|normal|3 working days|
|low|5 working days|

A fault's priority depends on how badly it hurts: a circuit down, a customer offline or an attack is high; slow or partly broken service is normal. A provisioning ticket is due on the contract's delivery day. A ticket past its SLA costs reputation once. For a fault ticket the customer also gets an SLA credit on its next invoice: 5% of its monthly commit charge, at least $50. Provisioning and security tickets earn no credit: the contract's late penalty covers a late delivery, and a leak costs you a security mark instead. A ticket past its due day over a weekend is marked breached on the next working day.

## Reputation

Customers weigh your reputation when they decide on a quote. It starts at 50%.

|Event|Change|
|---|---|
|ticket resolved within its SLA|+2%|
|customer delivered on time|+3%|
|ticket past its SLA|−5%|
|each working day a delivery is late|−1%|
|security mark (a route leak got through)|−10%|
|supplier ticket to a customer with no fault found|−1%|
|customer leaves|−2%|
