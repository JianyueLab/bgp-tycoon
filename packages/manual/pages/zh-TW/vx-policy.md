---
title: vendor-x 路由政策
section: vendor-x reference
order: 3
topics: policy-statement, prefix-list, route-filter, vx-policy
---
路由政策決定 BGP 會話接收（`import`）和送出（`export`）哪些路由，並在途中修改其屬性。它由 `policy-options` 下的具名清單，以及由 term 組成的政策陳述式構成。

## 清單 {#lists}

```vendorx
set policy-options prefix-list ours 185.232.112.0/24
set policy-options prefix-list ours 2a0e:b7c0:100::/48
set policy-options community from-customers members large:207257:0:100
set policy-options community no-export-a members [ large:207257:0:666 25834:0 ]
set policy-options as-path via-a "25834 .*"
```

|陳述式|意義|
|---|---|
|`prefix-list NAME PREFIX`|每個 `set` 新增一個前綴|
|`community NAME members C`|一個 `ASN:value` 格式的 community（路由標記），或 `large:ASN:data1:data2` 格式的 large community（RFC 8092，用於 32 位元 ASN；`*` 符合任意數字，僅限 `from`）；有多個成員時，路由必須帶有**全部**成員|
|`as-path NAME "REGEX"`|比對整條路徑的 AS path 樣式：AS 號碼、`.` 代表任意一個 AS、`.*` 代表任意連續多個 AS（可為零個）。`"25834 .*"` 表示「從 AS25834 學到」|

## 政策陳述式 {#policy-statements}

政策是一串依序嘗試的 term。term 的所有 `from` 條件都成立時就符合（沒有 `from` 的 term 符合所有路由）。它的 `then` 動作會修改路由，`accept` 或 `reject` 則結束評估。符合但沒有 `accept` 或 `reject`（或帶有 `next term`）的 term，會繼續進到下一個 term。

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set policy-options prefix-list bogons 10.0.0.0/8
set policy-options prefix-list bogons 192.168.0.0/16
set policy-options as-path via-a "25834 .*"
set policy-options policy-statement from-a term bogons from prefix-list-filter bogons orlonger
set policy-options policy-statement from-a term bogons then reject
set policy-options policy-statement from-a term too-specific from route-filter 0.0.0.0/0 prefix-length-range /25-/32
set policy-options policy-statement from-a term too-specific then reject
set policy-options policy-statement from-a term prefer from as-path via-a
set policy-options policy-statement from-a term prefer then local-preference 150
set policy-options policy-statement from-a term prefer then accept
set policy-options policy-statement from-a then reject
set protocols bgp group a type external
set protocols bgp group a peer-as 25834
set protocols bgp group a import from-a
set protocols bgp group a neighbor 212.103.28.48
```

直接寫在政策下的 `from` 和 `then`（如上面的 `policy-statement from-a then reject`）構成最後一個未命名的 term。

## 條件 {#conditions}

|`from …`|符合|
|---|---|
|`protocol P`|路由的來源：`bgp`、`static`、`direct`、`ospf` 或 `ospf3`；多個協定為擇一|
|`prefix-list NAME`|恰好是清單中的前綴|
|`prefix-list-filter NAME TYPE`|清單中的前綴，比對類型為 `exact`、`orlonger` 或 `longer`|
|`route-filter PREFIX exact`|恰好是該前綴|
|`route-filter PREFIX orlonger`|該前綴或任何更細的前綴|
|`route-filter PREFIX longer`|只有更細的前綴|
|`route-filter PREFIX upto /N`|該前綴及長度到 N 為止的更細前綴|
|`route-filter PREFIX prefix-length-range /A-/B`|長度 A 到 B 的更細前綴|
|`community NAME`|帶有該 community（多個名稱為擇一）|
|`as-path NAME`|AS path 符合該樣式（多個名稱為擇一）|

同一個 term 中的前綴清單和 route filter 合起來構成一個前綴集合：路由只要在其中任何一個裡就符合。

## 動作 {#actions}

|`then …`|效果|
|---|---|
|`accept`、`reject`|結束評估（兩者互相取代）|
|`next term`|繼續下一個 term|
|`local-preference N`|設定 LOCAL_PREF（越高越優先）|
|`metric N`|設定 MED|
|`community add NAME`、`community delete NAME`|新增或移除該 community 的所有成員|
|`as-path-prepend "N N"`|在前端加上 AS 號碼，最左邊的在最前面|
|`next-hop self`|用於 internal 群組的匯出：把 next hop（下一跳）改寫為這台路由器|

## 政策鏈與預設值 {#chains-and-defaults}

一個會話的 `import`（或 `export`）可以列出多個政策：`import [ mark take ]`。它們會被當成一整串 term 依序嘗試。若沒有任何 term 接受或拒絕某條路由，就由**預設政策**決定：匯入時接受所有路由；匯出時只宣告 BGP 路由。

這個預設值在匯出給上游時很重要。下面這個政策會宣告你的靜態路由，但因為它從不拒絕其他任何東西，你學到的每條 BGP 路由都會落到預設政策而一併被宣告出去，形成路由洩漏：

```vendorx
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement leaky term own from protocol static
set policy-options policy-statement leaky term own then accept
set protocols bgp group upstream type external
set protocols bgp group upstream peer-as 25834
set protocols bgp group upstream export leaky
set protocols bgp group upstream neighbor 212.103.28.48
```

每個對上游和 peer 的匯出政策，都要以 `then reject` 結尾，如 [BGP 範例](vx-hierarchy.md#bgp)所示。另請參閱[路由洩漏](leaks.md)。
