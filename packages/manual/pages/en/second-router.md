---
title: Walkthrough - adding a second router
section: Getting started
order: 3
topics: tutorial-dc
---
One router is a single point of failure. This walkthrough adds a second router in another rack of the same datacenter, links the two, and runs OSPF and iBGP between them.

## 1. Order the hardware

Open the [Catalogue](app-catalogue.md). For a second router you need:

- the router itself, for example an [r-small](ds-r-small.md),
- optics for every port you will use: one for the link to the first router and one at each end of every new link,
- patch cables of the right fibre type and length.

Optic and fibre must match. Short links inside a datacenter usually use SR optics on multi-mode fibre. See [Optics](dc-optics.md). Orders arrive in the datacenter's inventory after 3 working days and a mail tells you when.

## 2. Rack, power and cable it

Open [DCIM](app-dcim.md), go to the rack and drag the router from the inventory to a free U position. Enter its host name, `br2.ald1`, and click **Install**. Then:

1. Click each PSU and connect PSU 1 to feed A and PSU 2 to feed B. A device with both PSUs on one feed is single-fed and goes dark when that feed fails. See [Racks and power](dc-racks-power.md).
2. Click a port and insert an optic.
3. Drag from a port on the new router to a port on the first router to create a cable. Routers in different racks are usually connected through patch panels. See [Cabling](dc-cabling.md).

In your own datacenter these actions apply at once. In a remote datacenter each action becomes a [remote hands](remote-hands.md) ticket.

## 3. Address the link

Give each end of the link an address and give each router a loopback address. Loopbacks are what the iBGP session uses, because a loopback stays up while any path between the routers exists.

On br2, for example:

```networkd 10-lo.network
[Match]
Name=lo

[Network]
Address=185.232.112.2/32
```

```networkd 20-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
```

## 4. OSPF and iBGP

OSPF carries the loopbacks between the routers. iBGP carries the Internet routes. On br1 (loopback `185.232.112.1`):

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

br2 has the same configuration with the addresses swapped. Check with `birdc show ospf neighbors` and `birdc show protocols`. The neighbour should reach `Full`, and the BGP session `Established`.

`next hop self` matters: without it, br2 learns routes whose next hop is br1's upstream, an address br2 cannot reach. See [iBGP](ibgp.md#next-hop-self).

## 5. Move an upstream

Moving an upstream to the new router is a cross-connect change in the datacenter. Order it in DCIM, then move the interface address and BGP session from br1's configuration to br2's. The game has no `rm`: take the address off br1 by editing its `.network` file, and shut a port you no longer use with `ActivationPolicy=down` in `[Link]`, or remove its cable in DCIM. An optic in a configured port whose cable leads nowhere reads LOS. After remote hands report the job done, check the link yourself with `ip link` and `birdc show protocols`. Remote hands sometimes make mistakes. When a link stays down, use the connection table in DCIM and the received optical power in Monitor to find out why.
