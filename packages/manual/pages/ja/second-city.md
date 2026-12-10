---
title: ウォークスルー - 2 つ目の都市
section: Business
order: 7
topics: tutorial-second-city, dual-homing, hot-potato, cold-potato
---
第 6 章では 2 つ目の都市を開きます。数百 km 離れた[リモートデータセンター](remote-datacenter.md)、そこへつなぐ長距離回線、現地の transit（インターネット接続の仕入れ）の上流、そして各都市に 1 回線ずつ欲しいという顧客です。章の最後にはファイバーの切断が待っています。このウォークスルーでは章の手順を順に追います。例では 2 つ目の都市 Vossberg（サイト `vsb1`、ルーター `br1.vsb1`）、本拠地のルーター `br1.ald1` と `br2.ald1`、AS207257 を使います。ご自分のメールにある名前とアドレスに置き換えてください。

## 1. 2 つ目の都市のルーター {#1-a-router-in-the-second-city}

[カタログ](app-catalogue.md)で配送先にリモートデータセンターを選び、r-small、LR 光モジュール（optic）、パッチケーブルを注文します。配送には 3 営業日かかります。現地に自社のスタッフはいないので、そのサイトに対する [DCIM](app-dcim.md) の操作はすべて[リモートハンズ](remote-hands.md)のチケットになります。まずルーターを搭載し、完了メールが届いたら電源 2 系統を給電系統 A と B に接続してもらいます。10 件に 1 件は間違えるので、先に進む前に DCIM で 1 件ずつ確認してください。

## 2. 長距離回線 {#2-a-long-haul-circuit}

各キャリアは 2 つのデータセンター間の同じルートを、それぞれ自社のファイバーで販売しています。[長距離回線](carrier-portal.md)を参照してください。直通ルートは高く遅延が最も短く、遠回りは安くて遅いです。納期は数週間に及ぶので、早めに発注してください。注文メールと 2 通の LOA に、各端の cross-connect とパッチパネルのポートが書かれています。

都市をつなぐだけなら回線 1 本で足ります。別のキャリアの別ルートでもう 1 本あれば、ファイバーが切れてもバックボーンは止まりません。これが冗長化です。同じキャリアの 2 回線は同じ管路を通ることが多く、掘削機 1 台で両方とも切れてしまいます。

## 3. 都市をまたぐ OSPF と iBGP {#3-ospf-and-ibgp-across-the-cities}

今のうちに、回線の速度に合った LR 光モジュールで両端をつないでおけば、キャリアが回線を引き渡した日にリンクが上がります。両端に /31 のアドレスを 1 つずつ設定し、新しいルーターにループバックを設定します。

```networkd 30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.13.1/31
Address=fd00:13::1/127
```

新しいルーターは回線上で都市内のリンクより高いコストの OSPF を動かし、本拠地の各ルーターのループバックと iBGP を張ります。本拠地の各ルーターには対応する iBGP セッションを追加し、回線のインターフェースはすでに動かしている OSPF プロトコルの area 0 に加えます。OSPF プロトコルを 2 つ目として作ると別のドメインになり、本拠地のルーター同士がそれを通じて互いの経路を学べません。

```bird
router id 185.232.112.4;
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 185.232.112.0/24 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_br1 {
  local as 207257;
  neighbor 185.232.112.1 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp ibgp_br2 {
  local as 207257;
  neighbor 185.232.112.2 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}
```

回線が上がると `birdc show ospf neighbors` に相手のルーターが Full と表示され、回線越しの `ping` でそのルートの遅延が分かります。

## 4. 2 つ目の都市の上流 {#4-upstream-in-the-second-city}

2 つ目の都市の上流は、リモートデータセンターの最初のパッチパネルのポート 1 に cross-connect としてポートを引き渡します。リモートハンズにルーターへつないでもらい、そのポートに上流のメールにあるアドレスを設定し、[最初の上流](first-upstream.md)と同じようにアドレスファミリーごとにセッションを 1 つ張ります。エクスポートするのは自社と顧客の経路だけです。

