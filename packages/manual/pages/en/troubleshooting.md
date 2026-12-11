---
title: Troubleshooting faults
section: Business
order: 5
topics: troubleshooting, fault, diagnosis
---
Once open play starts, things break: in your datacenter, in your upstreams' networks, on customers' routers and elsewhere on the Internet. A customer who notices opens a [fault ticket](app-tickets.md#fault-tickets) that says what they see, never why. This page shows how to get from the symptom to the cause. It does not tell you which cause goes with which ticket: the network does.

## The method

1. **Reproduce it from your side.** Test from your router towards what the customer cannot reach, and from the customer's direction back. A symptom you cannot see yourself is either on the customer's side or comes and goes with traffic.
2. **Find where it stops.** Follow the path hop by hop: the physical link, the BGP session, the routes, the forwarding path, the traffic.
3. **Decide whose it is.** If the cause is in your network or datacenter, fix it. If it is in an upstream's network, on the customer's router or arrives through an upstream from elsewhere, raise a [supplier ticket](app-tickets.md#supplier-tickets) with the party that can fix it, and say what you saw.
4. **Check the fix.** The ticket closes by itself when the symptom is gone. If it stays open, the symptom is still there.

Nothing you do during the day takes game time, so test as much as you like before you raise a supplier ticket. A wrong one costs a fee or goodwill and a day.

## Where to look

|Tool|What it tells you|
|---|---|
|[DCIM](app-dcim.md)|link lights, optics, cables and the received power per port; feeds and their state|
|[Monitor](app-monitor.md)|90 days of traffic per link, session states, feed load, received optical power, and alerts|
|`birdc show protocols all NAME`|whether a BGP session is up, and if not, the last error. See [birdc](cmd-birdc.md)|
|`birdc show route for ADDRESS all`|the route your router uses for an address, with its AS path and local preference|
|`birdc show route protocol NAME`|what a neighbour sends you|
|`birdc show route export NAME`|what your router sends a neighbour, after your export filter. See [birdc](cmd-birdc.md)|
|`traceroute`, `mtr`|where packets stop, and where delay and loss start. See [traceroute](cmd-traceroute.md), [mtr](cmd-mtr.md)|
|`ping -M do -s SIZE`|whether big packets get through. See [ping](cmd-ping.md#packet-size-and-mtu)|
|`ip link`, `networkctl`|your own interfaces: up or down, MTU|
|[Browser](app-browser.md)|the supplier portals: the state of your ports with each upstream|

Monitor samples once a day, when the day ends. Something that broke this morning shows in DCIM and the Terminal at once, and in Monitor's graphs only from tomorrow.

## The link is down or erroring

The customer sees no link on their port, or a link that counts errors. This is the physical layer, and the physical layer is yours.

- In DCIM, find the circuit: search the connection table for the customer's cross-connect. Is the link up or down, and with what reason?
- Look at the front panel of your device: is the light green, is there an optic, is the cable there?
- Compare the received power with the optic's sensitivity on its [datasheet](ds-optics.md). On Monitor's **Optics** tab, a value that falls a little every day means light is being lost somewhere on the path, and the link will fail when it reaches the sensitivity.
- If several links in one rack went down at once, look at the rack's feeds: a tripped feed takes every PSU on it dark. See [Racks and power](dc-racks-power.md#load-and-trips).

Fix it in DCIM: put back what is missing, replace what has failed, reset what has tripped. In a remote datacenter, each change is a [remote hands](remote-hands.md) ticket. The same physical faults can hit an upstream's circuit; then the customer sees part of the Internet go missing instead.

## A part of the Internet is unreachable

The customer can reach most of the Internet but not one network.

- `birdc show route for ADDRESS all` on your router: do you have a route to that address at all, and through which upstream?
- No route: is the session with each upstream up (`birdc show protocols`)? Does the upstream still send you that prefix (`birdc show route protocol NAME`)? An upstream that stopped sending a prefix, or a session that is up on your side of the configuration but not established, points at the upstream.
- A route, but traffic does not arrive: `traceroute` to the address shows where it stops. Is the path the one you expect, through the AS you expect?
- Compare the AS path with what you know of the destination. A path that ends in an AS that should not be there, or a more specific prefix than usual, means someone else is announcing that space.

Your own network is fine if your session is up, your filters accept the route and the trace leaves your network. Then the cause is in the upstream's network or comes through it, and the upstream is the party to raise a ticket with. While you wait, you may be able to prefer your other upstream for that destination.

## Others cannot reach the customer

Probes elsewhere stop reaching the customer's servers, or the customer's whole address space.

- Is the customer's session up, and do you receive their prefix (`birdc show route protocol NAME`)?
- Do you announce it on to every upstream? `birdc show route export NAME` lists what each one receives from you. Check your export filters. See [BIRD filters](bird-filters.md).
- Look at the customer's prefix from your router with `birdc show route for ADDRESS all`. Do you see more than one route for it, or a more specific one from somewhere else?
- Look at what the customer sends you: only their own prefixes? A prefix that belongs to someone else, accepted by your filters, can break reachability for its real owner. See [Route leaks](leaks.md) for how to filter.

## The customer is offline

The customer's session does not come up. `birdc show protocols all NAME` shows the state and the last error. Compare what the error says with your side of the configuration and with the details in the customer's contract and mails. If your side matches what was agreed, the change is on theirs.

## Slow, or large transfers stall

Slow to one place:

- `mtr -c 20 ADDRESS` to the destination: at which hop do delay and loss start? Inside your network, at the edge, or beyond it?
- On Monitor's **Traffic** tab, is one of your own links full?
- If the slow part is inside one upstream's network, the upstream can fix it, and you can steer traffic to your other upstream meanwhile by raising local preference. See [BGP](bgp.md).

Small packets work and large ones vanish:

- Ping the customer's link address with `ping -M do` and full-size packets, then lower `-s` until replies come back. The size that works tells you the MTU somewhere on the path. See [Packet size and MTU](cmd-ping.md#packet-size-and-mtu).
- Check the MTU of your own port with `ip link`. If your side is as agreed, ask who changed theirs.
- On Monitor's **Traffic** tab a link whose ends have different MTUs shows the share it loses. A BGP session over it that keeps failing with `Hold timer expired` is the same problem. See [Packet size and MTU](cmd-ping.md#packet-size-and-mtu).

## The port is full, or under attack

On Monitor's **Traffic** tab, find the customer's link and the upstream links.

- Traffic from the customer fills their port: it is their traffic. Your network cannot carry more than the port, and they are the party to talk to.
- Traffic towards one customer address fills their port and arrives through one upstream: that is a flood from outside. Dropping it on your router does not help, because it has already used the upstream link and the customer's port. The upstream can filter it before it reaches you, and you can stop it there yourself: blackhole the address with the BLACKHOLE community or order scrubbing. See [Blackholing and DDoS](blackholing.md).

## Routing around

Some problems you can route around while the party at fault takes its time: prefer the other upstream with local preference, filter a route you should not accept, or match an MTU. A workaround that makes the symptom go away closes the ticket like a real fix. Remember to undo it once the cause is fixed, or it will cost you later.
