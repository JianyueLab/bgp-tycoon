---
title: Mail
section: Apps
order: 3
topics: mail
---
Mail is how the company, your providers and the datacenter talk to you. New mail arrives in the morning, and sometimes during the day right after you finish something.

The inbox lists threads, newest first. Unread threads are shown in bold, and a reply is grouped with the message it answers. The number in brackets is the number of messages in the thread. Click a thread to read it.

Mail often contains what you need to configure: link addresses, AS numbers and prefixes. Read it carefully. The **NetOS** button, the **Apps** submenu and the Mail desktop icon show the number of unread messages.

Mail you will see:

- from the CTO: what the company wants next, and feedback when you finish it,
- from upstream providers: port provisioning details and maintenance notices,
- from the datacenter: deliveries, completed [remote hands](remote-hands.md) jobs and planned power maintenance,
- from customers: enquiries, answers to your quotes, BGP details and fault reports,
- from the RIR, other networks at the IX, and the board.

A remote hands completion mail always says the job is done. Check the result yourself.

## Action buttons

Some messages carry an action below their text:

|Message|Action|
|---|---|
|A customer's enquiry|A **quote form**: port, commit, commit and burst rates, term and delivery days, filled in with a starting offer. It shows what the customer would pay a month at its expected peak and the market price for the same. **Send quote**; the customer answers the next working day. See [Quotes and contracts](sales.md).|
|A counter-offer|**Accept counter-offer** signs at the customer's price. You can also send a new quote from the enquiry instead.|
|A signed contract|**Send LOA to the datacenter** starts provisioning. See [Provisioning a customer](provisioning.md).|
|A fault report or route leak|**Open ticket** shows the ticket in [Tickets](app-tickets.md).|
|A renewal request|**Renew** extends the contract for another term.|
|An upstream's or customer's answer to a supplier ticket, or their reason-for-outage mail|A **supplier ticket form** for the same party: the fault ticket it is for and a note on what you see on their side. **Raise ticket** asks them to look again. See [Supplier tickets](app-tickets.md#supplier-tickets).|
|A side story's first mail|**Decline** leaves the problem to someone else. See [Getting started](getting-started.md#faults-and-side-stories).|
|A mail about buying a company|The **acquisition form**: the company's valuation, the due-diligence report, then offers until the deal closes. See [Buying a company](acquisitions.md).|

When an action no longer applies, the message shows where things stand instead, for example that the quote was sent.

## Hints

In [guided mode](guided-mode.md), each of the CTO's project mails has a **Hint** button under its text. It reveals the approach first, then manual pages, then a reference configuration. Help → Guided mode turns the buttons off.
