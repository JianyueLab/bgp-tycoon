---
title: mtr
section: Command reference
order: 7
topics: mtr
---
`mtr` 結合了 traceroute 和 ping：對每一跳顯示多次探測的遺失率和延遲統計。

```help mtr
Usage: mtr [-r] [-n] [-c COUNT] ADDRESS
Print a path report with loss and latency per hop (COUNT probes, default 10).
```

遊戲一律印出報告，如同 `mtr -r`；沒有全螢幕模式。接受 `-r`、`-n`、`-w` 和 `-b`。

|欄位|意義|
|---|---|
|`Loss%`|沒有回應的探測比例|
|`Snt`|已送出的探測數|
|`Last`、`Avg`、`Best`、`Wrst`|來回時間（ms）|
|`StDev`|時間的標準差|

```text
root@br1:~# mtr -c 20 212.103.174.1
```
