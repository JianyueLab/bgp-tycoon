---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` 发送 ICMP echo 请求并报告回复。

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

游戏中没有 DNS，所以请直接给出地址。不带 `-c` 时，ping 发送 4 个请求后停止；游戏中没有 Ctrl+C。

|输出|含义|
|---|---|
|`64 bytes from …`|一个回复，附往返时间|
|`From X … Destination Net Unreachable`|路由器 X 没有到目的地的路由|
|`Network is unreachable`|本路由器完全没有路由|
|没有回复，100% packet loss|报文在某处被丢弃，或回复无法返回|

ping 失败也可能是回程坏了，而不是去程。也要检查远端的路由。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```
