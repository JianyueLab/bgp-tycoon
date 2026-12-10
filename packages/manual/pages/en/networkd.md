---
title: systemd-networkd configuration
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
On `linux-bird` routers, interface addresses, MTU, admin state, VLANs and bonds come from systemd-networkd. Its files are `/etc/systemd/network/*.network` and `*.netdev`. It can also install static routes in the kernel (`Gateway=`, `[Route]`); dynamic routing, OSPF and BGP, belongs in [BIRD](bird-overview.md).

## Applying

Edit the files, then run `networkctl reload` (or `systemctl reload systemd-networkd`). All files are checked first. If any file has a problem, every problem is printed as `file:line: message` and the previous network configuration stays active. See [networkctl](cmd-networkctl.md).

## How files apply

- Files are read in lexical order of their names. Start names with a number, such as `10-eth1.network`, to control the order.
- For each interface, the first file whose `[Match]` section matches it configures it. Later matching files are ignored for that interface.
- An interface that no file matches is unmanaged: it stays down with no addresses.
- `lo` always has `127.0.0.1/8` and `::1/128`. Add your loopback address in a file for `lo`.

## Example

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

## [Match]

|Key|Meaning|
|---|---|
|`Name=`|Interface names separated by spaces. `*` matches any characters and `?` one character. Several `Name=` lines add to the list; an empty `Name=` clears it.|

Every file must have a `Name=`. Negative patterns (`!eth1`) and `[…]` character classes are not supported; list the names instead. Other match keys, such as `MACAddress=` or `Driver=`, are not supported.

## [Network]

|Key|Meaning|
|---|---|
|`Address=`|An address with its prefix length, such as `212.103.28.49/31`. Repeat the key for several addresses. Without a length, IPv4 gets /32 and IPv6 /128. An empty `Address=` clears the list.|
|`Gateway=`|A default route through that address (`0.0.0.0/0` or `::/0`, by its family). Repeat it for both families.|
|`VLAN=`|Creates on this interface the VLAN a `.netdev` file defines. Repeat it for several VLANs.|
|`Bond=`|Makes this interface a member of the bond a `.netdev` file defines. A member has no addresses of its own.|
|`Description=`|Accepted and ignored.|

Not supported: `DNS=`, `Domains=`, `DHCP=`, `IPv6AcceptRA=`, `LinkLocalAddressing=`, `IPForward=`, bridge, VRF and tunnel keys, LLDP, and similar, and `Gateway=_dhcp4` or `_ipv6ra`. IPv6 link-local addresses are always present on interfaces with carrier.

## [Address]

Each `[Address]` section adds one address with `Address=`, written as in `[Network]`. Its other keys (`Peer=`, `Scope=`, `PreferredLifetime=` and so on) are not supported.

## [Route]

Each `[Route]` section installs one kernel route on the interface, `proto static` in `ip route`:

|Key|Meaning|
|---|---|
|`Destination=`|The prefix. Without it, the default route of the gateway's family.|
|`Gateway=`|The next hop, on a connected network. Without it, the route goes straight out of the interface.|
|`Metric=`|The metric: default 0 for IPv4 and 1024 for IPv6. A lower metric wins over BIRD's routes (`metric 32`).|

A section needs `Destination=` or `Gateway=`. Other route keys are not supported. Routes added with `ip route` disappear when networkd reloads; these stay.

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

## [Link]

|Key|Meaning|
|---|---|
|`MTUBytes=` or `MTU=`|MTU in bytes, 68 to 65535. Default 1500.|
|`ActivationPolicy=`|`up` or `always-up` brings the interface up (the default). `down` or `always-down` keeps it administratively down.|
|`RequiredForOnline=`|Accepted and ignored.|

`ActivationPolicy=manual` and `bound` are not supported, nor are `MACAddress=` and the other link keys.

## VLANs and bonds

A `.netdev` file creates a virtual interface. `[NetDev]` gives its `Name=` and `Kind=`: `vlan`, with `[VLAN]` `Id=` (0 to 4094), or `bond`, with `[Bond]` `Mode=` (`balance-rr`, the default, `active-backup`, `balance-xor`, `broadcast`, `802.3ad`, `balance-tlb` or `balance-alb`). A VLAN exists once the `.network` file of its parent names it in `VLAN=`; a bond takes the interfaces whose `.network` file says `Bond=`. Configure the new interface with a `.network` file of its own.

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

`ip link` shows a VLAN as `eth1.100@eth1`, a bond with `MASTER`, and its members with `SLAVE` and `master bond0`; `networkctl` lists their type. A name in `VLAN=` or `Bond=` that no `.netdev` file defines is the error `VLAN= 'x': no .netdev file defines it`. VLANs and bonds work over cables between two routers; on a port cabled to a switch they have no carrier. Other kinds (`bridge`, `vxlan`, `wireguard`, …) are not supported.

## Sections not supported

`[RoutingPolicyRule]`, `[DHCP]`, `[DHCPv4]`, `[DHCPv6]`, `[DHCPServer]`, `[IPv6AcceptRA]`, `[IPv6SendRA]`, `[Neighbor]`, `[Bridge]`, `[BridgeVLAN]`, `[CAN]`, `[QDisc]`, `[NextHop]`, `[SR-IOV]` and `[LLDP]`.

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
DHCP=yes
```

The example above is refused because of `DHCP=`: the game has no DHCP. Write each address with `Address=`.
