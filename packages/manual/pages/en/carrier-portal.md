---
title: Long-haul circuits
section: Business
order: 6
topics: carrier, long-haul
---
A long-haul circuit is a wavelength between your two datacenters, rented from a carrier. It is how a router in the second city talks to your routers at home. Carriers sell circuits through their portals in the [Browser](app-browser.md); their addresses appear in your bookmarks once the second city is open.

## The price list

Each carrier quotes the same route between your two datacenters, but over its own fibre:

|Column|Meaning|
|---|---|
|Speed and handoff|10G on an SFP+ port, or 100G on a QSFP28 port|
|Route length|the length of the carrier's fibre, always longer than the straight line between the cities|
|Round-trip delay|what `ping` will show across the circuit: about 1 ms for every 100 km of route|
|Setup and monthly|the setup fee is paid when you order; the monthly fee grows with the route length|
|Lead time|working days from order to handover, between 10 and 20|

A carrier with a direct route costs more and gives a shorter delay; one that goes the long way round is cheaper and slower. A circuit is a 12-month contract.

## Routes to an acquired site {#routes-to-an-acquired-site}

Once you own a company bought in chapter 7, its site is one of your datacenters too. Each carrier's price list then has two more routes: from home to that site, and from the second city to it, each priced and timed by its own distance. The order works the same way; the far end's cross-connect lands on the bought site's panel, where every patch is a remote hands job ([walkthrough](acquisition-migration.md#1-interconnect-the-networks)).

## Ordering

Click **Order** next to the speed you want. The carrier mails an order confirmation, then one LOA-CFA for each end. Each LOA names the cross-connect and the patch panel port it is delivered on: the carrier takes a free panel port in each datacenter, from the top of the panel down.

The cross-connects exist from the day you order, but they stay dark: DCIM shows LOS on a port patched to one until handover. You can patch both ends while you wait. At home that is immediate; in the second city it is a [remote hands](remote-hands.md) job.

## Handover

On the ready-for-service day the carrier mails the test results with the measured round-trip delay, and billing starts. The link comes up once both ends are patched to router ports with matching optics: an LR optic of the circuit's speed. Then run OSPF and iBGP across it, as described in [Remote datacenter](remote-datacenter.md#connecting-the-cities).

The **Circuits** section of the portal lists your circuits with their state and both cross-connects. In the [Map](app-map.md), the **Backbone** view shows each long-haul link with its length, delay and load.

## When a circuit fails

A fibre cut takes the light away at both ends at once: both routers read LOS and OSPF drops the adjacency. Traffic between the cities then needs another path: a second circuit from a different carrier, or transit in each city. A customer connected in both cities stays up as long as one of its links still reaches the Internet.

Only the carrier can splice the fibre. Raise a [supplier ticket](app-tickets.md#supplier-tickets) with it from the Tickets app: it repairs the cut within its SLA, the next working day, and mails the cause. Left alone, it finds the cut itself about a week later. The [second city walkthrough](second-city.md#7-the-cut) ends with such a cut.
