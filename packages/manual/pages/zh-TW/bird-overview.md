---
title: BIRD 設定
section: BIRD reference
order: 1
topics: bird, bird.conf
---
`linux-bird` 路由器執行 BIRD 2。它的設定檔是 `/etc/bird/bird.conf`。遊戲理解的是 BIRD 2 的一個子集：這些頁面上的一切都與真正的 BIRD 運作方式相同，而真正 BIRD 有、遊戲卻沒有模擬的功能，都會被拒絕，訊息以 `not supported by the game` 結尾。請參閱[不支援的 BIRD 功能](bird-unsupported.md)。

## 套用設定 {#applying-a-configuration}

編輯檔案後執行 `birdc configure`。BIRD 會讀取整個檔案。有錯誤時，它會印出一則含行號和欄位的訊息，寫入 `/var/log/bird.log`，並繼續執行先前的設定：

```text
root@r1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/bird.conf:12:3 syntax error, unexpected '}'
```

`birdc configure check` 只檢查檔案。`systemctl reload bird` 的效果與 `birdc configure` 相同。請參閱 [birdc](cmd-birdc.md)。

## 結構 {#structure}

一份設定是一連串的陳述式，每個都以 `;` 或 `{ … }` 區塊結尾：

|陳述式|用途|頁面|
|---|---|---|
|`router id A.B.C.D;`|路由器在 OSPF 與 BGP 中的識別|見下文|
|`define NAME = value;`|具名常數|[過濾器](bird-filters.md#constants)|
|`filter NAME { … }`|匯入或匯出過濾器|[過濾器](bird-filters.md)|
|`function NAME() { … }`|可重複使用的過濾器片段|[過濾器](bird-filters.md#functions)|
|`protocol TYPE [NAME] { … }`|路由協定實例|[協定](bird-protocols.md)、[BGP](bird-bgp.md)|
|`template TYPE NAME { … }`|共用的協定設定|[BGP](bird-bgp.md#templates)|

符號（常數、過濾器、函式、範本、協定）共用同一個命名空間，且必須先定義才能使用。`log`、`debug`、`timeformat` 和 `watchdog` 陳述式會被接受但忽略。

註解以 `#` 開頭直到行尾，或用 `/* … */` 包起來。

## Router id {#router-id}

```bird
router id 10.255.0.1;
```

router id 是用來命名路由器的 IPv4 位址。沒有 `router id` 時，BIRD 會使用所有介面上最低的 IPv4 位址，但忽略 `127.0.0.0/8`。若一個都沒有，設定會以 `Cannot determine router ID, please configure it manually` 失敗。請明確設為回環位址，這樣介面變動時它也不會改變。

## 本手冊的範例位址 {#example-addresses-in-this-manual}

本手冊的設定範例假設路由器具有下列位址，每個範例也都依此驗證過：

|介面|位址|
|---|---|
|`lo`|`10.255.0.1/32`、`2001:db8:100::1/128`|
|`eth1`|`198.51.100.1/31`、`2001:db8:ffff::1/127`（上游 A）|
|`eth2`|`198.51.100.3/31`、`2001:db8:ffff::3/127`（上游 B）|
|`eth3`|`10.0.12.0/31`、`fd00:12::/127`（連到 r2 的鏈路）|

## 完整範例 {#a-complete-example}

```bird
router id 10.255.0.1;

define OWN4 = [ 203.0.113.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter to_upstream; };
}
```
