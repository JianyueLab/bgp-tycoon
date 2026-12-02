---
title: Transit、commit 與 95th 百分位
section: Concepts
order: 6
topics: transit, 95th-percentile, commit
---
transit（上游網際網路接入）供應商賣給你通往整個網際網路的存取。他們會送給你 full table（完整路由表）或 default route（預設路由），並把你的前綴通告給其他所有人。

## Transit 如何計價 {#how-transit-is-priced}

transit 合約通常包含：

- **埠費**：實體連線的費用，
- **commit（承諾頻寬）：**以 Mbps 計的速率，不論用不用，每個月都要付，
- **burst（超量）價格：**超出 commit 部分每 Mbps 的價格。

## 95th 百分位 {#the-95th-percentile}

用量既不是以平均值，也不是以峰值計算。供應商會定期在每個方向取樣流量速率。月底時把樣本排序，丟掉最高的 5%，剩下最高的樣本就是計費速率。入站與出站兩者取較高者計費。

這種方式能容忍短暫的尖峰：一個月中最多 5%，約 36 小時，流量高到多少都不必付錢。但流量若長時間居高不下，就要花錢了。

在遊戲中，[Monitor](app-monitor.md) 每天對每條鏈路的每個方向各取一個樣本，並在流量圖上畫出 95th 百分位線。合約依這些樣本按月計費；請參閱[帳單與破產](billing.md)。你的兩個上游各有 600 Mbps 的 commit：Upstream A 每 Mbps $1.85，burst 為 $2.50；Upstream B 每 Mbps $2.55，burst 為 $3.50。

## 範例 {#example}

某合約 commit 為 1,000 Mbps，每 Mbps $0.50，burst 價格每 Mbps $0.70。你當月的 95th 百分位為 1,300 Mbps。你要付 commit 1,000 × $0.50 = $500，加上 burst 300 × $0.70 = $210：共 $710，再加埠費。

## 多個上游 {#several-upstreams}

有兩個上游時，可以用 local preference 決定出站流量走哪裡。入站流量由網際網路的其他部分決定，但 AS path prepend 和供應商的 community 可以把它移過去。讓每個上游的流量接近其 commit：沒用完的 commit 等於白花錢，大量 burst 又很貴。請參閱 [BGP](bgp.md#best-path-selection)。
