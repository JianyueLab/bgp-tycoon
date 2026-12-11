---
title: BGP in BIRD
section: BIRD reference
order: 3
topics: bird-bgp
---
Each BGP neighbour is one protocol block. For what BGP does, see [BGP](bgp.md).

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## Options

|Option|Meaning|
|---|---|
|`local [ADDRESS] as N;`|Your AS number, and optionally the source address of the session. Required.|
|`neighbor ADDRESS as N;`|The neighbour's address and AS. Required.|
|`neighbor ADDRESS internal;`|An iBGP neighbour: same AS as yours.|
|`source address ADDRESS;`|The local address of the session. Use the loopback for iBGP.|
|`multihop [N];`|The neighbour is not on a directly connected network.|
|`direct;`|The neighbour must be on a directly connected network.|
|`rr client;`|This iBGP neighbour is a route reflector client. See [iBGP](ibgp.md#route-reflectors).|
|`rs client;`|This eBGP neighbour is a route server client: routes go to it without our AS in the path and with the next hop unchanged. IX route servers use it; your own routers do not need it.|

eBGP sessions are direct and iBGP sessions are multihop unless you say otherwise. Every BGP protocol must use the same local AS. The session's address family follows the neighbour address: an IPv6 neighbour carries the `ipv6` channel.

Timer and behaviour options are accepted and ignored: `hold time`, `keepalive time`, `connect retry time`, `startup hold time`, `graceful restart`, `ttl security`, `enable route refresh`, `interpret communities` and similar.

## Session options

|Option|Meaning|
|---|---|
|`passive;`|BIRD never opens the session itself; it waits for the neighbour to connect. If both ends are passive, the session never comes up.|
|`allow local as [N];`|Accept routes whose AS path contains your own AS, up to N times. Without N the loop check is off entirely, as in BIRD 2.15. Normally such routes are dropped as loops.|
|`disable after error;`|After a session error (a wrong neighbour AS, or a route limit with action `restart` taking the session down) the protocol stays `down` until `birdc enable NAME`.|

```bird
protocol bgp upstream {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  passive;
  disable after error;
  ipv4 { import all; export none; };
}
```

## Import and export defaults

Without a channel block, a session gets one channel for the neighbour's address family. The defaults follow RFC 8212, as in BIRD 2:

|Session|Import default|Export default|
|---|---|---|
|eBGP (different AS)|none|none|
|iBGP (same AS)|all|none|

An eBGP session with no filters comes up but exchanges no routes. Always write both filters.

## next hop self

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` is a channel option. It sets the next hop of every exported route to your own address. On iBGP sessions this is usually what you want; see [iBGP](ibgp.md#next-hop-self). Written outside a channel, BIRD 2 reports an error. `next hop self ebgp`, `next hop self ibgp`, `next hop address` and `next hop keep` are not supported.

## Route limits

A channel can cap the routes a session brings in or sends out:

```bird
protocol bgp bit {
  local 185.232.112.1 as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    import limit 1000 action block;
    export none;
  };
}
```

`import limit N` counts the routes the import filter accepts, `receive limit N` every route received (the rejected ones too with `import keep filtered`), and `export limit N` the routes sent. `import limit off` removes a limit. When a session goes over N, the action decides what happens:

|Action|Effect|
|---|---|
|`warn`|Nothing changes; BIRD only logs it.|
|`block`|Routes beyond N are dropped: an `import limit` counts them as filtered, a `receive limit` forgets them, an `export limit` does not send them.|
|`restart`|The session is shut down and starts again after BIRD's error wait, only to hit the limit again unless something changed: it flaps.|
|`disable`|The default. The session is shut down and stays down until `birdc enable NAME` or the next successful `birdc configure`: as in BIRD, a configure starts such a protocol again even when the file has not changed, and logs `Enabling protocol NAME`.|

BIRD writes each hit to `/var/log/bird.log`, e.g. `Protocol bit hits route import limit (1000), action: block`; a session a receive or import limit shuts down adds `bit: Route limit exceeded, shutting down`. `birdc show protocols` shows such a session as `down` (disable) or `start` and `Idle` (restart), with `Automatic shutdown: Route limit exceeded`; the neighbour sees `Received: Maximum number of prefixes reached`. `birdc show protocols all bit` lists the limits under the channel, marked `[HIT]` once reached:

```text
    Import limit:   1000 [HIT]
      Action:       block
