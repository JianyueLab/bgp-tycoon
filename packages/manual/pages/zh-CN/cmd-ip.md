---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` 显示接口、地址和内核路由表，也可以手动添加或删除路由。接口和地址只能查看：它们的配置写在 networkd 文件中。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link } [show [dev IFACE]]
       ip [-4|-6] route [show] [SELECTOR]
       ip route get ADDRESS [from ADDRESS]
       ip route { add | del | replace } PREFIX [via ADDRESS] [dev IFACE] [metric N]
SELECTOR := [exact|match|root] PREFIX | dev IFACE | via ADDRESS | proto PROTO
            | scope SCOPE | table TABLE
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Route changes last until systemd-networkd reloads. Other changes (addr add, link set)
are not supported; edit the configuration files.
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

显示内核路由表：路由器转发所用的路由。`proto` 表示每条路由的来源：直连网络为 `kernel`，来自 networkd 或 `ip route add` 的路由为 `static`，BIRD 的 kernel 协议导出的路由为 `bird`（`metric 32`）。同一前缀有两条路由时，度量较低的胜出。BIRD 中没有 kernel 协议时，就没有 `proto bird` 路由；参见 [kernel](bird-protocols.md#kernel)。

选择器像 iproute2 那样缩小列表，选择器已确定的字段不再出现在每一行中：

|选择器|显示|
|---|---|
|`PREFIX` 或 `exact PREFIX`|只有该前缀|
|`match PREFIX`|包含它的前缀|
|`root PREFIX`|位于它之内的前缀|
|`dev IFACE`|从该接口出去的路由|
|`via ADDRESS`|经过该下一跳的路由|
|`proto PROTO`|该来源的路由：`kernel`、`static` 或 `bird`|
|`scope SCOPE`|直连和无网关的路由为 `link`，其余为 `global`|
|`table TABLE`|`main`（或 `all`）就是路由表；其他表为空|

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip route show proto bird
root@br1:~# ip -6 route
```

有多个等价 next hop 的路由按 iproute2 的方式显示：路由占一行，随后每个 next hop 一行 `nexthop via … dev … weight …`。参见 [OSPF](ospf.md#equal-cost-paths)。

## ip route add, del, replace {#ip-route-add-del-replace}

`ip route add PREFIX via ADDRESS` 添加一条静态路由（`proto static`）；`dev IFACE` 让它不经网关直接从接口出去，`metric N` 设置度量（IPv4 默认 0，IPv6 默认 1024）。`ip route replace` 添加该路由，或覆盖前缀和度量相同的那条；`ip route del PREFIX` 删除一条。这些路由在 systemd-networkd reload 或 restart 之前一直有效；要长期保留的路由请写进 networkd 文件（参见 [networkd 路由](networkd.md#route)）。BIRD 看不到它们。

|消息|含义|
|---|---|
|`RTNETLINK answers: File exists`|已有该前缀和度量的静态路由；请用 `replace`|
|`RTNETLINK answers: No such process`|没有可删除的静态路由|
|`Error: Nexthop has invalid gateway.`|网关不在某个已启用接口的直连网络上|
|`Cannot find device "X"`|没有这个接口|
|`Error: Nexthop device is not up.`|接口处于管理性关闭状态|

```text
root@br1:~# ip route add 198.18.0.0/15 via 212.103.28.48
root@br1:~# ip route del 198.18.0.0/15
```

`ip route add PREFIX nexthop via A [dev IFACE] [weight N] nexthop via B …` 添加一条多路径路由；每个网关都必须在直连网络上，权重为 1 到 256。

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
