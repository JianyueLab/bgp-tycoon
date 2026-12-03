---
title: mtr
section: Command reference
order: 7
topics: mtr
---
`mtr` 结合了 traceroute 和 ping：对每一跳，它显示多次探测得到的丢包和延迟统计。

```help mtr
Usage: mtr [-r] [-n] [-c COUNT] ADDRESS
Print a path report with loss and latency per hop (COUNT probes, default 10).
```

游戏总是像 `mtr -r` 那样直接输出报告，没有全屏模式。接受 `-r`、`-n`、`-w` 和 `-b`。

|列|含义|
|---|---|
|`Loss%`|没有收到回应的探测比例|
|`Snt`|已发送的探测数|
|`Last`、`Avg`、`Best`、`Wrst`|往返时间（ms）|
|`StDev`|时间的标准差|

```text
root@br1:~# mtr -c 20 212.103.174.1
```
