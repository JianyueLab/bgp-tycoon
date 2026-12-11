---
title: 故障排查
section: Business
order: 5
topics: troubleshooting, fault, diagnosis
---
自由经营开始后，东西会坏：在你的数据中心里，在上游（upstream）的网络里，在客户的路由器上，也在互联网的其他地方。发现问题的客户会开一张[故障工单](app-tickets.md#fault-tickets)，写明他们看到了什么，但从不写原因。本页说明如何从症状找到原因。它不会告诉你哪个原因对应哪张工单：网络会告诉你。

## 方法 {#the-method}

1. **从你这一侧复现。**从你的路由器测试客户访问不到的目标，再从客户的方向往回测。你自己看不到的症状，要么在客户那一侧，要么随流量时有时无。
2. **找出断在哪里。**逐跳沿路径检查：物理链路、BGP 会话、路由、转发路径、流量。
3. **判断是谁的问题。**原因在你的网络或数据中心，就自己修。原因在上游的网络、在客户的路由器上，或经由上游从别处传来，就向能修的一方提交[供应商工单](app-tickets.md#supplier-tickets)，并写明你看到了什么。
4. **验证修复。**症状消失时工单会自动关闭。如果它一直开着，说明症状还在。

白天做的事都不花游戏时间，所以提交供应商工单前尽管多测。提交错了会花一笔费用或损失好感，还要耽误一天。

## 去哪里查 {#where-to-look}

|工具|能告诉你什么|
|---|---|
|[DCIM](app-dcim.md)|链路指示灯、光模块（optic）、线缆和每个端口的接收光功率；供电路及其状态|
|[监控](app-monitor.md)|每条链路 90 天的流量、会话状态、供电路负载、接收光功率和告警|
|`birdc show protocols all NAME`|BGP 会话是否 up，如果没有，最后一个错误是什么。参见 [birdc](cmd-birdc.md)|
|`birdc show route for ADDRESS all`|你的路由器访问某个地址用的路由，含 AS path 和 local-pref|
|`birdc show route protocol NAME`|某个邻居发给你什么|
|`birdc show route export NAME`|你的路由器发给某个邻居什么（经过导出过滤器之后）。参见 [birdc](cmd-birdc.md)|
|`traceroute`、`mtr`|报文在哪里停下，延迟和丢包从哪里开始。参见 [traceroute](cmd-traceroute.md)、[mtr](cmd-mtr.md)|
|`ping -M do -s SIZE`|大报文能否通过。参见 [ping](cmd-ping.md#packet-size-and-mtu)|
|`ip link`、`networkctl`|你自己的接口：up 还是 down，MTU 多少|
|[浏览器](app-browser.md)|供应商门户：你在每个上游那里的端口状态|

监控每天采样一次，在一天结束时。今天早上坏掉的东西，会立刻出现在 DCIM 和终端里，但要到明天才会出现在监控的图表上。

## 链路中断或有错误 {#the-link-is-down-or-erroring}

客户看到他们的端口没有链路，或链路在累积错误。这是物理层，而物理层归你管。

- 在 DCIM 中找到这条电路：在连接表里搜索客户的 cross-connect（交叉连接）。链路是 up 还是 down，原因是什么？
- 看你设备的前面板：指示灯是否为绿色，光模块在不在，线缆在不在？
- 把接收光功率和光模块[数据表](ds-optics.md)上的灵敏度比较。在监控的**光模块**标签页上，如果数值每天都下降一点，说明路径上某处在损失光，等降到灵敏度时链路就会中断。
- 如果同一个机柜里的几条链路同时中断，看看这个机柜的供电路：跳闸的供电路会让接在上面的所有 PSU 断电。参见[机柜与电源](dc-racks-power.md#load-and-trips)。

在 DCIM 里修复：把缺的装回去，把坏的换掉，把跳闸的复位。在远程数据中心，每个改动都是一张[远程协助](remote-hands.md)工单。同样的物理故障也可能发生在上游的电路上；那时客户看到的是互联网的一部分消失了。

## 互联网的一部分访问不到 {#a-part-of-the-internet-is-unreachable}

客户能访问互联网的大部分，但访问不到某一个网络。

- 在你的路由器上运行 `birdc show route for ADDRESS all`：你到这个地址有没有路由，经由哪个上游？
- 没有路由：和每个上游的会话是否 up（`birdc show protocols`）？上游是否还在发这个前缀给你（`birdc show route protocol NAME`）？上游不再发某个前缀，或者你这边配置没问题、会话却建立不起来，都指向上游。
- 有路由，但流量到不了：`traceroute` 到这个地址，看它停在哪里。路径是否是你预期的那条，经过的是否是你预期的 AS？
- 把 AS path 和你对目的地的了解作比较。路径的末尾出现了不该出现的 AS，或者出现了比平时更具体的前缀，说明有别人在宣告这段地址。

如果你的会话 up、过滤器接受这条路由、跟踪也已离开你的网络，那你自己的网络就没问题。原因在上游的网络里，或经由它传来，应该向那个上游提交工单。等待期间，也许可以让通往该目的地的流量优先走你的另一个上游。

## 别人访问不到客户 {#others-cannot-reach-the-customer}

别处的探针访问不到客户的服务器，或整段客户地址。

- 客户的会话是否 up，你是否收到了他们的前缀（`birdc show route protocol NAME`）？
- 你是否把它继续宣告给了每个上游？`birdc show route export NAME` 列出每个上游从你这里收到的路由。检查你的导出过滤器。参见 [BIRD 过滤器](bird-filters.md)。
- 在你的路由器上用 `birdc show route for ADDRESS all` 查看客户的前缀。是否有不止一条路由，或者有来自别处的更具体的路由？
- 看看客户发给你的内容：是否只有他们自己的前缀？属于别人的前缀如果被你的过滤器接受，可能会让它真正的主人失去可达性。过滤方法参见[路由泄露](leaks.md)。

## 客户离线 {#the-customer-is-offline}

客户的会话起不来。`birdc show protocols all NAME` 会显示状态和最后一个错误。把错误内容和你这边的配置、客户合同及邮件中的信息作比较。如果你这边和约定一致，那么改动在对方那边。

## 很慢，或大文件传输卡住 {#slow-or-large-transfers-stall}

访问某一处很慢：

- 对目的地运行 `mtr -c 20 ADDRESS`：延迟和丢包从哪一跳开始？在你的网络内部、边缘，还是更远？
- 在监控的**流量**标签页上，你自己的某条链路是否跑满了？
- 如果慢的部分在某个上游的网络内部，那个上游可以修复；在此期间，你可以提高 local-pref，把流量引到你的另一个上游。参见 [BGP](bgp.md)。

小报文能通，大报文消失：

- 用 `ping -M do` 和满尺寸报文 ping 客户的链路地址，然后逐步减小 `-s`，直到出现回复。能通的大小告诉你路径上某处的 MTU。参见[报文大小与 MTU](cmd-ping.md#packet-size-and-mtu)。
- 用 `ip link` 检查你自己端口的 MTU。如果你这边和约定一致，就去问问是谁改了他们那边。
- 在 Monitor 的 **Traffic** 标签页中，两端 MTU 不同的链路会显示它丢失的比例。经过它的 BGP 会话反复因 `Hold timer expired` 断开，也是同一个问题。参见 [报文大小与 MTU](cmd-ping.md#packet-size-and-mtu)。

## 端口跑满，或遭到攻击 {#the-port-is-full-or-under-attack}

在监控的**流量**标签页上，找到客户的链路和上游链路。

- 来自客户的流量跑满了他们的端口：这是他们自己的流量。你的网络无法承载超过端口的流量，应该找他们沟通。
- 发往某个客户地址的流量跑满了他们的端口，并且经由同一个上游进来：这是来自外部的洪泛。在你的路由器上丢弃它没有用，因为它已经占用了上游链路和客户的端口。上游可以在它到达你之前把它过滤掉，你也可以自己在上游挡住它：用 BLACKHOLE community 把这个地址黑洞掉，或订购流量清洗。参见[黑洞与 DDoS](blackholing.md)。

## 绕过问题 {#routing-around}

有些问题，在责任方慢慢处理的同时，你可以先绕过去：用 local-pref 优先另一个上游、过滤掉不该接受的路由，或者对齐 MTU。能让症状消失的临时办法，会像真正的修复一样关闭工单。原因修好后记得撤销它，否则以后会让你付出代价。
