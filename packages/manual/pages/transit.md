---
title: Transit, commit and the 95th percentile
section: Concepts
order: 6
topics: transit, 95th-percentile, commit
---
A transit provider sells you access to the whole Internet. They send you a full table, or a default route, and announce your prefixes to everyone else.

## How transit is priced

A transit contract usually has:

- **a port fee** for the physical connection,
- **a commit:** a rate in Mbps you pay for every month whether you use it or not,
- **a burst price:** a price per Mbps for usage above the commit.

## The 95th percentile

Usage is not measured as an average or as a peak. The provider samples the traffic rate at regular intervals in each direction. At the end of the month the samples are sorted, the highest 5% are thrown away, and the highest remaining sample is the billable rate. The higher of the inbound and outbound figures is billed.

This forgives short spikes: up to 5% of the month, about 36 hours, can be as high as you like without costing anything. Traffic that stays high for longer does cost money.

In the game, [Monitor](app-monitor.md) takes one sample per link per direction each day and draws the 95th percentile line on the traffic graph. Contracts are billed monthly from those samples; see [Billing and bankruptcy](billing.md). Your upstreams each have a 600 Mbps commit: Upstream A at $1.85 per Mbps with burst at $2.50, Upstream B at $2.55 with burst at $3.50.

## Example

A contract with a 1,000 Mbps commit at $0.50 per Mbps and a burst price of $0.70 per Mbps. Your 95th percentile for the month is 1,300 Mbps. You pay 1,000 × $0.50 = $500 for the commit and 300 × $0.70 = $210 for the burst: $710 plus the port fee.

## Several upstreams

With two upstreams you can choose where outbound traffic goes with local preference. Inbound traffic is decided by the rest of the Internet, but AS path prepending and provider communities can shift it. Keep each upstream's traffic close to its commit: unused commit is money spent for nothing, and heavy bursting is expensive. See [BGP](bgp.md#best-path-selection).
