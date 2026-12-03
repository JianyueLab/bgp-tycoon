---
title: IPAM
section: Apps
order: 16
topics: ipam, address plan, consistency check
---
IPAM (IP address management) is your record of the address space you look after: which prefix is for what, who it is assigned to, and whether it is in use. Open it from **NetOS → Apps → IPAM**. The record is yours: the game never changes it on its own, and it is saved with the game.

The record does not configure anything. Routers use what their configuration files say; IPAM tells you whether that still matches what you meant.

## The table

Each row is one prefix:

|Column|What it holds|
|---|---|
|Prefix|A network prefix with no host bits set, e.g. `45.140.0.0/24`, `2a0f:c000::/48`; a single address is a `/32` or `/128`|
|Purpose|RIR allocation, Loopback, Link, Customer, IX LAN or Other|
|Assigned to|Free text: a router and interface, a customer, an upstream|
|Status|Allocated (space the RIR gave you), Assigned (in use), Reserved (kept for later) or Free|
|Problems|How many findings of the consistency check concern the row; hover for the text|

**Add** opens a form for a new row; **Edit** on a row opens it for that row; **Delete** removes it. A prefix with host bits set (`10.0.0.1/24`) is refused: write the network, `10.0.0.0/24`, or the single address, `10.0.0.1/32`.

## Import from network

**Import from network** records what the network really uses and the table does not have yet:

- **RIR allocations**: every prefix in your allocations on the RIR portal, as Allocated (see [RIR and IRR](registry.md)).
- **Interfaces**: every address configured on your routers. Loopback addresses become a `/32` or `/128` row; any other interface address becomes a row for its network (the `/31` or `/127` of a link). The IX peering LAN is marked IX LAN.
- **BGP sessions**: a link row names the neighbour AS of every session over it, e.g. `br1 eth1 ↔ AS64500`. A neighbour address that no interface reaches gets a row of its own, so a misconfigured session shows up too.
- **Customer assignments**: the provider-independent prefixes and the link nets of every customer you have signed, while they are a customer.
- **The IX port**: your addresses on the peering LAN, once you have applied for a port (see [Joining the IX](join-ix.md)).

Import only adds rows. A prefix you have already recorded is left exactly as you wrote it, so you can import, then tidy up purposes and names, and import again later without losing anything.

## Consistency check

The check runs every time the table is shown, against the network as it is now. The toolbar shows how many problems there are, and the list under the table explains each one:

|Finding|Meaning|
|---|---|
|Configured in two places|The same address is on two interfaces. Only one of them can work.|
|Recorded twice|Two rows hold the same prefix.|
|Overlaps|A row lies inside another row, or contains it. RIR allocations and Reserved rows may hold other rows: that is what they are for.|
|Assigned, but unused|A row marked Assigned has no interface address and no route of your network in it. Either the work is not done yet, or the row is out of date.|
|Used, but not recorded|An interface, BGP neighbour, customer, IX port or RIR allocation uses space that no row covers. Import from network fixes these.|
|Outside your RIR allocations|An RIR allocation, Loopback or Other row is in public space the RIR has not given you. Private space (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `fc00::/7`) is never flagged. Links, customers and the IX LAN use other networks' space and are not checked.|

Free rows are never "unused", and neither are Reserved ones. A clean check means your record and the network agree; it does not mean the network works, so keep an eye on [Monitor](app-monitor.md) as well.
