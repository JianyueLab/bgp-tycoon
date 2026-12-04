---
title: vendor-x local-as
section: vendor-x reference
order: 7
topics: local-as, vx-local-as
---
`local-as` makes one BGP group or neighbor run as another AS than `routing-options autonomous-system`. After you buy another network, its customers still peer with its old AS. With `local-as` your router keeps answering as that old AS on their sessions while it already runs yours everywhere else: nobody on the other side changes their configuration. The examples use your AS207257, the bought network's old AS15623, a customer in AS198765 and an upstream in AS25834.

## Syntax {#syntax}

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/3 unit 0 family inet address 185.112.151.6/31
set policy-options prefix-list ashby 176.124.201.0/24
set policy-options policy-statement from-ashby term own from prefix-list ashby
set policy-options policy-statement from-ashby term own then accept
set policy-options policy-statement from-ashby then reject
set policy-options policy-statement to-customers term bgp from protocol bgp
set policy-options policy-statement to-customers term bgp then accept
set policy-options policy-statement to-customers then reject
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group customers export to-customers
set protocols bgp group customers neighbor 185.112.151.7 peer-as 198765
set protocols bgp group customers neighbor 185.112.151.7 import from-ashby
```

`local-as` goes on a group or on one neighbor; a neighbor's replaces its group's. It prints on one line:

```text
local-as 15623 private no-prepend-global-as;
```

|Option|Effect|
|---|---|
|`local-as N`|The session runs as AS N: the router sends N in its OPEN, so the neighbor keeps its `peer-as N`. Required with any of the options below|
|`private`|Routes learned over this session do not get N added: other peers do not see the old AS|
|`no-prepend-global-as`|Updates sent to this neighbor carry only N, not your AS as well|
|`alias`|N and your AS are interchangeable: the session comes up with whichever one the neighbor expects, and only that one is prepended. Replaces `private` (they exclude each other)|

## What the neighbor sees {#what-the-neighbor-sees}

The AS paths for a route from the upstream (sent to the customer) and the customer's own route (sent to the upstream):

|Configuration|The customer sees|The upstream sees|
|---|---|---|
|`local-as 15623`|`15623 207257 25834`|`207257 15623 198765`|
|`local-as 15623 private`|`15623 207257 25834`|`207257 198765`|
|`local-as 15623 no-prepend-global-as`|`15623 25834`|`207257 15623 198765`|
|`local-as 15623 private no-prepend-global-as`|`15623 25834`|`207257 198765`|
|`local-as 15623 alias` (up with 15623)|`15623 25834`|`207257 198765`|

`private no-prepend-global-as` is the usual choice for a migration: the customer sees exactly the paths it saw before the purchase, and the rest of the Internet never sees the old AS. Routes the router originates itself (static and connected) go out with the local AS only.

Loop detection looks at your AS and at every `local-as` on the router: a route whose path contains any of them is dropped.

## Checking it {#checking-it}

`show bgp neighbor` shows the AS the session runs as on the `Local:` line, and both numbers on the `Local AS:` line:

```text
noc@br1> show bgp neighbor 185.112.151.7
Peer: 185.112.151.7+179 AS 198765 Local: 185.112.151.6+62343 AS 15623
  Group: customers             Routing-Instance: master
  Forwarding routing-instance: master
  Type: External    State: Established    Flags: <Sync>
  Last State: OpenConfirm   Last Event: RecvKeepAlive
  Last Error: None
  Export: [ to-customers ] Import: [ from-ashby ]
  Options: <Preference PeerAS LocalAS Refresh>
  Holdtime: 90 Preference: 170 Local AS: 15623 Local System AS: 207257
  Number of flaps: 0
```

`show bgp summary` still lists the neighbor's AS. Without `local-as`, a customer that expects the old AS refuses yours: the session stays `Active` and `show bgp neighbor` shows `Last Error: Open Message Error`.

## The same in BIRD {#the-same-in-bird}

BIRD has no router-wide AS: each protocol has its own `local as`. A protocol whose `local as` is not the one your other protocols use speaks only that AS, like `local-as … private no-prepend-global-as`:

```bird
protocol bgp ashby {
  local as 15623;
  neighbor 212.103.28.48 as 198765;
  ipv4 {
    import where net ~ [ 176.124.201.0/24 ];
    export where source = RTS_BGP;
  };
}

protocol bgp bit {
  local as 207257;
  neighbor 213.187.63.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

`birdc show protocols all ashby` shows `Local AS: 15623`. BIRD checks loops on each protocol's own AS only.

## Differences from Junos {#differences-from-junos}

- `local-as loops N` is not supported: a path with the AS in it once is dropped.
- With `alias` the game brings the session up with the AS the neighbor expects at once; Junos tries the local AS first and alternates.
- `local-as` directly under `protocols bgp` (for every group) is not supported; set it on the groups.
