---
title: mtr
section: Command reference
order: 7
topics: mtr
---
`mtr` combines traceroute and ping: for each hop it shows loss and latency statistics over several probes.

```help mtr
Usage: mtr [-r] [-n] [-c COUNT] ADDRESS
Print a path report with loss and latency per hop (COUNT probes, default 10).
```

The game always prints the report, as `mtr -r` does; there is no full-screen mode. `-r`, `-n`, `-w` and `-b` are accepted.

|Column|Meaning|
|---|---|
|`Loss%`|share of probes without an answer|
|`Snt`|probes sent|
|`Last`, `Avg`, `Best`, `Wrst`|round-trip times in ms|
|`StDev`|standard deviation of the times|

```text
root@br1:~# mtr -c 20 212.103.174.1
```
