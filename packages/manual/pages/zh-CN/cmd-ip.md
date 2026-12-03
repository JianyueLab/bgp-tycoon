---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 显示接口、地址和内核路由表。在游戏中它只能用来查看：配置写在 networkd 文件和 `bird.conf` 中。

```help ip
Usage: ip [-4|-6] [-brief] { addr | link | route } [show [dev IFACE]]
Show interfaces, addresses or routes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
Changes (add, del, set, ...) are not supported; edit the configuration files.
```

对象名可以缩写：`ip a`、`ip r`、`ip -br l`。

## ip link {#ip-link}

显示每个接口的标志、MTU、状态和 MAC 地址。标志反映链路情况：

|标志|含义|
|---|---|
|`UP,LOWER_UP`|管理状态为 up，且链路有载波|
|`NO-CARRIER,…,UP`|管理状态为 up 但没有载波：物理问题，例如缺少线缆或光模块（optic）|
|没有 `UP`|管理状态为 down（`ActivationPolicy=down`），或未被 networkd 配置|

## ip addr {#ip-addr}

显示每个接口的地址。有载波的接口还会有一个 IPv6 链路本地地址（`fe80::…`，scope link）。

## ip route {#ip-route}

显示路由器用于转发的路由：直连网络（`proto kernel`）和 BIRD 的最优路由（`proto bird`），包括 blackhole 和 unreachable 路由。

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip -6 route
```
