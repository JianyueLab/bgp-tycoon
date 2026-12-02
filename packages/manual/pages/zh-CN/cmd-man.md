---
title: man
section: Command reference
order: 12
topics: man
---
`man TOPIC` 在终端分页器中显示本手册的某一页。

```help man
Usage: man TOPIC
Show the manual page for TOPIC, e.g. man birdc, man bird-bgp, man ospf.
In the pager: space next page, b previous page, / search, n next match, q quit.
```

每个页面都列出其主题；所有命令名都是主题。`COMMAND --help` 输出命令的简短说明，不打开分页器。[手册应用](app-manual.md)显示同样的页面，并支持搜索和链接。

一些常用主题：

|主题|页面|
|---|---|
|`bird`|[BIRD 配置](bird-overview.md)|
|`bird-bgp`|[BIRD 中的 BGP](bird-bgp.md)|
|`bird-filters`|[过滤器](bird-filters.md)|
|`networkd`|[systemd-networkd](networkd.md)|
|`bgp`、`ospf`、`ibgp`|[概念](bgp.md)|
|`optics`、`cabling`、`power`|[数据中心](dc-optics.md)|
