---
title: 演练 - 应对劫持
section: Business
order: 6
topics: tutorial-incident, hijack-response, post-incident-review
---
迟早会有人在没有权利的情况下宣告你或你客户的地址空间。本演练跟随第 5 章：一个客户前缀的劫持和一次 route leak（路由泄漏）同时经由同一个不谨慎的上游到来。我们确认发生了什么，签发 ROA（授权哪个 AS 可以发起某前缀的签名），开启路由起源验证，让上游修好它的过滤，加上 import limit，最后写事后复盘。示例使用 AS207257、上游 BIT（AS25834）和客户 Brightlane Hosting（AS197678，`198.19.1.0/24`）；请使用你自己邮件里的名称、地址和时间。概念参见 [RPKI](rpki.md) 和 [路由泄漏](leaks.md)。

## 1. 确认劫持 {#1-confirm-the-hijack}

不要猜，看路由器实际在做什么。向客户的某个地址做 traceroute，然后问 BIRD 它用的是哪条路由：

```text
root@br1:~# traceroute 198.19.1.1
traceroute to 198.19.1.1 (198.19.1.1), 30 hops max, 60 byte packets
 1  212.103.28.48 (212.103.28.48)  0.969 ms  0.957 ms  0.985 ms
 2  212.103.254.1 (212.103.254.1)  5.993 ms  6.100 ms  6.237 ms
 3  212.103.254.5 (212.103.254.5)  11.246 ms  11.224 ms  11.279 ms
 4  * * *
root@br1:~# birdc show route for 198.19.1.1 all
BIRD 2.15 ready.
Table master4:
198.19.1.0/25        unicast [bit 00:00:00] * (100) [AS146614?]
	via 212.103.28.48 on eth1
	Type: BGP univ
	BGP.origin: Incomplete
	BGP.as_path: 25834 146614
	BGP.next_hop: 212.103.28.48
	BGP.local_pref: 100
```

发往客户的流量没有去客户那里，而是从 BIT 出去，并在那里消失。胜出的路由是 `198.19.1.0/25`，比客户的 `/24` 更具体，由 AS146614 发起：这是劫持。最长匹配胜过任何 BGP 优先级，所以 local-pref 帮不上忙。`birdc show protocols all bit` 显示另一个症状：从 BIT 导入的路由比平时多得多，路径经过一个夹在 BIT 和你另一个上游之间的网络。这就是泄漏。

## 2. 为每个前缀创建 ROA {#2-roas-for-every-prefix}

只有当 ROA 说明了谁可以发起某个前缀时，路由器才能丢弃劫持。在 RIR 门户（[浏览器](app-browser.md)）的 **ROA** 标签页，为你宣告的每个前缀各创建一个：

|前缀|max length|起源|
|---|---|---|
|`185.232.112.0/24`|24|AS207257|
|`2a0e:b7c0:100::/48`|48|AS207257|
|`198.19.1.0/24`|24|AS197678|
|`2a0e:46c0:c001::/48`|48|AS197678|

客户的地址空间与服务商无关（PI），但你是它的赞助 LIR：由你以客户的 AS 为起源签发它的 ROA，门户里以该客户为维护者列出。max length 要等于前缀长度：如果 `198.19.1.0/24` 的 ROA 允许到 `/25`，劫持者只要伪造客户的 AS，它的 `/25` 就会立刻变成 valid。起源写错更糟：你的上游会立即丢弃该前缀。

RPKI 缓存在第二天早上发布 ROA。

## 3. RPKI 与 ROV {#3-rpki-and-rov}

路由起源验证（ROV）是指：每条经 eBGP 进来的路由都与 ROA 比对，invalid 的路由被拒绝。每个上游都运行一个公开的 RPKI 缓存，CTO 的邮件里列出了它们。给每台路由器配置它自己上游的缓存：位于另一台路由器后面的缓存看到的源地址是你的内部链路地址，无法回应。然后在每个 eBGP 会话上做验证，上游、客户和对等方都一样：

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki_bit {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}

filter announce { if source = RTS_STATIC then accept; if net ~ [ 198.19.1.0/24 ] then accept; reject; }

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID; export filter announce; };
}

protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID && (net ~ [ 198.19.1.0/24 ]); export all; };
}
```

已有的 import 过滤器把检查作为第一条语句：`if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;`（IPv6 通道里用 `r6`）。`birdc show protocols` 显示缓存为 `up` 和 `Established`；客户的 ROA 发布后，劫持路由就不在路由表里，而出现在 `birdc show route filtered` 中。没有人签发 ROA 的路由是 unknown，照样通过。vendor-x 路由器参见 [vendor-x 路由验证](vx-rpki.md)。细节见 [BIRD 中的 RPKI](bird-rpki.md)。

## 4. 向上游提交工单 {#4-tickets-with-the-upstream}

你的路由器现在安全了，但上游仍在接受它客户的劫持路由，并传给互联网的其余部分。只有上游能修好这一点。在 [工单](app-tickets.md) 的 **供应商工单** 中，向它的 NOC 提交工单：谁宣告了什么，从什么时候开始，为什么是错的（RPKI invalid），以及你希望他们做什么（过滤该客户的会话）。上游一次只处理你的一张工单：等它答复第一张之后，再把泄漏作为第二张提交。如果工单涉及的并不是他们的故障，会收费，所以先确认。

两个问题都修好后，上游会发来一份故障原因报告（RFO），写明每个问题的开始和结束时间：留着它写复盘。

## 5. import limit {#5-import-limits}

泄漏的网络对你的上游做的事，你的某个客户或对等方也可能对你做。import limit 会在一个会话突然发来远多于应有数量的路由时把它停下。给每个客户和对等通道都加上：高于该会话现在发送的数量，低于 full table，动作是 block、restart 或 disable 会话。不要给上游加：上游发来的就是 full table。

```bird unsupported
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; import limit 10 action block; };
}
```

在路由器支持 import limit 之前，第 5 章会跳过这一步。

## 可选：用更具体的前缀对抗 {#optional-compete-with-the-more-specifics}

在 ROA 到达缓存之前，你可以自己宣告同样的更具体前缀，指向客户。你的路由器会优先使用自己的路由，同时收到两者的网络也有了选择：

```bird
protocol static compete4 {
  ipv4;
  route 198.19.1.0/25 via 10.255.1.1;
  route 198.19.1.128/25 via 10.255.1.1;
}
```

这是应急措施。你的上游可能会丢弃这些宣告（你的 IRR 和 ROA 数据不覆盖它们），而且劫持修好后你必须撤回：删除该 protocol 并运行 `birdc configure`。只要它们还在外面，CTO 就不会关闭事件。

## 6. 事后复盘 {#6-the-post-incident-review}

RFO 到达后，CTO 会要求写复盘：邮件下方的一个表单，分四部分。

- **原因**：只勾选真正的原因。
- **时间线**：劫持和泄漏开始与结束的日期和时间，取自 RFO。日期正确且相差半小时以内算满分。
- **我们做了什么**：只选你真正做过的。声称做了跳过的步骤，与漏写做过的步骤扣分一样多。
- **我们要改什么**：能预防它或更早发现它的措施。削弱验证的想法会扣分。

CTO 当即评级（A 到 D），财务负责人补充事件的代价。好的复盘会提升你在客户中的声誉，差的会损害声誉。
