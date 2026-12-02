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
|fault|a live customer reports a problem|you pick the right way to handle it. See [Faults](#faults)|
|security|a customer's route leak gets into your network|the leaked prefix no longer reaches your routing table. See [Route leaks](leaks.md)|

## The list

**Show** picks open and waiting tickets (the default), one state, or all; **Type** picks one type. The **SLA** column counts the working days left. A ticket past its SLA is shown in red. The toolbar shows your reputation and any security marks.

Click a ticket to see its description, its log, and for a provisioning ticket a checklist of the steps done and to do with the customer's link addresses. **Open ticket** on a mail opens the Tickets app on that ticket.

## States

1. **Open:** waiting for you.
2. **Waiting:** waiting for someone else: the datacenter (a cross-connect on order) or the customer (checking whether your fix worked).
3. **Resolved.**

## SLA

|Priority|SLA|
|---|---|
|high|2 working days|
|normal|3 working days|
|low|5 working days|

A provisioning ticket is due on the contract's delivery day. A ticket past its SLA costs reputation once. For a fault ticket the customer also gets an SLA credit on its next invoice: 5% of its monthly commit charge, at least $50. Provisioning and security tickets earn no credit: the contract's late penalty covers a late delivery, and a leak costs you a security mark instead. A ticket past its due day over a weekend is marked breached on the next working day.

## Faults

A fault ticket describes a symptom, such as evening packet loss, an unreachable network or a session that keeps flapping, and lists two to four ways to handle it. Exactly one of them is right. Each has a hint: how to reason about the symptom and where you would look, in the [Terminal](app-terminal.md), [Monitor](app-monitor.md) or a portal, or what to ask the customer. The fault happens on the customer's side of the story; your own network does not change, so the hints are about method rather than what your graphs will show today.

- **Do this** on the right option resolves the ticket and the customer thanks you.
- A wrong option puts the ticket in **Waiting** for one or two working days, until the customer reports that it is still broken. The SLA keeps running while you wait.

Live customers report faults now and then: on average about one every two months, a little more often for broadband providers and less often for enterprises.

## Reputation

Customers weigh your reputation when they decide on a quote. It starts at 50%.

|Event|Change|
|---|---|
|ticket resolved within its SLA|+2%|
|customer delivered on time|+3%|
|ticket past its SLA|−5%|
|each working day a delivery is late|−1%|
|security mark (a route leak got through)|−10%|
|customer leaves|−2%|
