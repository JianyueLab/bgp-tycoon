---
title: traceroute
section: Command reference
order: 6
topics: traceroute, traceroute6
---
`traceroute` は、アドレスまでの経路上の各ルーターを、ホップごとに 3 回の往復時間とともに表示します。

```help traceroute
Usage: traceroute [-4|-6] [-n] [-m MAX] ADDRESS
Show the forwarding path to ADDRESS (at most MAX hops, default 30).
  -n  print addresses only
```

```help traceroute6
Usage: traceroute6 [-n] [-m MAX] ADDRESS
The same as traceroute -6.
```

`* * *` はそのホップが応答しなかったことを意味します。経路のないルーターで経路が止まると、その行は `!N` で終わります。オプション `-I`、`-T`、`-U` は受け付けられますが無視されます。

```text
root@br1:~# traceroute 212.103.174.1
root@br1:~# traceroute -n 2a00:9e8:20ae::1
```
