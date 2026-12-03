---
title: ウォークスルー - IX に参加する
section: Business
order: 4
topics: tutorial-ix, route-servers
---
自社ネットワークと地元のインターネットエクスチェンジ（IX）にいるネットワークとの間のトラフィックは transit（インターネット接続の仕入れ）のリンクを通り、その 1 Mbps ごとに費用がかかります。このウォークスルーでは、エクスチェンジに参加し、route server（経路を集約して配布するサーバー）経由とバイラテラルで peering（相互接続）し、トラフィックが IX を通るようにします。例では Aldermere Internet Exchange（AMIX）と AS207257 を使います。実際には自社に届いたメールの名前とアドレスを使ってください。概念は [インターネットエクスチェンジと peering](ix.md) を参照してください。

## 1. ポートを申し込む {#1-apply-for-a-port}

[ブラウザ](app-browser.md) で会員ポータル（`my.amix.net`）を開き、**Ports** へ進みます。ルーター、光モジュールもケーブルも挿さっていない空きポート、速度を選びます。10G ポートには SFP+ の LR 光モジュール（optic）を使います。初期費用はその場で支払い、月額料金はポートが開通した日から始まります。

エクスチェンジからメールで、peering LAN 上の自社アドレス、route server のアドレス、データセンター宛てに手配した cross-connect（構内配線）が届きます。

## 2. cross-connect をパッチする {#2-patch-the-cross-connect}

cross-connect は顧客の回線と同じように meet-me room（事業者間接続室）に届きます。[DCIM](app-dcim.md) でルーターのラックにあるパッチパネルの空きポートをクリックし、そこへ cross-connect を届けてもらいます（[リモートハンズ](remote-hands.md) の作業）。申し込んだルーターポートに LR の光モジュールを挿し、cross-connect が実際に届いたパネルポートへパッチします。翌朝ポートが開通し、エクスチェンジからその旨のメールが届きます。

## 3. route server とのセッション {#3-route-server-sessions}

ポートに LAN アドレスを設定します。

```networkd 50-eth8.network
[Match]
Name=eth8

[Network]
Address=185.1.53.147/24
Address=2001:7f8:d8::93:1/64
```

エクスチェンジで受け取るものにはすべてフィルターが必要です。peer からデフォルトルート、自社のプレフィックス、/24（IPv4）や /48（IPv6）より長いものを決して受け入れないでください。誤った広報 1 つで自社のトラフィックが持っていかれます。次に、各 route server とアドレスファミリーごとに 1 つずつセッションを張り、そのフィルターでインポートし、エクスポートは自社と顧客の経路だけ、つまり上流とのセッションですでに使っている広報フィルターにします。

```bird
# already in bird.conf: the announce filter of your upstream sessions
filter announce { if source = RTS_STATIC then accept; reject; }

filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  accept;
}

filter ix_in6 {
  if net = ::/0 then reject;
  if net ~ [ 2a0e:b7c0:100::/48+ ] then reject;
  if net ~ [ ::/0{49,128} ] then reject;
  accept;
}

protocol bgp amix_rs1 {
  local as 207257;
  neighbor 185.1.53.1 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs1_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:1 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}

protocol bgp amix_rs2 {
  local as 207257;
  neighbor 185.1.53.2 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs2_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:2 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

route server は、上流と同じく IRR（ルーティング登録データベース）のデータ、つまり自社の route object と as-set がカバーするものだけを受け入れます（[RIR と IRR](registry.md#irr-objects) を参照）。`birdc show protocols` で 4 つのセッションがすべて Established になり、`birdc show route protocol amix_rs1` で会員のプレフィックスが、それぞれ会員自身の AS だけをパスとして表示されるはずです。

ゲームは、インポートポリシーにデフォルトルートと自社のプレフィックスを渡してフィルターを確認します。どちらかを受け入れるセッションは数に入りません。

## 4. バイラテラル peering {#4-bilateral-peering}

route server を使わない会員もいれば、直接のセッションを好む会員もいます。ポータルの **Members** ページで、会員の横の **Peering を申し込む** をクリックします。会員は 2 営業日以内に、peering コーディネーターからメールで返事をします。

- **オープン** な会員は承諾します。
- **選択的** な会員は、トラフィックが基準を超えるネットワークを承諾し、それより小さいネットワークは返信に基準を書いて断ります。成長したら改めて申し込みましょう。
- **制限的** な会員は新しいネットワークとは peering しません。

承諾した会員は自分の側を設定し、アドレスをメールで送ってきます。その LAN アドレスに向けて、同じフィルターでアドレスファミリーごとに 1 つずつセッションを追加します。

```bird
# already in bird.conf from step 3: the announce and IX filters
filter announce { if source = RTS_STATIC then accept; reject; }
filter ix_in4 { if net = 0.0.0.0/0 then reject; if net ~ [ 185.232.112.0/24+ ] then reject; if net ~ [ 0.0.0.0/0{25,32} ] then reject; accept; }
filter ix_in6 { if net = ::/0 then reject; if net ~ [ 2a0e:b7c0:100::/48+ ] then reject; if net ~ [ ::/0{49,128} ] then reject; accept; }

protocol bgp amix_as47050 {
  local as 207257;
  neighbor 185.1.53.13 as 47050;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_as47050_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::d:1 as 47050;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

## 5. transit より peering を優先する {#5-peering-before-transit}

会員も transit を買っているので、上流も会員のプレフィックスを、上流の AS を先頭に付けて運んでいます。ある上流に local preference 200 を付けていると（[複数の上流](transit.md#several-upstreams) を参照）、その経路がデフォルトの 100 のエクスチェンジの経路に勝ちます。`birdc show route for 158.181.48.0/20 all` では transit の経路が先頭に表示されます。パスの長さを比べる前に、local preference が高い方が勝つからです（[最適経路の選択](bgp.md#best-path-selection) を参照）。

エクスチェンジからの経路には、両方のインポートフィルターで、どの transit の経路よりも高い local preference を付けます。

```bird
filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  bgp_local_pref = 300;
  accept;
}
```

よく使われる順番は、顧客、peer、transit の順です。

## 6. 比率を見守る {#6-watch-the-share}

[モニター](app-monitor.md) では IX ポートが transit リンクの隣に表示されます。ポータルの peering 比率は、外部トラフィック全体（transit と IX の合計）に占める IX ポートのトラフィックの割合で、各リンクは多い方向で数えます。会員のトラフィックは、会員がそこで自社への経路を持った時点で IX に移り、顧客から会員へのトラフィックは、自社の最適経路がエクスチェンジになった時点で移ります。

transit は 95th（95 パーセンタイル課金）で請求されます（[transit の課金](billing.md) を参照）。IX に移ったトラフィックはそれを下げます。burst（超過分）の支払いはすぐに減り、更新時には commit（契約帯域）を下げられます。ポートは運ぶ量にかかわらず月額固定です。
