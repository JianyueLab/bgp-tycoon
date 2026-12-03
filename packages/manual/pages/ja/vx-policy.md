---
title: vendor-x のルーティングポリシー
section: vendor-x reference
order: 3
topics: policy-statement, prefix-list, route-filter, vx-policy
---
ルーティングポリシーは、BGP セッションがどの経路を受け入れ（`import`）、送り出すか（`export`）を決め、途中で属性を変更します。`policy-options` の下の名前付きリストと、term で構成されるポリシーステートメントから作ります。

## リスト {#lists}

```vendorx
set policy-options prefix-list ours 185.232.112.0/24
set policy-options prefix-list ours 2a0e:b7c0:100::/48
set policy-options community from-customers members large:207257:0:100
set policy-options community no-export-a members [ large:207257:0:666 25834:0 ]
set policy-options as-path via-a "25834 .*"
```

|ステートメント|意味|
|---|---|
|`prefix-list NAME PREFIX`|`set` のたびにプレフィックスを 1 つ追加|
|`community NAME members C`|community `ASN:value`、または large community `large:ASN:data1:data2`（RFC 8092、32 ビット ASN 用。`*` は任意の数値に一致し、`from` でのみ使えます）。メンバーが複数あると、経路はその **すべて** を持つ必要があります|
|`as-path NAME "REGEX"`|パス全体に対する AS path パターン。AS 番号、任意の 1 AS を表す `.`、任意個（0 個も可）の AS を表す `.*`。`"25834 .*"` は「AS25834 から学習した」を意味します|

## ポリシーステートメント {#policy-statements}

ポリシーは term の並びで、順に試されます。term は、`from` 条件がすべて成り立つときに一致します（`from` のない term はすべての経路に一致します）。`then` のアクションが経路を変更し、`accept` または `reject` で評価が終わります。`accept` も `reject` もなく（または `next term` 付きで）一致した term は、次の term に進みます。

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set policy-options prefix-list bogons 10.0.0.0/8
set policy-options prefix-list bogons 192.168.0.0/16
set policy-options as-path via-a "25834 .*"
set policy-options policy-statement from-a term bogons from prefix-list-filter bogons orlonger
set policy-options policy-statement from-a term bogons then reject
set policy-options policy-statement from-a term too-specific from route-filter 0.0.0.0/0 prefix-length-range /25-/32
set policy-options policy-statement from-a term too-specific then reject
set policy-options policy-statement from-a term prefer from as-path via-a
set policy-options policy-statement from-a term prefer then local-preference 150
set policy-options policy-statement from-a term prefer then accept
set policy-options policy-statement from-a then reject
set protocols bgp group a type external
set protocols bgp group a peer-as 25834
set protocols bgp group a import from-a
set protocols bgp group a neighbor 212.103.28.48
```

ポリシーの直下に書いた `from` と `then`（上の `policy-statement from-a then reject` のように）は、名前のない最後の term になります。

## 条件 {#conditions}

|`from …`|一致するもの|
|---|---|
|`protocol P`|経路の出所: `bgp`、`static`、`direct`、`ospf`、`ospf3`。複数のプロトコルは「いずれか」|
|`prefix-list NAME`|リスト内のプレフィックスそのもの|
|`prefix-list-filter NAME TYPE`|リストのプレフィックスに、一致の種類 `exact`、`orlonger`、`longer` を付けたもの|
|`route-filter PREFIX exact`|そのプレフィックスそのもの|
|`route-filter PREFIX orlonger`|それ自身か、より詳細なもの|
|`route-filter PREFIX longer`|より詳細なプレフィックスのみ|
|`route-filter PREFIX upto /N`|それ自身と、長さ N までのより詳細なもの|
|`route-filter PREFIX prefix-length-range /A-/B`|長さ A〜B のより詳細なもの|
|`community NAME`|その community を持つ（複数の名前は「いずれか」）|
|`as-path NAME`|AS path がパターンに一致する（複数の名前は「いずれか」）|

1 つの term 内のプレフィックスリストと route filter は、まとめて 1 つのプレフィックスの集合になります。そのいずれかに含まれれば経路は一致します。

## アクション {#actions}

|`then …`|効果|
|---|---|
|`accept`、`reject`|評価を終える（互いに置き換わる）|
|`next term`|次の term に進む|
|`local-preference N`|LOCAL_PREF を設定（高いほうが優先）|
|`metric N`|MED を設定|
|`community add NAME`、`community delete NAME`|community のすべてのメンバーを追加または削除|
|`as-path-prepend "N N"`|AS 番号をプリペンド（左端が先頭）|
|`next-hop self`|internal グループのエクスポートで、next hop をこのルーターに書き換える|

## チェーンと既定の動作 {#chains-and-defaults}

セッションの `import`（または `export`）には、複数のポリシーを並べられます: `import [ mark take ]`。これらは 1 つの長い term の並びとして順に試されます。どの term も経路を accept も reject もしなければ、**既定のポリシー** が決めます。インポートではすべての経路を受け入れ、エクスポートでは BGP 経路だけを広報します。

この既定の動作は、上流へのエクスポートで問題になります。次のポリシーは static 経路を広報しますが、それ以外を何も拒否しないため、学習したすべての BGP 経路が既定のポリシーまで落ちて広報されてしまいます。これは route leak（経路の漏洩）です。

```vendorx
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement leaky term own from protocol static
set policy-options policy-statement leaky term own then accept
set protocols bgp group upstream type external
set protocols bgp group upstream peer-as 25834
set protocols bgp group upstream export leaky
set protocols bgp group upstream neighbor 212.103.28.48
```

[BGP の例](vx-hierarchy.md#bgp) のように、上流と peer へのエクスポートポリシーはすべて `then reject` で終えてください。[route leak](leaks.md) も参照してください。
