---
title: vendor-x と linux-bird の比較
section: vendor-x reference
order: 5
topics: vx-differences
---
2 つのパーソナリティは同じネットワークモデルにコンパイルされるため、vx-edge と linux-bird ルーターは実際のルーターと同じように OSPF と BGP で相互接続できます。違うのは設定方法といくつかの既定値です。

## 対照表 {#side-by-side}

| |linux-bird|vendor-x|
|---|---|---|
|ログイン|bash 風のシェル、`root@r1:~#`|CLI、`noc@r3>`|
|アドレス|`/etc/systemd/network/*.network`、`networkctl reload`|`set interfaces … family inet address`|
|ルーティング|`/etc/bird/bird.conf`、`birdc configure`|`set routing-options …`、`set protocols …`、`commit`|
|適用|ファイルごとに個別。壊れたファイルは拒否|すべてを 1 回の `commit` で。壊れた候補設定は拒否|
|取り消し|ファイルを編集して元に戻す|`rollback N`、`commit confirmed`|
|ループバック|`lo`|`lo0`（OSPF では `lo0.0`）|
|ポート|`eth1` …|`xe-0/0/0` …、`et-0/0/48` …|
|ポリシーなしの eBGP|送受信とも何もなし（RFC 8212）|送受信とも何もなし|
|ポリシーなしの iBGP|BIRD では各チャネルに `import`/`export` が必要|すべて受信、BGP 経路を送信|
|next hop self|チャネル内の `next hop self`|エクスポートポリシー内の `then next-hop self`|
|OSPF の既定コスト|10|1|
|表示|`birdc show protocols`、`birdc show route`|`show bgp summary`、`show route`|

## 書き換え {#translating}

BIRD のセッションと、それに相当する vendor-x の設定です。

```text
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter announce; };
}
```

```vendorx
set routing-options autonomous-system 64512
set routing-options static route 203.0.113.0/24 discard
set policy-options policy-statement accept-all then accept
set policy-options policy-statement announce term own from protocol static
set policy-options policy-statement announce term own then accept
set policy-options policy-statement announce then reject
set protocols bgp group upstream-a type external
set protocols bgp group upstream-a peer-as 64600
set protocols bgp group upstream-a import accept-all
set protocols bgp group upstream-a export announce
set protocols bgp group upstream-a neighbor 198.51.100.0
```

## ゲームと実際の vendor-x の違い {#where-the-game-differs-from-real-vendor-x}

- `commit confirmed N` は分ではなく、ゲーム内の営業日で数えます。最終日の終わりまでに `commit` で確定してください。そうしないと翌朝ロールバックされます。
- 1 回目が確定する前に 2 回目の `commit confirmed` を行うと新しい期限が設定され、その後のロールバックは 1 commit 分しか戻りません。戻る先は、まだ確定していない 1 回目の `commit confirmed` の設定であり、その前の設定ではありません。次の confirmed の変更を始める前に、`commit` で確定させてください。
- `interfaces` ステートメントが 1 つもないポートはダウンしています。実機では、未設定のポートは管理上アップしています。
- 論理ユニットは 0 だけです。VLAN、集約インターフェース、ほかのユニットはサポートされていません。
- 各ネイバーは自分のアドレスのファミリーだけを運びます。IPv4 のネイバーは IPv4 の経路を、IPv6 のネイバーは IPv6 の経路を運びます。`family` ステートメントがネイバーのファミリーを含まないグループでは、そのネイバーに経路が渡りません。
- internal グループのエクスポートチェーンのどの term にある `then next-hop self` も、そのグループがエクスポートするすべての経路に適用されます。
- `next policy`、`community set`、route-filter リスト、aggregate 経路と generated 経路、OSPF のエクスポートと IS-IS、MPLS、ファイアウォールフィルター、その他のシステム設定はサポートされていません。試すと CLI がそう表示します。
- AS path の正規表現が理解するのは AS 番号、`.`、`.*` だけで、パス全体に対して照合されます。
- `start shell` はありません。代わりに `file edit` でゲームのエディタにファイルを開きます。`save` は波括弧形式ではなく `set` コマンドを書き出し、`load` は set 形式のファイル（`load set FILE`）だけを読み込みます。`load merge`、`load override`、`load set terminal` はサポートされていません。
- `insert`、`rename`、`annotate`、`deactivate`、共有/プライベート設定データベースはありません。全員が 1 つの候補設定を編集します。
- パケットカウンター、タイマー、`Last Up/Dwn` はモデル化されていません。
