---
title: Monitor
section: Apps
order: 7
topics: monitor, alerts
---
Monitor shows how your network behaved over the last 90 days and raises alerts when something needs attention. It takes one sample per day, when the day ends.

## Tabs

- **Alerts:** current alerts first, then resolved ones. Critical alerts are shown in red. The tab shows the number of firing alerts.
- **Traffic:** for each link, traffic in each direction in Mbps over the last 90 days, with a dashed line at the 95th percentile (the higher of the two directions). See [Transit](transit.md#the-95th-percentile).
- **Sessions:** the state of every BGP and OSPF session, and the day it entered that state.
- **Power:** the load on each rack's A and B feeds in watts, with a mark at 80% of the limit.
- **Optics:** received optical power for each port in dBm. `LOS` (loss of signal) means nothing is received.

## Alerts

|Rule|Fires when|
|---|---|
|Link utilisation|a link carries more than 90% of its capacity in either direction|
|Session down|a configured BGP or OSPF session is not up|
|Optical power|received power is abnormal, close to the optic's sensitivity, or LOS|
|Rack power|a feed carries more than 80% of its limit|
|Single-fed device|all of a device's powered PSUs are on the same feed|
|PDU trip|a feed has tripped|

An alert moves through three states:

1. **Firing:** the condition is true. The menu bar light turns red.
2. **Acknowledged:** you acknowledged it to say you know about it. It stays in the list until the condition clears.
3. **Resolved:** the condition is no longer true.

A critical alert stops **Skip days**, so a problem never runs on for days without you seeing it.
