---
title: 網際網路交換中心與 peering
section: Concepts
order: 5
topics: ix, peering
---
transit 每一 Mbps 都要錢。peering（對等互連）比較便宜：兩個網路互相承載對方自家客戶的流量，通常免費。

## Peering {#peering}

在 peering 會話中，雙方都只匯出自己的路由與自己客戶的路由，絕不匯出來自供應商或其他 peer 的路由。每一方都只收到網際網路的一小部分：對方自己的網路。其他一切仍經由 transit（上游網際網路接入）。把 peer 路由的 local preference 設得比 transit 路由高，讓前往 peer 的流量走便宜的路徑。

## 網際網路交換中心 {#internet-exchanges}

網際網路交換中心（IX）是資料中心裡一台共用的交換器。每個會員接一個埠上去，並在交換中心的 peering 網段中取得一個位址。透過這一個埠，會員就能與任何其他會員 peering，不必再拉新線。你要付的是埠費。

大多數 IX 都營運 route server（路由伺服器）。route server 收集每個會員的路由再轉發出去，所以只要一個 BGP 會話（為了備援可以兩個），就能取得所有使用它的會員的路由。route server 不會把自己的 AS 插進路徑中。

在 IX 收到的路由要仔細過濾：只接受會員有權宣告的前綴，絕不接受 default route 或你自己的前綴。

## 遊戲中 {#in-the-game}

AMIX 的會員入口網站，也就是[瀏覽器](app-browser.md)中的 `my.amix.net`，列出了各會員及其 peering 政策、route server 和埠價格。它的 route server 跟上游一樣，依 IRR 資料建立過濾器；請參閱 [RIR 與 IRR](registry.md#irr-objects)。

從申請埠到讓 peering 勝過 transit，加入交換中心的完整步驟見 [演練 - 加入 IX](join-ix.md)。
