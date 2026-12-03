---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 顯示介面、位址和核心路由表。在遊戲中它只能查看：設定寫在 networkd 檔案和 `bird.conf` 中。

```help ip
Usage: ip [-4|-6] [-brief] { addr | link | route } [show [dev IFACE]]
Show interfaces, addresses or routes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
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
