---
title: 远程数据中心
section: Datacenter
order: 5
topics: remote-datacenter, second-city
---
游戏后期，公司会进入第二座城市：另一座城市里的一个数据中心，离总部几百公里，有自己的 transit（上游互联网接入）上游和自己的客户。你在那里没有员工，所有物理作业都是[远程协助](remote-hands.md)工单。

## 你得到什么 {#what-you-get}

数据中心的欢迎邮件会列出你的两个机柜（都有 A、B 两路供电）和每个机柜里的一个配线架。在 [DCIM](app-dcim.md) 顶部选择数据中心：远程的会有标注。第二座城市的上游会发来 BGP 参数，并把它的端口作为 cross-connect（交叉连接）交付到第一个配线架的端口 1 上，等你跳线。端口起来后开始计费。

第二座城市的客户和其他客户一样以询价的形式出现。他们的线路落在远程数据中心，所以他们的 cross-connect 和跳线也是远程协助作业。

## 规划作业 {#planning-the-work}

设备要发往远程站点：在[产品目录](app-catalogue.md)里把目的地选为那个数据中心。和总部一样，3 个工作日到货。

工单针对的是已经上架的设备，所以分两轮进行：

1. 先安装路由器，等完成邮件。
2. 再一次性下其余工单：两个 PSU、光模块（optic），以及到上游配线架端口和到长途电路配线架端口的跳线。

每张工单收费 $150，需要 1 到 2 个工作日。大约十张里有一张会出错，而完成邮件照样说已完成。配置任何东西之前都要逐一检查：路由器上的 `ip link`、DCIM 的连接表，以及[监控](app-monitor.md)里的接收功率。参见[失误](remote-hands.md#mistakes)。

## 连接两座城市 {#connecting-the-cities}

第二座城市的路由器通过长途电路连回总部，电路在[浏览器](app-browser.md)里向运营商订购，参见[长途电路](carrier-portal.md)。电路投入使用并在两端都跳好线后，它就是你两台路由器之间的一条普通链路。在上面运行 OSPF 传递 loopback，并在 loopback 之间运行 iBGP，和总部的两台路由器之间一样；参见 [OSPF](ospf.md) 和 [iBGP](ibgp.md)。

```bird
protocol ospf v2 backbone {
  area 0 {
    interface "eth4" { cost 100; };
    interface "lo" { stub; };
  };
}
```

给长途接口设置比城市内链路更高的 OSPF cost，这样只要有不出城的路径，就会优先走它。

## 时延 {#latency}

光在光纤里每毫秒大约走 200 km，而光纤路由总比直线距离长。路由长度 550 km 的电路会给每次往返增加约 5.5 ms：跨越它的 `ping` 和 `traceroute` 都能看到。从第二座城市的上游到总部服务器的流量要经过这条电路，从总部到第二座城市客户的流量也一样。流量在哪里进出你的网络，决定了电路要承载多少流量。
