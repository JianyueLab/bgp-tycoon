---
title: BIRD 協定 - device、direct、kernel、static、OSPF
section: BIRD reference
order: 2
topics: bird-protocols, bird-static, bird-direct, bird-kernel, bird-ospf
---
協定區塊會啟動一個路由協定實例：

```text
protocol TYPE [NAME] [from TEMPLATE] { options }
```

沒有名稱時，BIRD 會以類型加上數字命名實例：`device1`、`static1`、`static2` 等。`birdc show protocols` 會列出這些名稱。每個協定都接受 `description "…";` 和 `debug …;`，但會忽略。BGP 有專屬頁面：[BIRD 中的 BGP](bird-bgp.md)。

## Channel {#channels}

承載路由的協定每個位址族各有一個 channel：`ipv4` 和 `ipv6`。channel 可以單獨寫（`ipv4;`），也可以帶選項：

```text
ipv4 {
  import all | none | filter NAME | filter { … } | where CONDITION;
  export all | none | filter NAME | filter { … } | where CONDITION;
};
```

只有 BGP 和 kernel channel 接受過濾器。在 `direct`、`static` 和 `ospf` channel 上只允許 `all` 和 `none`。接受 `table master4;` 和 `table master6;`；不支援其他路由表。

## device {#device}

```bird
protocol device {}
```

從核心讀取介面清單。沒有它，BIRD 不知道任何介面：BGP 工作階段停在 `Idle`，資訊為 `Neighbor address … not reachable`；OSPF 不在任何介面上執行；經閘道 `via` 的靜態路由不會安裝；`birdc show interfaces` 是空的。它的選項（`scan time`、`interface`）會被接受但忽略。

## direct {#direct}

把介面位址的前綴放進路由表，以便用 `source = RTS_DEVICE` 匯出。

```bird
protocol direct {
  ipv4;
  ipv6;
  interface "lo", "eth*";
}
```

- 沒有 `interface` 時會使用所有介面。樣式是加引號的字串，`*` 比對任意字元，`?` 比對單一字元。
- 列出的每個 channel 都會使用；`ipv4 { import none; };` 會關閉該位址族。
- 不支援否定樣式（`-"eth1"`）和依前綴指定的樣式。

## kernel {#kernel}

```bird
protocol kernel {
  ipv4 { export all; };
}

protocol kernel {
  ipv6 { export where source != RTS_DEVICE; };
}
```

kernel 協定會把 BIRD 的最佳路由複製到 Linux 路由表，也就是路由器轉送所用的表。只有它的 `export` 過濾器接受的路由才會進去，在 `ip route` 中顯示為 `proto bird metric 32`。沒有 kernel 協定時，BIRD 仍會學習和宣告路由，但路由器不會依這些路由轉送。

- 每個 kernel 協定恰好有一個 channel：IPv4 與 IPv6 各寫一個。
- `export` 預設為 `none`，可使用任何過濾器。`import` 會被接受但忽略：遊戲中的 BIRD 不學習核心自己的路由。
- 有 BGP 或 OSPF 卻沒有 kernel 協定的設定會記錄一則警告，請參閱 [沒有 kernel 協定](bird-overview.md#no-kernel-protocol)。
- 它的選項（`persist`、`scan time`、`learn`、`merge paths`、`metric`）都會被忽略。

## static {#static}

```bird
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
  route 212.103.174.0/24 via 212.103.28.48;
  route 198.18.99.0/24 unreachable;
}
```

|路由類型|意義|
|---|---|
|`route P via ADDRESS;`|轉送到 next hop（下一跳），它必須位於直連網路上|
|`route P blackhole;`|默默丟棄流量|
|`route P unreachable;`|丟棄流量並送出 ICMP unreachable|
|`route P prohibit;`|視同 `unreachable`|

一個 static 協定只承載一個位址族。位址族由其 channel 決定，沒有 channel 時則由其路由決定。另一個位址族的路由屬於錯誤，所以 IPv6 請用第二個 static 協定。不支援：`via "eth1"`（介面路由）、多個 `via`（多路徑）、`recursive`、`{ … }` 中的單條路由屬性，以及 `igp table`。

## ospf {#ospf}

```bird
protocol ospf v2 core {
  ipv4 { import all; export none; };
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol ospf v3 core6 {
  ipv6;
  area 0 {
    interface "eth3";
    interface "lo";
  };
}
```

- `ospf v2`（預設）承載 IPv4，`ospf v3` 承載 IPv6。不支援另一個位址族的 channel。
- `area` 接受數字（`0`）或點分 id（`0.0.0.0`）。
- `interface` 接受一個或多個樣式，可選擇附上區塊：
  - `cost N;` 鏈路成本，預設 10。OSPF 偏好總成本最低的路徑。
  - `stub;` 或 `stub yes;` 會宣告該介面的前綴，但不在上面建立鄰居。除非寫 `stub no;`，否則 `lo` 一律是 stub。
  - `priority N;` 路由器在交換器上 DR 選舉中的優先權，預設 1；`priority 0` 永遠不會成為 DR。請參閱 [OSPF](ospf.md#broadcast-segments)。
  - `type`、`hello`、`dead`、`retransmit`、`wait` 及其他計時器選項會被接受但忽略。
- 有多個 `area` 區塊且其中一個是 area 0 時，路由器成為區域邊界路由器：它在各區域之間彙總路由。請參閱 [OSPF](ospf.md#areas)。
- 已被前面的樣式或區域比對到的介面，保留第一次的比對結果。
- 匯入過濾器只能是 `all`，匯出過濾器只能是 `none`：不支援把其他路由重新分配進 OSPF。回環位址和鏈路前綴放在 OSPF，其他一切放在 BGP。

OSPF 路由位於 BIRD 的路由表中，所以 BGP 匯出過濾器可以用 `source = RTS_OSPF`（區域內）與 `source = RTS_OSPF_IA`（來自其他區域）選取它們。

不支援：驗證、BFD、`neighbors` 清單、虛擬鏈路、stub 與 NSSA 區域、`stubnet`、`networks` 與 `external` 區塊。
