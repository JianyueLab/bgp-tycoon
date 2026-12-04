---
title: ウォークスルー - 買収
section: Business
order: 10
topics: tutorial-acquisition, migration, interconnect
---
第 7 章では会社を買収します。CEO が提案し、あなたが調べ（[デューデリジェンス](due-diligence.md)）、価格をまとめ（[会社の買収](acquisitions.md)）、そのネットワークを顧客の誰にも気づかれずに自社のネットワークへ移します。このウォークスルーでは移行を一歩ずつたどります。例では買収先 Kestrel Valley Internet（AS15623、`185.112.148.0/22` と `2a0b:7e40::/32`、ルーター `edge1.klm1` と `edge2.klm1`、ループバック `185.112.148.1` と `185.112.148.2`）、自社のルーター `br1.ald1`（ループバック `185.232.112.1`）と自社の AS207257 を使います。実際には自分のメールにある名前とアドレスを使ってください。

## 手順の順番 {#the-order-of-the-steps}

どの手順もネットワーク上で確認されます。移行中は毎朝 CTO が、買収先の顧客がそれぞれ Internet と往復できるかを確認します。ある朝つながらなかった顧客は、移行の評価を下げます。

|不通の顧客・朝|評価|
|---|---|
|なし|A|
|3 まで|B|
|10 まで|C|
|それ以上|D|

以下の順番なら全顧客がつながったままです。顧客のルーターは最初から最後まで同じネイバーと同じ AS を相手にし、自社のバックボーンが引き継げるまでは古い transit（インターネット接続の仕入れ）が顧客を運びます。

## 1. ネットワークの相互接続 {#1-interconnect-the-networks}

クロージングが済むと、キャリアのポータルで自社と 2 つ目の都市から買収先のサイトへの回線を注文できるようになります（[長距離回線](carrier-portal.md)）。1 本注文し、LR の光モジュール（optic）とパッチケーブルを両方のサイトへ送ります。買収先のサイトでの作業はすべて[リモートハンズ](remote-hands.md)のチケットです。回線は 1 台目のルーターの空きポート、transit のポートの隣に収容します。

両端に /31 と /127 のアドレスを付けます。

```networkd 70-eth8.network
[Match]
Name=eth8

[Network]
Address=10.0.30.0/31
Address=fd00:30::/127
```

次に 2 つの ASN の間で eBGP を、アドレスファミリーごとに 1 セッション張ります。自社側は買収先から届く経路をインポートし、まだ何もエクスポートしません。

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 15623;
  ipv4 { import all; export none; };
}

