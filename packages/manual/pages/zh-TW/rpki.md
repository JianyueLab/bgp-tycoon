---
title: RPKI
section: Concepts
order: 4
topics: rpki, roa
---
BGP 對別人告訴它的事照單全收。任何網路都能宣告任何前綴，不論是失誤還是故意，進而把原本屬於別人的流量吸走。這稱為劫持（hijack）。

RPKI（Resource Public Key Infrastructure，資源公開金鑰基礎建設）讓位址區塊的持有者發布經簽章的聲明，稱為 ROA（Route Origin Authorisation，路由起源授權）。一則 ROA 表示：這個前綴，最長到這個 max length（最大長度），可以由這個 AS 發起。

會驗證路由的網路會把每則宣告與已發布的 ROA 比對：

|狀態|意義|
|---|---|
|valid|有 ROA 涵蓋該前綴，長度在最大值內，且起源 AS 相符|
|invalid|有 ROA 涵蓋該前綴，但起源 AS 或長度不符|
|not found|沒有 ROA 涵蓋該前綴|

許多網路會丟棄 invalid 路由。這帶來兩個結果：

- 為你宣告的每個前綴建立 ROA，讓別人能丟棄劫持你位址空間的路由。
- 若你宣告的前綴比 ROA 的 max length 允許的更細，進行驗證的網路會把它丟掉。請先更新 ROA 再宣告。

## 遊戲中 {#in-the-game}

ROA 在[瀏覽器](app-browser.md)中的 RIR 入口網站建立。你的上游和 IX route server 會把你送來的路由與它們的 RPKI 快取伺服器當天早上發布的 ROA 比對，丟棄 invalid 的路由，所以 ROA 一錯，隔天你的前綴就會從網際網路上消失。

你自己的路由器也可以驗證收到的路由。每個上游都執行一台公開的 RPKI 快取伺服器，每天早上發布一次 ROA，所以今天建立的 ROA 要到明天才會到達做驗證的路由器。`linux-bird` 路由器請參閱 [BIRD 中的 RPKI](bird-rpki.md)，`vendor-x` 路由器請參閱 [vendor-x 路由驗證](vx-rpki.md)，另見 [RIR 與 IRR](registry.md)。
