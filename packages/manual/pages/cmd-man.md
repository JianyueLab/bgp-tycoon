---
title: man
section: Command reference
order: 12
topics: man
---
`man TOPIC` shows a page of this manual in the terminal pager.

```help man
Usage: man TOPIC
Show the manual page for TOPIC, e.g. man birdc, man bird-bgp, man ospf.
In the pager: space next page, b previous page, / search, n next match, q quit.
```

Every page lists its topics; all command names are topics. `COMMAND --help` prints the short summary of a command without opening the pager. The [Manual app](app-manual.md) shows the same pages with search and links.

Some useful topics:

|Topic|Page|
|---|---|
|`bird`|[BIRD configuration](bird-overview.md)|
|`bird-bgp`|[BGP in BIRD](bird-bgp.md)|
|`bird-filters`|[Filters](bird-filters.md)|
|`networkd`|[systemd-networkd](networkd.md)|
|`bgp`, `ospf`, `ibgp`|[Concepts](bgp.md)|
|`optics`, `cabling`, `power`|[Datacenter](dc-optics.md)|
