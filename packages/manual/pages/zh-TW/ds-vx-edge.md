---
title: 規格表 - vx-edge 路由器
section: Datasheets
order: 3
topics: vx-edge
---
具備大量 10G 埠與六個 100G 上行鏈路的 1U 邊緣與匯聚路由器。它執行 `vendor-x` 系統：Junos 風格的 CLI，具有候選設定、`commit` 和 `rollback`。

## 規格 {#specifications}

|項目|數值|
|---|---|
|高度|1U|
|埠|48 × SFP+（10 Gbit/s），`xe-0/0/0` 到 `xe-0/0/47`；6 × QSFP28（100 Gbit/s），`et-0/0/48` 到 `et-0/0/53`|
|電源供應器|2 個，可熱抽換，每路供電路一個|
|典型耗電|420 W|
|系統|`vendor-x`|
|價格|$28,000|

## 注意事項 {#notes}

- 不含 optic（光模組）：請參閱 [optic](ds-optics.md)。DCIM 以埠的最後一個數字標示，0 到 53。
- 兩個 PSU 都接上時，路由器從每路供電路各取 210 W。一路供電路故障時，另一路供應全部 420 W。
- 跟其他路由器一樣用 `ssh` 登入；提示字元是 `noc@<name>>`。設定：[vendor-x CLI](vx-cli.md) 與[階層](vx-hierarchy.md)。
- 它在 OSPF 和 BGP 上能與 `linux-bird` 路由器互通。請參閱 [vendor-x 與 linux-bird 比較](vx-differences.md)。
