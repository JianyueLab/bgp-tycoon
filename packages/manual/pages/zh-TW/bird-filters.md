---
title: BIRD 過濾器、函式與常數
section: BIRD reference
order: 4
topics: bird-filters, filter
---
過濾器決定 BGP 會話匯入和匯出哪些路由，並能在途中修改其屬性。

## 過濾器放在哪裡 {#where-filters-go}

在 BGP channel 中：

```text
import all;                     # accept every route
import none;                    # accept nothing
import filter NAME;             # a named filter
import filter { … };            # an inline filter
import where CONDITION;         # accept the routes that match
```

`export` 接受相同的寫法。`where C` 是 `filter { if C then accept; reject; }` 的簡寫。

## 過濾器陳述式 {#filter-statements}

```bird
filter from_customer {
  if net ~ [ 31.172.1.0/24{24,24} ] then {
    bgp_local_pref = 150;
    bgp_large_community.add((207257, 0, 100));
    accept;
  }
  reject;
}
```

|陳述式|效果|
|---|---|
|`accept;` / `accept "text";`|接受路由並停止|
|`reject;` / `reject "text";`|丟棄路由並停止|
|`if C then S; [else S;]`|C 成立時執行一個陳述式或 `{ … }` 區塊|
|`bgp_local_pref = N;`|設定 local preference|
|`bgp_med = N;`|設定多出口鑑別值（MED）|
|`bgp_path.prepend(N);`|在 AS path 前端加上 AS N|
|`bgp_community.add((A, B));`|加上一個 community（路由標記）；也可以是 `[ … ]` 清單或常數|
|`bgp_community.delete((A, B));`|移除一個 community|
|`bgp_community = add(bgp_community, (A, B));`|與 `.add` 相同；`delete(…)` 亦同|
|`bgp_large_community.add((A, B, C));`|加入一個 large community（RFC 8092）；`.delete`、`= add(…)` 與 `= delete(…)` 的用法與 `bgp_community` 相同|
|`NAME();`|執行函式|
|`bgp_next_hop = ADDRESS;`|設定下一跳|
|`bgp_origin = ORIGIN_IGP;`|設定 origin：`ORIGIN_IGP`、`ORIGIN_EGP` 或 `ORIGIN_INCOMPLETE`|
|`bgp_community = -empty-;`|移除所有 community；`bgp_large_community = -empty-;` 亦同|
|`bgp_community.delete([(65000, *)]);`|移除符合樣式的 community：`*` 代表任意值，`a..b` 代表範圍|
|`bgp_community = filter(bgp_community, [(65000, *)]);`|只保留符合樣式的 community|
|`int n = 5;` / `n = 6;`|宣告或設定區域變數，請參閱 [變數與 case](bird-filters.md#variables-and-case)|
|`case V { … }`|執行第一個符合 V 的標籤下的分支|
|`print …;` / `printn …;`|把值寫入 `/var/log/bird.log`；`printn` 不結束這一行|

路由走到過濾器結尾仍未遇到 `accept` 或 `reject`，就會被拒絕，與 BIRD 相同，並在 `/var/log/bird.log` 中記錄 `Filter NAME did not return accept nor reject. Make up your mind`。

在匯出過濾器中寫 `bgp_next_hop = ADDRESS;`，鄰居收到的就是這個下一跳，除非該 channel 設定了 `next hop self`。

公認 community `NO_EXPORT`（`65535:65281`，不送給 eBGP 鄰居）、`NO_EXPORT_SUBCONFED`（`65535:65283`，同上）與 `NO_ADVERTISE`（`65535:65282`，不送給任何鄰居）與 BIRD 一樣，在匯出過濾器執行之前依路由本身檢查：在匯出過濾器裡加上它們不會擋下這條路由，在那裡刪除它們也不會放行。

在 `birdc configure`、`birdc enable`、`birdc restart`，或 BIRD 的 reload 或 restart 之後過濾器執行時，`print` 的輸出會以 `<INFO>` 行出現，每次最多 100 行。

## 條件 {#conditions}

|條件|成立時機|
|---|---|
|`net ~ [ … ]`|前綴符合前綴集合|
|`net ~ 185.232.112.0/24`|前綴位於 185.232.112.0/24 之內（任何更長的長度）|
|`net = 185.232.112.0/24`|前綴恰好是 185.232.112.0/24|
|`net ~ NAME`|前綴符合某個常數前綴集合|
|`bgp_path ~ [= 25834 * =]`|AS path 符合該樣式|
|`bgp_community ~ (A, B)`|路由帶有該 community；也可以是 `[ (A,B), … ]`|
|`(A, B) ~ bgp_community`|同上|
|`bgp_large_community ~ (A, B, C)`|路由帶有該 large community；也可以寫成 `[ (A,B,C), … ]`，其中 `*` 符合任意數字，例如 `(207257, 666, *)`|
|`source = RTS_STATIC`|路由來自該類協定|
|`source ~ [ RTS_STATIC, RTS_DEVICE ]`|路由來自其中任一類|
|`proto = "name"`|路由來自指定名稱的 static、direct 或 OSPF 協定|
|`true`、`false`|永遠、永不|
|`bgp_local_pref > 100`|比較：對數字、位址、pair 以及 `ORIGIN_IGP` 這類常數使用 `=`、`!=`、`<`、`>`、`<=`、`>=`；`bgp_med`、`bgp_origin`、`gw` 也一樣|
|`net.len <= 24`|前綴長度；`net.ip` 是前綴的位址|
|`bgp_path.len > 5`|路徑中 AS 的數目；`bgp_path.first` 是鄰居，`bgp_path.last` 是起源|
|`ifname = "eth1"`|路由從該介面出去|
|`defined(bgp_med)`|該屬性已設定；空路徑或空 community 清單視為未設定|
|`bgp_community ~ [(65000, *)]`|路由帶有符合樣式的 community|
|`NAME()`|有回傳值的函式回傳 true|

用 `&&`、`||`、`!` 和括號組合條件。`!~` 和 `!=` 表示不符合。

路由來源：`RTS_STATIC`、`RTS_DEVICE`（來自 `protocol direct`）、`RTS_BGP`、`RTS_OSPF`（區域內的 OSPF 路由）與 `RTS_OSPF_IA`（來自其他區域的 OSPF 路由）。`RTS_STATIC_DEVICE`、`RTS_OSPF_EXT1` 與 `RTS_OSPF_EXT2` 會被接受，但不符合任何路由：遊戲中 `protocol static` 沒有介面路由，OSPF 也沒有外部路由。

在沒有這些屬性的路由上，`bgp_med`、`bgp_next_hop`，以及非 BGP 路由上的 `bgp_local_pref` 與 `bgp_origin` 都是未設定的：未設定的屬性比任何值都小，所以 `<` 為真、`>` 為假：`bgp_med < 100` 會接受所有沒有 MED 的路由。請先用 `defined(…)` 檢查。

`proto = "…"` 不能指定 BGP 協定；請改用 AS path 或 community 比對。

## 前綴集合 {#prefix-sets}

前綴集合以方括號列出前綴樣式。所有項目必須屬於同一個位址族。

|樣式|符合|
|---|---|
|`10.0.0.0/8`|恰好是 10.0.0.0/8|
|`10.0.0.0/8+`|10.0.0.0/8 及其內所有更長的前綴|
|`10.0.0.0/8-`|10.0.0.0/8 及所有包含它的更短前綴|
|`10.0.0.0/8{16,24}`|10.0.0.0/8 之內長度 16 到 24 的前綴|

主機位元不為零的前綴，例如 `10.0.0.1/8`，屬於錯誤。

## AS path 樣式 {#as-path-patterns}

`[= … =]` 比對整條 AS path，從鄰居（左）到起源（右）。`*` 比對任意數量的 AS，`?` 恰好一個，數字則比對該 AS。

|樣式|符合|
|---|---|
|`[= =]`|空路徑：你自己的路由|
|`[= 25834 =]`|鄰居 25834 自己發起的路由|
|`[= 25834 * =]`|經由 25834 學到的路由|
|`[= * 64999 =]`|由 64999 發起的路由|
|`[= ? =]`|恰好只有一個 AS 的路徑|

## 常數 {#constants}

```bird
define MY_AS = 207257;
define BOGONS = [ 0.0.0.0/8+, 10.0.0.0/8+, 127.0.0.0/8+, 169.254.0.0/16+, 172.16.0.0/12+, 192.168.0.0/16+, 224.0.0.0/3+ ];
define NO_EXPORT_UP = (207257, 0, 666);
define UPSTREAM_PATH = [= 25834 * =];

filter from_upstream {
  if net ~ BOGONS then reject;
  if bgp_path ~ UPSTREAM_PATH then bgp_local_pref = 120;
  if bgp_large_community ~ NO_EXPORT_UP then reject;
  accept;
}
```

常數可以是數字、IP 位址、前綴、前綴集合、community 或 community 清單，或 AS path 樣式。不支援 `207257 + 1` 這類常數運算式及字串常數。

32 位元 ASN 使用 large community（RFC 8092）。標準 community 由兩個 16 位元數字組成，放不下 207257 這樣的 32 位元 AS 號碼；large community 由三個 32 位元數字組成，即 `(ASN, data1, data2)`，本頁的範例就用它來標記路由。

## 函式 {#functions}

函式接受帶型別的參數（以 `,` 或 `;` 分隔），也可以傳回值；參數後的 `-> TYPE` 寫出傳回的型別。傳回 `bool` 的函式可以當作條件。函式可以不經過 `return` 就結束，這時呼叫沒有值。沒有傳回值的函式執行陳述式；把有傳回值的函式當作陳述式呼叫時，傳回值會被丟棄。函式中的 `accept` 或 `reject` 會結束整個過濾器。函式不能呼叫自己。

```bird
define BOGONS = [ 10.0.0.0/8+, 192.168.0.0/16+ ];

function is_bogon(prefix p) -> bool {
  return p ~ BOGONS;
}

function prefer(int n) {
  bgp_local_pref = n;
}

filter from_customer {
  if is_bogon(net) then reject;
  prefer(150);
  accept;
}
```

## 變數與 case {#variables-and-case}

區域變數可以在過濾器或函式中的任何位置宣告，並可帶初始值，型別有 `int`、`bool`、`ip`、`prefix`、`pair`、`quad`、`string`、`clist`、`lclist` 與 `bgppath`。變數在所在區塊結束前可見，初始為零、false、`0.0.0.0` 或空。`case` 執行第一個符合的標籤下的陳述式：標籤可以是一個值、以逗號分隔的多個值或範圍 `a..b`，`else` 接住其餘情況。

```bird
define OURS = [ (207257, 100, *) ];

filter from_upstream {
  int limit = 8;
  if bgp_path.len > limit || net.len > 24 then reject;
  case bgp_path.first {
    25834: bgp_local_pref = 200;
    64601..64610: bgp_local_pref = 150;
    else: bgp_local_pref = 100;
  }
  if defined(bgp_med) && bgp_med > 100 then bgp_med = 100;
  bgp_community.delete([(25834, *)]);
  if bgp_large_community ~ OURS then bgp_origin = ORIGIN_IGP;
  printn "from upstream: ", net;
  accept;
}
```

## 過濾器中的錯誤 {#errors-in-filters}

型別錯誤是設定錯誤，使用 BIRD 的措辭，例如 `bgp_local_pref = 10.0.0.1;` 會報 `Argument 1 of EA_SET must be of type int, got type ip`；先前的設定繼續執行。有些錯誤要等路由經過時才會出現：比較無法比較的值（`Can't compare values of incompatible types`），或對沒有 AS path 的路由做 `roa_check`。這時 BIRD 會拒絕該路由，並在 `/var/log/bird.log` 中記錄 `<ERR> filters, line N: MESSAGE`。

不支援：算術運算（`+`、`-`、`*`、`/`）、`for`、遞迴、`proto = "name"` 以外的 `proto` 用法，以及 [不支援的 BIRD 功能](bird-unsupported.md#filters) 中列出的屬性。
