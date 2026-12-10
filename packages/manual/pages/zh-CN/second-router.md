---
title: 演练：添加第二台路由器
section: Getting started
order: 3
topics: tutorial-dc
---
只有一台路由器就意味着单点故障。本演练在同一数据中心的另一个机柜里添加第二台路由器，把两台连接起来，并在它们之间运行 OSPF 和 iBGP。

## 1. 订购硬件 {#1-order-the-hardware}

打开[产品目录](app-catalogue.md)。第二台路由器需要：

- 路由器本身，例如一台 [r-small](ds-r-small.md)；
- 每个要用的端口都需要光模块（optic）：连到第一台路由器的链路一个，每条新链路两端各一个；
- 光纤类型和长度都合适的跳线。

光模块和光纤必须匹配。数据中心内的短链路通常使用 SR 光模块搭配多模光纤。参见 [光模块](dc-optics.md)。订单在 3 个工作日后送达数据中心的库存，届时会有邮件通知。

## 2. 上架、供电与布线 {#2-rack-power-and-cable-it}

打开 [DCIM](app-dcim.md)，进入机柜，把路由器从库存拖到一个空闲的 U 位。输入主机名 `br2.ald1`，点击**安装**。然后：

1. 点击每个 PSU，把 PSU 1 接到供电路 A，PSU 2 接到供电路 B。两个 PSU 接在同一路上的设备属于单路供电，该路故障时就会断电。参见[机柜与电源](dc-racks-power.md)。
2. 点击一个端口并插入光模块。
3. 从新路由器的端口拖到第一台路由器的端口，创建一根线缆。不同机柜中的路由器通常通过配线架相连。参见[布线](dc-cabling.md)。

在你自己的数据中心，这些操作立即生效。在远程数据中心，每个操作都会变成一张[远程协助](remote-hands.md)工单。

## 3. 为链路配置地址 {#3-address-the-link}

给链路两端各配置一个地址，并给每台路由器配置一个 loopback 地址。iBGP 会话使用的是 loopback，因为只要两台路由器之间还有任何一条路径，loopback 就保持可达。

例如在 br2 上：

```networkd 10-lo.network
[Match]
Name=lo

[Network]
Address=185.232.112.2/32
```

```networkd 20-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
```

## 4. OSPF 与 iBGP {#4-ospf-and-ibgp}

OSPF 在路由器之间承载 loopback，iBGP 承载互联网路由。在 br1（loopback 为 `185.232.112.1`）上：

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

br2 的配置相同，只是地址互换。用 `birdc show ospf neighbors` 和 `birdc show protocols` 检查：邻居应达到 `Full`，BGP 会话应为 `Established`。

`next hop self` 很关键：没有它，br2 学到的路由的 next hop 是 br1 的上游，一个 br2 无法到达的地址。参见 [iBGP](ibgp.md#next-hop-self)。

## 5. 迁移一个上游 {#5-move-an-upstream}

把一个上游迁移到新路由器，需要在数据中心变更 cross-connect。在 DCIM 中下单，然后把接口地址和 BGP 会话从 br1 的配置移到 br2 的配置中。游戏中没有 `rm`：通过编辑 br1 的 `.network` 文件把地址去掉；不再使用的端口用 `[Link]` 中的 `ActivationPolicy=down` 关闭，或在 DCIM 中拆除其线缆。已配置端口中插着光模块、线缆却不通向任何地方时，会读到 LOS。远程协助报告任务完成后，自己用 `ip link` 和 `birdc show protocols` 检查链路。远程协助有时会出错。链路一直 down 时，用 DCIM 中的连接表和监控中的接收光功率查找原因。
