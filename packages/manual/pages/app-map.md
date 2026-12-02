---
title: Map
section: Apps
order: 13
topics: map, city map, logical map
---
Map draws your network two ways: where things are in the city, and who talks BGP to whom. It redraws whenever the game changes, for example after a config apply, a DCIM action or **End day**.

## City view

The city view shows each site as a building:

- **Datacenters** (grey): your routers, in the racks DCIM shows.
- **City1-IX** (purple): the Internet exchange. It stays dimmed until you have a port there. See [Internet exchanges](ix.md).
- **Upstream PoPs** (blue): the border routers of Upstream A and Upstream B.
- **Customer sites** (brown): one per customer whose router is on the network, from the day you send its LOA until it leaves.

A dimmed building with a dashed outline has no working link yet.

Lines are links. Their colour shows the busier direction's share of the link's capacity, from the same traffic Monitor samples (your upstreams' demand plus customer traffic):

|Colour|Utilisation|
|---|---|
|grey|no traffic|
|green|below 40%|
|yellow|40% to 70%|
|orange|70% to 90%|
|red|90% or more: Monitor raises a link utilisation alert at the end of the day|
|black, dashed|the link is down|

Small white squares run along each busy link in the direction the traffic flows: more and faster squares mean more traffic. Hover over a link to see both directions in Mbps. With reduced motion turned on in your operating system, the squares are hidden.

## Logical view

The logical view arranges routers by role: your routers in the middle, upstreams above, customers below and IX route servers on the right. Each line is the BGP sessions between two routers (IPv4 and IPv6 sessions share one line):

|Colour|Meaning|
|---|---|
|green|every session is Established|
|orange|some sessions are Established|
|red, dashed|no session is Established|

The label `↓18 ↑1` counts prefixes from your router's side: 18 accepted by the import filter, 1 sent. Between two of your own routers (iBGP) the counts are from the first router's side. Hover over a line to see each session, its state and its counts.

A session whose neighbour address belongs to no router is listed under the map. That usually means a typo in the `neighbor` address. See [birdc](cmd-birdc.md) to look at the session itself.

## Device menu

Click a router (or select it with Tab and press Enter) to open its menu. For your own routers it offers:

- **DCIM:** opens DCIM on the router's front panel.
- **ssh:** opens a new Terminal window logged in to the router.
- **Monitor:** opens Monitor on the Traffic tab, showing only that router's links and sessions. **All devices** shows everything again.

Upstream, customer and route server routers belong to other companies, so their menu only says who operates them.
