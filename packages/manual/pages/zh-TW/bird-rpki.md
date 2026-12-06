---
title: BIRD 中的 RPKI
section: BIRD reference
order: 5
topics: bird-rpki, roa_check
---
BIRD 會把路由與 ROA（路由來源授權，參見 [RPKI](rpki.md)）比對。這些 ROA 由一台 RPKI 快取伺服器（也叫驗證器）透過 RPKI-to-router 協定（RTR）傳給它。三個部分協同運作：ROA 表存放 ROA，`protocol rpki` 從快取伺服器把它們填進表裡，匯入過濾器中的 `roa_check` 把每條路由與它們比對。

## ROA 從哪裡來 {#where-the-roas-come-from}

每個上游都在自己的網路裡運行一台公開的 RPKI 快取伺服器。它在連接埠 3323 上監聽，位址是該上游 traceroute 目標所在前綴中的 `.10`：目標是 `212.103.174.1` 時，快取伺服器就是 `212.103.174.10`（IPv6 則是目標所在 /48 中的 `::10`）。路由器像連到網際網路上任何其他主機一樣，透過自己已有的路由到達它；快取伺服器也必須能連回路由器。

快取伺服器每天早上發布一次 ROA：RIR 入口網站中前一天結束時的 ROA（包括你和你客戶的），再加上其他網路簽發的 ROA。你今天建立的 ROA 明天才會到達快取伺服器，以及所有據此做驗證的路由器。網際網路上很大一部分位址根本沒有 ROA，這類路由是 unknown（未知），而不是 invalid（無效）。

## ROA 表 {#roa-tables}

```bird
roa4 table r4;
roa6 table r6;
```

ROA 表必須先宣告，才能使用。每種類型的第一張表，是沒寫 `table` 的 `roa4` 和 `roa6` channel 的預設表。

## protocol rpki {#protocol-rpki}

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}
```

|選項|意義|
|---|---|
|`remote ADDRESS [port N];`|快取伺服器。每個 protocol 一台；要用兩台快取伺服器，就寫兩個 protocol 填同一組表。請寫位址：不支援主機名稱。|
|`port N;`|TCP 連接埠，沒寫時為 323。|
|`local address ADDRESS;`|連線的來源位址；不寫時用連線出去的那個介面的位址。快取伺服器必須能把回應路由回來：沒有自己上游的路由器寫它的 loopback，loopback 在我們宣告的位址區塊裡。|
|`roa4 { table T; };`、`roa6 { table T; };`|這台快取伺服器填充的表。至少需要一個 channel。|
|`refresh [keep] N;`|兩次檢查更新之間的秒數，1–86400（預設 3600）。|
|`retry [keep] N;`|失敗後重試前等待的秒數，1–7200（預設 600）。|
|`expire [keep] N;`|失去快取伺服器後 ROA 保留的秒數，600–172800（預設 7200）。|
|`transport tcp;`|預設值，也是唯一的傳輸方式。|

這些計時器會被檢查，並顯示在 `birdc show protocols all` 中。遊戲中，能回應的快取伺服器總是同步的。失去快取伺服器（沒有路由、被拒絕、沒有回應）時，它的 protocol 會變成 `start`，但它的 ROA 會留在表裡，直到距上次更新過了 `expire` 秒，BIRD 才把它們刪除。遊戲中的一天按 24 小時計算：今天失去的快取伺服器，其 ROA 保留到隔天早上；設定 `expire 172800` 時再多保留一天。

常見錯誤：`IP address or hostname of cache server must be set`（沒有 `remote`）、`Channel not specified`（沒有 `roa4` 或 `roa6`）、`Routing table not specified`（channel 沒寫 `table`，也沒有宣告該類型的表）、`Incompatible table type`（在 `roa4` channel 中用了 `roa6` 表，或用了 `master4`）、`Only one cache server per protocol allowed`。

## roa_check {#roacheck}

```bird
roa4 table r4;
roa6 table r6;

filter from_upstream4 {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}

filter from_upstream6 {
  if roa_check(r6, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}
```

`roa_check(T, net, ASN)` 以起源 ASN 在表 T 中檢查路由的前綴，回傳 `ROA_VALID`、`ROA_INVALID` 或 `ROA_UNKNOWN`。用 `=`、`!=` 或集合比較結果：`roa_check(r4, net, bgp_path.last) ~ [ROA_VALID, ROA_UNKNOWN]`。

- `bgp_path.last` 是路由的起源 AS。對你自己的路由，請寫你的 AS 號碼，例如在匯出過濾器中寫 `roa_check(r4, net, 207257)`，以免宣告你的 ROA 沒有涵蓋的前綴。
- 對 BGP 路由，`roa_check(r4)` 是 `roa_check(r4, net, bgp_path.last)` 的簡寫。對沒有 AS path 的路由（static、direct、OSPF），它會引發過濾器執行期錯誤，路由被拒絕，所以不要在匯出過濾器中使用它。
- 另一個位址族的表總是回傳 `ROA_UNKNOWN`：在 `ipv4` channel 中用 `roa4` 表，在 `ipv6` channel 中用 `roa6` 表。
- `roa_check(master4, …)` 和真正的 BIRD 一樣能通過 `birdc configure`，但每次過濾器執行時都會失敗：路由被拒絕，`/var/log/bird.log` 中記下 `filters, line N: Table type must be either ROA4 or ROA6`。

驗證通常是每個 eBGP channel 一行：`import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;`，或者在已有匯入過濾器的開頭加一個 `if`。表有變化時，BIRD 會重新檢查路由（`rpki reload`，預設開啟）。

## 查看無效路由 {#seeing-invalid-routes}

BIRD 不會把路由標記為無效：被匯入過濾器拒絕的路由只是不出現在 `show route` 中。要看驗證做了什麼：

- 在 channel 中寫 `import keep filtered;`，被拒絕的路由會另外保留下來。`birdc show route filtered` 列出它們，`birdc show protocols all NAME` 統計它們（`3 imported, 1 filtered, …`）。
- `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'` 列出仍在表中的無效路由，例如在開啟驗證之前。加上引號，shell 才不會拒絕 `(`。
- `birdc show route table r4` 列出 ROA；不帶參數的 `birdc show route` 在 `master4` 和 `master6` 之後列出 ROA 表。兩台快取伺服器填同一張表時，每條 ROA 依快取伺服器各列一次；第一台快取伺服器的那條是首選（`*`），`show route protocol rpki2` 只列出其中一台的。
- `birdc show protocols` 顯示每台快取伺服器：正常時是 `up` 和 `Established`，不正常時是 `start` 加 `Connecting`（沒有回應）或 `Transport-Error`（被拒絕或沒有路由）。`show protocols all rpki1` 還會顯示快取伺服器的序號、計時器和 ROA 數量。

```text
root@br1:~# birdc show protocols rpki1
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
rpki1      RPKI       ---        up     00:00:00      Established
root@br1:~# birdc show route table r4
BIRD 2.15 ready.
Table r4:
185.232.112.0/22-24 AS207257  [rpki1 00:00:00] * (100)
212.103.174.0/24-24 AS25834  [rpki1 00:00:00] * (100)
root@br1:~# birdc show route filtered
BIRD 2.15 ready.
Table master4:
212.103.174.0/25     unicast [bit 00:00:00] (100) [AS64666i]
	via 212.103.28.48 on eth1
```
