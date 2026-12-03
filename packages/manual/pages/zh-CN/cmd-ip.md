---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 显示接口、地址和内核路由表。在游戏中它只能用来查看：配置写在 networkd 文件和 `bird.conf` 中。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link | route } [show [dev IFACE]]
       ip route get ADDRESS [from ADDRESS]
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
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

## ip route get {#ip-route-get}

`ip route get ADDRESS` 向内核查询某个地址走哪条路由：下一跳（`via`）、接口（`dev`）以及路由器发送时使用的源地址（`src`）。`local` 表示这是路由器自己的地址；`Network is unreachable` 表示没有路由覆盖它。加上 `from ADDRESS` 可以自己指定源地址。

```text
root@br1:~# ip route get 212.103.28.48
root@br1:~# ip -6 route get 2a00:9e8:11c::30
```

## ip -s link {#ip-s-link}

`-s` 会在每个接口下面加上报文数和字节数计数器（仅 `ip -s link`；`ip -s addr` 不显示）。已配置的接口有流量经过，失去载波后计数器依然保留。处于 UP 却没有载波的端口会在发送方向累计 `carrier` 错误，并且不再收到任何东西，这和 DCIM 在该端口上显示的无光（LOS）是同一种情况。收光仅略高于光模块灵敏度的端口会在接收方向累计 `errors`：到达的帧已损坏。

```text
root@br1:~# ip -s link show dev eth1
```
