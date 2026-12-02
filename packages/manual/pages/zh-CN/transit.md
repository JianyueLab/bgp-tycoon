---
title: Transit、commit 与 95th 百分位
section: Concepts
order: 6
topics: transit, 95th-percentile, commit
---
transit（上游互联网接入）服务商向你出售通往整个互联网的访问能力。他们给你发送 full table（全表路由）或 default route（默认路由），并把你的前缀宣告给其他所有人。

## Transit 如何定价 {#how-transit-is-priced}

transit 合同通常包括：

- **端口费**：物理连接的费用；
- **commit（承诺带宽）**：无论用不用，每月都要付费的 Mbps 速率；
- **burst（突发）价格**：超出 commit 部分每 Mbps 的价格。

## 95th 百分位 {#the-95th-percentile}

用量既不按平均值也不按峰值计算。服务商在每个方向上按固定间隔采样流量速率。月底时把样本排序，去掉最高的 5%，剩下的最高样本就是计费速率。入向和出向取较高者计费。

这种方式会宽容短暂的尖峰：一个月中最多 5% 的时间（约 36 小时）流量再高也不花钱。但持续更久的高流量就要付钱了。

在游戏中，[监控](app-monitor.md)每天对每条链路的每个方向采样一次，并在流量图上画出 95th 百分位线。合同根据这些样本按月计费；参见[账单与破产](billing.md)。你的两个上游各有 600 Mbps 的 commit：Upstream A 每 Mbps $1.85，burst $2.50；Upstream B 每 Mbps $2.55，burst $3.50。

## 示例 {#example}

一份合同 commit 1,000 Mbps，单价每 Mbps $0.50，burst 价格每 Mbps $0.70。你当月的 95th 百分位是 1,300 Mbps。你需要支付 commit 1,000 × $0.50 = $500，加上 burst 300 × $0.70 = $210，共 $710，另加端口费。

## 多个上游 {#several-upstreams}

有两个上游时，你可以用 local-pref 选择出向流量走哪边。入向流量由互联网上的其他网络决定，但 AS path 前置（prepend）和服务商 community 可以让它转移。让每个上游的流量都接近其 commit：用不完的 commit 是白花的钱，大量 burst 又很贵。参见 [BGP](bgp.md#best-path-selection)。
