---
title: BGP
section: Concepts
order: 1
topics: bgp
---
網際網路由數以萬計的網路組成，每個網路由一個組織營運，並以一個自治系統號碼 ASN（自治系統編號）識別。BGP（Border Gateway Protocol，邊界閘道協定）就是這些網路互相告知「自己能到達哪些位址」的方式。

## 會話 {#sessions}

兩台交換 BGP 路由的路由器之間有一個會話。雙方各自設定對方的位址與 AS 號碼。兩邊 AS 號碼不同時，是外部會話（eBGP，跨 AS 的 BGP），通常建立在不同公司之間；相同時，則是同一網路內路由器之間的內部會話（iBGP，AS 內部的 BGP）。請參閱 [iBGP](ibgp.md)。

## 會話狀態 {#session-states}

|狀態|意義|
|---|---|
|`Established`|會話已建立，正在交換路由。|
|`Idle`|BGP 沒有嘗試連線，通常是因為沒有通往鄰居的路由（`Socket: No route to host`），或來源位址不在這台路由器上（`Socket: Cannot assign requested address`）。|
|`Connect`|封包送出去了，卻沒有任何回應（`Socket: Connection timed out`）。請檢查路徑，以及對端回到你這邊的路由。|
|`Active`|鄰居有回應但拒絕連線，原因是它沒有針對你位址的會話（`Socket: Connection refused`），或 AS 號碼不符（`Error: Bad peer AS`）。|

`birdc show protocols` 會顯示狀態與原因。請參閱 [birdc](cmd-birdc.md#show-protocols)。

## 路由與屬性 {#routes-and-attributes}

一條 BGP 路由就是一個前綴加上一組屬性：

- **AS path：**宣告途經的各個 AS，最近的排在最前面。最後一個 AS 是起源。路由器會丟棄路徑中已含有自己 AS 的路由，藉此避免迴圈。
- **Next hop（下一跳）：**流量要轉送到的位址。
- **Local preference（local-pref，本地優先權）：**你在匯入時指定的數值，只在你的 AS 內部有效。預設為 100。
- **MED**（multi-exit discriminator，多出口鑑別值）：鄰居給的提示，告訴你在多條鏈路中該用哪一條進入它的網路。數值越低越好。
- **Community（路由標記）：**例如 `(25834, 100)` 這類標籤，網路之間用來互相傳遞訊息：路由從哪裡學到，或該如何處理。
- **Origin（起源）：**路由進入 BGP 的方式：IGP、EGP 或 incomplete。

## 最佳路徑選擇 {#best-path-selection}

同一個前綴收到多條路由時，路由器會依下列順序比較，選出一條：

1. local preference 最高，
2. AS path 最短，
3. origin 最低（IGP 優先於 EGP，EGP 優先於 incomplete），
4. MED 最低，只在來自同一個鄰居 AS 的路由之間比較，
5. eBGP 優先於 iBGP，
6. 到 next hop 的 IGP 成本最低（hot-potato routing：在最近的出口把流量交出去），
7. 鄰居（若是反射路由，則為原始發起者）的 router id 最低，
8. cluster list 最短，接著是鄰居位址最低。

next hop 無法到達的路由完全不會被使用。

local preference 是你控制出站流量最有力的工具。入站流量則只能影響別人，例如在路徑前面重複加上自己的 AS（prepend）讓路徑看起來較長，或使用供應商公布的 community。

## 跨協定的路由選擇 {#route-selection-across-protocols}

BIRD 可能從多個協定取得同一前綴的路由，會採用優先權最高的那條：直連介面 240、static 200、OSPF 150、BGP 100。

## 過濾器 {#filters}

每個會話都有一個匯入過濾器與一個匯出過濾器。匯入過濾器保護你不受錯誤路由影響；匯出過濾器決定你對外宣告什麼。若一個網路把從某個供應商學到的路由全部匯出給另一個供應商，它就成了兩者之間的免費 transit（上游網際網路接入），這稱為路由洩漏（route leak）。對供應商與 peer 只匯出你自己的前綴和你客戶的前綴。請參閱[過濾器](bird-filters.md)。
