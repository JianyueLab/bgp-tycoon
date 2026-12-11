---
title: BIRD のプロトコル - device、direct、kernel、static、OSPF
section: BIRD reference
order: 2
topics: bird-protocols, bird-static, bird-direct, bird-kernel, bird-ospf
---
protocol ブロックは、ルーティングプロトコルのインスタンスを開始します。

```text
protocol TYPE [NAME] [from TEMPLATE] { options }
```

名前がない場合、BIRD はインスタンスに種類と番号で名前を付けます（`device1`、`static1`、`static2` など）。名前は `birdc show protocols` で一覧できます。どのプロトコルも `description "…";` と `debug …;` を受け付けますが、無視されます。BGP には専用のページがあります: [BIRD の BGP](bird-bgp.md)。

## チャネル {#channels}

経路を運ぶプロトコルには、アドレスファミリーごとにチャネルがあります（`ipv4` と `ipv6`）。チャネルは単独（`ipv4;`）でも、オプション付きでも書けます。

```text
ipv4 {
  import all | none | filter NAME | filter { … } | where CONDITION;
  export all | none | filter NAME | filter { … } | where CONDITION;
};
```

フィルターを取るのは BGP と kernel のチャネルだけです。`direct`、`static`、`ospf` のチャネルでは `all` と `none` だけが使えます。`table master4;` と `table master6;` は受け付けますが、ほかのテーブルはサポートされていません。

## device {#device}

```bird
protocol device {}
```

カーネルからインターフェースの一覧を読み込みます。これがないと BIRD はインターフェースを 1 つも知りません。BGP セッションは `Neighbor address … not reachable` で `Idle` のままになり、OSPF はどのインターフェースでも動かず、ゲートウェイ `via` の static 経路はインストールされず、`birdc show interfaces` は空になります。オプション（`scan time`、`interface`）は受け付けますが無視されます。

## direct {#direct}

インターフェースアドレスのプレフィックスをルーティングテーブルに入れ、`source = RTS_DEVICE` でエクスポートできるようにします。

```bird
protocol direct {
  ipv4;
  ipv6;
  interface "lo", "eth*";
}
```

- `interface` がなければ、すべてのインターフェースが使われます。パターンは引用符で囲んだ文字列で、`*` は任意の文字列、`?` は 1 文字に一致します。
- 列挙したチャネルがそれぞれ使われます。`ipv4 { import none; };` でそのファミリーを無効にします。
- 否定パターン（`-"eth1"`）とプレフィックスによるパターンはサポートされていません。

## kernel {#kernel}

```bird
protocol kernel {
  ipv4 { export all; };
}

protocol kernel {
  ipv6 { export where source != RTS_DEVICE; };
}
```

kernel プロトコルは BIRD の最適経路を、ルーターが転送に使う Linux のルーティングテーブルにコピーします。入るのは `export` フィルターが受け入れた経路だけで、`ip route` では `proto bird metric 32` と表示されます。kernel プロトコルがなくても BIRD は経路の学習と広報を続けますが、ルーターはそれに沿って転送しません。

