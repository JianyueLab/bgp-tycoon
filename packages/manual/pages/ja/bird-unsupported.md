---
title: サポートされていない BIRD の機能
section: BIRD reference
order: 6
topics: bird-unsupported
---
実際の BIRD 2 は、ゲームがモデル化しているよりはるかに多くのことができます。ゲームがこうした機能に出会うと、`not supported by the game` で終わるメッセージとともに設定全体を拒否し、以前の設定で動作を続けます。これはファイルの構文エラーではなく、ゲームの制限です。

```bird unsupported
protocol babel mesh {
  interface "eth3";
}
```

## トップレベル {#top-level}

`master4`、`master6`、ROA テーブル以外のルーティングテーブル（`ipv4 table`、`ipv6 table`）、`attribute`、`eval`、`hostname`、`mrtdump`、`graceful restart`、`cli`、`threads`、MPLS・VPN・flowspec のテーブル、`router id from`、`include` のパターンでの `[ ]` 文字クラス。

## プロトコル {#protocols}

`rip`、`babel`、`bfd`、`pipe`、`radv`、`mrt`、`perf`、`aggregator`、`l3vpn`、`bmp` の各プロトコル。VPN、flowspec、MPLS などのユニキャスト以外のチャネル。あらゆるプロトコルでの `vrf` と `disabled`。

サポートされている各プロトコルが拒否するオプションについては、[プロトコル](bird-protocols.md) と [BGP](bird-bgp.md#not-supported) を参照してください。

## フィルター {#filters}

- 属性: `bgp_ext_community`、`bgp_next_hop`、`bgp_origin`、`bgp_atomic_aggr`、`bgp_aggregator`、`bgp_originator_id`、`bgp_cluster_list`、`bgp_otc`、`preference`、`gw`、`dest`、`ifname`、`ifindex`、`from`、`scope`、`weight`、`igp_metric`、`ospf_metric1`、`ospf_metric2`、`ospf_tag`、`ospf_router_id`、`krt_prefsrc`、`krt_metric`、`krt_realm`、`mpls_label`。
- 操作: `aspa_check`、`defined`、`unset`、`net.len` などの `net.` アクセサー、`prepend` 以外の `bgp_path.len` などのパスメソッド、`-empty-`、標準 community のワイルドカード、community の範囲、AS path のセットと範囲、BIRD 1 のパスマスク（`/ … /`）。
- 言語: ローカル変数、関数の引数、`case`、`for`、再帰、定数式、文字列定数。

## RPKI {#rpki}

ROA テーブル、`protocol rpki`、`roa_check` は使えます。[BIRD の RPKI](bird-rpki.md) を参照してください。拒否されるのは、`remote` でのキャッシュサーバーのホスト名（アドレスを書いてください）、`transport ssh`、TCP-MD5 認証、`ignore max length`、ROA チャネルのフィルター、`net` 以外のプレフィックスを渡す `roa_check` です。
