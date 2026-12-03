---
title: systemd-networkd の設定
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
`linux-bird` ルーターでは、インターフェースのアドレス、MTU、管理状態は systemd-networkd で設定します。ファイルは `/etc/systemd/network/*.network` です。経路はここには書きません。static 経路、OSPF、BGP は [BIRD](bird-overview.md) に書きます。

## 適用 {#applying}

ファイルを編集してから `networkctl reload`（または `systemctl reload systemd-networkd`）を実行します。まずすべてのファイルがチェックされます。どれかのファイルに問題があれば、すべての問題が `file:line: message` の形で表示され、以前のネットワーク設定が有効なまま残ります。[networkctl](cmd-networkctl.md) を参照してください。

## ファイルの適用規則 {#how-files-apply}

- ファイルは名前の辞書順に読み込まれます。順序を制御するには、`10-eth1.network` のように名前を数字で始めます。
- 各インターフェースは、`[Match]` セクションが一致する最初のファイルで設定されます。そのインターフェースについて、後から一致するファイルは無視されます。
- どのファイルにも一致しないインターフェースは管理対象外で、アドレスなしでダウンしたままです。
- `lo` には常に `127.0.0.1/8` と `::1/128` があります。ループバックアドレスは `lo` 用のファイルで追加してください。

## 例 {#example}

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

|キー|意味|
|---|---|
|`Name=`|スペース区切りのインターフェース名。`*` は任意の文字列、`?` は 1 文字に一致します。`Name=` を複数行書くとリストに追加され、空の `Name=` でリストを消去します。|

すべてのファイルに `Name=` が必要です。否定パターン（`!eth1`）と `[…]` の文字クラスはサポートされていないため、名前を列挙してください。`MACAddress=` や `Driver=` などほかの一致キーもサポートされていません。

## [Network] {#network}

|キー|意味|
|---|---|
|`Address=`|プレフィックス長付きのアドレス（例: `212.103.28.49/31`）。複数のアドレスにはキーを繰り返します。長さがなければ IPv4 は /32、IPv6 は /128 になります。空の `Address=` でリストを消去します。|
|`Description=`|受け付けるが無視されます。|

サポートされていないもの: `Gateway=`、`DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、VLAN・ブリッジ・ボンディング・VRF・トンネルのキー、LLDP など。キャリアのあるインターフェースには、IPv6 のリンクローカルアドレスが常にあります。

## [Link] {#link}

|キー|意味|
|---|---|
|`MTUBytes=` または `MTU=`|MTU（バイト）。68〜65535。既定値は 1500。|
|`ActivationPolicy=`|`up` または `always-up` でインターフェースをアップします（既定）。`down` または `always-down` で管理上ダウンのままにします。|
|`RequiredForOnline=`|受け付けるが無視されます。|

`ActivationPolicy=manual` と `bound`、`MACAddress=` などほかのリンクキーはサポートされていません。

## サポートされていないセクション {#sections-not-supported}

`[Address]`、`[Route]`、`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]`、`[LLDP]`。アドレスはそれぞれ `[Network]` の `Address=` キーとして書いてください。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
Gateway=213.187.63.48
```

上の例は `Gateway=` があるため拒否されます。代わりに BIRD の static 経路か BGP を使ってください。
