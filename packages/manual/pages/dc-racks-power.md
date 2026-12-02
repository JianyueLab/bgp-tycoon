---
title: Racks and power
section: Datacenter
order: 1
topics: rack, power, pdu
---
## Racks

A rack has 42 rack units (U) of space, numbered from U1 at the bottom to U42 at the top. A device's position is its lowest unit; a 1U device takes one position. Devices, patch panels and their positions are shown in the rack elevation in [DCIM](app-dcim.md).

## Feeds

Each rack has two independent power feeds, A and B, each from its own PDU (power distribution unit). Each feed is rated 16 A at 230 V, which gives 3,680 W.

Each of your devices has two PSUs (power supplies). Connect PSU 1 to feed A and PSU 2 to feed B. Then:

- while both feeds are up, the device's draw is split evenly between them,
- when one feed goes down, the other carries the whole draw and the device keeps running.

A device whose connected PSUs are all on one feed is **single-fed**. It goes dark when that feed fails, and Monitor raises an alert for it. A device with no powered PSU is off, and all its links are down.

## Load and trips

A feed's load is the sum of what the devices on it draw. A feed loaded beyond its limit **trips**: it goes down, and every PSU on it loses power. A tripped feed stays down until you move load off it and reset it in DCIM.

Watch for the failover trap. Two feeds each loaded to 60% look fine. When one fails, all of its load moves to the other, which then carries 120% and trips too, and the whole rack goes dark. Keep each feed below 50% of its limit, so either one can carry the rack alone. Monitor raises an alert above 80%.

## Example

Eight [r-medium](ds-r-medium.md) routers draw 8 × 350 W = 2,800 W. Dual-fed, each feed carries 1,400 W, 38% of 3,680 W. If feed A fails, feed B carries 2,800 W, 76%, and nothing trips.

## Maintenance

The datacenter sometimes announces planned work on a feed. The feed is down for that day. Dual-fed devices keep running on the other feed; single-fed devices on that feed go down. Check for single-fed devices before the date.
