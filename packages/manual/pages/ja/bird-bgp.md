---
title: BIRD の BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
BGP のネイバーは、1 つにつき 1 つの protocol ブロックです。BGP の仕組みについては [BGP](bgp.md) を参照してください。

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## オプション {#options}

|オプション|意味|
|---|---|
|`local [ADDRESS] as N;`|自社の AS 番号と、任意でセッションの送信元アドレス。必須です。|
|`neighbor ADDRESS as N;`|ネイバーのアドレスと AS。必須です。|
|`neighbor ADDRESS internal;`|iBGP（同一 AS 内の BGP）のネイバー。AS は自社と同じです。|
|`source address ADDRESS;`|セッションのローカルアドレス。iBGP ではループバックを使います。|
|`multihop [N];`|ネイバーが直結ネットワーク上にありません。|
|`direct;`|ネイバーは直結ネットワーク上になければなりません。|
|`rr client;`|この iBGP ネイバーはルートリフレクターのクライアントです。[iBGP](ibgp.md#route-reflectors) を参照してください。|

特に指定しない限り、eBGP セッションは direct、iBGP セッションは multihop です。すべての BGP プロトコルで同じローカル AS を使う必要があります。セッションのアドレスファミリーはネイバーのアドレスに従います。IPv6 のネイバーは `ipv6` チャネルを運びます。

タイマーや動作に関するオプション（`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`passive`、`ttl security`、`enable route refresh`、`interpret communities` など）は受け付けられますが無視されます。

## インポートとエクスポートの既定値 {#import-and-export-defaults}

チャネルブロックがない場合、セッションにはネイバーのアドレスファミリーのチャネルが 1 つ作られます。既定値は BIRD 2 と同じく RFC 8212 に従います。

|セッション|インポートの既定値|エクスポートの既定値|
|---|---|---|
|eBGP（異なる AS）|none|none|
|iBGP（同じ AS）|all|none|

フィルターのない eBGP セッションはアップしますが、経路を交換しません。必ず両方のフィルターを書いてください。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` はチャネルのオプションです。エクスポートするすべての経路の next hop を自分のアドレスにします。iBGP セッションでは通常これが望ましい設定です。[iBGP](ibgp.md#next-hop-self) を参照してください。チャネルの外に書くと BIRD 2 はエラーを報告します。`next hop self ebgp`、`next hop self ibgp`、`next hop address`、`next hop keep` はサポートされていません。

## テンプレート {#templates}

テンプレートには、複数のセッションで共有する設定をまとめます。プロトコルは `from` でそれを取り込みます。

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

プロトコル内のオプションは、テンプレートのオプションに追加されます。テンプレート自体も、同じ種類の別のテンプレートを `from` で使えます。

## サポートされていないもの {#not-supported}

`password`、`bfd`、コンフェデレーション、`neighbor range`（動的ネイバー）、リンクローカルのネイバー（`%eth1`）、`port`、`vrf`、`disabled`、プロトコルごとの `router id`、`default bgp_med` と `default bgp_local_pref`、経路数制限、`add paths`、`gateway`、`igp table`、ルートリフレクターのクラスタオプション。`neighbor … external`（任意のリモート AS）もサポートされていません。
