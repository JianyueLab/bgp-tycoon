---
title: vendor-x configuration hierarchy
section: vendor-x reference
order: 2
topics: vx-config, set, interfaces, routing-options, protocols
---
A vendor-x configuration is a tree of statements. `show` prints it with braces; `show | display set` prints the same tree as one `set` command per leaf. Every example on these pages is a list of `set` commands you can type in configuration mode, one by one, then `commit`.

## The top level

|Statement|Purpose|
|---|---|
|`system host-name NAME`|The prompt and the host name in `show version`|
|`interfaces`|Ports, units and addresses|
|`routing-options`|Router id, AS number, static routes|
|`protocols`|`ospf`, `ospf3` and `bgp`|
|`policy-options`|Prefix lists, communities, AS paths and routing policies: see [vendor-x routing policy](vx-policy.md)|

## Interfaces

Physical ports are named after their type and position: `xe-0/0/0` to `xe-0/0/47` are the SFP+ ports of a [vx-edge](ds-vx-edge.md) and `et-0/0/48` to `et-0/0/53` its QSFP28 ports. `lo0` is the loopback. Addresses live on logical unit 0, per family:

```vendorx
set interfaces xe-0/0/0 description "Bastion IP Transit"
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces xe-0/0/0 unit 0 family inet6 address 2a00:9e8:11c::31/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set interfaces lo0 unit 0 family inet6 address 2a0e:b7c0:100::3/128
```

|Statement|Meaning|
|---|---|
|`interfaces IF unit 0 family inet address A/LEN`|IPv4 address with the length of its subnet (host bits set)|
|`interfaces IF unit 0 family inet6 address A/LEN`|IPv6 address|
|`interfaces IF mtu N`|Media MTU, including the 14-byte Ethernet header: `mtu 9014` gives an IP MTU of 9000. Without it the IP MTU is 1500|
|`interfaces IF disable`|Administratively down|
|`interfaces IF description TEXT`|A note; quote it when it has spaces|

Only unit 0 exists in the game. A port with no `interfaces` statement at all is down (see [differences](vx-differences.md)).

## Routing options

```vendorx
set routing-options router-id 185.232.112.3
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set routing-options static route 212.103.174.128/25 next-hop 212.103.28.48
set routing-options rib inet6.0 static route 2a0e:b7c0:100::/48 discard
```

|Statement|Meaning|
|---|---|
|`router-id A.B.C.D`|Identity in OSPF and BGP. Without it: the first IPv4 address of `lo0`, else the lowest IPv4 address configured|
|`autonomous-system N`|Your AS number; required as soon as a BGP group has a neighbor|
|`static route P next-hop A`|IPv4 static route through a gateway on a connected subnet|
|`static route P discard`|Drop silently: the usual way to originate an aggregate|
|`static route P reject`|Drop and answer "unreachable"|
|`rib inet6.0 static route P …`|IPv6 static routes, with the same choices|

`next-hop`, `discard` and `reject` replace each other: setting one removes the other.

## OSPF

`protocols ospf` carries IPv4 and `protocols ospf3` IPv6. The area can be written as a number or dotted (`0` is `0.0.0.0`). Interfaces are named with their unit; `xe-0/0/2` means `xe-0/0/2.0`.

```vendorx
set interfaces xe-0/0/2 unit 0 family inet address 10.0.13.1/31
set interfaces xe-0/0/2 unit 0 family inet6 address fd00:13::1/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set protocols ospf area 0 interface xe-0/0/2
set protocols ospf area 0 interface lo0 passive
set protocols ospf3 area 0 interface xe-0/0/2 metric 10
```

|Statement|Meaning|
|---|---|
|`area ID interface IF`|Run OSPF on the interface in that area|
|`… metric N`|Interface cost. Default 1 (0 on `lo0`)|
|`… passive`|Advertise the interface's subnet without forming adjacencies|

BIRD's default cost is 10. When a vx-edge and a linux-bird router share a network, set `metric 10` on the vx-edge (or `cost` in BIRD) so both sides agree on paths. See [OSPF](ospf.md).

## BGP

Sessions are grouped. A group has a type, and its settings apply to every neighbor in it; a neighbor can override `peer-as`, `local-address`, `import` and `export`.

```vendorx
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement from-upstream then accept
set policy-options policy-statement to-upstream term own from protocol static
set policy-options policy-statement to-upstream term own then accept
set policy-options policy-statement to-upstream then reject
set policy-options policy-statement next-hop-self then next-hop self
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import from-upstream
set protocols bgp group bit export to-upstream
set protocols bgp group bit neighbor 212.103.28.48
set protocols bgp group core type internal
set protocols bgp group core local-address 185.232.112.3
set protocols bgp group core export next-hop-self
set protocols bgp group core neighbor 185.232.112.1
set protocols bgp group core neighbor 185.232.112.2
```

|Statement|Meaning|
|---|---|
|`group G type T`|`external` (eBGP) or `internal` (iBGP); required|
|`peer-as N`|The neighbor's AS; required for external groups. Internal groups use your own AS|
|`neighbor A`|One session per neighbor address; it carries the family of its address (IPv4 or IPv6)|
|`local-address A`|Source address of the session: your loopback for iBGP between loopbacks|
|`import P` / `import [ P1 P2 ]`|Import policy chain|
|`export P` / `export [ P1 P2 ]`|Export policy chain|
|`multihop`|The eBGP neighbor is not directly connected|
|`cluster A.B.C.D`|Internal group only: this router reflects routes to the group's neighbors (route reflector)|
|`family inet unicast`, `family inet6 unicast`|Limit the group to these families|
|`family inet unicast prefix-limit maximum N`|Count the prefixes each neighbor sends in that family, hidden ones included. Going over N changes nothing on its own|
|`family inet unicast prefix-limit teardown`|Going over N closes the session: `Idle` in `show bgp summary`, which counts a flap. It is re-established a short time later; in the game that is the next morning, when it goes down again with another flap if the neighbor still sends too many. A commit that changes the session's configuration brings it back at once|
|`family inet unicast prefix-limit teardown idle-timeout M`|The same, but the session comes back after M minutes (1–2400). A game day counts as 1440 minutes|
|`family inet unicast prefix-limit teardown idle-timeout forever`|The session stays down, through commits, until `clear bgp neighbor ADDRESS`|
|`family inet unicast prefix-limit teardown P`|P (1–100) is the percentage of N where Junos starts logging warnings; shown on one line with the rest, e.g. `teardown 80 idle-timeout 30;`. It changes nothing else|
|`description TEXT`|A note|

`set … import P` adds P to the end of the chain; it does not replace what is there. Use `delete … import OLD` to remove a policy from the chain, and check with `show`.

Without any policy, an **external** group accepts nothing and announces nothing. An **internal** group accepts everything and announces the BGP routes it uses. How chains are evaluated is on the [routing policy](vx-policy.md) page.
