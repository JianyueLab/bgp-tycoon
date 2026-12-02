---
title: 規格表 - r-small 路由器
section: Datasheets
order: 1
topics: r-small
---
適用於小型 PoP 與邊緣站點的精簡 1U 路由器。它執行 `linux-bird` 系統：Debian 風格的 Linux，搭配 systemd-networkd 和 BIRD 2。

## 規格 {#specifications}

|項目|數值|
|---|---|
|高度|1U|
|埠|8 × SFP+（10 Gbit/s），`eth1` 到 `eth8`|
|電源供應器|2 個，可熱抽換，每路供電路一個|
|典型耗電|180 W|
|系統|`linux-bird`|
|價格|$6,000|

## 注意事項 {#notes}

- 不含 optic（光模組）。每個要用的埠訂購一個 SFP+ optic：請參閱 [optic](ds-optics.md)。
- 兩個 PSU 都接上時，路由器從每路供電路各取 90 W。一路供電路故障時，另一路供應全部 180 W。
- 埠在前面板上由左至右編號。`lo` 是回環介面。
- 設定：位址用 [networkd](networkd.md)，路由用 [BIRD](bird-overview.md)。
