---
title: Walkthrough - responding to a hijack
section: Business
order: 6
topics: tutorial-incident, hijack-response, post-incident-review
---
Sooner or later someone announces your space, or your customers', without the right to. This walkthrough follows chapter 5: a hijack of a customer's prefix and a route leak arrive at the same time through one careless upstream. It confirms what happens, signs ROAs, turns on route origin validation, gets the upstream to fix its filters, adds import limits, and ends with the post-incident review. The examples use AS207257, the upstream BIT (AS25834) and the customer Brightlane Hosting (AS197678, `198.19.1.0/24`); use the names, addresses and times in your own mail. For the concepts, see [RPKI](rpki.md) and [Route leaks](leaks.md).

## 1. Confirm the hijack

Do not guess: look at what the routers do. Trace towards one of the customer's addresses, then ask BIRD which route it uses:

```text
root@br1:~# traceroute 198.19.1.1
traceroute to 198.19.1.1 (198.19.1.1), 30 hops max, 60 byte packets
 1  212.103.28.48 (212.103.28.48)  0.969 ms  0.957 ms  0.985 ms
 2  212.103.254.1 (212.103.254.1)  5.993 ms  6.100 ms  6.237 ms
 3  212.103.254.5 (212.103.254.5)  11.246 ms  11.224 ms  11.279 ms
 4  * * *
root@br1:~# birdc show route for 198.19.1.1 all
BIRD 2.15 ready.
Table master4:
198.19.1.0/25        unicast [bit 00:00:00] * (100) [AS146614?]
	via 212.103.28.48 on eth1
	Type: BGP univ
	BGP.origin: Incomplete
	BGP.as_path: 25834 146614
	BGP.next_hop: 212.103.28.48
	BGP.local_pref: 100
```

The customer's traffic leaves through BIT instead of going to the customer, and dies there. The route that wins is `198.19.1.0/25`, more specific than the customer's `/24`, originated by AS146614: a hijack. Longest match beats every BGP preference, so local-pref cannot help. `birdc show protocols all bit` shows the other symptom: many more routes imported from BIT than usual, with paths that pass through a network between BIT and your other upstream. That is a leak.

## 2. ROAs for every prefix

Routers can only drop the hijack if a ROA says who may originate the prefix. In the RIR portal ([Browser](app-browser.md)), **ROAs** tab, create one for every prefix you announce:

|Prefix|Max length|Origin|
|---|---|---|
|`185.232.112.0/24`|24|AS207257|
|`2a0e:b7c0:100::/48`|48|AS207257|
|`198.19.1.0/24`|24|AS197678|
|`2a0e:46c0:c001::/48`|48|AS197678|

Your customers' space is provider-independent, but you are their sponsoring LIR: you sign their ROAs, with their AS as the origin, and the portal lists them with the customer as maintainer. Keep the maximum length equal to the prefix length: a ROA for `198.19.1.0/24` up to `/25` would make a hijacker's `/25` valid as soon as it forges the customer's AS. A wrong origin is worse: your upstreams drop the prefix at once.

The RPKI caches publish ROAs the next morning.

## 3. RPKI and ROV

Route origin validation (ROV) means: every route that comes in over eBGP is checked against the ROAs, and invalid routes are rejected. Each upstream runs a public RPKI cache; the CTO's mail lists them. Give each router the cache of its own upstream: a cache behind another router would see your internal link address as the source and could not answer. Then validate on every eBGP session, upstreams, customers and peers alike:

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki_bit {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}

filter announce { if source = RTS_STATIC then accept; if net ~ [ 198.19.1.0/24 ] then accept; reject; }

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID; export filter announce; };
}

protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID && (net ~ [ 198.19.1.0/24 ]); export all; };
}
```

An import filter you already have gets the check as its first statement: `if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;` (`r6` in IPv6 channels). `birdc show protocols` shows the cache `up` and `Established`; once the customer's ROA is published, the hijack is in `birdc show route filtered` instead of in the table. Routes nobody signed are unknown and still pass. On vendor-x routers, see [vendor-x route validation](vx-rpki.md). Details: [RPKI in BIRD](bird-rpki.md).

## 4. Tickets with the upstream

Your routers are safe now, but the upstream still accepts the hijack from its customer and hands it to the rest of the Internet. Only the upstream can fix that. In [Tickets](app-tickets.md), **Supplier tickets**, raise a ticket with its NOC: who announces what, since when, why it is wrong (RPKI invalid), and what you expect (filter the customer's session). An upstream works one of your tickets at a time: raise the leak as a second ticket once it has answered the first. A ticket about something that is not their fault costs a fee, so confirm first.

When both are fixed, the upstream sends a reason for outage (RFO) with the start and end of each problem: keep it for the review.

## 5. Import limits

What the leaking network did to your upstream, one of your customers or peers could do to you. An import limit stops a session that suddenly sends far more routes than it should. Give every customer and peer channel one: above what the session sends today, below a full table, with an action that blocks, restarts or disables the session. Do not limit your upstreams: they send a full table.

```bird unsupported
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; import limit 10 action block; };
}
```

While the routers do not support import limits, chapter 5 skips this step.

## Optional: compete with the more-specifics

Until the ROAs reach the caches, you can announce the same more-specifics yourself, pointing at the customer. Your routers then prefer your own route, and networks that hear both have a choice:

```bird
protocol static compete4 {
  ipv4;
  route 198.19.1.0/25 via 10.255.1.1;
  route 198.19.1.128/25 via 10.255.1.1;
}
```

It is an emergency measure. Your upstreams may drop the announcements (your IRR and ROA data does not cover them), and once the hijack is fixed you must withdraw them: delete the protocol and run `birdc configure`. The CTO does not close the incident while they are still out there.

## 6. The post-incident review

When the RFO is in, the CTO asks for a review: a form under the mail with four parts.

- **Cause**: tick what really caused it, and nothing else.
- **Timeline**: the day and time the hijack and the leak began and ended, from the RFO. Within half an hour on the right day counts in full.
- **What we did**: only what you really did. Claiming a step you skipped costs as much as forgetting one you did.
- **What we change**: what would have prevented it or found it sooner. Ideas that weaken validation cost points.

The CTO grades it at once (A to D) and the finance lead adds what the incident cost. A good review improves your reputation with customers; a poor one damages it.
