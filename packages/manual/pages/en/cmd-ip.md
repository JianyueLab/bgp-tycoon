---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` shows interfaces, addresses and the kernel routing table. In the game it only shows: configuration lives in networkd files and `bird.conf`.

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link | route } [show [dev IFACE]]
       ip route get ADDRESS [from ADDRESS]
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Changes (add, del, set, ...) are not supported; edit the configuration files.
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

Shows the routes the router forwards with: connected networks (`proto kernel`) and BIRD's best routes (`proto bird`), including blackhole and unreachable routes.

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip -6 route
```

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
