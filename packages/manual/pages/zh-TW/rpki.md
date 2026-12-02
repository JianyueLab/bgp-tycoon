---
title: RPKI
section: Concepts
order: 4
topics: rpki, roa
---
BGP 對別人告訴它的事照單全收。任何網路都能通告任何前綴，不論是失誤還是故意，進而把原本屬於別人的流量吸走。這稱為劫持（hijack）。

RPKI（Resource Public Key Infrastructure，資源公開金鑰基礎建設）讓位址區塊的持有者發布經簽章的聲明，稱為 ROA（Route Origin Authorisation，路由起源授權）。一則 ROA 表示：這個前綴，最長到這個 max length（最大長度），可以由這個 AS 發起。

會驗證路由的網路會把每則通告與已發布的 ROA 比對：

|狀態|意義|
|---|---|
|valid|有 ROA 涵蓋該前綴，長度在最大值內，且起源 AS 相符|
|invalid|有 ROA 涵蓋該前綴，但起源 AS 或長度不符|
|not found|沒有 ROA 涵蓋該前綴|

許多網路會丟棄 invalid 路由。這帶來兩個結果：

- 為你通告的每個前綴建立 ROA，讓別人能丟棄劫持你位址空間的路由。
- 若你通告的前綴比 ROA 的 max length 允許的更細，進行驗證的網路會把它丟掉。請先更新 ROA 再通告。

## 遊戲中 {#in-the-game}

ROA 在 [Browser](app-browser.md) 中的 RIR 入口網站建立。你的上游和 IX route server 會把你送來的路由與 ROA 比對，丟棄 invalid 的路由，所以 ROA 一錯，你的前綴會立刻從網際網路上消失。遊戲中的 `linux-bird` 路由器自己不驗證路由：不支援 `protocol rpki`、ROA 表和 `roa_check`。請參閱[不支援的 BIRD 功能](bird-unsupported.md#rpki)與 [RIR 與 IRR](registry.md)。
