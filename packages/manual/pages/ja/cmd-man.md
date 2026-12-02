---
title: man
section: Command reference
order: 12
topics: man
---
`man TOPIC` は、このマニュアルのページをターミナルのページャーに表示します。

```help man
Usage: man TOPIC
Show the manual page for TOPIC, e.g. man birdc, man bird-bgp, man ospf.
In the pager: space next page, b previous page, / search, n next match, q quit.
```

各ページには自分のトピックが記載されており、すべてのコマンド名もトピックです。`COMMAND --help` は、ページャーを開かずにコマンドの短い概要を表示します。[マニュアルアプリ](app-manual.md) では、同じページを検索やリンク付きで読めます。

便利なトピック:

|トピック|ページ|
|---|---|
|`bird`|[BIRD の設定](bird-overview.md)|
|`bird-bgp`|[BIRD の BGP](bird-bgp.md)|
|`bird-filters`|[フィルター](bird-filters.md)|
|`networkd`|[systemd-networkd](networkd.md)|
|`bgp`、`ospf`、`ibgp`|[概念](bgp.md)|
|`optics`、`cabling`、`power`|[データセンター](dc-optics.md)|
