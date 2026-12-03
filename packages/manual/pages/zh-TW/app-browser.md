---
title: 瀏覽器
section: Apps
order: 10
topics: browser, portal
---
瀏覽器用來開啟你往來公司的網頁入口網站。在網址列輸入位址，按 Enter 或點選 **前往**。**上一頁** 回到前一頁，**首頁** 顯示你的書籤。

|位址|網站|
|---|---|
|`portal.rir.example`|你的區域網際網路註冊管理機構（RIR）：位址、ROA（路由起源授權）和 IRR 物件|
|`portal.bastion-transit.net`、`portal.contfibre-transit.net`|你的 transit（上游網際網路接入）供應商的客戶入口網站|
|`my.amix.net`|AMIX 的會員入口網站|
|`portal.granitepath-tel.net` 等電信業者|長途電路業者的入口網站，第二座城市開放後出現|

每個網站都有自己的區塊，列在網站標頭下方。

## RIR 入口網站 {#rir-portal}

- **資源：**你持有的位址區塊，若某個區塊沒有 route object 或 ROA 會顯示警告；你申請更多位址空間的申請及其狀態；附理由申請 IPv4 或 IPv6 區塊的表單；以及 RIR 要求補充資料時的回覆表單。請參閱 [RIR 與 IRR](registry.md#applying-for-addresses)。
- **ROA：**為你的位址空間建立和移除 ROA。請參閱 [RPKI](rpki.md)。
- **IRR 物件：**你的 `route` 和 `route6` 物件，各自附有 RPKI 狀態，以及你的 as-set。上游和 route server 依這些資料建立前綴過濾器，所以這裡的變更會立即影響網路。請參閱 [RIR 與 IRR](registry.md#irr-objects)。

由客戶維護的物件會以客戶為維護者列出，只有客戶能移除它們。

## 供應商入口網站 {#supplier-portals}

每個 transit 供應商的網站都會顯示你的埠狀態、你與它的合約、它開給你的帳單及明細和 95th 百分位，以及它的價目表。新埠和 commit 變更要透過供應商的客戶經理處理，而不是入口網站。請參閱[帳單](billing.md)。

在 **DDoS 防護** 下，可以為你或線上客戶位址空間內的前綴訂購流量清洗：輸入前綴，點選 **訂購清洗**。訂單立即收費，持續 7 天。請參閱[黑洞與 DDoS](blackholing.md#scrubbing)。

## IX 入口網站 {#ix-portal}

交換中心的會員及其 AS 號碼、peering 政策和 peering LAN 位址；它的 route server；埠價格；以及 peering 請求。在你還沒有埠之前就能瀏覽。請參閱[網際網路交換中心](ix.md)。

## 電信業者入口網站 {#carrier-portals}

每家長途電信業者都為你兩個資料中心之間的電路報價：速率、路由長度、往返延遲、開通費和月費，以及交付期。**訂購**用來下單；**電路**列出你的電路及其狀態和 cross-connect。請參閱[長途電路](carrier-portal.md)。
