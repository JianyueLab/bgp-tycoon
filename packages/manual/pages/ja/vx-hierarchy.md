---
title: vendor-x の設定階層
section: vendor-x reference
order: 2
topics: vx-config, set, interfaces, routing-options, protocols
---
vendor-x の設定は、ステートメントのツリーです。`show` は波括弧付きで表示し、`show | display set` は同じツリーをリーフごとに 1 つの `set` コマンドとして表示します。このページ群の例はすべて、設定モードで 1 つずつ入力してから `commit` できる `set` コマンドの並びです。

## 最上位 {#the-top-level}

|ステートメント|用途|
|---|---|
|`system host-name NAME`|プロンプトと `show version` のホスト名|
|`interfaces`|ポート、ユニット、アドレス|
|`routing-options`|ルーター ID、AS 番号、static 経路|
|`protocols`|`ospf`、`ospf3`、`bgp`|
|`policy-options`|プレフィックスリスト、community、AS path、ルーティングポリシー。[vendor-x のルーティングポリシー](vx-policy.md) を参照|

## インターフェース {#interfaces}

物理ポートは種類と位置で名前が付いています。`xe-0/0/0`〜`xe-0/0/47` は [vx-edge](ds-vx-edge.md) の SFP+ ポート、`et-0/0/48`〜`et-0/0/53` は QSFP28 ポートです。`lo0` はループバックです。アドレスは論理ユニット 0 に、ファミリーごとに設定します。

```vendorx
set interfaces xe-0/0/0 description "Bastion IP Transit"
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces xe-0/0/0 unit 0 family inet6 address 2a00:9e8:11c::31/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set interfaces lo0 unit 0 family inet6 address 2a0e:b7c0:100::3/128
```

|ステートメント|意味|
|---|---|
|`interfaces IF unit 0 family inet address A/LEN`|サブネット長付きの IPv4 アドレス（ホスト部あり）|
|`interfaces IF unit 0 family inet6 address A/LEN`|IPv6 アドレス|
|`interfaces IF mtu N`|14 バイトの Ethernet ヘッダーを含むメディア MTU。`mtu 9014` で IP MTU は 9000 になります。指定しなければ IP MTU は 1500|
|`interfaces IF disable`|管理上ダウン|
|`interfaces IF description TEXT`|メモ。スペースを含むときは引用符で囲みます|

ゲームに存在するのはユニット 0 だけです。`interfaces` ステートメントがまったくないポートはダウンしています（[違い](vx-differences.md) を参照）。

## ルーティングオプション {#routing-options}

```vendorx
set routing-options router-id 185.232.112.3
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set routing-options static route 212.103.174.128/25 next-hop 212.103.28.48
set routing-options rib inet6.0 static route 2a0e:b7c0:100::/48 discard
```

|ステートメント|意味|
|---|---|
|`router-id A.B.C.D`|OSPF と BGP での識別子。なければ `lo0` の最初の IPv4 アドレス、それもなければ設定済みで最も小さい IPv4 アドレス|
|`autonomous-system N`|自社の AS 番号。BGP グループにネイバーができた時点で必須|
|`static route P next-hop A`|直結サブネット上のゲートウェイを経由する IPv4 の static 経路|
|`static route P discard`|黙って捨てる。集約プレフィックスを発信する一般的な方法|
|`static route P reject`|捨てて "unreachable" を返す|
|`rib inet6.0 static route P …`|IPv6 の static 経路。選択肢は同じ|

`next-hop`、`discard`、`reject` は互いに置き換わります。1 つを設定するとほかは削除されます。

## OSPF {#ospf}

`protocols ospf` は IPv4 を、`protocols ospf3` は IPv6 を運びます。エリアは数値でもドット区切りでも書けます（`0` は `0.0.0.0`）。インターフェースはユニット付きで名前が付き、`xe-0/0/2` は `xe-0/0/2.0` を意味します。

```vendorx
set interfaces xe-0/0/2 unit 0 family inet address 10.0.13.1/31
set interfaces xe-0/0/2 unit 0 family inet6 address fd00:13::1/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set protocols ospf area 0 interface xe-0/0/2
set protocols ospf area 0 interface lo0 passive
set protocols ospf3 area 0 interface xe-0/0/2 metric 10
```

