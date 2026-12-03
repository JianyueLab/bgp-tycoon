---
title: traceroute
section: Command reference
order: 6
topics: traceroute, traceroute6
---
`traceroute` 显示到某个地址路径上的每台路由器，每一跳给出三次往返时间。

```help traceroute
Usage: traceroute [-4|-6] [-n] [-m MAX] ADDRESS
Show the forwarding path to ADDRESS (at most MAX hops, default 30).
  -n  print addresses only
```

```help traceroute6
Usage: traceroute6 [-n] [-m MAX] ADDRESS
The same as traceroute -6.
```

`* * *` 表示该跳没有回应。路径停在一台没有路由的路由器上时，该行以 `!N` 结尾。选项 `-I`、`-T` 和 `-U` 会被接受但忽略。

```text
root@br1:~# traceroute 212.103.174.1
root@br1:~# traceroute -n 2a00:9e8:20ae::1
```
