---
title: mtr
section: Command reference
order: 7
topics: mtr
---
`mtr` は traceroute と ping を組み合わせたものです。ホップごとに、複数回のプローブによる損失率と遅延の統計を表示します。

```help mtr
Usage: mtr [-r] [-n] [-c COUNT] ADDRESS
Print a path report with loss and latency per hop (COUNT probes, default 10).
```

ゲームでは、`mtr -r` と同じように常にレポートを表示します。全画面モードはありません。`-r`、`-n`、`-w`、`-b` は受け付けられます。

|列|意味|
|---|---|
|`Loss%`|応答のなかったプローブの割合|
|`Snt`|送信したプローブ数|
|`Last`、`Avg`、`Best`、`Wrst`|往復時間（ms）|
|`StDev`|往復時間の標準偏差|

```text
root@br1:~# mtr -c 20 212.103.174.1
```
