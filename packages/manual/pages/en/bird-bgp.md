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

Timer and behaviour options are accepted and ignored: `hold time`, `keepalive time`, `connect retry time`, `startup hold time`, `graceful restart`, `passive`, `ttl security`, `enable route refresh`, `interpret communities` and similar.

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

## Not supported

`password`, `bfd`, confederations, `neighbor range` (dynamic neighbours), link-local neighbours (`%eth1`), `port`, `vrf`, `disabled`, a per-protocol `router id`, `default bgp_med` and `default bgp_local_pref`, route limits, `add paths`, `gateway`, `igp table`, and route reflector cluster options. `neighbor … external` (any remote AS) is not supported either.
