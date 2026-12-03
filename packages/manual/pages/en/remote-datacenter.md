---
title: Remote datacenter
section: Datacenter
order: 5
topics: remote-datacenter, second-city
---
Later in the game your company opens a second city: a datacenter in another town, hundreds of kilometres from home, with its own transit upstream and its own customers. You have no staff there. Every physical job in it is a [remote hands](remote-hands.md) ticket.

## What you get

The datacenter's welcome mail lists your two racks, both fed from A and B, and a patch panel in each. In [DCIM](app-dcim.md), pick the datacenter at the top: remote ones are marked as such. The second city's upstream mails its BGP details and delivers its port as a cross-connect on the first panel's port 1, waiting for you to patch it. Its transit is billed once the port is up.

Customers in the second city arrive as enquiries like any other. Their circuits land in the remote datacenter, so their cross-connects and patches are remote hands jobs too.

## Planning the work

Ship equipment to the remote site: in the [Catalogue](app-catalogue.md), choose that datacenter as the destination. Delivery takes 3 working days, as at home.

A ticket refers to a device that is already racked, so work in two rounds:

1. Install the router. Wait for the completion mail.
2. Then order the rest in one go: both PSUs, the optics, and the patches to the upstream's panel port and to the long-haul circuit's panel port.

Each job costs $150 and takes 1 to 2 working days. About one in ten goes wrong, and the completion mail says done anyway. Check each one before you configure anything: `ip link` on the router, the connection table in DCIM, and the received power in [Monitor](app-monitor.md). See [Mistakes](remote-hands.md#mistakes).

## Connecting the cities

A router in the second city reaches home over a long-haul circuit, ordered from a carrier in the [Browser](app-browser.md). See [Long-haul circuits](carrier-portal.md). Once the circuit is in service and patched at both ends, it is an ordinary link between your two routers. Run OSPF on it for the loopbacks and iBGP between the loopbacks, as between two routers at home; see [OSPF](ospf.md) and [iBGP](ibgp.md).

```bird
protocol ospf v2 backbone {
  area 0 {
    interface "eth4" { cost 100; };
    interface "lo" { stub; };
  };
}
```

Give the long-haul interface a higher OSPF cost than links inside a city, so a path that stays in town wins whenever there is one.

## Latency

Light in fibre covers about 200 km per millisecond, and a fibre route is always longer than the straight line. A circuit with a 550 km route adds about 5.5 ms to every round trip: `ping` and `traceroute` across it show it. Traffic from the second city's upstream to a server at home crosses the circuit, and so does traffic from home to a customer in the second city. Where your traffic enters and leaves your network decides how much of it the circuit carries.
