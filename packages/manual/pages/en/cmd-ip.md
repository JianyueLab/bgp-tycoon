---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` shows interfaces, addresses and the kernel routing table, and adds or removes routes by hand. Interfaces and addresses only show: their configuration lives in networkd files.

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link } [show [dev IFACE]]
       ip [-4|-6] route [show] [SELECTOR]
       ip route get ADDRESS [from ADDRESS]
       ip route { add | del | replace } PREFIX [via ADDRESS] [dev IFACE] [metric N]
SELECTOR := [exact|match|root] PREFIX | dev IFACE | via ADDRESS | proto PROTO
            | scope SCOPE | table TABLE
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Route changes last until systemd-networkd reloads. Other changes (addr add, link set)
are not supported; edit the configuration files.
```

Object names can be shortened: `ip a`, `ip r`, `ip -br l`.

## ip link

Shows each interface's flags, MTU, state and MAC address. The flags tell you about the link:

|Flags|Meaning|
|---|---|
|`UP,LOWER_UP`|admin up and the link has carrier|
|`NO-CARRIER,…,UP`|admin up but no carrier: a physical problem such as a missing cable or optic|
|no `UP`|admin down (`ActivationPolicy=down`) or not configured by networkd|

## ip addr

Shows the addresses of each interface. Interfaces with carrier also have an IPv6 link-local address (`fe80::…`, scope link).

## ip route

Shows the kernel's routing table: the routes the router forwards with. `proto` tells where each comes from: `kernel` for connected networks, `static` for routes from networkd or `ip route add`, and `bird` for the routes BIRD's kernel protocol exports (`metric 32`). Of two routes for the same prefix the lower metric wins. Without a kernel protocol in BIRD there are no `proto bird` routes; see [kernel](bird-protocols.md#kernel).

Selectors narrow the list, as in iproute2, and what a selector fixes is left out of each line:

|Selector|Shows|
|---|---|
|`PREFIX` or `exact PREFIX`|that prefix only|
|`match PREFIX`|the prefixes that contain it|
|`root PREFIX`|the prefixes inside it|
|`dev IFACE`|routes out of that interface|
|`via ADDRESS`|routes through that next hop|
|`proto PROTO`|routes of that origin: `kernel`, `static` or `bird`|
|`scope SCOPE`|`link` for connected and gatewayless routes, `global` for the others|
|`table TABLE`|`main` (or `all`) is the routing table; other tables are empty|

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip route show proto bird
root@br1:~# ip -6 route
```

A route with several equal-cost next hops is printed as iproute2 prints it: the route on one line, then a `nexthop via … dev … weight …` line per next hop. See [OSPF](ospf.md#equal-cost-paths).

## ip route add, del, replace

`ip route add PREFIX via ADDRESS` adds a static route (`proto static`); `dev IFACE` sends it out of an interface without a gateway, and `metric N` sets its metric (default 0 for IPv4, 1024 for IPv6). `ip route replace` adds the route or overwrites the one with the same prefix and metric; `ip route del PREFIX` removes one. These routes last until systemd-networkd reloads or restarts; write a lasting route in a networkd file (see [networkd routes](networkd.md#route)). BIRD does not see them.

|Message|Meaning|
|---|---|
|`RTNETLINK answers: File exists`|a static route with that prefix and metric exists; use `replace`|
|`RTNETLINK answers: No such process`|no static route to delete|
|`Error: Nexthop has invalid gateway.`|the gateway is not on a connected network of an interface that is up|
|`Cannot find device "X"`|no such interface|
|`Error: Nexthop device is not up.`|the interface is administratively down|

```text
root@br1:~# ip route add 198.18.0.0/15 via 212.103.28.48
root@br1:~# ip route del 198.18.0.0/15
```

`ip route add PREFIX nexthop via A [dev IFACE] [weight N] nexthop via B …` adds one multipath route; every gateway must be on a connected network, weights run from 1 to 256.

## ip route get

`ip route get ADDRESS` asks the kernel which route one address takes: the next hop (`via`), the interface (`dev`) and the source address the router would send from (`src`). `local` means the address is the router's own; `Network is unreachable` means no route covers it. Add `from ADDRESS` to choose the source address yourself.

```text
root@br1:~# ip route get 212.103.28.48
root@br1:~# ip -6 route get 2a00:9e8:11c::30
```

## ip -s link

`-s` adds packet and byte counters under each interface (`ip -s link` only; `ip -s addr` shows none). A configured interface has passed traffic, and its counters stay when carrier goes. A port that is up but has no carrier counts `carrier` errors on transmit and receives nothing more, the same loss of light DCIM shows for that port. A port whose received light is barely above the optic's sensitivity counts receive `errors`: frames arriving damaged.

```text
root@br1:~# ip -s link show dev eth1
```
