---
title: man
section: Command reference
order: 12
topics: man
---
`man TOPIC` 會在終端機分頁器中顯示本手冊的一頁。

```help man
Usage: man TOPIC
Show the manual page for TOPIC, e.g. man birdc, man bird-bgp, man ospf.
In the pager: space next page, b previous page, / search, n next match, q quit.
```

每一頁都列有它的主題；所有指令名稱都是主題。`COMMAND --help` 會印出指令的簡短說明，不開啟分頁器。[手冊應用程式](app-manual.md)也會顯示同樣的頁面，並提供搜尋和連結。

一些實用的主題：

|主題|頁面|
|---|---|
|`bird`|[BIRD 設定](bird-overview.md)|
|`bird-bgp`|[BIRD 中的 BGP](bird-bgp.md)|
|`bird-filters`|[過濾器](bird-filters.md)|
|`networkd`|[systemd-networkd](networkd.md)|
|`bgp`、`ospf`、`ibgp`|[概念](bgp.md)|
|`optics`、`cabling`、`power`|[資料中心](dc-optics.md)|