protocol bgp acq_klm1_6 {
  local as 207257;
  neighbor fd00:30::1 as 15623;
  ipv6 { import all; export none; };
}
```

買収先の 1 台目のルーターには自社向けのグループを作り、買収先自身のプレフィックスと顧客のプレフィックスだけを、自分を next hop にしてエクスポートします。このルーターには自前の AS、`all-customers` プレフィックスリスト、`from-transit` ポリシーがすでにあります。最初の数行はそれで、参考のために載せています。

```vendorx
set routing-options autonomous-system 15623
set policy-options prefix-list all-customers 31.172.201.0/24
set policy-options policy-statement from-transit then accept
set interfaces xe-0/0/45 description "interconnect: ald1"
set interfaces xe-0/0/45 unit 0 family inet address 10.0.30.1/31
set interfaces xe-0/0/45 unit 0 family inet6 address fd00:30::1/127
set policy-options policy-statement to-player term own from route-filter 185.112.148.0/22 exact
set policy-options policy-statement to-player term own from route-filter 2a0b:7e40::/32 exact
set policy-options policy-statement to-player term own then next-hop self
set policy-options policy-statement to-player term own then accept
set policy-options policy-statement to-player term customers from prefix-list all-customers
set policy-options policy-statement to-player term customers then next-hop self
set policy-options policy-statement to-player term customers then accept
set policy-options policy-statement to-player then reject
set protocols bgp group player type external
set protocols bgp group player peer-as 207257
set protocols bgp group player import from-transit
set protocols bgp group player export to-player
set protocols bgp group player neighbor 10.0.30.0
set protocols bgp group player neighbor fd00:30::
```

キャリアが回線を引き渡した日にセッションが確立します。

## 2. 顧客向けの local-as {#2-local-as-for-the-customers}

ここで買収先のルーターを自社の AS で動かします。顧客のルーターは AS15623 とピアしたままで、気づかれてはいけません。顧客グループに [local-as](vx-local-as.md) 15623 を設定します。`private` は顧客から届く経路に AS15623 を付けず、`no-prepend-global-as` は顧客へ送る経路に自社の AS を付けません。顧客には以前とまったく同じものが見えます。transit は当面 AS15623 のままにし、自社向けのグループは iBGP になります。1 台目のルーターでは `cluster` で自社向けのルートリフレクターにし、2 台目の顧客の経路がそれを通って自社に届くようにします。

```vendorx
set routing-options autonomous-system 207257
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group transit type external
set protocols bgp group transit peer-as 43219
set protocols bgp group transit local-as 15623
set protocols bgp group player type internal
set protocols bgp group player cluster 185.112.148.1
```

2 台は一度に変更してください。片方が AS207257、もう片方が AS15623 の間は 2 台の間の iBGP セッションが落ち、2 台目は transit を失います。`delete protocols bgp group player peer-as` で自社向けグループの古いピア AS を消します。自社側では同じセッションが iBGP になり、自社の経路をエクスポートします。

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

どちらのルーターでも `show bgp neighbor` で、顧客セッションごとに `Local AS: 15623 Local System AS: 207257` と表示されます。

## 3. バックボーン {#3-the-backbone}

相互接続の上で、すでに動かしている area 0 に OSPF を、長距離リンクと同じコスト 100 で追加し、ループバック同士が届くようにします。次にループバック間の iBGP です。買収先の各ルーターと自社のルーターの間で、next hop self で張ります。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "eth8" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_edge1 {
  local as 207257;
  neighbor 185.112.148.1 as 207257;
  source address 185.232.112.1;
  ipv4 { import all; export all; next hop self; };
}
```

買収先のルーターでは（OSPF の行は 1 台目だけ）：

```vendorx
set routing-options autonomous-system 207257
set protocols ospf area 0.0.0.0 interface xe-0/0/45.0 metric 100
set protocols bgp group core type internal
set protocols bgp group core neighbor 185.232.112.1 local-address 185.112.148.1
```

1 台目の `show ospf neighbor` で自社のルーターが Full、それぞれの `show bgp summary` で自社のループバックとのセッションが Established になります。

## 4. 自社の AS からのプレフィックス {#4-prefixes-from-our-as}

買収先のプレフィックスは AS207257 から、顧客のプレフィックスは自社経由で広報します。

1. [RIR ポータル](registry.md)で、両方のプレフィックスに origin AS207257 の ROA と route object を追加し、顧客の ASN を自社の as-set に加えます。顧客自身の route object は買収とともに引き継がれています。
2. 相互接続のあるルーターの announce フィルターにプレフィックスを加えます。
3. 翌朝、新しい ROA が [RPKI](rpki.md) キャッシュに届いたら、AS15623 を指す ROA と route object をすべて削除し、買収先の transit を外します。AS15623 を経由して上流に届く経路を残してはいけません。

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 185.112.148.0/22 ] then accept;
  if net ~ [ 2a0b:7e40::/32 ] then accept;
  if net ~ [ 31.172.201.0/24 ] then accept;
  reject;
}
```

```text
noc@edge1> configure
noc@edge1# delete protocols bgp group transit
noc@edge1# commit
commit complete
```

逆の順番にすると、キャッシュが追いつくまで上流がプレフィックスを破棄し、買収先のアドレス空間が 1 日つながらなくなります。

## 5. 旧 AS の廃止 {#5-retire-the-old-as}

RIR ポータルの「リソース」で AS15623 を返却します。まだ使われているうちはレジストリが拒否します（[旧 AS の返却](due-diligence.md#returning-the-old-as)）。顧客の local-as は数に入りません。そのあと[「財務」](app-finance.md)の「契約」で買収先の上流の契約に解約通知を出します。契約は更新されず、最終日の翌日に上流が cross-connect を撤去します。

これで章は終わりです。CTO が移行を評価し、[取締役会](board.md)が 5 営業日後に最終レビューを行います。
