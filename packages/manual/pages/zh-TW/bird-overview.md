---
title: BIRD 設定
section: BIRD reference
order: 1
topics: bird, bird.conf, include
---
`linux-bird` 路由器執行 BIRD 2。它的設定檔是 `/etc/bird/bird.conf`。遊戲理解的是 BIRD 2 的一個子集：這些頁面上的一切都與真正的 BIRD 運作方式相同，而真正 BIRD 有、遊戲卻沒有模擬的功能，都會被拒絕，訊息以 `not supported by the game` 結尾。請參閱[不支援的 BIRD 功能](bird-unsupported.md)。

## 套用設定 {#applying-a-configuration}

編輯檔案後執行 `birdc configure`。BIRD 會讀取整個檔案。有錯誤時，它會印出一則含行號和欄位的訊息，寫入 `/var/log/bird.log`，並繼續執行先前的設定：

```text
root@br1:~# birdc configure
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
|`include "PATH";`|在此處插入另一個檔案|[見下文](#include)|

符號（常數、過濾器、函式、範本、協定）共用同一個命名空間，且必須先定義才能使用。`log`、`debug`、`timeformat` 和 `watchdog` 陳述式會被接受但忽略。

註解以 `#` 開頭直到行尾，或用 `/* … */` 包起來。

## 引入檔案 {#include}

形如 `include "PATH";` 的一行會被換成檔案 PATH 的內容，就像你直接在那裡輸入一樣。它可以放在任何位置，包括 `{ … }` 區塊內，但必須獨占一行：它前面只能有空格。

- 相對路徑 PATH 以引入它的那個檔案所在的目錄為準，所以在 `/etc/bird/bird.conf` 中，`include "peers/bit.conf";` 讀取的是 `/etc/bird/peers/bit.conf`。
- PATH 可以含有萬用字元 `*`（任意字元）和 `?`（一個字元）；它們不會比對到 `/`，也不會比對到開頭的 `.`。符合的檔案依名稱順序引入。一個都不符合的樣式不算錯誤。
- 不含萬用字元的 PATH 必須存在，否則設定會以 `Unable to open included file PATH: No such file or directory` 失敗。
- 被引入的檔案還可以再引入其他檔案，連同 `bird.conf` 在內最多 8 層。巢狀更深，或某個檔案最後引入了它自己，都會以 `Max include depth reached` 失敗。
- 被引入檔案中的錯誤會附上該檔案的路徑、行號和欄位回報。

```text
# /etc/bird/bird.conf
router id 185.232.112.1;
protocol device {}
include "peers/*.conf";

# /etc/bird/peers/bit.conf
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export none; };
}
```

若該檔案中 `local as 207257` 後面漏了 `;`：

```text
root@br1:~# mkdir /etc/bird/peers
root@br1:~# vi /etc/bird/peers/bit.conf
root@br1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/peers/bit.conf:3:3 syntax error, unexpected 'neighbor', expecting ';'
```

`birdc configure` 會在執行時讀取被引入的檔案，並將每個檔案的副本與已套用的設定一起保存，所以編輯被引入的檔案不會改變任何事，直到下一次執行 `birdc configure`。

## 沒有 kernel 協定 {#no-kernel-protocol}

設定中有 BGP 或 OSPF 卻沒有 `protocol kernel` 時，BIRD 會在 `Reconfigured` 之後把下面這行寫入 `/var/log/bird.log`，讀取存檔時也會再寫一次：

```text
<WARN> Warning: no kernel protocol, routes are not exported to the kernel
```

BIRD 仍會學習和宣告路由，但沒有一條進入核心路由表，所以路由器不會依這些路由轉送：`ip route` 只顯示直連網路。請像下面的範例那樣，為每個位址族加一個 kernel 協定。請參閱 [kernel](bird-protocols.md#kernel)。

## Router id {#router-id}

```bird
router id 185.232.112.1;
```

router id 是用來命名路由器的 IPv4 位址。沒有 `router id` 時，BIRD 會使用所有介面上最低的 IPv4 位址，但忽略 `127.0.0.0/8`。若一個都沒有，設定會以 `Cannot determine router ID, please configure it manually` 失敗。請明確設為回環位址，這樣介面變動時它也不會改變。

## 本手冊的範例位址 {#example-addresses-in-this-manual}

本手冊的設定範例假設路由器具有下列位址，每個範例也都依此驗證過：

|介面|位址|
|---|---|
|`lo`|`185.232.112.1/32`、`2a0e:b7c0:100::1/128`|
|`eth1`|`212.103.28.49/31`、`2a00:9e8:11c::31/127`（BIT）|
|`eth2`|`213.187.63.49/31`、`2a03:6f0:13f::31/127`（CFT）|
|`eth3`|`10.0.12.0/31`、`fd00:12::/127`（連到 br2 的鏈路）|

## 完整範例 {#a-complete-example}

```bird
router id 185.232.112.1;

define OWN4 = [ 185.232.112.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```
