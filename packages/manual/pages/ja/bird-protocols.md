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

フィルターを取るのは BGP のチャネルだけです。`direct`、`static`、`ospf` のチャネルでは `all` と `none` だけが使えます。`table master4;` と `table master6;` は受け付けますが、ほかのテーブルはサポートされていません。

## device {#device}

```bird
protocol device {}
```

カーネルからインターフェースの一覧を読み込みます。実際の BIRD では必要です。ゲームではどんなオプション（`scan time`、`interface`）付きでも受け付け、オプションは無視します。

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
```

実際の BIRD では、kernel プロトコルが経路を Linux のルーティングテーブルにコピーします。ゲームではルーターは常に BIRD の最適経路に沿って転送するため、`protocol kernel` は受け付けられますが効果はありません。オプション（`persist`、`scan time`、`learn`、`merge paths`、`metric`）は無視されます。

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
|`route P blackhole;`|トラフィックを黙って捨てます|
|`route P unreachable;`|トラフィックを捨て、ICMP unreachable を返します|
|`route P prohibit;`|`unreachable` として扱われます|

static プロトコルが運ぶのは 1 つのアドレスファミリーです。ファミリーはチャネルで決まり、チャネルがなければ経路から決まります。別のファミリーの経路はエラーになるため、IPv6 には 2 つ目の static プロトコルを使ってください。サポートされていないもの: `via "eth1"`（インターフェース経路）、複数の `via`（マルチパス）、`recursive`、`{ … }` による経路ごとの属性、`igp table`。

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
  - `type`、`hello`、`dead`、`retransmit`、`wait`、`priority` などのタイマー系オプションは受け付けますが無視されます。
- 前のパターンやエリアにすでに一致したインターフェースは、最初の一致が有効です。
- インポートフィルターは `all` のみです。エクスポートフィルターは `none` のみで、ほかの経路を OSPF に再配布することはサポートされていません。ループバックとリンクのプレフィックスは OSPF で、それ以外はすべて BGP で運んでください。

OSPF の経路は BIRD のテーブルに入るため、BGP のエクスポートフィルターで `source = RTS_OSPF` により選択できます。

サポートされていないもの: 認証、BFD、`neighbors` リスト、仮想リンク、stub エリアと NSSA エリア、`stubnet`、`networks` ブロック、`external` ブロック。
