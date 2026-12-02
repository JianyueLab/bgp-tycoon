---
title: Cabling, patch panels and cross-connects
section: Datacenter
order: 2
topics: cabling, cable, patch-panel, cross-connect
---
A link between two ports is up only when there is a complete physical path between them and everything along it matches.

## Cables

Patch cables are fibre with LC connectors at both ends, in two kinds:

|Fibre|Use with|
|---|---|
|multi-mode (MMF)|SR and SR4 optics, short distances|
|single-mode (SMF)|LR and LR4 optics, long distances|

They come in 1 m, 3 m and 10 m lengths. See [Cables](ds-cables.md).

## Patch panels

Racks are connected through patch panels. A panel port is a pass-through with two sides and takes at most two cables: a path that enters on one cable leaves on the other. To link two routers in different racks, cable the first router's port to a port on its rack's panel, cable that panel port to a port on the other rack's panel, and cable that one to the second router. Each panel port on the path adds 0.5 dB of optical loss.

## Cross-connects

A cross-connect is a cable the datacenter runs from your panel to another company in the same building: an upstream, the IX, or a customer. You order it, pay a setup fee and a monthly fee, and the datacenter installs it. It is delivered onto a port of your patch panel and takes that port's second side, so the port has room for one more cable: the one from your router. A cross-connect adds 0.5 dB of loss, like a panel. Cross-connect changes are always done by the datacenter as a [remote hands](remote-hands.md) ticket, even in your own datacenter.

## Link state

For each link the game follows the cables from one device port, through panels and cross-connects, to the far end. The link is up when:

1. the path ends on a device port at both ends (or a cross-connect to a provider who is ready),
2. there is an optic in both ports,
3. both optics are the same type and speed,
4. the cable fibre matches the optics,
5. both devices are powered,
6. both interfaces are administratively up,
7. the received light is at or above the optic's sensitivity.

When a link is down, DCIM shows the first reason that applies:

|Reason|What to do|
|---|---|
|`no cable`|the path is not complete: a port or panel port has no cable|
|`no optic`|insert an optic in the port that lacks one|
|`optic mismatch`|use the same optic type at both ends|
|`wrong fibre`|replace the cable with one of the fibre type the optics need|
|`unpowered`|a device at one end has no powered PSU|
|`admin down`|an interface is down in its configuration (`ActivationPolicy=down`)|
|`low light`|the received power is below the optic's sensitivity: the fibre run is too long or has too many panels. See [Optics](dc-optics.md#optical-power).|

In a router shell, a physical problem shows as `NO-CARRIER` in `ip link` and `no-carrier` in `networkctl`.

## Finding a wrong cable

When a link that should be up is down, or a session comes up with an unexpected neighbour:

1. Search the connection table in DCIM for the port. Check that the far end is the device and port you expect.
2. Compare with the far device's ports: a cable one port off is a common mistake.
3. Check received power in Monitor. `LOS` on a port that has a cable means no light arrives: a wrong path, a mismatch or a dark far end.
4. Fix it yourself in your own datacenter, or order a [remote hands](remote-hands.md) job to move the cable.
