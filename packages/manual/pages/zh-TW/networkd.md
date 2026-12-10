---
title: systemd-networkd 設定
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
在 `linux-bird` 路由器上，介面位址、MTU、管理狀態、VLAN 和 bond 都來自 systemd-networkd。它的檔案是 `/etc/systemd/network/*.network` 和 `*.netdev`。它也能在核心中安裝靜態路由（`Gateway=`、`[Route]`）；動態路由，即 OSPF 與 BGP，屬於 [BIRD](bird-overview.md)。

## 套用 {#applying}

編輯檔案後，執行 `networkctl reload`（或 `systemctl reload systemd-networkd`）。所有檔案會先經過檢查。只要有任何一個檔案有問題，每個問題都會以 `file:line: message` 的格式列出，先前的網路設定則維持有效。請參閱 [networkctl](cmd-networkctl.md)。

## 檔案如何套用 {#how-files-apply}

- 檔案依檔名的字典順序讀取。檔名以數字開頭，例如 `10-eth1.network`，就能控制順序。
- 對每個介面而言，第一個 `[Match]` 區段與它相符的檔案負責設定它。之後相符的檔案對這個介面都會被忽略。
- 沒有任何檔案相符的介面不受管理：它會保持關閉、沒有位址。
- `lo` 一律有 `127.0.0.1/8` 與 `::1/128`。你的回環位址請寫在針對 `lo` 的檔案中。

## 範例 {#example}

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

|鍵|意義|
|---|---|
|`Name=`|以空格分隔的介面名稱。`*` 比對任意字元，`?` 比對單一字元。多行 `Name=` 會累加到清單；空的 `Name=` 會清空清單。|

每個檔案都必須有 `Name=`。不支援否定樣式（`!eth1`）與 `[…]` 字元類別；請直接列出名稱。其他比對鍵，例如 `MACAddress=` 或 `Driver=`，也不支援。

## [Network] {#network}

|鍵|意義|
|---|---|
|`Address=`|帶前綴長度的位址，例如 `212.103.28.49/31`。有多個位址時重複這個鍵。不寫長度時，IPv4 為 /32，IPv6 為 /128。空的 `Address=` 會清空清單。|
|`Gateway=`|經由該位址的預設路由（依位址族為 `0.0.0.0/0` 或 `::/0`）。兩個位址族各寫一次。|
|`VLAN=`|在這個介面上建立 `.netdev` 檔案定義的 VLAN。有多個 VLAN 時重複這個鍵。|
|`Bond=`|讓這個介面成為 `.netdev` 檔案定義的 bond 的成員。成員沒有自己的位址。|
|`Description=`|接受但忽略。|

不支援：`DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、bridge、VRF 與 tunnel 相關的鍵、LLDP 等，以及 `Gateway=_dhcp4` 與 `_ipv6ra`。有載波的介面上一律存在 IPv6 link-local 位址。

## [Address] {#address}

每個 `[Address]` 區段用 `Address=` 新增一個位址，寫法與 `[Network]` 中相同。它的其他鍵（`Peer=`、`Scope=`、`PreferredLifetime=` 等）不支援。

## [Route] {#route}

每個 `[Route]` 區段在介面上安裝一條核心路由，在 `ip route` 中顯示為 `proto static`：

|鍵|意義|
|---|---|
|`Destination=`|前綴。不寫時為閘道所屬位址族的預設路由。|
|`Gateway=`|直連網路上的下一跳。不寫時路由直接從介面出去。|
|`Metric=`|度量：IPv4 預設 0，IPv6 預設 1024。度量較低時勝過 BIRD 的路由（`metric 32`）。|

每個區段需要 `Destination=` 或 `Gateway=`。其他路由鍵不支援。用 `ip route` 新增的路由在 networkd reload 時會消失，這些路由則會保留。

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

|鍵|意義|
|---|---|
|`MTUBytes=` 或 `MTU=`|MTU 位元組數，68 到 65535。預設 1500。|
|`ActivationPolicy=`|`up` 或 `always-up` 會啟用介面（預設）。`down` 或 `always-down` 讓它保持管理上關閉。|
|`RequiredForOnline=`|接受但忽略。|

不支援 `ActivationPolicy=manual` 與 `bound`，也不支援 `MACAddress=` 及其他鏈路鍵。

## VLAN 與 bond {#vlans-and-bonds}

`.netdev` 檔案會建立一個虛擬介面。`[NetDev]` 給出它的 `Name=` 與 `Kind=`：`vlan`，搭配 `[VLAN]` 的 `Id=`（0 到 4094）；或 `bond`，搭配 `[Bond]` 的 `Mode=`（預設 `balance-rr`，以及 `active-backup`、`balance-xor`、`broadcast`、`802.3ad`、`balance-tlb`、`balance-alb`）。VLAN 要在其父介面的 `.network` 檔案用 `VLAN=` 寫出它的名稱後才存在；bond 收納 `.network` 檔案中寫了 `Bond=` 的介面。新介面要用它自己的 `.network` 檔案設定。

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

`ip link` 把 VLAN 顯示為 `eth1.100@eth1`，bond 帶有 `MASTER`，它的成員帶有 `SLAVE` 與 `master bond0`；`networkctl` 會列出它們的類型。`VLAN=` 或 `Bond=` 中的名稱沒有任何 `.netdev` 檔案定義時，會報錯 `VLAN= 'x': no .netdev file defines it`。VLAN 與 bond 在連接兩台路由器的線纜上運作；接到交換器的連接埠上它們沒有載波。其他類型（`bridge`、`vxlan`、`wireguard` 等）不支援。

## 不支援的區段 {#sections-not-supported}

`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]` 與 `[LLDP]`。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
DHCP=yes
```

上面的範例因為 `DHCP=` 而被拒絕：遊戲中沒有 DHCP。請用 `Address=` 寫出每個位址。
