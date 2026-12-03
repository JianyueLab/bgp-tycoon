---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` shows interfaces, addresses and the kernel routing table. In the game it only shows: configuration lives in networkd files and `bird.conf`.

```help ip
Usage: ip [-4|-6] [-brief] { addr | link | route } [show [dev IFACE]]
Show interfaces, addresses or routes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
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
