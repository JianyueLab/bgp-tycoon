---
title: vendor-x 路由驗證（RPKI）
section: vendor-x reference
order: 6
topics: vx-rpki, route-validation
---
vendor-x 會把 BGP 路由與它從 RPKI 快取伺服器收到的 ROA（路由來源授權，參見 [RPKI](rpki.md)）比對。快取伺服器在哪裡、新的 ROA 何時到達它們，請參閱 [BIRD 中的 RPKI](bird-rpki.md#where-the-roas-come-from)：每個上游都在連接埠 3323 上運行一台，你今天建立的 ROA 明天才會到達。

## 設定 {#configuration}

```vendorx
set routing-options autonomous-system 207257
set routing-options validation group rpki session 212.103.174.10 port 3323
set policy-options policy-statement rov term invalid from validation-state invalid
set policy-options policy-statement rov term invalid then reject
set policy-options policy-statement from-upstream then accept
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import [ rov from-upstream ]
set protocols bgp group bit neighbor 212.103.28.48
```

`routing-options validation group NAME session ADDRESS` 會向一台快取伺服器建立會話。所有 group 中的會話都填充同一個驗證資料庫，所以第二台快取伺服器只是再加一個 `session`。session 底下可以寫：

|陳述式|意義|
|---|---|
|`port N`|TCP 連接埠；預設的 2222 不是上游快取伺服器使用的連接埠，所以請設定 `port 3323`。|
|`refresh-time N`|兩次序號查詢之間的秒數，1–1800（預設 300）。|
|`hold-time N`|沒有資料時會話維持 up 的秒數，10–3600（預設 600）。|
|`record-lifetime N`|會話中斷後記錄保留的秒數，60–604800（預設 3600）。|

`refresh-time` 和 `hold-time` 會被接受，但沒有效果：能回應的快取伺服器總是同步的。`record-lifetime` 是有效的：會話中斷時，它的記錄會留在資料庫中，直到距上次更新過了這麼多秒。遊戲中的一天按 24 小時計算，所以使用預設值時，這些記錄到隔天早上就沒了。不支援 `local-address`、`preference`、`max-sessions`、靜態記錄和具名資料庫。

## validation-state {#validation-state}

設定 `routing-options validation` 之後，透過 BGP 收到的每條路由在匯入時都會被驗證：`valid`、`invalid` 或 `unknown`（沒有 ROA 涵蓋它）。匯入政策中一個 `from validation-state invalid` 加 `then reject` 的 term 會丟棄無效路由；請把它放在鏈的最前面，在接受一切的政策之前。`valid` 和 `unknown` 用法相同，例如用來降低 unknown 路由的 local-pref。

`from validation-state` 只比對 BGP 路由。沒有 `routing-options validation` 時，每條路由都是 `unverified`，`from validation-state` 什麼也比對不到。AS path 為空的路由（透過 iBGP 學到的自己的路由）依 RFC 6811，以自己的 AS 作為起源 AS 來驗證。

## show 指令 {#show-commands}

```text
noc@cr1> show validation session
Session                                  State   Flaps     Uptime #IPv4/IPv6 records
212.103.174.10                           Up          0   00:00:00 24/18
```

`Up` 表示資料庫由這台快取伺服器填充；`Connect` 表示它沒有回應、拒絕連線或無法到達，路由器會繼續嘗試。記錄數也包括斷開的會話在 `record-lifetime` 內保留的記錄。`show validation database` 列出記錄：前綴和最大長度、起源 AS，以及記錄來自哪個會話；每個提供該記錄的會話各佔一行，斷開會話保留的記錄也會列出。

`show route` 在每條 BGP 路由的 AS path 行末寫出它的狀態，並把匯入政策拒絕的路由算作 hidden（隱藏）；`show route hidden` 列出它們：

```text
noc@cr1> show route hidden

inet.0: 9 destinations, 10 routes (8 active, 0 holddown, 1 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/25    [BGP ] 00:00:00, localpref 100
                      AS path: 25834 64666 I, validation-state: invalid
                      to 212.103.28.48 via xe-0/0/0.0
```

## 與 Junos 的差異 {#differences-from-junos}

在 Junos 上，由匯入政策自己設定狀態（`from validation-database invalid` 加 `then validation-state invalid`），其他路由維持 `unverified`。vendor-x 只要有 `routing-options validation` 就會驗證每條 BGP 路由，所以政策只需要 `from validation-state`；不支援 `from validation-database` 和 `then validation-state`。
