---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` sends ICMP echo requests and reports the replies.

```help ping
Usage: ping [-4|-6] [-c COUNT] ADDRESS
Send ICMP echo requests (default 4, at most 100).
  -c COUNT  number of requests
  -4, -6    require that address family
```

```help ping6
Usage: ping6 [-c COUNT] ADDRESS
The same as ping -6.
```

The game has no DNS, so give an address. Without `-c`, ping sends 4 requests and stops; the game has no Ctrl+C.

|Output|Meaning|
|---|---|
|`64 bytes from …`|a reply, with the round-trip time|
|`From X … Destination Net Unreachable`|router X has no route to the destination|
|`Network is unreachable`|this router has no route at all|
|no replies, 100% packet loss|packets are dropped somewhere, or replies cannot come back|

A ping that fails can mean the way back is broken, not the way out. Check the remote side's routes too.

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```
