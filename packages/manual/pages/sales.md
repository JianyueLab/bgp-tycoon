---
title: Quotes and contracts
section: Business
order: 1
topics: quote, sales, enquiry, contract
---
Customers find you by mail. An enquiry says how much traffic the customer expects at peak, when it wants delivery and for how long. Answer with a quote from the form under the mail ([Mail](app-mail.md#action-buttons)).

## A quote

|Field|Meaning|
|---|---|
|Port|the speed of the customer's port: 100M, 1G or 10G. It must carry the customer's peak|
|Commit|the Mbps the customer pays for every month whether it uses them or not|
|Commit rate|dollars per committed Mbps per month|
|Burst rate|dollars per Mbps above the commit, at the 95th percentile|
|Term|months|
|Delivery|working days from signing to a working service|

Billing works as for your own transit: commit plus burst at the 95th percentile, monthly. See [Billing and bankruptcy](billing.md).

## How customers decide

The customer answers the next working day. It scores the quote:

- **Price, half the score.** What it would pay a month at its expected peak, against the market price for the same traffic. At the market price the price part is half; 30% below the market it is full, 30% above it is zero.
- **Reputation, a quarter.** See [Tickets](app-tickets.md#reputation).
- **Delivery, a quarter.** Full when you deliver within the days asked; less the longer you take beyond them.
- A term other than asked costs a little: longer ties the customer in, shorter means renegotiating soon.
- A port smaller than the expected peak is refused outright.

|Score|Answer|
|---|---|
|0.6 or more|accepts: the contract is signed at once|
|0.4 to 0.6|counters once, at both rates 10% lower; accept it or quote again|
|below 0.4|declines and goes elsewhere|

A little chance is added, so a quote right at a boundary can go either way. An enquiry you do not answer within 10 working days goes elsewhere.

## The market

|Commit (or peak, if higher)|Market price per Mbps|
|---|---|
|up to 100 Mbps|$8.00|
|up to 500 Mbps|$6.00|
|up to 1 Gbps|$4.50|
|more|$3.50|

Your own transit costs $1.85 per Mbps from Upstream A and $2.55 from Upstream B, each on a 600 Mbps commit, and more above the commit ($2.50 and $3.50). The market price leaves a margin over that, but rack rent and the commits are paid whether you sell them or not. A low commit with a high burst rate keeps the customer's bill near the market price while protecting you when it uses more than it said.

## Example

A hosting company expects 200 Mbps at peak and wants delivery in 15 working days for 12 months. The market price for 200 Mbps is $6, so $1,200 a month. A quote of a 1G port, 200 Mbps committed at $6 with burst at $7.80, 12 months, delivered in 15 days scores 0.5 × 0.5 + 0.25 × reputation + 0.25: with a reputation of 50% that is 0.625, an acceptance.

## Signing

Once signed, the contract appears in [Finance](app-finance.md) with its delivery due day, a provisioning ticket opens, and the customer's mail has the **Send LOA** button. A late delivery costs a penalty for every working day: a fortieth of the monthly commit charge, at least $25. Billing starts the day the service works, not the day it is signed. Next: [Provisioning a customer](provisioning.md).
