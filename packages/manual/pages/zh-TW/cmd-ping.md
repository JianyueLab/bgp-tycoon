---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` 送出 ICMP echo 請求並回報回應。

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

遊戲中沒有 DNS，請直接給位址。沒有 `-c` 時，ping 送出 4 個請求後就停止；遊戲中沒有 Ctrl+C。

|輸出|意義|
|---|---|
|`64 bytes from …`|一個回應，附來回時間|
|`From X … Destination Net Unreachable`|路由器 X 沒有通往目的地的路由|
|`Network is unreachable`|這台路由器完全沒有路由|
|沒有回應，100% packet loss|封包在某處被丟棄，或回應回不來|
|`ping: local error: message too long, mtu=…`|請求放不進這台路由器自己的埠，且不允許分段|
|`From X … Frag needed and DF set (mtu = …)`|路由器 X 無法轉送這麼大的封包，且不允許分段；IPv6 顯示 `Packet too big`|

ping 失敗可能代表回程壞了，而不是去程。也請檢查遠端的路由。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```

## 封包大小與 MTU {#packet-size-and-mtu}

`-s SIZE` 設定每個請求的資料位元組數。IPv4 封包比它大 28 位元組（20 位元組 IP 標頭加 8 位元組 ICMP 標頭），IPv6 封包大 48 位元組。所以在 MTU 為 1500 的鏈路上，`-s 1472` 是能放進一個封包的最大 IPv4 請求。

`-M` 控制禁止分段（DF）位元：

|模式|封包對某條鏈路來說太大時|
|---|---|
|`do`、`probe`|不分段：這台路由器回報本機錯誤，或小鏈路前方的路由器回應「Frag needed」|
|`want`（預設）、`dont`|分段，各段繼續傳送|

路由器只能回報它自己送出的那條鏈路。當鏈路遠端的 MTU 比近端小時，一個放得進傳送端埠、卻放不進接收端埠的封包會被默默丟棄：沒有錯誤，只有遺失。小 ping 通，大 ping 消失。要找出上限，用 `-M do` 送出最大尺寸的請求，再逐步調低 `-s`，直到出現回應：

```text
root@br1:~# ping -c 2 -M do -s 1472 212.103.28.48
root@br1:~# ping -c 2 -M do -s 1372 212.103.28.48
```

這種不一致影響的不只是 ping。在這樣的鏈路上，往 MTU 較小那端送出的過大訊框會遺失，所以該方向的 TCP 流量只能通過大約三分之一；Monitor 會顯示遺失與下降的傳輸量。經過它的 BGP 工作階段能建立，但只要某個 UPDATE 大於較小的 MTU 就會卡住：接收端的保持計時器逾時（`Error: Hold timer expired`，另一端顯示 `Received: Hold timer expired`），工作階段斷開、重連、再斷開。路由表很小時不受影響。

你自己埠的 MTU 由 `.network` 檔 [Link] 區段中的 `MTUBytes=` 設定；請參閱 [systemd.network](networkd.md#link)。`ip link` 會顯示它。

## 從指定介面傳送 {#sending-from-one-interface}

`-I IFACE` 從該介面、以它的位址為來源位址傳送請求；`-I ADDRESS` 以路由器上的這個位址為來源位址傳送，因此回覆必須能回到這個位址。從迴路位址 ping（`ping -I 203.0.113.1 …`）可以檢查對端是否有回到你前綴的路由。如果沒有從該介面出去的路由，ping 會以 `Network is unreachable` 失敗；從路由器前往該位址時本來不會使用的介面傳送，請求得不到回覆。
