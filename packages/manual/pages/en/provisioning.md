---
title: Provisioning a customer
section: Business
order: 2
topics: provisioning, loa, customer
---
After a customer signs, deliver its port before the due day. The provisioning ticket in [Tickets](app-tickets.md) shows a checklist of these steps.

## 1. Send the LOA

A Letter of Authorisation (LOA) tells the datacenter that you accept the customer's circuit. Click **Send LOA to the datacenter** on the customer's signing mail. The datacenter replies that the circuit is in its meet-me room as cross-connect `xc-cust-<id>`, not yet delivered to you.

## 2. Order the cross-connect

In [DCIM](app-dcim.md), open the rack with your patch panel, click a free panel port and click **Deliver xc-cust-… here**. It is a [remote hands](remote-hands.md) job: $150, done in 1 to 2 working days. The ticket waits for the datacenter meanwhile. Technicians sometimes land a cross-connect one port over, so check where it really landed when the job is done: the cross-connects list under the connections table shows it.

## 3. Cable it

Insert an optic in a free router port and patch that port to the panel port the cross-connect landed on. Order an optic and a patch cable from the [Catalogue](app-catalogue.md) in time if you have none left. See [Cabling](dc-cabling.md). When the link comes up, the customer mails its BGP details: the link addresses, its AS number and its prefixes.

## 4. Check its IRR data

In the RIR portal ([Browser](app-browser.md)), its route objects are listed with the customer as maintainer. Its space has no ROAs yet: you are its sponsoring LIR, so you create them, with its AS as the origin (see [Walkthrough - responding to a hijack](incident-response.md#2-roas-for-every-prefix)). Add its AS number to your as-set: your upstreams accept a customer's prefixes only when its origin is in your as-set. See [RIR and IRR](registry.md#irr-objects).

## 5. Configure the sessions

On the router, give the port your side of the link nets:

```networkd 40-eth4.network
[Match]
Name=eth4

[Network]
Address=10.255.1.0/31
Address=fd00:c:1::/127
```

Then add one BGP session per family. **Limit the import to the customer's own prefixes**, and send it your routes:

```bird
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; };
}

protocol bgp cust_brightlane6 {
  local as 207257;
  neighbor fd00:c:1::1 as 197678;
  ipv6 { import where net ~ [ 2a0e:46c0:c001::/48 ]; export all; };
}
```

Finally, announce the customer's prefixes to your upstreams. If your upstream export filter only accepts your static routes, add the customer's prefixes to it:

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 198.19.1.0/24 ] then accept;
  if net ~ [ 2a0e:46c0:c001::/48 ] then accept;
  reject;
}
```

Run `networkctl reload` and `birdc configure`, then `birdc show protocols` and `birdc show route protocol cust_brightlane` to check.

## Live

The moment a session with the customer is Established and both of its prefixes are received, the service counts as delivered: billing starts that day and the ticket is resolved. The ticket notes whether your import filter is in place. The next morning the customer confirms by mail. If you delivered on time, your reputation rises.

The game checks the filter by offering your import policy a prefix that is not the customer's. A session that accepts it has no real filter, and sooner or later the customer will leak a route through it. See [Route leaks](leaks.md).

Every working day after the due day costs the contract's late penalty and some reputation. After 20 working days late the customer cancels: the contract ends, the ticket closes and your reputation drops once more. See [Quotes and contracts](sales.md#signing).
