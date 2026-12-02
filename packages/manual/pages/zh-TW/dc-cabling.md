---
title: 接線、配線架與 cross-connect
section: Datacenter
order: 2
topics: cabling, cable, patch-panel, cross-connect
---
兩個埠之間的鏈路，只有在兩者之間有一條完整的實體路徑，且沿途一切都相符時才會啟用。

## 線材 {#cables}

跳線是兩端都是 LC 接頭的光纖，分為兩種：

|光纖|搭配|
|---|---|
|多模（MMF）|SR 與 SR4 optic（光模組），短距離|
|單模（SMF）|LR 與 LR4 optic，長距離|

長度有 1 m、3 m 和 10 m。請參閱[線材](ds-cables.md)。

## 配線架 {#patch-panels}

機櫃之間經由配線架連接。配線架埠是有兩面的直通埠，最多接兩條線：從一條線進入的路徑會從另一條線離開。要連接不同機櫃的兩台路由器，就把第一台路由器的埠接到所在機櫃配線架的某個埠，再把該配線架埠接到另一個機櫃配線架的某個埠，最後把那個埠接到第二台路由器。路徑上每經過一個配線架埠，就增加 0.5 dB 的光損耗。

## Cross-connect {#cross-connects}

cross-connect（交叉連接）是資料中心從你的配線架拉到同一棟建築中另一家公司的線：上游、IX 或客戶。由你訂購，支付安裝費和月費，再由資料中心施工。它會交付到你配線架的某個埠上，並佔用該埠的另一面，所以這個埠只剩下一條線的空間：從你路由器接過來的那條。cross-connect 跟配線架一樣會增加 0.5 dB 的損耗。cross-connect 的變更一律由資料中心以[遠端協助](remote-hands.md)工單進行，即使在你自己的資料中心也一樣。

## 鏈路狀態 {#link-state}

對每條鏈路，遊戲會從一個設備埠沿著線材，經過配線架和 cross-connect，一路追到遠端。符合下列條件時鏈路才會啟用：

1. 路徑兩端都終止在設備埠上（或終止在已就緒供應商的 cross-connect 上），
2. 兩個埠都插有 optic，
3. 兩個 optic 類型和速度相同，
4. 線材的光纖與 optic 相符，
5. 兩台設備都有供電，
6. 兩個介面在管理上都是啟用的，
7. 接收光功率不低於 optic 的靈敏度。

鏈路中斷時，DCIM 會顯示第一個符合的原因：

|原因|處理方式|
|---|---|
|`no cable`|路徑不完整：某個埠或配線架埠沒有接線|
|`no optic`|在缺少 optic 的埠插入 optic|
|`optic mismatch`|兩端使用相同類型的 optic|
|`wrong fibre`|換成 optic 所需光纖類型的線|
|`unpowered`|某一端的設備沒有任何供電中的 PSU|
|`admin down`|某個介面在設定中被關閉（`ActivationPolicy=down`）|
|`low light`|接收功率低於 optic 的靈敏度：光纖太長或經過太多配線架。請參閱 [Optic](dc-optics.md#optical-power)。|

在路由器 shell 中，實體問題會在 `ip link` 顯示為 `NO-CARRIER`，在 `networkctl` 顯示為 `no-carrier`。

## 找出接錯的線 {#finding-a-wrong-cable}

應該啟用的鏈路卻中斷，或會話建立起來的鄰居不是預期的對象時：

1. 在 DCIM 的連線表中搜尋該埠，確認遠端是你預期的設備和埠。
2. 與遠端設備的埠比對：線接偏一個埠是常見的錯誤。
3. 在 Monitor 中檢查接收功率。有接線的埠出現 `LOS`，表示沒有光到達：路徑錯誤、類型不符，或遠端沒有發光。
4. 在你自己的資料中心就自己修正，否則訂購一件[遠端協助](remote-hands.md)工作來改線。
