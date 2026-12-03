---
title: traceroute
section: Command reference
order: 6
topics: traceroute, traceroute6
---
`traceroute` shows each router on the path to an address, with three round-trip times per hop.

```help traceroute
Usage: traceroute [-4|-6] [-n] [-m MAX] ADDRESS
Show the forwarding path to ADDRESS (at most MAX hops, default 30).
  -n  print addresses only
```

```help traceroute6
Usage: traceroute6 [-n] [-m MAX] ADDRESS
The same as traceroute -6.
```

`* * *` means a hop did not answer. When the path stops at a router that has no route, its line ends in `!N`. The options `-I`, `-T` and `-U` are accepted and ignored.

```text
root@br1:~# traceroute 212.103.174.1
root@br1:~# traceroute -n 2a00:9e8:20ae::1
```