```bird
filter announce { if source = RTS_STATIC then accept; reject; }

protocol bgp vlt {
  local as 207257;
  neighbor 91.207.55.10 as 41234;
  ipv4 { import all; export filter announce; };
}
```

## 5. 両方の都市にまたがる顧客 {#5-a-customer-in-both-cities}

dual-homed（デュアルホーム）の顧客は各都市に 1 回線ずつ持ち、どちらも同じ AS です。契約すると、メールの操作で LOA が各データセンターに 1 通ずつ送られます。各 cross-connect をそれぞれのデータセンターの空きパッチパネルポートに引き込んでもらい、本拠地では本拠地のルーターに、2 つ目の都市ではそこのルーターにつなぎます。顧客の AS を as-set に、プレフィックスをすべてのルーターの announce フィルターに加え、各回線でアドレスファミリーごとにセッションを 1 つ、いつもの[インポートフィルター](provisioning.md#5-configure-the-sessions)で動かします。

```bird
protocol bgp cust_c6_b {
  local as 207257;
  neighbor 10.255.6.3 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export all; };
}
```

各都市のルーターが顧客のプレフィックスを受け取れば、顧客は両方の都市で開通しています。どちらかの都市がリンクを失っても、もう一方が顧客を運び続けます。

## 6. Hot potato か cold potato か {#6-hot-or-cold-potato}

ルーターが 2 つの都市にあるなら、トラフィックがどこで自社ネットワークを出るかを決められます。

|方針|起きること|方法|
|---|---|---|
|Hot potato（ホットポテト）|各都市ができるだけ早く自分の上流に渡します。回線の負荷は小さくなります。|2 つ目の都市の上流に、本拠地で優先している上流と同じ local-pref を付けます。|
|Cold potato（コールドポテト）|すべてのトラフィックを 1 つの都市の上流から出し、もう一方の都市のトラフィックはバックボーンで運びます。|遠い上流の local-pref を低くしたままにし、dual-homed の顧客には出口の都市の回線で低い MED を送ります。|

自社のルーターがどちらから出るかは local-pref が決めます（[最適経路の選択](bgp.md#best-path-selection)）。MED は顧客側の話です。両方の回線は同じ AS から来るので、顧客のルーターは MED を比べ、低いほうの回線にトラフィックを送ります。結果は各ルーターで `birdc show route for <address> all` を使って確認します。選択が判定されるのは、すべての上流が動いている間だけです。上流のメンテナンス日や障害中は、選択に関係なく経路がその上流を迂回するので、判定はその上流が戻ってからになります。

```bird
filter med_near { bgp_med = 10; accept; }
filter med_far { bgp_med = 50; accept; }

protocol bgp cust_c6 {
  local as 207257;
  neighbor 10.255.6.1 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export filter med_near; };
}
```

もう一方の都市の回線は `med_far` でエクスポートします。

## 7. 切断 {#7-the-cut}

遅かれ早かれ、掘削機がファイバーを見つけます。回線の両端で光が失われ、OSPF は隣接関係を落とし、回線越しの iBGP セッションも落ちます。その後どうなるかは、何を作ったか次第です。

- 別ルートの 2 本目の回線があれば、OSPF はそちらへ移り、ほかは何も変わりません。トラフィックはバックボーンにとどまります。
- 回線が 1 本だけなら、各都市は孤立します。dual-homed の顧客には引き続き到達できます。各都市の上流が、その都市の回線から顧客のプレフィックスを受け取り続けるからです。片方の都市だけに接続している顧客は、もう一方の都市の上流の向こうにあるインターネットを失います。

すぐにキャリアへ[仕入先チケット](app-tickets.md#supplier-tickets)を起票してください。知らせれば SLA 内にファイバーを融着しますが、誰も知らせなければずっと後になります。切断の間ずっと、顧客にすべての上流から到達できれば、この章は完了です。上流自身のメンテナンスや障害で止まっている上流は数えません。
