---
title: BIRD 中的 BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
每個 BGP 鄰居就是一個協定區塊。BGP 的作用請參閱 [BGP](bgp.md)。

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## 選項 {#options}

|選項|意義|
|---|---|
|`local [ADDRESS] as N;`|你的 AS 號碼，以及可選的會話來源位址。必填。|
|`neighbor ADDRESS as N;`|鄰居的位址和 AS。必填。|
|`neighbor ADDRESS internal;`|iBGP 鄰居：與你相同的 AS。|
|`source address ADDRESS;`|會話的本地位址。iBGP 請使用回環位址。|
|`multihop [N];`|鄰居不在直連網路上。|
|`direct;`|鄰居必須在直連網路上。|
|`rr client;`|這個 iBGP 鄰居是路由反射器的客戶端。請參閱 [iBGP](ibgp.md#route-reflectors)。|

除非另行指定，eBGP 會話是 direct，iBGP 會話是 multihop。所有 BGP 協定都必須使用相同的本地 AS。會話的位址族取決於鄰居位址：IPv6 鄰居承載 `ipv6` channel。

計時器與行為選項會被接受但忽略：`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`ttl security`、`enable route refresh`、`interpret communities` 等。

## 工作階段選項 {#session-options}

|選項|意義|
|---|---|
|`passive;`|BIRD 從不主動建立工作階段，而是等待鄰居連線。兩端都是 passive 時，工作階段永遠建立不起來。|
|`allow local as [N];`|接受 AS path 中最多 N 次包含你自己 AS 的路由。省略 N 時完全關閉迴圈檢查，與 BIRD 2.15 相同。通常這種路由會被當成迴圈丟棄。|
|`disable after error;`|工作階段出錯（鄰居 AS 錯誤，或動作為 `restart` 的路由數量上限中斷了工作階段）後，協定保持 `down`，直到 `birdc enable NAME`。|

```bird
protocol bgp upstream {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  passive;
  disable after error;
  ipv4 { import all; export none; };
}
```

## 匯入與匯出的預設值 {#import-and-export-defaults}

沒有 channel 區塊時，會話會依鄰居的位址族取得一個 channel。預設值遵循 RFC 8212，與 BIRD 2 相同：

|會話|匯入預設|匯出預設|
|---|---|---|
|eBGP（不同 AS）|none|none|
|iBGP（相同 AS）|all|none|

沒有過濾器的 eBGP 會話會建立起來，但不交換任何路由。兩個過濾器請一律寫上。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` 是 channel 選項。它會把每條匯出路由的 next hop（下一跳）設為你自己的位址。在 iBGP 會話上，這通常就是你要的；請參閱 [iBGP](ibgp.md#next-hop-self)。寫在 channel 外面時，BIRD 2 會回報錯誤。不支援 `next hop self ebgp`、`next hop self ibgp`、`next hop address` 和 `next hop keep`。

## 路由數量上限 {#route-limits}

channel 可以限制一個會話帶進來或送出去的路由數量：

```bird
protocol bgp bit {
  local 185.232.112.1 as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    import limit 1000 action block;
    export none;
  };
}
```

`import limit N` 計算匯入過濾器接受的路由，`receive limit N` 計算收到的每一條路由（設定 `import keep filtered` 時，被拒絕的路由也算在內），`export limit N` 計算送出的路由。`import limit off` 取消上限。會話超過 N 時，由 action 決定結果：

|Action|效果|
|---|---|
|`warn`|什麼都不變，BIRD 只記一筆日誌。|
|`block`|超過 N 的路由被丟棄：`import limit` 把它們算成已過濾，`receive limit` 直接忘掉它們，`export limit` 不送出它們。|
|`restart`|會話被關閉，等過 BIRD 的錯誤等待時間後重新啟動；如果情況沒變，又會再次觸發上限：會話反覆振盪。|
|`disable`|預設值。會話被關閉並維持關閉，直到執行 `birdc enable NAME`，或下一次成功執行 `birdc configure`：與 BIRD 一樣，即使檔案沒有改過，configure 也會重新啟動這樣的 protocol，並記下 `Enabling protocol NAME`。|

BIRD 會把每次觸發寫進 `/var/log/bird.log`，例如 `Protocol bit hits route import limit (1000), action: block`；被 receive 或 import 上限關閉的會話還會多一筆 `bit: Route limit exceeded, shutting down`。`birdc show protocols` 會把這樣的會話顯示為 `down`（disable）或 `start` 加 `Idle`（restart），並附上 `Automatic shutdown: Route limit exceeded`；鄰居那一側看到的是 `Received: Maximum number of prefixes reached`。`birdc show protocols all bit` 會在 channel 底下列出各項上限，觸發後標記 `[HIT]`：

```text
    Import limit:   1000 [HIT]
      Action:       block
```

重新啟動的會話先等 60 秒；持續失敗時依序等 120、240、300 秒；距上次錯誤 300 秒後再出錯，又從 60 秒開始。`show protocols all` 會把等待時間顯示為 `Error wait:       30.000/60`。遊戲中一天之內時間是靜止的：這樣的會話當天剩下的時間都是 `Idle`，到隔天早上它已經振盪了一整夜，每次在日誌中留下兩行，直到鄰居送來的路由變少。

## 範本 {#templates}

範本存放多個會話共用的設定。協定用 `from` 套用它們：

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

協定中的選項會加在範本的選項之上。範本本身也可以 `from` 另一個同類型的範本。

## 聯盟 {#confederations}

大型 AS 可以拆成若干成員 AS，它們之間跑 eBGP，但從外面看是一個 AS。每台路由器把 `local as` 設為自己的成員 AS，把 `confederation` 設為公開的 AS；與其他成員 AS 的工作階段再加上 `confederation member yes;`。在聯盟內部，本地優先權、MED 與 next hop 原樣傳遞，成員 AS 以括號形式出現在路徑中（`BGP.as_path: (65002) 64600`）；在聯盟外部只看得到聯盟的 AS。`NO_EXPORT` 留在聯盟內，`NO_EXPORT_SUBCONFED` 留在成員 AS 內。一台路由器的所有協定必須寫同一個聯盟。

```bird
protocol bgp core2 {
  local as 65001;
  confederation 207257;
  confederation member yes;
  neighbor 10.0.12.1 as 65002;
  ipv4 { import all; export all; };
}
```

## add paths {#add-paths}

通常路由器對每個前綴只會把最佳路徑送給鄰居。使用 channel 選項 `add paths`，兩端會約定收送多條路徑：`tx` 送出所有路徑，`rx` 接收它們，`on` 兩者都做。路由反射器寫 `add paths tx;`、用戶端寫 `add paths rx;` 時，用戶端會收到所有路徑，每條都有自己的路徑 ID（`show route all` 中的 `BGP.path_id`）；`show protocols all` 會列出 ADD-PATH 能力。

```bird
protocol bgp client1 {
  local as 207257;
  neighbor 10.0.12.1 as 207257;
  rr client;
  ipv4 { import all; export all; add paths tx; };
}
```

## 動態鄰居 {#dynamic-neighbours}

`neighbor range PREFIX as N;` 會把協定變成監聽者：它從不主動連線，每個從該範圍內的位址、以 AS N 連進來的鄰居都會得到自己的工作階段，名稱為 `dynbgp1`、`dynbgp2` 等（`dynamic name "TEXT";` 可以改前綴）。衍生出的工作階段沿用監聽者的 channel，並在 `show protocols` 中排在設定的協定之後。

```bird
protocol bgp customers {
  local as 207257;
  neighbor range 10.0.12.0/24 as 64600;
  dynamic name "cust";
  ipv4 { import all; export none; };
}
```

## link-local 鄰居 {#link-local-neighbours}

IPv6 工作階段可以在 link-local 位址之間建立：寫 `neighbor fe80::1%eth1 as N;`，或在鄰居旁邊寫 `interface "eth1";`。介面是必要的，工作階段一律是直連的，寫 `multihop` 是錯誤。透過它學到的路由，其 next hop 是該介面上鄰居的 link-local 位址。這種工作階段只承載 `ipv6` channel。

```bird
protocol bgp peer6 {
  local as 207257;
  neighbor fe80::5054:ff:fe00:201%eth1 as 25834;
  ipv6 { import all; export none; };
}
```

## default bgp_local_pref {#default-bgp-local-pref}

`default bgp_local_pref N;` 讓來自 eBGP 鄰居的路由在匯入過濾器執行前的本地優先權為 N，而不是 100。

## 不支援 {#not-supported}

`password`、`bfd`、`port`、`vrf`、`disabled`、各協定獨立的 `router id`、`default bgp_med`、`gateway`、`igp table`、路由反射器的 cluster 選項，以及 link-local 工作階段上的 `ipv4` channel。`neighbor … external`（任意遠端 AS）也不支援。
