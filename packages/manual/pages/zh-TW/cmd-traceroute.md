---
title: traceroute
section: Command reference
order: 6
topics: traceroute, traceroute6
---
`traceroute` 顯示通往某位址路徑上的每台路由器，每一跳附三次來回時間。

```help traceroute
Usage: traceroute [-4|-6] [-n] [-m MAX] ADDRESS
Show the forwarding path to ADDRESS (at most MAX hops, default 30).
  -n  print addresses only
```

```help traceroute6
Usage: traceroute6 [-n] [-m MAX] ADDRESS
The same as traceroute -6.
```

`* * *` 表示該跳沒有回應。路徑停在一台沒有路由的路由器時，該行以 `!N` 結尾。選項 `-I`、`-T` 和 `-U` 會被接受但忽略。

```text
root@br1:~# traceroute 212.103.174.1
root@br1:~# traceroute -n 2a00:9e8:20ae::1
```
