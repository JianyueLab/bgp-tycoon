---
title: vendor-x 設定階層
section: vendor-x reference
order: 2
topics: vx-config, set, interfaces, routing-options, protocols
---
vendor-x 的設定是一棵陳述式樹。`show` 會用大括號印出它；`show | display set` 則以每個葉節點一行 `set` 指令印出同一棵樹。這些頁面上的每個範例都是一串 `set` 指令，你可以在設定模式中逐一輸入，然後 `commit`。

## 頂層 {#the-top-level}

|陳述式|用途|
|---|---|
|`system host-name NAME`|提示字元，以及 `show version` 中的主機名稱|
|`interfaces`|埠、單元與位址|
|`routing-options`|router id、AS 號碼、靜態路由|
|`protocols`|`ospf`、`ospf3` 和 `bgp`|
|`policy-options`|前綴清單、community、AS path 和路由政策：請參閱 [vendor-x 路由政策](vx-policy.md)|

## 介面 {#interfaces}

實體埠依其類型和位置命名：`xe-0/0/0` 到 `xe-0/0/47` 是 [vx-edge](ds-vx-edge.md) 的 SFP+ 埠，`et-0/0/48` 到 `et-0/0/53` 是它的 QSFP28 埠。`lo0` 是回環介面。位址依位址族設定在邏輯單元 0 上：

```vendorx
set interfaces xe-0/0/0 description "Bastion IP Transit"
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces xe-0/0/0 unit 0 family inet6 address 2a00:9e8:11c::31/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set interfaces lo0 unit 0 family inet6 address 2a0e:b7c0:100::3/128
```

|陳述式|意義|
|---|---|
|`interfaces IF unit 0 family inet address A/LEN`|IPv4 位址及其子網路長度（主機位元不為零）|
|`interfaces IF unit 0 family inet6 address A/LEN`|IPv6 位址|
|`interfaces IF mtu N`|媒體 MTU，包含 14 位元組的乙太網路標頭：`mtu 9014` 得到 9000 的 IP MTU。未設定時 IP MTU 為 1500|
|`interfaces IF disable`|管理上關閉|
|`interfaces IF description TEXT`|備註；含空格時請加引號|

遊戲中只有單元 0。完全沒有 `interfaces` 陳述式的埠是關閉的（請參閱[差異](vx-differences.md)）。

## 路由選項 {#routing-options}

```vendorx
set routing-options router-id 185.232.112.3
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set routing-options static route 212.103.174.128/25 next-hop 212.103.28.48
set routing-options rib inet6.0 static route 2a0e:b7c0:100::/48 discard
```

|陳述式|意義|
|---|---|
|`router-id A.B.C.D`|在 OSPF 與 BGP 中的識別。未設定時：`lo0` 的第一個 IPv4 位址，否則為所設定的最低 IPv4 位址|
|`autonomous-system N`|你的 AS 號碼；只要有 BGP 群組設定了 neighbor 就必填|
|`static route P next-hop A`|經由直連子網路上閘道的 IPv4 靜態路由|
|`static route P discard`|默默丟棄：發起彙總前綴的常用方式|
|`static route P reject`|丟棄並回應「unreachable」|
|`rib inet6.0 static route P …`|IPv6 靜態路由，選項相同|

`next-hop`、`discard` 和 `reject` 會互相取代：設定其中一個就會移除另一個。

## OSPF {#ospf}

`protocols ospf` 承載 IPv4，`protocols ospf3` 承載 IPv6。區域可以寫成數字或點分格式（`0` 即 `0.0.0.0`）。介面以含單元的名稱指定；`xe-0/0/2` 代表 `xe-0/0/2.0`。

```vendorx
set interfaces xe-0/0/2 unit 0 family inet address 10.0.13.1/31
set interfaces xe-0/0/2 unit 0 family inet6 address fd00:13::1/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set protocols ospf area 0 interface xe-0/0/2
set protocols ospf area 0 interface lo0 passive
set protocols ospf3 area 0 interface xe-0/0/2 metric 10
```

