---
title: 浏览器
section: Apps
order: 10
topics: browser, portal
---
浏览器用来打开与你有业务往来的公司的网页门户。在地址栏输入地址，按 Enter 或点击**前往**。**后退**返回上一页，**主页**显示你的书签。

|地址|网站|
|---|---|
|`portal.rir.example`|你所在的区域互联网注册管理机构（RIR）：地址、ROA 和 IRR 对象|
|`portal.bastion-transit.net`、`portal.contfibre-transit.net`|你的 transit（上游互联网接入）供应商的客户门户|
|`my.amix.net`|AMIX 成员门户|
|`portal.granitepath-tel.net` 等运营商|长途电路运营商的门户，第二座城市开放后出现|

每个网站都有自己的栏目，列在页头下方。

## RIR 门户 {#rir-portal}

- **资源：**你持有的地址块（缺少 route object 或 ROA 时会给出警告）；你申请更多地址的记录及其状态；申请 IPv4 或 IPv6 地址块的表单（需要填写理由）；以及 RIR 要求补充信息时的回复表单。参见 [RIR 与 IRR](registry.md#applying-for-addresses)。
- **ROA：**为你的地址空间创建和删除 ROA（路由来源授权）。参见 [RPKI](rpki.md)。
- **IRR 对象：**你的 `route` 和 `route6` 对象（各自显示 RPKI 状态）以及你的 as-set。上游和 route server 会据此生成前缀过滤器，因此这里的改动会立即影响网络。参见 [RIR 与 IRR](registry.md#irr-objects)。

由客户维护的对象会把该客户列为维护者，只有客户本人可以删除。

## 供应商门户 {#supplier-portals}

每个 transit 供应商的门户会显示你的端口状态、与它签订的合同、它开出的账单（含明细行和 95th 百分位），以及它的价目表。新开端口和调整 commit 要通过供应商的客户经理办理，不能在门户上操作。参见[账单](billing.md)。

在 **DDoS 防护** 下，可以为你或在线客户地址空间内的前缀订购流量清洗：输入前缀，点击 **订购清洗**。订单立即收费，持续 7 天。参见[黑洞与 DDoS](blackholing.md#scrubbing)。

## IX 门户 {#ix-portal}

列出交换中心的成员（含 AS 号、peering 策略和 peering LAN 地址）、它的 route server、端口价格以及 peering 请求。在拥有端口之前也可以浏览。参见[互联网交换中心](ix.md)。

## 运营商门户 {#carrier-portals}

每家长途运营商都为你两个数据中心之间的电路报价：速率、路由长度、往返时延、开通费和月费，以及交付周期。**下单**用来订购；**电路**列出你的电路及其状态和 cross-connect。参见[长途电路](carrier-portal.md)。
