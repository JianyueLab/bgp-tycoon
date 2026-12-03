---
title: vendor-x routing policy
section: vendor-x reference
order: 3
topics: policy-statement, prefix-list, route-filter, vx-policy
---
Routing policy decides which routes a BGP session takes in (`import`) and sends out (`export`), and changes their attributes on the way. It is built from named lists under `policy-options` and from policy statements made of terms.

## Lists

```vendorx
set policy-options prefix-list ours 185.232.112.0/24
set policy-options prefix-list ours 2a0e:b7c0:100::/48
set policy-options community from-customers members large:207257:0:100
set policy-options community no-export-a members [ large:207257:0:666 25834:0 ]
set policy-options as-path via-a "25834 .*"
```

|Statement|Meaning|
|---|---|
|`prefix-list NAME PREFIX`|Each `set` adds one prefix|
|`community NAME members C`|A community `ASN:value`, or a large community `large:ASN:data1:data2` (RFC 8092, for 32-bit ASNs; `*` matches any number, in `from` only); with several members a route must carry **all** of them|
|`as-path NAME "REGEX"`|An AS path pattern over the whole path: AS numbers, `.` for any one AS, `.*` for any run of them (possibly none). `"25834 .*"` means "learned from AS25834"|

## Policy statements

A policy is a list of terms, tried in order. A term matches when all of its `from` conditions hold (a term without `from` matches every route). Its `then` actions change the route, and `accept` or `reject` ends the evaluation. A term that matches without `accept` or `reject` (or with `next term`) goes on to the next term.

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set policy-options prefix-list bogons 10.0.0.0/8
set policy-options prefix-list bogons 192.168.0.0/16
set policy-options as-path via-a "25834 .*"
set policy-options policy-statement from-a term bogons from prefix-list-filter bogons orlonger
set policy-options policy-statement from-a term bogons then reject
set policy-options policy-statement from-a term too-specific from route-filter 0.0.0.0/0 prefix-length-range /25-/32
set policy-options policy-statement from-a term too-specific then reject
set policy-options policy-statement from-a term prefer from as-path via-a
set policy-options policy-statement from-a term prefer then local-preference 150
set policy-options policy-statement from-a term prefer then accept
set policy-options policy-statement from-a then reject
set protocols bgp group a type external
set protocols bgp group a peer-as 25834
set protocols bgp group a import from-a
set protocols bgp group a neighbor 212.103.28.48
```

`from` and `then` written directly under the policy (as in `policy-statement from-a then reject` above) form a last, unnamed term.

## Conditions

|`from …`|Matches|
|---|---|
|`protocol P`|Where the route came from: `bgp`, `static`, `direct`, `ospf` or `ospf3`; several protocols are alternatives|
|`prefix-list NAME`|Exactly the prefixes in the list|
|`prefix-list-filter NAME TYPE`|The list's prefixes with a match type `exact`, `orlonger` or `longer`|
|`route-filter PREFIX exact`|Exactly that prefix|
|`route-filter PREFIX orlonger`|It or anything more specific|
|`route-filter PREFIX longer`|Only more specific prefixes|
|`route-filter PREFIX upto /N`|It and more specifics up to length N|
|`route-filter PREFIX prefix-length-range /A-/B`|More specifics of length A to B|
|`community NAME`|Carries the community (several names are alternatives)|
|`as-path NAME`|The AS path matches the pattern (several names are alternatives)|

Prefix lists and route filters in one term together form one set of prefixes: a route matches when it is in any of them.

## Actions

|`then …`|Effect|
|---|---|
|`accept`, `reject`|End the evaluation (they replace each other)|
|`next term`|Go on to the next term|
|`local-preference N`|Set LOCAL_PREF (higher wins)|
|`metric N`|Set the MED|
|`community add NAME`, `community delete NAME`|Add or remove every member of the community|
|`as-path-prepend "N N"`|Prepend AS numbers, leftmost first|
|`next-hop self`|On an internal group's export: rewrite the next hop to this router|

## Chains and defaults

A session's `import` (or `export`) can list several policies: `import [ mark take ]`. They are tried as one long list of terms, in order. If no term accepts or rejects a route, the **default policy** decides: on import every route is accepted; on export only BGP routes are announced.

That default matters on export to an upstream. This policy announces your static routes, but because it never rejects anything else, every BGP route you learned falls through to the default and is announced too, a route leak:

```vendorx
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement leaky term own from protocol static
set policy-options policy-statement leaky term own then accept
set protocols bgp group upstream type external
set protocols bgp group upstream peer-as 25834
set protocols bgp group upstream export leaky
set protocols bgp group upstream neighbor 212.103.28.48
```

End every export policy towards upstreams and peers with `then reject`, as in the [BGP example](vx-hierarchy.md#bgp). See also [route leaks](leaks.md).
