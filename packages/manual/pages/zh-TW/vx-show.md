---
title: vendor-x show 指令
section: vendor-x reference
order: 4
topics: show, show-route, show-bgp
---
操作模式的 `show` 指令讀取的是即時網路狀態。在設定模式中用 `run` 執行，例如 `run show bgp summary`。每個 `show` 後面都可以接管線。

## show bgp summary {#show-bgp-summary}

```text
noc@cr1> show bgp summary
Groups: 2 Peers: 3 Down peers: 1
Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending
inet.0
                       4          4          0          0          0          0
Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...
212.103.28.48         25834          7          4       0       0        0:00 Establ
  inet.0: 4/4/4/0
213.187.63.48         44527          0          0       0       0        0:00 Active
```

`Establ` 表示會話已建立；其下依路由表列出：使用中（active）、收到、被匯入政策接受，以及被抑制（damped，永遠為 0）的路由數。`Active`、`Connect` 和 `Idle` 表示會話中斷：請檢查位址、`peer-as` 和鏈路。匯入政策什麼都不接受的會話，accepted 顯示為 `0`。

## show route {#show-route}

```text
noc@cr1> show route 212.103.174.77

inet.0: 1 destinations, 1 routes (1 active, 0 holddown, 0 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/24   *[BGP/170] 00:00:00, localpref 100
                      AS path: 25834 ?, validation-state: unverified
                    > to 212.103.28.48 via xe-0/0/0.0
```

`*` 標示使用中的路由。括號內是協定及其優先權（越低越優先）：Direct 0、Static 5、OSPF 10、BGP 170。BGP 路由會顯示 local preference、有設定時的 MED、iBGP 的鄰居（`from`），以及以起源結尾的 AS path（`I` IGP、`E` EGP、`?` incomplete）。

|形式|顯示|
|---|---|
|`show route`|所有路由，先 IPv4（`inet.0`）再 IPv6（`inet6.0`）|
|`show route 212.103.174.77`|包含該位址的最長前綴|
|`show route 212.103.174.0/24`|該前綴及所有更細的前綴|
|`show route 212.103.174.0/24 exact`|只有該前綴|
|`show route protocol bgp`|只有 BGP 路由（`static`、`direct`、`ospf` 亦同）|
|`show route table inet6.0`|單一路由表|

## show ospf neighbor {#show-ospf-neighbor}

```text
noc@cr1> show ospf neighbor
Address          Interface              State           ID               Pri  Dead
10.0.0.1         xe-0/0/1.0             Full            185.232.112.2    128    35
```

`Full` 表示鄰接關係正常。一直停在 `ExStart` 表示兩端的 MTU 不一致。`show ospf3 neighbor` 會顯示 OSPFv3 鄰居及其 link-local 位址。

## show interfaces terse {#show-interfaces-terse}

```text
noc@cr1> show interfaces terse xe-0/0/0
Interface               Admin Link Proto    Local                 Remote
xe-0/0/0                up    up
xe-0/0/0.0              up    up   inet     212.103.28.49/31
                                   inet6    2a00:9e8:11c::31/127
```

Admin 是設定的狀態（`disable` 會讓它變成 `down`）；Link 表示該埠是否有一條可用鏈路，連到遠端一個啟用中的介面。一直顯示 `down` 的鏈路屬於 DCIM 的問題：光模組（optic）、接線、電力。請參閱[接線](dc-cabling.md)。

## show configuration 與 show system commit {#show-configuration-and-show-system-commit}

`show configuration` 印出已 commit 的設定，也可以只印一部分（`show configuration protocols bgp`）；加上 `| display set` 可得到 set 指令。`show system commit` 列出 commit 歷史，以及待確認的 `commit confirmed` 和它的期限。

## ping 與 traceroute {#ping-and-traceroute}

`ping 212.103.174.1` 會送出五個 ping；`count N` 可以修改次數。`traceroute 212.103.174.1` 會列出途經的路由器。兩者預設都從出口介面的位址送出，除非你指定 `source`，例如用 `source 185.232.112.3` 指定你的回環位址：送往沒人路由回來的鏈路位址的回應永遠不會到達，追蹤結果會以 `* * *` 結束。

## 管線 {#pipes}

在指令後加上管線符號及下列其中之一：

- `match TEXT`：只顯示符合 TEXT 的行（正規表示式，不分大小寫），例如 `show route | match BGP`。
- `except TEXT`：不符合的行。
- `count`：行數。
- `last N`：最後 N 行。
- `display set`：以 set 指令呈現設定。
- `compare`：在設定模式中接在 `show` 之後，比較候選設定與已 commit 的設定。
- `no-more`：接受但忽略（沒有分頁）。
