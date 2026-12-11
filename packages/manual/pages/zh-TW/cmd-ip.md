---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 顯示介面、位址和核心路由表，也可以手動新增或刪除路由。介面和位址只能查看：它們的設定寫在 networkd 檔案中。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link } [show [dev IFACE]]
       ip [-4|-6] route [show] [SELECTOR]
       ip route get ADDRESS [from ADDRESS]
       ip route { add | del | replace } PREFIX [via ADDRESS] [dev IFACE] [metric N]
SELECTOR := [exact|match|root] PREFIX | dev IFACE | via ADDRESS | proto PROTO
            | scope SCOPE | table TABLE
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Route changes last until systemd-networkd reloads. Other changes (addr add, link set)
are not supported; edit the configuration files.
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

顯示核心路由表：路由器轉送所用的路由。`proto` 表示每條路由的來源：直連網路為 `kernel`，來自 networkd 或 `ip route add` 的路由為 `static`，BIRD 的 kernel 協定匯出的路由為 `bird`（`metric 32`）。同一前綴有兩條路由時，度量較低者勝出。BIRD 中沒有 kernel 協定時，就沒有 `proto bird` 路由；請參閱 [kernel](bird-protocols.md#kernel)。

選擇器像 iproute2 一樣縮小清單，選擇器已決定的欄位不再出現在每一行中：

|選擇器|顯示|
|---|---|
|`PREFIX` 或 `exact PREFIX`|只有該前綴|
|`match PREFIX`|包含它的前綴|
|`root PREFIX`|位於它之內的前綴|
|`dev IFACE`|從該介面出去的路由|
|`via ADDRESS`|經過該下一跳的路由|
|`proto PROTO`|該來源的路由：`kernel`、`static` 或 `bird`|
|`scope SCOPE`|直連與無閘道的路由為 `link`，其餘為 `global`|
|`table TABLE`|`main`（或 `all`）就是路由表；其他表是空的|

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip route show proto bird
root@br1:~# ip -6 route
```

有多個等價 next hop 的路由會以 iproute2 的方式顯示：路由占一行，接著每個 next hop 一行 `nexthop via … dev … weight …`。請參閱 [OSPF](ospf.md#equal-cost-paths)。

## ip route add, del, replace {#ip-route-add-del-replace}

`ip route add PREFIX via ADDRESS` 新增一條靜態路由（`proto static`）；`dev IFACE` 讓它不經閘道直接從介面出去，`metric N` 設定度量（IPv4 預設 0，IPv6 預設 1024）。`ip route replace` 新增該路由，或覆寫前綴與度量相同的那條；`ip route del PREFIX` 刪除一條。這些路由在 systemd-networkd reload 或 restart 之前一直有效；要長期保留的路由請寫進 networkd 檔案（請參閱 [networkd 路由](networkd.md#route)）。BIRD 看不到它們。

|訊息|意義|
|---|---|
|`RTNETLINK answers: File exists`|已有該前綴與度量的靜態路由；請用 `replace`|
|`RTNETLINK answers: No such process`|沒有可刪除的靜態路由|
|`Error: Nexthop has invalid gateway.`|閘道不在某個已啟用介面的直連網路上|
|`Cannot find device "X"`|沒有這個介面|
|`Error: Nexthop device is not up.`|介面處於管理性關閉狀態|

```text
root@br1:~# ip route add 198.18.0.0/15 via 212.103.28.48
root@br1:~# ip route del 198.18.0.0/15
```

`ip route add PREFIX nexthop via A [dev IFACE] [weight N] nexthop via B …` 會新增一條多路徑路由；每個閘道都必須在直連網路上，權重為 1 到 256。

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
