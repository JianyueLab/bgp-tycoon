---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` 送出 ICMP echo 請求並回報回應。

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

遊戲中沒有 DNS，請直接給位址。沒有 `-c` 時，ping 送出 4 個請求後就停止；遊戲中沒有 Ctrl+C。

|輸出|意義|
|---|---|
|`64 bytes from …`|一個回應，附來回時間|
|`From X … Destination Net Unreachable`|路由器 X 沒有通往目的地的路由|
|`Network is unreachable`|這台路由器完全沒有路由|
|沒有回應，100% packet loss|封包在某處被丟棄，或回應回不來|

ping 失敗可能代表回程壞了，而不是去程。也請檢查遠端的路由。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```
