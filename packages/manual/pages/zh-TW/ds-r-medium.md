---
title: 規格表 - r-medium 路由器
section: Datasheets
order: 2
topics: r-medium
---
具備 100G 上行鏈路的 1U 匯聚與邊界路由器。它執行 `linux-bird` 系統：Debian 風格的 Linux，搭配 systemd-networkd 和 BIRD 2。

## 規格 {#specifications}

|項目|數值|
|---|---|
|高度|1U|
|埠|24 × SFP+（10 Gbit/s），`eth1` 到 `eth24`；4 × QSFP28（100 Gbit/s），`eth25` 到 `eth28`|
|電源供應器|2 個，可熱抽換，每路供電路一個|
|典型耗電|350 W|
|系統|`linux-bird`|
|價格|$22,000|

## 注意事項 {#notes}

- 不含 optic（光模組）。SFP+ 埠使用 SFP+ optic，QSFP28 埠使用 QSFP28 optic：請參閱 [optic](ds-optics.md)。
- 兩個 PSU 都接上時，路由器從每路供電路各取 175 W。一路供電路故障時，另一路供應全部 350 W。
- 路由器之間的鏈路，以及需要超過 10 Gbit/s 的供應商鏈路，請使用 QSFP28 埠。
- 設定：位址用 [networkd](networkd.md)，路由用 [BIRD](bird-overview.md)。