|陳述式|意義|
|---|---|
|`area ID interface IF`|在該區域的這個介面上執行 OSPF|
|`… metric N`|介面成本。預設 1（`lo0` 為 0）|
|`… passive`|宣告介面的子網路但不建立鄰接關係|

BIRD 的預設成本是 10。vx-edge 與 linux-bird 路由器共用同一個網路時，請在 vx-edge 上設定 `metric 10`（或在 BIRD 中設定 `cost`），讓兩邊對路徑的判斷一致。請參閱 [OSPF](ospf.md)。

## BGP {#bgp}

會話以群組組織。群組有類型，其設定套用到群組中的每個 neighbor；neighbor 可以覆寫 `peer-as`、`local-address`、`import` 和 `export`。

```vendorx
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement from-upstream then accept
set policy-options policy-statement to-upstream term own from protocol static
set policy-options policy-statement to-upstream term own then accept
set policy-options policy-statement to-upstream then reject
set policy-options policy-statement next-hop-self then next-hop self
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import from-upstream
set protocols bgp group bit export to-upstream
set protocols bgp group bit neighbor 212.103.28.48
set protocols bgp group core type internal
set protocols bgp group core local-address 185.232.112.3
set protocols bgp group core export next-hop-self
set protocols bgp group core neighbor 185.232.112.1
set protocols bgp group core neighbor 185.232.112.2
```

|陳述式|意義|
|---|---|
|`group G type T`|`external`（eBGP）或 `internal`（iBGP）；必填|
|`peer-as N`|neighbor 的 AS；external 群組必填。internal 群組使用你自己的 AS|
|`neighbor A`|每個 neighbor 位址一個會話；承載其位址所屬的位址族（IPv4 或 IPv6）|
|`local-address A`|會話的來源位址：回環位址之間的 iBGP 就用你的回環位址|
|`import P` / `import [ P1 P2 ]`|匯入政策鏈|
|`export P` / `export [ P1 P2 ]`|匯出政策鏈|
|`multihop`|eBGP neighbor 不是直連的|
|`cluster A.B.C.D`|僅限 internal 群組：這台路由器把路由反射給群組中的 neighbor（路由反射器）|
|`family inet unicast`、`family inet6 unicast`|把群組限制在這些位址族|
|`family inet unicast prefix-limit maximum N`|計算每個鄰居在該位址族送來的前綴數，隱藏路由也算在內。超過 N 本身不會改變任何事|
|`family inet unicast prefix-limit teardown`|超過 N 時關閉該會話：`show bgp summary` 顯示 `Idle`，並計一次 flap（振盪）。不久後會話會重新建立；在遊戲中就是隔天早上，如果鄰居送來的前綴仍然太多，它會再次關閉並多計一次 flap。改動了該會話設定的提交會讓它立即恢復|
|`family inet unicast prefix-limit teardown idle-timeout M`|同上，但會話在 M 分鐘後（1–2400）恢復。遊戲中的一天按 1440 分鐘計算|
|`family inet unicast prefix-limit teardown idle-timeout forever`|會話維持關閉，提交也不會讓它恢復，直到執行 `clear bgp neighbor ADDRESS`|
|`family inet unicast prefix-limit teardown P`|P（1–100）是 Junos 開始記錄警告時相對 N 的百分比；與其餘部分顯示在同一行，例如 `teardown 80 idle-timeout 30;`。它不改變其他任何東西|
|`description TEXT`|備註|

`set … import P` 會把 P 加到鏈的尾端，而不是取代原有內容。要從鏈中移除政策，請用 `delete … import OLD`，並以 `show` 檢查。

沒有任何政策時，**external** 群組什麼都不接受、什麼都不宣告。**internal** 群組接受一切，並宣告它所使用的 BGP 路由。政策鏈如何評估，請見[路由政策](vx-policy.md)頁面。
