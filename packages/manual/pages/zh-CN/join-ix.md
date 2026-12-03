---
title: 演练 - 加入 IX
section: Business
order: 4
topics: tutorial-ix, route-servers
---
我们的网络与本地互联网交换中心（IX）上各网络之间的流量都走 transit（上游互联网接入）链路，每一兆比特都要付钱。本演练加入交换中心，经由 route server（路由服务器）和双边会话做 peering（对等互联），并确保流量走 IX。示例使用 Aldermere Internet Exchange（AMIX）和 AS207257；请使用你自己邮件里的名称和地址。概念见 [互联网交换中心与 peering](ix.md)。

## 1. 申请端口 {#1-apply-for-a-port}

在 [浏览器](app-browser.md) 中打开成员门户（`my.amix.net`），进入 **Ports**。选择路由器、一个没插光模块也没接线的空闲端口，以及速率：10G 端口用 SFP+ LR 光模块（optic）。开通费当场支付，月费从端口开通当天起计。

交换中心会用邮件发来你在 peering LAN 上的地址、route server 的地址，以及为你的数据中心订购的 cross-connect（交叉连接）。

## 2. 跳接 cross-connect {#2-patch-the-cross-connect}

cross-connect 像客户线路一样到达 meet-me room（运营商互联机房）。在 [DCIM](app-dcim.md) 中点击路由器所在机柜配线架的一个空闲端口，把 cross-connect 送到那里（[远程协助](remote-hands.md) 工单）。在申请时选的路由器端口插入 LR 光模块，并跳接到 cross-connect 实际落地的配线架端口。端口第二天早上开通，交换中心会发邮件通知。

## 3. route server 会话 {#3-route-server-sessions}

把 LAN 地址配到端口上：

```networkd 50-eth8.network
[Match]
Name=eth8

[Network]
Address=185.1.53.147/24
Address=2001:7f8:d8::93:1/64
```

在交换中心收到的一切都需要过滤。绝不要从对端接受默认路由、我们自己的前缀，或长于 /24（IPv4）、/48（IPv6）的前缀：一条错误的通告就会把我们自己的流量拉走。然后与每台 route server 按地址族各建一个会话，用这些过滤器导入，只导出我们自己和客户的路由，也就是上游会话已经在用的 announce 过滤器：

```bird
# already in bird.conf: the announce filter of your upstream sessions
filter announce { if source = RTS_STATIC then accept; reject; }

filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  accept;
}

filter ix_in6 {
  if net = ::/0 then reject;
  if net ~ [ 2a0e:b7c0:100::/48+ ] then reject;
  if net ~ [ ::/0{49,128} ] then reject;
  accept;
}

protocol bgp amix_rs1 {
  local as 207257;
  neighbor 185.1.53.1 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs1_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:1 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}

protocol bgp amix_rs2 {
  local as 207257;
  neighbor 185.1.53.2 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs2_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:2 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

和上游一样，route server 只接受 IRR（路由注册库）数据覆盖的内容：你的 route object 和 as-set（见 [RIR 与 IRR](registry.md#irr-objects)）。`birdc show protocols` 应显示四个会话都是 Established，`birdc show route protocol amix_rs1` 应列出成员的前缀，每条的路径只有成员自己的 AS。

游戏会向你的导入策略提供一条默认路由和你自己的前缀来检查过滤器：接受其中任一条的会话不算数。

## 4. 双边 peering {#4-bilateral-peering}

有些成员不用 route server，也有成员更喜欢直接建会话。在门户的 **Members** 页面，点击成员旁边的 **申请 peering**。成员会在两个工作日内由其 peering 协调人邮件答复：

- **开放型** 成员接受；
- **选择型** 成员接受流量超过门槛的网络，婉拒较小的网络并在回信中写明门槛；规模变大后再申请；
- **限制型** 成员不与新网络做 peering。

接受的成员会配置好他们那一侧并用邮件发来地址。向其 LAN 地址按地址族各加一个会话，使用同样的过滤器：

```bird
# already in bird.conf from step 3: the announce and IX filters
filter announce { if source = RTS_STATIC then accept; reject; }
filter ix_in4 { if net = 0.0.0.0/0 then reject; if net ~ [ 185.232.112.0/24+ ] then reject; if net ~ [ 0.0.0.0/0{25,32} ] then reject; accept; }
filter ix_in6 { if net = ::/0 then reject; if net ~ [ 2a0e:b7c0:100::/48+ ] then reject; if net ~ [ ::/0{49,128} ] then reject; accept; }

protocol bgp amix_as47050 {
  local as 207257;
  neighbor 185.1.53.13 as 47050;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_as47050_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::d:1 as 47050;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

## 5. peering 优先于 transit {#5-peering-before-transit}

成员也买 transit，所以你的上游同样带着他们的前缀，路径最前面是上游的 AS。如果你给某个上游设了 local preference 200（见 [多个上游](transit.md#several-upstreams)），它的路由就会胜过默认为 100 的交换中心路由：`birdc show route for 158.181.48.0/20 all` 会把 transit 路由排在最前。在比较路径长度之前，local preference 高者就已胜出（见 [最优路径选择](bgp.md#best-path-selection)）。

在两个导入过滤器里，给来自交换中心的路由设一个高于所有 transit 路由的 local preference：

```bird
filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  bgp_local_pref = 300;
  accept;
}
```

常见的顺序是：客户优先，其次 peer，最后 transit。

## 6. 盯住占比 {#6-watch-the-share}

[监控](app-monitor.md) 中 IX 端口显示在 transit 链路旁边。门户里的 peering 占比是 IX 端口流量占全部外部流量（transit 加 IX）的比例，每条链路按较忙方向计算。成员在那里有了到你的路由后，其流量就会转到 IX；你的最优路由变成交换中心后，客户发往成员的流量也会转过去。

transit 按 95th（95 百分位计费）收费（见 [transit 计费](billing.md)）。转到 IX 的流量会把它降下来：burst（超额）费用立刻减少，续约时还能降低 commit（承诺带宽）。端口无论承载多少都按月固定收费。
