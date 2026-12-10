---
title: BIRD configuration
section: BIRD reference
order: 1
topics: bird, bird.conf, include
---
`linux-bird` routers run BIRD 2. Its configuration file is `/etc/bird/bird.conf`. The game understands a subset of BIRD 2: everything on these pages works as in real BIRD, and anything real BIRD has that the game does not model is refused with a message ending in `not supported by the game`. See [Unsupported BIRD features](bird-unsupported.md).

## Applying a configuration

Edit the file, then run `birdc configure`. BIRD reads the whole file. If there is an error, it prints one message with the line and column, writes it to `/var/log/bird.log`, and keeps running the previous configuration:

```text
root@br1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/bird.conf:12:3 syntax error, unexpected '}'
```

`birdc configure check` only checks the file. `systemctl reload bird` does the same as `birdc configure`. See [birdc](cmd-birdc.md).

## Structure

A configuration is a list of statements, each ending in `;` or a `{ … }` block:

|Statement|Purpose|Page|
|---|---|---|
|`router id A.B.C.D;`|The router's identity in OSPF and BGP|below|
|`define NAME = value;`|A named constant|[Filters](bird-filters.md#constants)|
|`filter NAME { … }`|An import or export filter|[Filters](bird-filters.md)|
|`function NAME() { … }`|A reusable filter part|[Filters](bird-filters.md#functions)|
|`protocol TYPE [NAME] { … }`|A routing protocol instance|[Protocols](bird-protocols.md), [BGP](bird-bgp.md)|
|`template TYPE NAME { … }`|Shared protocol settings|[BGP](bird-bgp.md#templates)|
|`include "PATH";`|Insert another file here|[below](#include)|

Symbols (constants, filters, functions, templates, protocols) share one name space and must be defined before they are used. `log`, `debug`, `timeformat` and `watchdog` statements are accepted and ignored.

Comments start with `#` and run to the end of the line, or are enclosed in `/* … */`.

## Include

A line of the form `include "PATH";` is replaced by the contents of the file PATH, as if you had typed it there. It can stand anywhere, also inside a `{ … }` block, but it must be on a line of its own: only spaces may come before it.

- A relative PATH is relative to the directory of the file that includes it, so in `/etc/bird/bird.conf`, `include "peers/bit.conf";` reads `/etc/bird/peers/bit.conf`.
- PATH may contain the wildcards `*` (any characters) and `?` (one character); they never match `/` or a leading `.`. Matching files are included in name order. A pattern that matches nothing is not an error.
- A PATH without wildcards must exist, or the configuration fails with `Unable to open included file PATH: No such file or directory`.
- Included files may include others, up to 8 files deep counting `bird.conf`. Deeper nesting, or a file that ends up including itself, fails with `Max include depth reached`.
- An error in an included file is reported with that file's path, line and column.

```text
# /etc/bird/bird.conf
router id 185.232.112.1;
protocol device {}
include "peers/*.conf";

# /etc/bird/peers/bit.conf
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export none; };
}
```

With the `;` after `local as 207257` missing in that file:

```text
root@br1:~# mkdir /etc/bird/peers
root@br1:~# vi /etc/bird/peers/bit.conf
root@br1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/peers/bit.conf:3:3 syntax error, unexpected 'neighbor', expecting ';'
```

`birdc configure` reads the included files when it runs and keeps a copy of each with the applied configuration, so editing an included file changes nothing until the next `birdc configure`.

## No kernel protocol

A configuration with BGP or OSPF but no `protocol kernel` makes BIRD write this line to `/var/log/bird.log` after `Reconfigured`, and again when a saved game loads:

```text
<WARN> Warning: no kernel protocol, routes are not exported to the kernel
```

BIRD still learns and announces routes, but none of them reaches the kernel's routing table, so the router does not forward along them: `ip route` shows only connected networks. Add one kernel protocol per address family, as in the example below. See [kernel](bird-protocols.md#kernel).

## Router id

```bird
router id 185.232.112.1;
```

The router id is an IPv4 address that names the router. Without `router id`, BIRD uses the lowest IPv4 address on any interface, ignoring `127.0.0.0/8`. If there is none, the configuration fails with `Cannot determine router ID, please configure it manually`. Set it explicitly to the loopback address, so it does not change when interfaces change.

## Example addresses in this manual

The configuration examples in this manual assume a router with these addresses, and every example is checked against them:

|Interface|Addresses|
|---|---|
|`lo`|`185.232.112.1/32`, `2a0e:b7c0:100::1/128`|
|`eth1`|`212.103.28.49/31`, `2a00:9e8:11c::31/127` (BIT)|
|`eth2`|`213.187.63.49/31`, `2a03:6f0:13f::31/127` (CFT)|
|`eth3`|`10.0.12.0/31`, `fd00:12::/127` (link to br2)|

## A complete example

```bird
router id 185.232.112.1;

define OWN4 = [ 185.232.112.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```
