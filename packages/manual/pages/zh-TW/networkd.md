---
title: systemd-networkd 設定
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
在 `linux-bird` 路由器上，介面位址、MTU 與管理狀態都來自 systemd-networkd。它的檔案是 `/etc/systemd/network/*.network`。路由不放在這裡：靜態路由、OSPF 和 BGP 屬於 [BIRD](bird-overview.md)。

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
|`Address=`|含前綴長度的位址，例如 `212.103.28.49/31`。多個位址就重複這個鍵。沒寫長度時，IPv4 為 /32，IPv6 為 /128。空的 `Address=` 會清空清單。|
|`Description=`|接受但忽略。|

不支援：`Gateway=`、`DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、VLAN、bridge、bond、VRF 與 tunnel 相關的鍵、LLDP 等。有載波的介面上一律存在 IPv6 link-local 位址。

## [Link] {#link}

|鍵|意義|
|---|---|
|`MTUBytes=` 或 `MTU=`|MTU 位元組數，68 到 65535。預設 1500。|
|`ActivationPolicy=`|`up` 或 `always-up` 會啟用介面（預設）。`down` 或 `always-down` 讓它保持管理上關閉。|
|`RequiredForOnline=`|接受但忽略。|

不支援 `ActivationPolicy=manual` 與 `bound`，也不支援 `MACAddress=` 及其他鏈路鍵。

## 不支援的區段 {#sections-not-supported}

`[Address]`、`[Route]`、`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]` 與 `[LLDP]`。每個位址請寫成 `[Network]` 中的 `Address=` 鍵。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
Gateway=213.187.63.48
```

上面的範例因為 `Gateway=` 而被拒絕。請改用 BIRD 中的靜態路由或 BGP。
