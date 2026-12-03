---
title: vendor-x local-as
section: vendor-x reference
order: 7
topics: local-as, vx-local-as
---
`local-as` を使うと、BGP の group や neighbor を `routing-options autonomous-system` とは別の AS で動かせます。別のネットワークを買収しても、その顧客は元の AS とセッションを張り続けます。`local-as` があれば、ルーターはそれらのセッションでは旧 AS として応答し、それ以外ではすでに自社の AS で動きます。相手側は誰も設定を変えずに済みます。例では自社を AS207257、買収したネットワークの旧 AS を AS15623、顧客を AS198765、上流を AS25834 とします。

## 構文 {#syntax}

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/3 unit 0 family inet address 185.112.151.6/31
set policy-options prefix-list ashby 176.124.201.0/24
set policy-options policy-statement from-ashby term own from prefix-list ashby
set policy-options policy-statement from-ashby term own then accept
set policy-options policy-statement from-ashby then reject
set policy-options policy-statement to-customers term bgp from protocol bgp
set policy-options policy-statement to-customers term bgp then accept
set policy-options policy-statement to-customers then reject
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group customers export to-customers
set protocols bgp group customers neighbor 185.112.151.7 peer-as 198765
set protocols bgp group customers neighbor 185.112.151.7 import from-ashby
```

`local-as` は group か個々の neighbor に設定します。neighbor の設定はその group の設定を置き換えます。表示は 1 行です。

```text
local-as 15623 private no-prepend-global-as;
```

|オプション|効果|
|---|---|
|`local-as N`|セッションを AS N で動かします。ルーターは OPEN メッセージで N を送るので、相手は `peer-as N` のままで構いません。以下のオプションを使うときも必須です|
|`private`|このセッションで受け取った経路に N を付けません。ほかのピアには旧 AS が見えません|
|`no-prepend-global-as`|この neighbor に送る更新には N だけを付け、自社の AS は付けません|
|`alias`|N と自社の AS を同等に扱います。相手が期待するほうの AS でセッションが確立し、その AS だけが付加されます。`private` とは排他です（後から設定したほうが残ります）|

## 相手に見える経路 {#what-the-neighbor-sees}

上流からの経路（顧客に送るもの）と顧客自身の経路（上流に送るもの）の AS path です。

|設定|顧客に見える|上流に見える|
|---|---|---|
|`local-as 15623`|`15623 207257 25834`|`207257 15623 198765`|
|`local-as 15623 private`|`15623 207257 25834`|`207257 198765`|
|`local-as 15623 no-prepend-global-as`|`15623 25834`|`207257 15623 198765`|
|`local-as 15623 private no-prepend-global-as`|`15623 25834`|`207257 198765`|
|`local-as 15623 alias`（15623 で確立）|`15623 25834`|`207257 198765`|

移行では通常 `private no-prepend-global-as` を使います。顧客には買収前とまったく同じ経路が見え、インターネットのほかの部分には旧 AS が見えません。ルーター自身が起点となる経路（static と直結）には local AS だけが付きます。

ループ検出では自社の AS と、ルーターに設定されたすべての `local-as` を調べます。そのどれかを含む経路は破棄されます。

## 確認する {#checking-it}

`show bgp neighbor` は、セッションが使っている AS を `Local:` の行に、両方の番号を `Local AS:` の行に表示します。

```text
noc@br1> show bgp neighbor 185.112.151.7
Peer: 185.112.151.7+179 AS 198765 Local: 185.112.151.6+62343 AS 15623
  Group: customers             Routing-Instance: master
  Forwarding routing-instance: master
  Type: External    State: Established    Flags: <Sync>
  Last State: OpenConfirm   Last Event: RecvKeepAlive
  Last Error: None
  Export: [ to-customers ] Import: [ from-ashby ]
  Options: <Preference PeerAS LocalAS Refresh>
  Holdtime: 90 Preference: 170 Local AS: 15623 Local System AS: 207257
  Number of flaps: 0
```

`show bgp summary` には相手の AS が表示されたままです。`local-as` がないと、旧 AS を期待する顧客は自社の AS を拒否します。セッションは `Active` のままで、`show bgp neighbor` には `Last Error: Open Message Error` と表示されます。

## BIRD の場合 {#the-same-in-bird}

BIRD にはルーター全体の AS がなく、protocol ごとに `local as` を持ちます。ほかの protocol と違う `local as` を持つ protocol は、その AS だけで話します。`local-as … private no-prepend-global-as` と同じです。

```bird
protocol bgp ashby {
  local as 15623;
  neighbor 212.103.28.48 as 198765;
  ipv4 {
    import where net ~ [ 176.124.201.0/24 ];
    export where source = RTS_BGP;
  };
}

protocol bgp bit {
  local as 207257;
  neighbor 213.187.63.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

`birdc show protocols all ashby` には `Local AS: 15623` と表示されます。BIRD のループ検出は protocol ごとの AS だけを見ます。

## Junos との違い {#differences-from-junos}

- `local-as loops N` には対応していません。AS が経路に 1 回でも含まれていれば破棄されます。
- `alias` では、ゲームは相手が期待する AS ですぐにセッションを確立します。Junos はまず local AS を試し、交互に試行します。
- `protocols bgp` 直下（全 group 共通）の `local-as` には対応していません。各 group に設定してください。
