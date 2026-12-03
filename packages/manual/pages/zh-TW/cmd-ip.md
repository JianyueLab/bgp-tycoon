---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 顯示介面、位址和核心路由表。在遊戲中它只能查看：設定寫在 networkd 檔案和 `bird.conf` 中。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link | route } [show [dev IFACE]]
       ip route get ADDRESS [from ADDRESS]
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Changes (add, del, set, ...) are not supported; edit the configuration files.
```

物件名稱可以縮寫：`ip a`、`ip r`、`ip -br l`。

## ip link {#ip-link}

顯示每個介面的旗標、MTU、狀態和 MAC 位址。旗標能告訴你鏈路的情況：

|旗標|意義|
|---|---|
|`UP,LOWER_UP`|管理上啟用，且鏈路有載波|
|`NO-CARRIER,…,UP`|管理上啟用但沒有載波：實體問題，例如缺少線纜或光模組（optic）|
|沒有 `UP`|管理上關閉（`ActivationPolicy=down`），或未由 networkd 設定|

## ip addr {#ip-addr}

顯示每個介面的位址。有載波的介面也會有一個 IPv6 link-local 位址（`fe80::…`，scope link）。

## ip route {#ip-route}

顯示路由器轉送時使用的路由：直連網路（`proto kernel`）和 BIRD 的最佳路由（`proto bird`），包括 blackhole 和 unreachable 路由。

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip -6 route
```

## ip route get {#ip-route-get}

`ip route get ADDRESS` 向核心查詢某個位址走哪條路由：下一跳（`via`）、介面（`dev`）以及路由器傳送時使用的來源位址（`src`）。`local` 表示這是路由器自己的位址；`Network is unreachable` 表示沒有路由涵蓋它。加上 `from ADDRESS` 可以自行指定來源位址。

```text
root@br1:~# ip route get 212.103.28.48
root@br1:~# ip -6 route get 2a00:9e8:11c::30
```

## ip -s link {#ip-s-link}

`-s` 會在每個介面下方加上封包數與位元組數計數器（僅 `ip -s link`；`ip -s addr` 不顯示）。已設定的介面有流量經過，失去載波後計數器依然保留。處於 UP 卻沒有載波的連接埠會在傳送方向累計 `carrier` 錯誤，而且不再收到任何東西，這和 DCIM 在該連接埠上顯示的無光（LOS）是同一種情況。收光僅略高於光模組靈敏度的連接埠會在接收方向累計 `errors`：抵達的訊框已損壞。

```text
root@br1:~# ip -s link show dev eth1
```
