---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` sends ICMP echo requests and reports the replies.

```help ping
Usage: ping [-4|-6] [-c COUNT] [-s SIZE] [-M do|want|dont|probe] ADDRESS
Send ICMP echo requests (default 4, at most 100).
  -c COUNT  number of requests
  -s SIZE   data bytes per request (default 56)
  -M MODE   do, probe: set the don't-fragment bit; want, dont: fragment
  -4, -6    require that address family
```

```help ping6
Usage: ping6 [-c COUNT] [-s SIZE] [-M MODE] ADDRESS
The same as ping -6.
```

The game has no DNS, so give an address. Without `-c`, ping sends 4 requests and stops; the game has no Ctrl+C.

|Output|Meaning|
|---|---|
|`64 bytes from …`|a reply, with the round-trip time|
|`From X … Destination Net Unreachable`|router X has no route to the destination|
|`Network is unreachable`|this router has no route at all|
|no replies, 100% packet loss|packets are dropped somewhere, or replies cannot come back|
|`ping: local error: message too long, mtu=…`|the request does not fit this router's own port and may not be fragmented|
|`From X … Frag needed and DF set (mtu = …)`|router X cannot forward a packet that big and may not fragment it; IPv6 prints `Packet too big`|

A ping that fails can mean the way back is broken, not the way out. Check the remote side's routes too.

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```

## Packet size and MTU

`-s SIZE` sets the data bytes in each request. The IPv4 packet is 28 bytes bigger (20 bytes of IP header and 8 of ICMP), the IPv6 packet 48 bytes bigger. So on a link with an MTU of 1500, `-s 1472` is the largest IPv4 request that fits in one packet.

`-M` controls the don't-fragment (DF) bit:

|Mode|What happens to a packet too big for a link|
|---|---|
|`do`, `probe`|it is not fragmented: this router reports a local error, or the router in front of the small link answers "Frag needed"|
|`want` (default), `dont`|it is fragmented and the pieces travel on|

A router can only report a link it sends on. When the far end of a link has a smaller MTU than the near end, a packet that fits the sender's port but not the receiver's is dropped without a word: no error, just loss. Small pings work and big ones vanish. To find where the limit is, send full-size requests with `-M do` and lower `-s` until the replies come back:

```text
root@br1:~# ping -c 2 -M do -s 1472 212.103.28.48
root@br1:~# ping -c 2 -M do -s 1372 212.103.28.48
```

The MTU of your own ports is set by `MTUBytes=` in the [Link] section of a `.network` file; see [systemd.network](networkd.md#link). `ip link` shows it.
