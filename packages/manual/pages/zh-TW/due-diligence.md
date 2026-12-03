---
title: 盡職調查與資料室
section: Business
order: 8
topics: due-diligence, data-room, acquisition
---
收購另一家網路之前，先查清楚你買的是什麼。賣方會在瀏覽器裡開放一個資料室，並給你一個登入其路由器的唯讀帳號；你發現的每個問題，都應該壓低你願意支付的價格。範例中的收購目標叫 Kestrel Valley Internet（AS15623，`185.112.148.0/22` 和 `2a0b:7e40::/32`，路由器 `edge1.klm1` 和 `edge2.klm1`）；請使用你自己郵件裡的名稱。

## 資料室 {#the-data-room}

賣方的郵件裡寫著資料室位址 `dataroom.<對方網域>`，它也在瀏覽器的書籤裡。各個欄目：

|欄目|內容|
|---|---|
|概況|公司、它的 AS 和位址空間，上個月的營收、成本和利潤|
|財務|十二個月的營收與成本（transit、託管與電力、人員、其他），最早的月份在前|
|客戶|每個客戶的 ASN、前綴、所在路由器和連接埠、合約號碼、連接埠、commit、單價、剩餘月數和逾期未付金額|
|合約|上游 transit 合約：供應商、合約號碼、電路、commit、單價、期限和剩餘月數|
|網路|網路拓撲圖和路由器登入帳號|
|號碼資源|公司在 RIR 持有的 ROA 和 route object|

## 登入對方的路由器 {#logging-into-their-routers}

這些路由器執行 vendor-x。在終端機裡用盡職調查帳號登入：

```text
$ ssh dd-audit@edge1.klm1
dd-audit@edge1> show bgp summary
```

這個帳號的登入等級允許執行 show 指令、`ping` 和 `traceroute`。任何會變更路由器的操作都會被拒絕：

```text
dd-audit@edge1> configure
error: permission denied
```

## 要找什麼 {#what-to-look-for}

|問題|在哪裡看|
|---|---|
|客戶會話沒有匯入過濾|`show configuration protocols bgp group customers`：每個 neighbor 都應該匯入一條只接受該客戶前綴的政策。匯入一條以 `then accept` 結尾的政策的 neighbor，會接受客戶送來的任何路由|
|過時的靜態路由|`show configuration routing-options static`：指向已離開客戶的路由，下一跳已不在任何介面上；對它們執行 `show route 176.124.190.0/24 exact` 什麼也看不到|
|缺少 ROA|號碼資源：公司的每個前綴都應該有一條對應其 AS 的 ROA。沒有的話，丟棄 RPKI 未知路由的網路可能到不了它，而且任何人都能起源它|
|只有一家上游|拓撲圖，以及兩台路由器上的 `show bgp summary`：只有一個 transit 會話就是單點故障|
|即將到期的合約|合約：上游合約的剩餘月數。快到期意味著要重新談價格，或者沒有 transit|
|沒有前綴數量限制|`show configuration protocols bgp group customers`：沒有 `prefix-limit` 的話，客戶洩漏一張完整路由表就會塞滿路由器|
|過時的 route object|號碼資源：為公司已不再使用或宣告的前綴保留的 route object|
|逾期發票|客戶：已經開立但沒有收到款項的營收|

不是每個收購目標都有所有這些問題：逐項檢查，不要想當然。記下你在哪裡看到每個發現；盡職調查報告會問到。

## 成交之後 {#after-closing}

交易完成後，這個網路就歸你了：

- 路由器成為你的設備。用你自己的帳號登入（`ssh edge1.klm1`），擁有完整權限，`configure` 可以使用。
- 對方的站點作為遠端資料中心出現在 [DCIM](app-dcim.md) 中：兩台路由器在它們的機櫃裡，每個客戶和上游都在一條 cross-connect 上。那裡的工作要透過[遠端協助](remote-hands.md)完成。
- 公司的位址空間、ROA 和 route object 轉入你在 [RIR 入口網站](registry.md)的帳戶，它的 AS 出現在「自治系統號碼（ASN）」一欄裡。

然後開始遷移：用 [local-as](vx-local-as.md) 把客戶的會話遷到你的 AS 上，從你的 AS 宣告他們的前綴，修好 ROA 和 route object。

## 退還舊 AS {#returning-the-old-as}

RIR 入口網站的「號碼資源」欄目列出你持有的 ASN；收購來的那個有一個「退還註冊機構」按鈕。只要這個 AS 還在使用，註冊機構就會拒絕：

- 還有 route object 或 ROA 引用它：先刪除它們；
- 某台以這個 AS 執行的路由器（它的 `routing-options autonomous-system`，或者大部分 protocol 用這個 AS 的 BIRD 路由器）還有 BGP 會話處於建立狀態；
- 網路上還有路由器持有以它為起源的路由。

客戶會話上以舊 AS 設定的 `local-as` 不算：退還之後，客戶仍然可以繼續與它建立會話。
