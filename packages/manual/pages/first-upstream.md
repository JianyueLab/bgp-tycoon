---
title: Walkthrough - your first upstream
section: Getting started
order: 2
topics: tutorial, walkthrough
---
This walkthrough shows the usual way to bring up a BGP session to a transit provider on a `linux-bird` router. The addresses here are examples; use the ones in your provider's mail.

Assume the provider has cabled their router to your `eth1` and sent you:

- their side of the link: `198.51.100.0` and `2001:db8:ffff::`, on a /31 and a /127,
- your side: `198.51.100.1` and `2001:db8:ffff::1`,
- their AS number: 64600.

Your own AS is 64512 and you announce `203.0.113.0/24` and `2001:db8:100::/48`.

## 1. Log in

Open the [Terminal](app-terminal.md). The first tab is your workstation. Log in to the router with `ssh`:

```text
workstation$ ssh r1
root@r1:~#
```

## 2. Give the interfaces addresses

Interface addresses live in systemd-networkd files under `/etc/systemd/network`. See the [networkd reference](networkd.md). Create or edit a file for `eth1`:

```text
root@r1:~# vi /etc/systemd/network/10-eth1.network
```

```networkd 10-eth1.network
[Match]
Name=eth1

[Network]
Address=198.51.100.1/31
Address=2001:db8:ffff::1/127
```

Give the loopback your router's own address in the same way, then apply the files and check the result:

```text
root@r1:~# networkctl reload
root@r1:~# ip -br addr
root@r1:~# ping -c 3 198.51.100.0
```

If the ping fails, check that the link is up with `ip link`. A link with `NO-CARRIER` has a physical problem: see [Cabling](dc-cabling.md).

## 3. Configure BIRD

Routing lives in `/etc/bird/bird.conf`. This configuration announces your prefixes to the provider and accepts everything they send:

```bird
router id 10.255.0.1;

protocol device {}

# Hold your aggregates in the routing table so BGP has something to announce.
protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

protocol static static6 {
  ipv6;
  route 2001:db8:100::/48 blackhole;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as 64600;
  ipv6 { import all; export where source = RTS_STATIC; };
}
```

The `blackhole` routes are a common trick. They put the whole aggregate in the routing table, so BGP can export it, and they drop traffic to parts of your space that you do not use yet. More specific routes to real hosts still win.

The export filter matters. Without one, BIRD exports nothing to an eBGP neighbour ([RFC 8212](bird-bgp.md#import-and-export-defaults)). With `export all` you would also re-announce everything you learned from the provider back to the Internet, which makes you a transit for others. Only export your own prefixes.

## 4. Apply and check

```text
root@r1:~# birdc configure
root@r1:~# birdc show protocols
root@r1:~# birdc show route
```

`birdc configure` checks the file first. If there is an error it prints the line and column and keeps the old configuration running. When the session shows `Established`, test the path out to the Internet:

```text
root@r1:~# traceroute 192.0.2.1
```

## 5. A second upstream

With a second provider on `eth2`, add two more sessions. To prefer one provider for outbound traffic, raise the local preference of its routes in an import filter:

```bird
router id 10.255.0.1;

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

filter from_b {
  bgp_local_pref = 200;
  accept;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp upstream_b {
  local as 64512;
  neighbor 198.51.100.2 as 64700;
  ipv4 { import filter from_b; export where source = RTS_STATIC; };
}
```

Routes have a local preference of 100 unless a filter changes it, and the highest wins. See [BGP](bgp.md#best-path-selection).
