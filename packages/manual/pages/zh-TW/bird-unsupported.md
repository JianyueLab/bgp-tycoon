---
title: 不支援的 BIRD 功能
section: BIRD reference
order: 5
topics: bird-unsupported
---
真正的 BIRD 2 能做的遠比遊戲模擬的多。遊戲遇到下列功能時，會拒絕整份設定，訊息以 `not supported by the game` 結尾，先前的設定則繼續執行。這絕不是你檔案中的語法錯誤，而是遊戲的限制。

```bird unsupported
protocol rpki {
  roa4 { table r4; };
}
```

## 頂層 {#top-level}

ROA 表（`roa4`、`roa6`）、其他路由表（`ipv4 table`、`ipv6 table`）、`attribute`、`eval`、`hostname`、`mrtdump`、`graceful restart`、`cli`、`threads`、MPLS、VPN 與 flowspec 表、`router id from`，以及 `include` 樣式中的 `[ ]` 字元類別。

## 協定 {#protocols}

`rpki`、`rip`、`babel`、`bfd`、`pipe`、`radv`、`mrt`、`perf`、`aggregator`、`l3vpn` 和 `bmp` 協定。VPN、flowspec、MPLS 及其他非 unicast 的 channel。任何協定中的 `vrf` 和 `disabled`。

各個支援的協定會拒絕哪些選項，請參閱[協定](bird-protocols.md)與 [BGP](bird-bgp.md#not-supported)。

## 過濾器 {#filters}

- 屬性：`bgp_large_community`、`bgp_ext_community`、`bgp_next_hop`、`bgp_origin`、`bgp_atomic_aggr`、`bgp_aggregator`、`bgp_originator_id`、`bgp_cluster_list`、`bgp_otc`、`preference`、`gw`、`dest`、`ifname`、`ifindex`、`from`、`scope`、`weight`、`igp_metric`、`ospf_metric1`、`ospf_metric2`、`ospf_tag`、`ospf_router_id`、`krt_prefsrc`、`krt_metric`、`krt_realm`、`mpls_label`。
- 運算：`roa_check`、`aspa_check`、`defined`、`unset`、`net.len` 及其他 `net.` 存取子、`bgp_path.len` 及 `prepend` 以外的其他路徑方法、`-empty-`、community 萬用字元與範圍、large community、AS path 集合與範圍、BIRD 1 的路徑遮罩（`/ … /`）。
- 語言：區域變數、函式參數、`case`、`for`、遞迴、常數運算式和字串常數。

## RPKI {#rpki}

遊戲不在 BIRD 中執行 RPKI 驗證器，所以 `roa_check` 和 `protocol rpki` 會被拒絕。RPKI 是什麼，請參閱 [RPKI](rpki.md)。
