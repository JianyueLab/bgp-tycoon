---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` 发送 ICMP echo 请求并报告回复。

```help ping
Usage: ping [-4|-6] [-c COUNT] [-s SIZE] [-M do|want|dont|probe] [-I IFACE|ADDRESS] ADDRESS
Send ICMP echo requests (default 4, at most 100).
  -c COUNT  number of requests
  -s SIZE   data bytes per request (default 56)
  -M MODE   do, probe: set the don't-fragment bit; want, dont: fragment
  -I IFACE  send out of this interface, or from this source address
  -4, -6    require that address family
```

```help ping6
Usage: ping6 [-c COUNT] [-s SIZE] [-M MODE] [-I IFACE|ADDRESS] ADDRESS
The same as ping -6.
```

游戏中没有 DNS，所以请直接给出地址。不带 `-c` 时，ping 发送 4 个请求后停止；游戏中没有 Ctrl+C。

|输出|含义|
|---|---|
|`64 bytes from …`|一个回复，附往返时间|
|`From X … Destination Net Unreachable`|路由器 X 没有到目的地的路由|
|`Network is unreachable`|本路由器完全没有路由|
|没有回复，100% packet loss|报文在某处被丢弃，或回复无法返回|
|`ping: local error: message too long, mtu=…`|请求装不进本路由器自己的端口，且不允许分片|
|`From X … Frag needed and DF set (mtu = …)`|路由器 X 无法转发这么大的报文，且不允许分片；IPv6 显示 `Packet too big`|

ping 失败也可能是回程坏了，而不是去程。也要检查远端的路由。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```

## 报文大小与 MTU {#packet-size-and-mtu}

`-s SIZE` 设置每个请求的数据字节数。IPv4 报文比它大 28 字节（20 字节 IP 头加 8 字节 ICMP 头），IPv6 报文大 48 字节。所以在 MTU 为 1500 的链路上，`-s 1472` 是能装进一个报文的最大 IPv4 请求。

`-M` 控制不分片（DF）位：

|模式|报文对某条链路来说太大时|
|---|---|
|`do`、`probe`|不分片：本路由器报告本地错误，或小链路前面的路由器回复 “Frag needed”|
|`want`（默认）、`dont`|分片，各片继续传输|

路由器只能报告它自己发送的那条链路。当链路远端的 MTU 比近端小时，一个装得进发送方端口、却装不进接收方端口的报文会被悄悄丢弃：没有错误，只有丢包。小 ping 能通，大 ping 消失。要找出上限，用 `-M do` 发送满尺寸的请求，然后逐步减小 `-s`，直到回复出现：

```text
root@br1:~# ping -c 2 -M do -s 1472 212.103.28.48
root@br1:~# ping -c 2 -M do -s 1372 212.103.28.48
```

这种不一致影响的不只是 ping。在这样的链路上，朝 MTU 较小一端发送的过大帧会丢失，所以该方向的 TCP 流量只能通过大约三分之一；Monitor 会显示丢失和下降的吞吐量。经过它的 BGP 会话能建立，但只要某个 UPDATE 大于较小的 MTU 就会卡住：接收方的保持计时器超时（`Error: Hold timer expired`，另一端显示 `Received: Hold timer expired`），会话断开、重连、再断开。路由表很小时不受影响。

你自己端口的 MTU 由 `.network` 文件 [Link] 段中的 `MTUBytes=` 设置；参见 [systemd.network](networkd.md#link)。`ip link` 会显示它。

## 从指定接口发送 {#sending-from-one-interface}

`-I IFACE` 从该接口、以它的地址为源地址发送请求；`-I ADDRESS` 以路由器上的这个地址为源地址发送，因此回复必须能回到这个地址。从环回地址 ping（`ping -I 203.0.113.1 …`）可以检查对端是否有回到你前缀的路由。如果没有从该接口出去的路由，ping 会以 `Network is unreachable` 失败；从路由器去往该地址时本不会使用的接口发送，请求得不到回复。
