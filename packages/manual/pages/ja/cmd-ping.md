---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` は ICMP エコー要求を送り、応答を報告します。

```help ping
Usage: ping [-4|-6] [-c COUNT] ADDRESS
Send ICMP echo requests (default 4, at most 100).
  -c COUNT  number of requests
  -4, -6    require that address family
```

```help ping6
Usage: ping6 [-c COUNT] ADDRESS
The same as ping -6.
```

ゲームには DNS がないため、アドレスを指定してください。`-c` がなければ ping は 4 回要求を送って止まります。ゲームに Ctrl+C はありません。

|出力|意味|
|---|---|
|`64 bytes from …`|応答。往復時間付き|
|`From X … Destination Net Unreachable`|ルーター X に宛先への経路がない|
|`Network is unreachable`|このルーターに経路がまったくない|
|応答なし、100% packet loss|パケットがどこかで捨てられているか、応答が戻ってこられない|

ping が失敗するのは、行きではなく帰りの経路が壊れているせいかもしれません。相手側の経路も確認してください。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```
