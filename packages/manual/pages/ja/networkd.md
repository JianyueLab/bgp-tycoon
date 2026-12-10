---
title: systemd-networkd の設定
section: networkd reference
order: 1
topics: networkd, systemd.network, systemd-networkd
---
`linux-bird` ルーターでは、インターフェースのアドレス、MTU、管理状態、VLAN、ボンディングは systemd-networkd が決めます。ファイルは `/etc/systemd/network/*.network` と `*.netdev` です。カーネルに static 経路を入れることもできます（`Gateway=`、`[Route]`）。動的ルーティング（OSPF と BGP）は [BIRD](bird-overview.md) に書きます。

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
|`Address=`|プレフィックス長付きのアドレス（例: `212.103.28.49/31`）。複数のアドレスにはキーを繰り返します。長さがなければ IPv4 は /32、IPv6 は /128 です。空の `Address=` は一覧を消します。|
|`Gateway=`|そのアドレスを通るデフォルト経路（ファミリーに応じて `0.0.0.0/0` か `::/0`）。両方のファミリーに繰り返して書きます。|
|`VLAN=`|`.netdev` ファイルが定義する VLAN をこのインターフェース上に作ります。複数の VLAN には繰り返します。|
|`Bond=`|このインターフェースを、`.netdev` ファイルが定義するボンディングのメンバーにします。メンバーは自分のアドレスを持ちません。|
|`Description=`|受け付けて無視します。|

サポートされていないもの: `DNS=`、`Domains=`、`DHCP=`、`IPv6AcceptRA=`、`LinkLocalAddressing=`、`IPForward=`、ブリッジ・VRF・トンネルのキー、LLDP など、そして `Gateway=_dhcp4` と `_ipv6ra`。キャリアのあるインターフェースには、IPv6 のリンクローカルアドレスが常にあります。

## [Address] {#address}

`[Address]` セクションはそれぞれ、`[Network]` と同じ書き方の `Address=` でアドレスを 1 つ追加します。ほかのキー（`Peer=`、`Scope=`、`PreferredLifetime=` など）はサポートされていません。

## [Route] {#route}

`[Route]` セクションはそれぞれ、インターフェースにカーネルの経路を 1 つ入れます（`ip route` では `proto static`）。

|キー|意味|
|---|---|
|`Destination=`|プレフィックス。なければ、ゲートウェイのファミリーのデフォルト経路。|
|`Gateway=`|直結ネットワーク上のネクストホップ。なければ、経路はインターフェースから直接出ます。|
|`Metric=`|メトリック。既定値は IPv4 で 0、IPv6 で 1024。メトリックが低ければ BIRD の経路（`metric 32`）に勝ちます。|

セクションには `Destination=` か `Gateway=` が必要です。ほかの経路のキーはサポートされていません。`ip route` で追加した経路は networkd の reload で消えますが、これらは残ります。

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

|キー|意味|
|---|---|
|`MTUBytes=` または `MTU=`|MTU（バイト）。68〜65535。既定値は 1500。|
|`ActivationPolicy=`|`up` または `always-up` でインターフェースをアップします（既定）。`down` または `always-down` で管理上ダウンのままにします。|
|`RequiredForOnline=`|受け付けるが無視されます。|

`ActivationPolicy=manual` と `bound`、`MACAddress=` などほかのリンクキーはサポートされていません。

## VLAN とボンディング {#vlans-and-bonds}

`.netdev` ファイルは仮想インターフェースを作ります。`[NetDev]` で `Name=` と `Kind=` を決めます: `vlan`（`[VLAN]` の `Id=`、0〜4094）か `bond`（`[Bond]` の `Mode=`: 既定の `balance-rr`、`active-backup`、`balance-xor`、`broadcast`、`802.3ad`、`balance-tlb`、`balance-alb`）。VLAN は、親の `.network` ファイルが `VLAN=` でその名前を書いたときに生まれます。ボンディングは、`.network` ファイルに `Bond=` と書いたインターフェースを束ねます。新しいインターフェースは専用の `.network` ファイルで設定してください。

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

`ip link` は VLAN を `eth1.100@eth1`、ボンディングを `MASTER` 付き、そのメンバーを `SLAVE` と `master bond0` 付きで表示し、`networkctl` は種類を一覧します。どの `.netdev` ファイルも定義していない名前を `VLAN=` や `Bond=` に書くと、エラー `VLAN= 'x': no .netdev file defines it` になります。VLAN とボンディングは 2 台のルーターを結ぶケーブル上で動きます。スイッチにつないだポートではキャリアがありません。ほかの種類（`bridge`、`vxlan`、`wireguard` など）はサポートされていません。

## サポートされていないセクション {#sections-not-supported}

`[RoutingPolicyRule]`、`[DHCP]`、`[DHCPv4]`、`[DHCPv6]`、`[DHCPServer]`、`[IPv6AcceptRA]`、`[IPv6SendRA]`、`[Neighbor]`、`[Bridge]`、`[BridgeVLAN]`、`[CAN]`、`[QDisc]`、`[NextHop]`、`[SR-IOV]`、`[LLDP]`。

```networkd 30-eth2.network unsupported
[Match]
Name=eth2

[Network]
Address=213.187.63.49/31
DHCP=yes
```

上の例は `DHCP=` があるため拒否されます。ゲームには DHCP がありません。アドレスはそれぞれ `Address=` で書いてください。
