---
title: DCIM
section: Apps
order: 6
topics: dcim
---
DCIM (datacenter infrastructure management) shows and changes the physical side of your network: racks, devices, optics, cables and power.

## Views

1. **Floor plan.** The racks of a datacenter, with their feeds and patch panels. Pick a datacenter at the top and click a rack.
2. **Rack elevation.** The rack's 42 U positions, U1 at the bottom, with the devices in them; the A and B feeds with their load, a **Reset** button on a tripped feed, and planned maintenance; and the rack's patch panels (`PP-0403` in R0403, `PP-0407` in R0407). Click a device to open its front panel.
3. **Front panel.** One device: its ports, the optic in each port, a link light per port (green up, red down), and its PSUs with the feed each is on. Below it are all patch panels of the datacenter and the other devices, so you can cable to them.

The path at the top (**Floor › R0407 › br2.ald1**) takes you back. The **Inventory** on the right lists what has been delivered to the datacenter and not yet installed, and devices taken out of a rack, by host name. **Details** below it shows the port, PSU or panel port you clicked.

## Actions

- **Install a device:** drag it from the inventory to a free U position, enter its host name (for example `br2.ald1`) and click **Install**. The device becomes a router you can `ssh` to.
- **Insert or remove an optic:** click a port, then **Insert** an optic of the right type from the inventory, or **Remove optic** to put it back in the inventory.
- **Cable:** drag from one port to another, pick a patch cable from the inventory, and click **Connect**. You can drag to or from a patch panel port to go through the panel: a panel port takes one cable on each side.
- **Remove a cable:** click **Remove** in the connection table, or **Remove cable** in a port's details. The cable goes back to the inventory.
- **Power:** click a PSU and pick **Feed A**, **Feed B** or **None**.
- **Remove from rack:** on the device's front panel, click **Remove from rack** and confirm. See [Taking a device out of a rack](#taking-a-device-out-of-a-rack).
- **Reset a tripped feed:** after moving load off it, click **Reset feed** next to the feed in the rack elevation. See [Racks and power](dc-racks-power.md).
- **Cross-connects:** click a panel port marked as a cross-connect, choose another panel port and click **Order move**. A new circuit, such as a customer's after its LOA, waits in the datacenter's meet-me room: click a free panel port and **Deliver** it there. Cross-connect work is always a remote hands ticket, even in your own datacenter.

In your own datacenter actions apply at once. In a remote datacenter each action creates a [remote hands](remote-hands.md) ticket, and the change happens when the ticket is done. The line at the bottom of the window says what happened, or why the action was refused.

## Taking a device out of a rack

The datacenter only de-racks a device that is fully disconnected:

1. Remove every cable from its ports. The optics can stay in.
2. Set every PSU to **None**.
3. Open the device's front panel, click **Remove from rack** and confirm.

While a cable or a PSU is still connected the work is refused, and the line at the bottom of the window names the ports or PSUs.

The device goes back to the datacenter's inventory, listed by host name and model. It keeps its host name, its files, its applied configuration and the optics in its ports. Out of a rack it is not on the network: you cannot `ssh` to it, and it has no links or sessions. To put it back, drag it from the inventory to a free U in a rack of the same datacenter and click **Install**; it comes back as it was, ready to power and cable. In a remote datacenter, removing and installing are remote hands tickets.

## Connection table

The connection table lists every cable with both ends, the fibre type and length, and the state of the link it is part of: `up` with the received power, or `down` with the reason, such as `no optic` or `wrong fibre`. Search by device or port (`br2 eth3`, `PP-0407:5`) to find where a port goes. See [Cabling](dc-cabling.md#link-state). Below it, the cross-connects list where each provider is delivered.

## Remote hands

The **Remote hands** tab lists your tickets with the work asked for, the day it is due and whether it is done.
