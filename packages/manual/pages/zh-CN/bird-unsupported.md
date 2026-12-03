---
title: 不支持的 BIRD 功能
section: BIRD reference
order: 6
topics: bird-unsupported
---
真实的 BIRD 2 能做的远比游戏建模的多。游戏遇到下列功能时，会以 `not supported by the game` 结尾的信息拒绝整个配置，之前的配置继续运行。这绝不是你文件中的语法错误，而是游戏的限制。

```bird unsupported
protocol babel mesh {
  interface "eth3";
}
```

## 顶层 {#top-level}

`master4`、`master6` 和 ROA 表以外的路由表（`ipv4 table`、`ipv6 table`）、`attribute`、`eval`、`hostname`、`mrtdump`、`graceful restart`、`cli`、`threads`、MPLS、VPN 和 flowspec 表、`router id from`，以及 `include` 模式中的 `[ ]` 字符类。

## 协议 {#protocols}

`rip`、`babel`、`bfd`、`pipe`、`radv`、`mrt`、`perf`、`aggregator`、`l3vpn` 和 `bmp` 协议。VPN、flowspec、MPLS 及其他非单播 channel。任何协议中的 `vrf` 和 `disabled`。

各个受支持协议会拒绝哪些选项，参见[协议](bird-protocols.md)和 [BGP](bird-bgp.md#not-supported)。

## 过滤器 {#filters}

- 属性：`bgp_ext_community`、`bgp_next_hop`、`bgp_origin`、`bgp_atomic_aggr`、`bgp_aggregator`、`bgp_originator_id`、`bgp_cluster_list`、`bgp_otc`、`preference`、`gw`、`dest`、`ifname`、`ifindex`、`from`、`scope`、`weight`、`igp_metric`、`ospf_metric1`、`ospf_metric2`、`ospf_tag`、`ospf_router_id`、`krt_prefsrc`、`krt_metric`、`krt_realm`、`mpls_label`。
- 操作：`aspa_check`、`defined`、`unset`、`net.len` 及其他 `net.` 访问器、`bgp_path.len` 及除 `prepend` 以外的其他路径方法、`-empty-`、标准 community 中的通配符、community 范围、AS path 集合和范围、BIRD 1 的路径掩码（`/ … /`）。
- 语言：局部变量、函数参数、`case`、`for`、递归、常量表达式和字符串常量。

## RPKI {#rpki}

ROA 表、`protocol rpki` 和 `roa_check` 都可以使用，参见 [BIRD 中的 RPKI](bird-rpki.md)。会被拒绝的有：`remote` 中的缓存服务器主机名（请写地址）、`transport ssh`、TCP-MD5 认证、`ignore max length`、ROA channel 上的过滤器，以及前缀不是 `net` 的 `roa_check`。