```

A restarting session waits 60 s, then 120, 240 and 300 s while it keeps failing, and 60 s again once an error comes 300 s after the last one. `show protocols all` shows the wait as `Error wait:       30.000/60`. In the game the time of day stands still: such a session stays `Idle` for the rest of the day, and by the next morning it has flapped all night, two log lines each time, until the neighbour sends fewer routes.

## Templates

A template holds settings shared by several sessions. A protocol takes them with `from`:

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

Options in the protocol are added to the template's. A template can itself use `from` another template of the same type.

## Confederations

A large AS can split into member ASes that run eBGP between them but look like one AS from outside. Every router sets `local as` to its member AS and `confederation` to the public AS; sessions to another member AS add `confederation member yes;`. Inside the confederation, local preference, MED and next hop cross unchanged and the member ASes appear in the path in parentheses (`BGP.as_path: (65002) 64600`); outside it, only the confederation AS shows. `NO_EXPORT` stays inside the confederation, `NO_EXPORT_SUBCONFED` inside the member AS. All protocols of a router name the same confederation.

```bird
protocol bgp core2 {
  local as 65001;
  confederation 207257;
  confederation member yes;
  neighbor 10.0.12.1 as 65002;
  ipv4 { import all; export all; };
}
```

## add paths

Normally a router sends each neighbour only its best path to a prefix. With the channel option `add paths` the two ends agree to send and receive several: `tx` sends every path, `rx` receives them, `on` does both. A route reflector with `add paths tx;` and a client with `add paths rx;` give the client every path, each with its own path id (`BGP.path_id` in `show route all`); `show protocols all` lists the ADD-PATH capability.

```bird
protocol bgp client1 {
  local as 207257;
  neighbor 10.0.12.1 as 207257;
  rr client;
  ipv4 { import all; export all; add paths tx; };
}
```

## Dynamic neighbours

`neighbor range PREFIX as N;` makes the protocol a listener: it never connects, and each neighbour that connects from an address in the range with AS N gets a session of its own, named `dynbgp1`, `dynbgp2` and so on (`dynamic name "TEXT";` changes the prefix). The spawned sessions take the listener's channels and follow the configured protocols in `show protocols`.

```bird
protocol bgp customers {
  local as 207257;
  neighbor range 10.0.12.0/24 as 64600;
  dynamic name "cust";
  ipv4 { import all; export none; };
}
```

## Link-local neighbours

An IPv6 session can run between link-local addresses: `neighbor fe80::1%eth1 as N;`, or `interface "eth1";` next to the neighbour. The interface is required and the session is always direct; `multihop` is an error. Routes learned over it have the neighbour's link-local address as next hop on that interface. Such a session carries the `ipv6` channel only.

```bird
protocol bgp peer6 {
  local as 207257;
  neighbor fe80::5054:ff:fe00:201%eth1 as 25834;
  ipv6 { import all; export none; };
}
```

## default bgp_local_pref {#default-bgp-local-pref}

`default bgp_local_pref N;` gives the routes of an eBGP neighbour local preference N instead of 100 before the import filter runs.

## Not supported

`password`, `bfd`, `port`, `vrf`, `disabled`, a per-protocol `router id`, `default bgp_med`, `gateway`, `igp table`, route reflector cluster options, and an `ipv4` channel on a link-local session. `neighbor … external` (any remote AS) is not supported either.
