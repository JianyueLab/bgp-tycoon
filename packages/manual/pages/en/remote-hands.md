---
title: Remote hands
section: Datacenter
order: 4
topics: remote-hands
---
In a datacenter where you have no staff, the datacenter's own technicians do physical work for you. Each job is a remote hands ticket.

## Ordering

Make the change in [DCIM](app-dcim.md) as you would locally. In a remote datacenter, DCIM turns it into a ticket instead of doing it at once. A ticket is one action:

|Action|Example|
|---|---|
|install|rack a delivered device in U 20|
|insert optic|put an `SFP+-10G-LR` in br2 eth3|
|cable|patch br2 eth3 to PP-0403 port 4|
|uncable|remove the cable from br2 eth3|
|power|move br2 PSU 2 to feed B|
|cross-connect|deliver a customer's cross-connect onto a panel port, or move one to another port|

Each job costs $150 and is done in 1 to 2 working days. Working days are Monday to Friday; day 1 of the game is a Monday. A mail tells you when the job is done.

## Mistakes

Technicians make mistakes about one time in ten: the cable, optic or cross-connect goes to the port next to the right one, a device is racked one U off, or the right PSU is connected to the other feed. The completion mail says the job is done either way. Always check the result:

- `ip link` and `networkctl` on the router: is the link up?
- `birdc show protocols`: did the session come up?
- the connection table in DCIM: does the cable go where you asked?
- received power in Monitor: is there light on the port?

If something is wrong, order a correction. It is a new job and costs another $150. See [Finding a wrong cable](dc-cabling.md#finding-a-wrong-cable).

The datacenter in your second city works entirely this way. See [Remote datacenter](remote-datacenter.md).
