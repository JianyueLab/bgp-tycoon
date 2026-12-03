---
title: systemd-networkd 配置
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
在 `linux-bird` 路由器上，接口地址、MTU 和管理状态由 systemd-networkd 提供，其配置文件是 `/etc/systemd/network/*.network`。路由不写在这里：静态路由、OSPF 和 BGP 属于 [BIRD](bird-overview.md)。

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
|`Address=`|带前缀长度的地址，例如 `212.103.28.49/31`。多个地址就重复这个键。不写长度时，IPv4 为 /32，IPv6 为 /128。空的 `Address=` 清空列表。|
|`Description=`|接受但忽略。|

不支持：`Gateway=`、`DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、VLAN、网桥、bond、VRF 和隧道相关的键、LLDP 等。有载波的接口上总会有 IPv6 链路本地地址。

## [Link] {#link}

|键|含义|
|---|---|
|`MTUBytes=` 或 `MTU=`|MTU 字节数，68 到 65535。默认 1500。|
|`ActivationPolicy=`|`up` 或 `always-up` 启用接口（默认）。`down` 或 `always-down` 使其保持管理性关闭。|
|`RequiredForOnline=`|接受但忽略。|

不支持 `ActivationPolicy=manual` 和 `bound`，也不支持 `MACAddress=` 及其他链路键。

## 不支持的段 {#sections-not-supported}

`[Address]`、`[Route]`、`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]` 和 `[LLDP]`。每个地址都写成 `[Network]` 中的一个 `Address=` 键。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
Gateway=213.187.63.48
```

上面的示例会因为 `Gateway=` 而被拒绝。请改用 BIRD 中的静态路由或 BGP。
