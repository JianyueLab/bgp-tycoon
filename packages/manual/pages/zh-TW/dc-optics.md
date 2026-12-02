---
title: Optic 與光功率
section: Datacenter
order: 3
topics: optics, optic, sfp, dbm, los
---
optic（光模組，又稱收發器）插在埠上，把電訊號轉換成光。埠和 optic 有兩種外型規格：

|外型規格|速度|埠|
|---|---|---|
|SFP+|10 Gbit/s|[r-small](ds-r-small.md) 的 eth1 到 eth8；[r-medium](ds-r-medium.md) 的 eth1 到 eth24；[vx-edge](ds-vx-edge.md) 的 xe-0/0/0 到 xe-0/0/47|
|QSFP28|100 Gbit/s|r-medium 的 eth25 到 eth28；vx-edge 的 et-0/0/48 到 et-0/0/53|

SFP+ optic 只能插 SFP+ 埠，QSFP28 optic 只能插 QSFP28 埠。

## Optic 類型 {#optic-types}

|Optic|速度|光纖|傳輸距離|
|---|---|---|---|
|`SFP+-10G-SR`|10G|多模|300 m|
|`SFP+-10G-LR`|10G|單模|10 km|
|`QSFP28-100G-SR4`|100G|多模|100 m|
|`QSFP28-100G-LR4`|100G|單模|10 km|

SR 代表短距離（short reach），LR 代表長距離（long reach）。鏈路兩端必須使用相同類型。SR optic 較便宜，在建築物內就夠用。LR optic 用於連到其他建築物的鏈路，也是大多數供應商在 cross-connect（交叉連接）上要求的類型。完整數據請見 [optic 規格表](ds-optics.md)。

## 光功率 {#optical-power}

光功率以 dBm 計量：相對於一毫瓦的分貝值。0 dBm 是 1 mW，−3 dBm 約為其一半，−10 dBm 為十分之一。每個 optic 以固定功率發射，另一端的接收器至少需要達到其靈敏度才能運作。

光在傳輸途中會損失功率：

- 多模光纖每 km 損失 3.5 dB，單模光纖每 km 損失 0.4 dB，
- 路徑上每個配線架或 cross-connect 損失 0.5 dB。

接收功率 = 發射功率 − 光纖損耗 − 每個配線架或 cross-connect 0.5 dB。

表中的傳輸距離是廠商的額定值。遊戲不會另外檢查它：只要接收功率不低於靈敏度，鏈路就保持啟用。低於靈敏度時，鏈路會以 `low light` 原因中斷。請保持在額定距離內，並留幾 dB 的餘裕。

範例：兩個 `SFP+-10G-LR` optic，經 10 m 單模光纖並穿過一個配線架。發射 −1.0 dBm，光纖損耗 0.004 dB，配線架 0.5 dB：接收約 −1.5 dBm。靈敏度為 −14.4 dBm，所以約有 13 dB 的餘裕。

## LOS {#los}

LOS（loss of signal，訊號遺失）表示沒有可用的光到達。Monitor 會將它顯示為 −40 dBm。以下情況會出現 LOS：接收功率低於靈敏度、線路路徑終止在後方沒有東西的配線架埠、遠端沒有 optic 或類型不同、光纖類型錯誤、遠端設備沒有供電，或遠端介面關閉。接近靈敏度的功率屬於異常，會在鏈路中斷前就觸發告警。
