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
- **Sessions:** the state of every configured BGP session and OSPF neighbour, plus lost ones that still raise an alert, and the day each entered its state.
- **Power:** the load on each rack's A and B feeds in watts, with a mark at 80% of the limit.
- **Optics:** received optical power in dBm for each port that has an optic and a cable. `LOS` (loss of signal) means nothing is received.

## Alerts

|Rule|Fires when|
|---|---|
|Link utilisation|a link carries more than 90% of its capacity in either direction|
|Session down|a BGP or OSPF session that has been up is not up now. A session that never came up raises nothing, and a session you remove from the configuration is forgotten|
|Optical power|a configured, powered port with an optic and a cable receives abnormal power, close to the optic's sensitivity, or LOS, also when its cable path ends nowhere. Ports with no `.network` file or shut with `ActivationPolicy=down` raise nothing|
|Rack power|a feed carries more than 80% of its limit|
|Single-fed device|all of a device's connected PSUs are on the same feed, or none is connected|
|PDU trip|a feed has tripped|

An alert moves through three states:

1. **Firing:** the condition is true. The alert light in the taskbar tray turns red.
2. **Acknowledged:** you acknowledged it to say you know about it. It stays in the list until the condition clears.
3. **Resolved:** the condition is no longer true.

A critical alert stops **Skip days**, so a problem never runs on for days without you seeing it.
