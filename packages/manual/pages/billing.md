---
title: Billing and bankruptcy
section: Concepts
order: 8
topics: billing, bill, bankruptcy
---
Contracts with customers and suppliers are billed once a month. Everything else you pay for is paid when it happens: rack rent every day ($50 for each rack holding one of your routers), purchases and remote hands when ordered.

## Monthly bills

A billing month is 28 days. On the first day of each month every contract gets one bill for the month before:

1. **Commit:** the commit in Mbps times the commit rate.
2. **Burst:** if the 95th percentile is above the commit, the difference times the burst rate.
3. **Credits** (customer invoices only): SLA credits owed to the customer.

Both charges are pro-rated when the contract was live for only part of the month. The 95th percentile comes from [Monitor](app-monitor.md)'s daily samples of the link to the other party, in the busier direction; see [Transit](transit.md#the-95th-percentile).

You pay your suppliers' bills and your customers pay your invoices on the day they are issued. [Finance](app-finance.md) lists every bill with its lines.

## Example

Upstream A's contract is a 600 Mbps commit at $1.85 per Mbps with burst at $2.50. If your 95th percentile on that link is 640 Mbps for a full month, the bill is 600 × $1.85 = $1,110 for the commit plus 40 × $2.50 = $100 for the burst: $1,210.

## Customer contracts

A customer contract starts billing on the day the service is delivered, not the day it is signed. Every working day after its delivery due date costs the contract's late penalty. While a customer is live, each day its link to your network is down credits it 10% of the month's commit charge on its next invoice. An invoice never goes below zero.

## Bankruptcy

Keep cash above zero. Each morning with cash below zero adds one to a count, and a morning above zero resets it. After 30 consecutive mornings below zero the company is bankrupt: the board writes to you, the day loop stops, and the game is over. The Finance overview shows the count, and the forecast shows whether coming bills will take you below zero.
