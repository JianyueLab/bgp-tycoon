---
title: サポートされていない BIRD の機能
section: BIRD reference
order: 5
topics: bird-unsupported
---
実際の BIRD 2 は、ゲームがモデル化しているよりはるかに多くのことができます。ゲームがこうした機能に出会うと、`not supported by the game` で終わるメッセージとともに設定全体を拒否し、以前の設定で動作を続けます。これはファイルの構文エラーではなく、ゲームの制限です。

```bird unsupported
protocol rpki {
  roa4 { table r4; };
}
```

## トップレベル {#top-level}

ROA テーブル（`roa4`、`roa6`）、ほかのルーティングテーブル（`ipv4 table`、`ipv6 table`）、`attribute`、`eval`、`hostname`、`mrtdump`、`graceful restart`、`cli`、`threads`、MPLS・VPN・flowspec のテーブル、`router id from`、`include` のパターンでの `[ ]` 文字クラス。

## プロトコル {#protocols}

`rpki`、`rip`、`babel`、`bfd`、`pipe`、`radv`、`mrt`、`perf`、`aggregator`、`l3vpn`、`bmp` の各プロトコル。VPN、flowspec、MPLS などのユニキャスト以外のチャネル。あらゆるプロトコルでの `vrf` と `disabled`。

サポートされている各プロトコルが拒否するオプションについては、[プロトコル](bird-protocols.md) と [BGP](bird-bgp.md#not-supported) を参照してください。

## フィルター {#filters}

- 属性: `bgp_large_community`、`bgp_ext_community`、`bgp_next_hop`、`bgp_origin`、`bgp_atomic_aggr`、`bgp_aggregator`、`bgp_originator_id`、`bgp_cluster_list`、`bgp_otc`、`preference`、`gw`、`dest`、`ifname`、`ifindex`、`from`、`scope`、`weight`、`igp_metric`、`ospf_metric1`、`ospf_metric2`、`ospf_tag`、`ospf_router_id`、`krt_prefsrc`、`krt_metric`、`krt_realm`、`mpls_label`。
- 操作: `roa_check`、`aspa_check`、`defined`、`unset`、`net.len` などの `net.` アクセサー、`prepend` 以外の `bgp_path.len` などのパスメソッド、`-empty-`、community のワイルドカードと範囲、large community、AS path のセットと範囲、BIRD 1 のパスマスク（`/ … /`）。
- 言語: ローカル変数、関数の引数、`case`、`for`、再帰、定数式、文字列定数。

## RPKI {#rpki}

ゲームは BIRD で RPKI バリデーターを動かさないため、`roa_check` と `protocol rpki` は拒否されます。RPKI（経路の発信元を検証する仕組み）については [RPKI](rpki.md) を参照してください。
