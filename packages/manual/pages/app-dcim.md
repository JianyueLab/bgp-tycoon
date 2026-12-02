---
title: DCIM
section: Apps
order: 6
topics: dcim
---
DCIM (datacenter infrastructure management) shows and changes the physical side of your network: racks, devices, optics, cables and power.

## Views

1. **Floor plan.** The racks of a datacenter. Pick a datacenter at the top and click a rack.
2. **Rack elevation.** The rack's 42 U positions from top to bottom, with the devices in them, the patch panels, and the A and B feeds with their load.
3. **Front panel.** One device: its ports, the optic in each port, and its PSUs.

The inventory panel lists what has been delivered to the datacenter and not yet installed.

## Actions

- **Install a device:** drag it from the inventory to a free U position.
- **Insert or remove an optic:** click a port.
- **Cable:** drag from one port to another. You can drag to a patch panel port to go through the panel.
- **Remove a cable:** select it and remove it.
- **Power:** click a PSU and pick feed A, feed B or none.
- **Reset a tripped feed:** after moving load off it. See [Racks and power](dc-racks-power.md).
- **Cross-connects:** order or change a datacenter cross-connect to a provider. Cross-connect work is always a remote hands ticket, even in your own datacenter.

In your own datacenter actions apply at once. In a remote datacenter each action creates a [remote hands](remote-hands.md) ticket, and the change happens when the ticket is done.

## Connection table

The connection table lists every cable with both ends, the fibre type and the link state. Search by device or port to find where a port goes. When a link is down, its row gives the reason, such as `no optic` or `wrong fibre`. See [Cabling](dc-cabling.md#link-state).