|ステートメント|意味|
|---|---|
|`area ID interface IF`|そのエリアでインターフェースに OSPF を動かす|
|`… metric N`|インターフェースのコスト。既定値は 1（`lo0` では 0）|
|`… passive`|隣接関係を作らずにインターフェースのサブネットを広報する|

BIRD の既定コストは 10 です。vx-edge と linux-bird ルーターが同じネットワークにある場合は、両者が経路について合意するよう、vx-edge に `metric 10` を設定してください（または BIRD 側で `cost` を設定します）。[OSPF](ospf.md) を参照してください。

## BGP {#bgp}

セッションはグループにまとめます。グループには種類があり、その設定はグループ内のすべてのネイバーに適用されます。ネイバーごとに `peer-as`、`local-address`、`import`、`export` を上書きできます。

```vendorx
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement from-upstream then accept
set policy-options policy-statement to-upstream term own from protocol static
set policy-options policy-statement to-upstream term own then accept
set policy-options policy-statement to-upstream then reject
set policy-options policy-statement next-hop-self then next-hop self
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import from-upstream
set protocols bgp group bit export to-upstream
set protocols bgp group bit neighbor 212.103.28.48
set protocols bgp group core type internal
set protocols bgp group core local-address 185.232.112.3
set protocols bgp group core export next-hop-self
set protocols bgp group core neighbor 185.232.112.1
set protocols bgp group core neighbor 185.232.112.2
```

|ステートメント|意味|
|---|---|
|`group G type T`|`external`（eBGP）または `internal`（iBGP）。必須|
|`peer-as N`|ネイバーの AS。external グループでは必須。internal グループは自社の AS を使います|
|`neighbor A`|ネイバーアドレスごとに 1 セッション。アドレスのファミリー（IPv4 または IPv6）を運びます|
|`local-address A`|セッションの送信元アドレス。ループバック間の iBGP では自分のループバック|
|`import P` / `import [ P1 P2 ]`|インポートポリシーチェーン|
|`export P` / `export [ P1 P2 ]`|エクスポートポリシーチェーン|
|`multihop`|eBGP ネイバーが直結されていない|
|`cluster A.B.C.D`|internal グループのみ。このルーターがグループのネイバーに経路をリフレクトする（ルートリフレクター）|
|`family inet unicast`、`family inet6 unicast`|グループをこれらのファミリーに限定する|
|`family inet unicast prefix-limit maximum N`|各ネイバーがそのファミリーで送ってくるプレフィックスを、隠れた経路も含めて数える。N を超えてもそれだけでは何も変わらない|
|`family inet unicast prefix-limit teardown`|N を超えるとセッションを閉じる。`show bgp summary` では `Idle` になり、flap（フラップ）が 1 回数えられる。少し後に再確立される。ゲームではそれは翌朝で、ネイバーがまだ送りすぎていれば、また閉じて flap がもう 1 回数えられる。セッションの設定を変えるコミットがあればすぐに戻る|
|`family inet unicast prefix-limit teardown idle-timeout M`|同じだが、M 分後（1–2400）にセッションが戻る。ゲームの 1 日は 1440 分として数える|
|`family inet unicast prefix-limit teardown idle-timeout forever`|コミットがあっても、`clear bgp neighbor ADDRESS` までセッションは閉じたまま|
|`family inet unicast prefix-limit teardown P`|P（1–100）は、Junos が警告を記録し始める N に対する割合。`teardown 80 idle-timeout 30;` のように残りと 1 行で表示される。それ以外は何も変えない|
|`description TEXT`|メモ|

`set … import P` は P をチェーンの末尾に追加するもので、既存のものを置き換えません。チェーンからポリシーを外すには `delete … import OLD` を使い、`show` で確認してください。

ポリシーがまったくない場合、**external** グループは何も受け入れず、何も広報しません。**internal** グループはすべてを受け入れ、使っている BGP 経路を広報します。チェーンの評価方法は [ルーティングポリシー](vx-policy.md) のページにあります。
