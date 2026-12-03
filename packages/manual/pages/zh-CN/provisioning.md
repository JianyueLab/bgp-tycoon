---
title: 客户开通
section: Business
order: 2
topics: provisioning, loa, customer
---
客户签约后，要在截止日之前交付其端口。[工单](app-tickets.md)中的开通工单会以清单形式列出以下步骤。

## 1. 发送 LOA {#1-send-the-loa}

LOA（授权书）告诉数据中心你接受客户的线路。在客户的签约邮件上点击**向数据中心发送 LOA**。数据中心会回复说，该线路已作为 cross-connect（交叉连接）`xc-cust-<id>` 放在其 meet-me room 中，尚未交付给你。

## 2. 订购 cross-connect {#2-order-the-cross-connect}

在 [DCIM](app-dcim.md) 中打开放有你配线架的机柜，点击一个空闲的配线架端口，然后点击**把 xc-cust-… 交付到这里**。这是一项[远程协助](remote-hands.md)任务：$150，1 到 2 个工作日完成。在此期间工单处于等待数据中心的状态。技术员有时会把 cross-connect 接到相邻的端口上，所以任务完成后要检查它实际接在哪里：连接表下方的 cross-connect 列表会显示。

## 3. 布线 {#3-cable-it}

在路由器的一个空闲端口插入光模块（optic），再用跳线把该端口接到 cross-connect 所在的配线架端口。如果手头没有了，要及时在[产品目录](app-catalogue.md)中订购光模块和跳线。参见[布线](dc-cabling.md)。链路 up 后，客户会发邮件告知其 BGP 信息：链路地址、AS 号和前缀。

## 4. 检查其 IRR 数据 {#4-check-its-irr-data}

在 RIR 门户（[浏览器](app-browser.md)）中，客户的 route object 会以该客户为维护者列出。客户的地址空间还没有 ROA：你是它的赞助 LIR，由你以客户的 AS 为起源来创建（参见 [演练 - 应对劫持](incident-response.md#2-roas-for-every-prefix)）。把客户的 AS 号加入你的 as-set：只有当起源 AS 在你的 as-set 中时，你的上游才会接受客户的前缀。参见 [RIR 与 IRR](registry.md#irr-objects)。

## 5. 配置会话 {#5-configure-the-sessions}

在路由器上，为该端口配置链路网段中你这一侧的地址：

```networkd 40-eth4.network
[Match]
Name=eth4

[Network]
Address=10.255.1.0/31
Address=fd00:c:1::/127
```

然后每个地址族添加一个 BGP 会话。**import 只接受客户自己的前缀**，并把你的路由发给它：

```bird
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; };
}

protocol bgp cust_brightlane6 {
  local as 207257;
  neighbor fd00:c:1::1 as 197678;
  ipv6 { import where net ~ [ 2a0e:46c0:c001::/48 ]; export all; };
}
```

最后，向你的上游宣告客户的前缀。如果你给上游的 export 过滤器只接受静态路由，就把客户的前缀加进去：

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 198.19.1.0/24 ] then accept;
  if net ~ [ 2a0e:46c0:c001::/48 ] then accept;
  reject;
}
```

运行 `networkctl reload` 和 `birdc configure`，再用 `birdc show protocols` 和 `birdc show route protocol cust_brightlane` 检查。

## 上线 {#live}

一旦与客户的会话处于 Established 且收到了它的两个前缀，服务即视为交付：当天开始计费，工单随之解决。工单会注明你的 import 过滤器是否到位。第二天早上客户会发邮件确认。如果按时交付，你的声誉会上升。

游戏检查过滤器的方式是：向你的 import 策略提供一个不属于该客户的前缀。接受它的会话等于没有真正的过滤器，客户迟早会通过它泄露路由。参见[路由泄露](leaks.md)。

超过截止日后，每个工作日都要支付合同的逾期违约金并损失一些声誉。延迟 20 个工作日后客户会取消：合同终止，工单关闭，你的声誉再下降一次。参见[报价与合同](sales.md#signing)。