- kernel プロトコルのチャネルはちょうど 1 つです。IPv4 用と IPv6 用に 1 つずつ書いてください。
- `export` の既定値は `none` で、どんなフィルターも使えます。`import` は受け付けますが無視されます。ゲームの BIRD はカーネル自身の経路を学習しません。
- BGP か OSPF があり kernel プロトコルがない設定は警告をログに書きます。[kernel プロトコルがない場合](bird-overview.md#no-kernel-protocol) を参照してください。
- `merge paths yes [limit N];`（プロトコルまたはそのチャネルに書きます）は、BGP の最適経路を、それと同等の BGP 経路（ローカルプリファレンス、AS パス長、origin、MED、セッションの種類が同じもの）の next hop とまとめてカーネルに送ります。`ip route` には 1 本のマルチパス経路として現れます。[OSPF](ospf.md#equal-cost-paths) を参照してください。
- そのほかのオプション（`persist`、`scan time`、`learn`、`metric`）は無視されます。

## static {#static}

```bird
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
  route 212.103.174.0/24 via 212.103.28.48;
  route 198.18.99.0/24 unreachable;
}
```

|経路の種類|意味|
|---|---|
|`route P via ADDRESS;`|next hop へ転送します。next hop は直結ネットワーク上になければなりません|
|`route P via A via B weight 2;`|等コストマルチパス: トラフィックを重み（既定値 1）に応じて next hop 間で分け合います。BIRD 1 の `multipath via A via B` も使えます|
|`route P blackhole;`|トラフィックを黙って捨てます|
|`route P unreachable;`|トラフィックを捨て、ICMP unreachable を返します|
|`route P prohibit;`|`unreachable` として扱われます|

static プロトコルが運ぶのは 1 つのアドレスファミリーです。ファミリーはチャネルで決まり、チャネルがなければ経路から決まります。別のファミリーの経路はエラーになるため、IPv6 には 2 つ目の static プロトコルを使ってください。サポートされていないもの: `via "eth1"`（インターフェース経路）、`recursive`、`{ … }` による経路ごとの属性、`igp table`。

## ospf {#ospf}

```bird
protocol ospf v2 core {
  ipv4 { import all; export none; };
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol ospf v3 core6 {
  ipv6;
  area 0 {
    interface "eth3";
    interface "lo";
  };
}
```

- `ospf v2`（既定）は IPv4 を、`ospf v3` は IPv6 を運びます。別のファミリーのチャネルはサポートされていません。
- `area` には数値（`0`）またはドット区切りの ID（`0.0.0.0`）を指定します。
- `interface` には 1 つ以上のパターンを指定し、任意でブロックを付けます。
  - `cost N;` リンクのコストで、既定値は 10 です。OSPF は合計コストが最も低い経路を選びます。
  - `stub;` または `stub yes;` はインターフェースのプレフィックスを広報しますが、そのインターフェースではネイバーを作りません。`lo` は `stub no;` と書かない限り stub です。
  - `priority N;` スイッチ上の DR 選出でのルーターの優先度で、既定値は 1 です。`priority 0` は DR になりません。[OSPF](ospf.md#broadcast-segments) を参照してください。
  - `type`、`hello`、`dead`、`retransmit`、`wait` などのタイマー系オプションは受け付けますが無視されます。
  - `ecmp weight N;` 等コスト経路でのこのインターフェースの next hop の重みで、1〜256、既定値は 1 です。
  - `authentication none|simple|cryptographic;` と `password "TEXT";` で OSPF パケットを認証します。両端の種類とパスワードが同じでなければ、ネイバーは `Init` のままです。OSPFv3 に `simple` はありません。[OSPF](ospf.md#authentication) を参照してください。
- `area` ブロックが複数あり、その 1 つがエリア 0 なら、ルーターはエリア境界ルーターになり、エリア間で経路を要約します。[OSPF](ospf.md#areas) を参照してください。
- 前のパターンやエリアにすでに一致したインターフェースは、最初の一致が有効です。
- `ecmp yes|no [limit N];` 等コストマルチパスです。既定で有効で、next hop は最大 16 個です。[OSPF](ospf.md#equal-cost-paths) を参照してください。
- エリアのオプション: `stub;`、`nssa;`、`summary yes;`、`default cost N;`、`translator yes;`、そしてエリア 0 以外での `virtual link ROUTER-ID;`。[OSPF](ospf.md#stub-and-nssa-areas) を参照してください。
- インポートフィルターは `all` だけです。エクスポートフィルターは経路を OSPF へ再配布します。受け入れた static 経路と `protocol direct` のプレフィックスが外部経路（タイプ 2、メトリック 10000）になります。[OSPF](ospf.md#external-routes) を参照してください。

OSPF の経路は BIRD のテーブルに入るため、BGP のエクスポートフィルターで `source = RTS_OSPF`（エリア内）と `source = RTS_OSPF_IA`（別のエリアから）により選択できます。外部経路は `source = RTS_OSPF_EXT2` です。

サポートされていないもの: BFD、`neighbors` リスト、`stubnet`、`networks` ブロック、`external` ブロック、`default nssa`、`default cost2`、フィルターでの `ospf_metric1`・`ospf_metric2` の設定。
