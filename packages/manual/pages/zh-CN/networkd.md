---
title: systemd-networkd 配置
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
在 `linux-bird` 路由器上，接口地址、MTU、管理状态、VLAN 和 bond 都来自 systemd-networkd。它的文件是 `/etc/systemd/network/*.network` 和 `*.netdev`。它也可以在内核中安装静态路由（`Gateway=`、`[Route]`）；动态路由，即 OSPF 和 BGP，属于 [BIRD](bird-overview.md)。

## 应用 {#applying}

编辑文件，然后运行 `networkctl reload`（或 `systemctl reload systemd-networkd`）。所有文件会先经过检查。只要有任何文件有问题，所有问题都会以 `file:line: message` 的形式输出，之前的网络配置保持生效。参见 [networkctl](cmd-networkctl.md)。

## 文件如何生效 {#how-files-apply}

- 文件按名称的字典序读取。以数字开头命名，例如 `10-eth1.network`，以控制顺序。
- 对每个接口，第一个 `[Match]` 段与之匹配的文件负责配置它。之后匹配的文件对该接口无效。
- 没有任何文件匹配的接口不受管理：它保持 down 且没有地址。
- `lo` 总是有 `127.0.0.1/8` 和 `::1/128`。请在一个针对 `lo` 的文件中添加你的 loopback 地址。

## 示例 {#example}

```networkd 10-lo.network
[Match]
Name=lo

[Network]
Address=185.232.112.1/32
Address=2a0e:b7c0:100::1/128
```

```networkd 20-eth1.network
[Match]
Name=eth1

[Network]
Description=Bastion IP Transit
Address=212.103.28.49/31
Address=2a00:9e8:11c::31/127

[Link]
MTUBytes=1500
```

```networkd 90-spare.network
# Keep the unused ports administratively down.
[Match]
Name=eth5 eth6 eth7 eth8

[Link]
ActivationPolicy=down
```

## [Match] {#match}

|键|含义|
|---|---|
|`Name=`|以空格分隔的接口名。`*` 匹配任意字符，`?` 匹配一个字符。多行 `Name=` 会累加到列表中；空的 `Name=` 清空列表。|

每个文件都必须有 `Name=`。不支持否定模式（`!eth1`）和 `[…]` 字符类；请直接列出名称。不支持其他匹配键，例如 `MACAddress=` 或 `Driver=`。

## [Network] {#network}

|键|含义|
|---|---|
|`Address=`|带前缀长度的地址，例如 `212.103.28.49/31`。有多个地址时重复这个键。不写长度时，IPv4 为 /32，IPv6 为 /128。空的 `Address=` 会清空列表。|
|`Gateway=`|经该地址的默认路由（按地址族为 `0.0.0.0/0` 或 `::/0`）。两个地址族各写一次。|
|`VLAN=`|在这个接口上创建 `.netdev` 文件定义的 VLAN。有多个 VLAN 时重复这个键。|
|`Bond=`|让这个接口成为 `.netdev` 文件定义的 bond 的成员。成员没有自己的地址。|
|`Description=`|接受但忽略。|

不支持：`DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、网桥、VRF 和隧道相关的键、LLDP 等，以及 `Gateway=_dhcp4` 和 `_ipv6ra`。有载波的接口上总会有 IPv6 链路本地地址。

## [Address] {#address}

每个 `[Address]` 段用 `Address=` 添加一个地址，写法与 `[Network]` 中相同。它的其他键（`Peer=`、`Scope=`、`PreferredLifetime=` 等）不支持。

## [Route] {#route}

每个 `[Route]` 段在接口上安装一条内核路由，在 `ip route` 中显示为 `proto static`：

|键|含义|
|---|---|
|`Destination=`|前缀。不写时为网关所属地址族的默认路由。|
|`Gateway=`|直连网络上的下一跳。不写时路由直接从接口出去。|
|`Metric=`|度量：IPv4 默认 0，IPv6 默认 1024。度量较低时胜过 BIRD 的路由（`metric 32`）。|

每段需要 `Destination=` 或 `Gateway=`。其他路由键不支持。用 `ip route` 添加的路由在 networkd reload 时消失，这些路由则会保留。

```networkd 40-eth4.network
[Match]
Name=eth4

[Network]
Address=192.0.2.1/24

[Route]
Destination=198.51.100.0/24
Gateway=192.0.2.254
Metric=100
```

## [Link] {#link}

|键|含义|
|---|---|
|`MTUBytes=` 或 `MTU=`|MTU 字节数，68 到 65535。默认 1500。|
|`ActivationPolicy=`|`up` 或 `always-up` 启用接口（默认）。`down` 或 `always-down` 使其保持管理性关闭。|
|`RequiredForOnline=`|接受但忽略。|

不支持 `ActivationPolicy=manual` 和 `bound`，也不支持 `MACAddress=` 及其他链路键。

## VLAN 与 bond {#vlans-and-bonds}

`.netdev` 文件创建一个虚拟接口。`[NetDev]` 给出它的 `Name=` 和 `Kind=`：`vlan`，配合 `[VLAN]` 的 `Id=`（0 到 4094）；或 `bond`，配合 `[Bond]` 的 `Mode=`（默认 `balance-rr`，以及 `active-backup`、`balance-xor`、`broadcast`、`802.3ad`、`balance-tlb`、`balance-alb`）。VLAN 在其父接口的 `.network` 文件用 `VLAN=` 写出它的名字后才存在；bond 收纳 `.network` 文件中写了 `Bond=` 的接口。新接口要用它自己的 `.network` 文件配置。

```networkd 30-eth1.100.netdev
[NetDev]
Name=eth1.100
Kind=vlan

[VLAN]
Id=100
```

```networkd 31-eth1.network
[Match]
Name=eth1

[Network]
VLAN=eth1.100
```

```networkd 32-eth1.100.network
[Match]
Name=eth1.100

[Network]
Address=212.103.28.49/31
```

`ip link` 把 VLAN 显示为 `eth1.100@eth1`，bond 带 `MASTER`，它的成员带 `SLAVE` 和 `master bond0`；`networkctl` 列出它们的类型。`VLAN=` 或 `Bond=` 中的名字没有任何 `.netdev` 文件定义时，会报错 `VLAN= 'x': no .netdev file defines it`。VLAN 和 bond 在连接两台路由器的线缆上工作；端口接到交换机时它们没有载波。其他类型（`bridge`、`vxlan`、`wireguard` 等）不支持。

## 不支持的段 {#sections-not-supported}

`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]` 和 `[LLDP]`。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
DHCP=yes
```

上面的示例会因为 `DHCP=` 而被拒绝：游戏中没有 DHCP。请用 `Address=` 写出每个地址。
