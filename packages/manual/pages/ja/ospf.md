---
title: OSPF
section: Concepts
order: 2
topics: ospf, igp
---
OSPF（Open Shortest Path First）は内部ゲートウェイプロトコル（IGP）です。1 つのネットワークのルーター間で動作し、ルーター間の最短経路を求めます。自社ルーターのループバックと内部リンクを互いに到達可能にするために使います。顧客やインターネットの経路は OSPF には入れず、[BGP](bgp.md) で扱います。

## 仕組み {#how-it-works}

共有リンク上のルーターはネイバーになります。各ルーターは自分のリンクとそのコストをほかのすべてのルーターに伝えるため、すべてのルーターがエリア全体の地図を知ることになります。そして各ルーターが、すべての宛先への最短経路を自分で計算します。リンクが落ちるとルーターは再計算し、トラフィックは次に良い経路へ移ります。

## コスト {#costs}

各インターフェースにはコストがあり、経路のコストは経由して出ていくリンクのコストの合計です。合計が最も低いものが選ばれます。コストが等しければ優先度も等しくなります。遅いリンクや優先度の低いリンクには高いコストを付けます。BIRD の既定コストは 10 です。

## エリア {#areas}

大きなネットワークは、バックボーンであるエリア 0 を中心に OSPF をエリアに分けます。各ルーターが全体の地図を知っているのは自分のエリアだけです。エリア 0 とほかのエリアの両方にインターフェースを持つルーターはエリア境界ルーター（ABR）で、各エリアの経路をほかのエリアへ、必ずエリア 0 を通して要約します。エリア内の経路（`RTS_OSPF`、birdc では ` I`）は、コストにかかわらず別のエリアからの経路（`RTS_OSPF_IA`、` IA`）に必ず勝ちます。エリア 0 への ABR がないエリアには、ほかのエリアの経路が届きません。小さなネットワークはエリア 0 だけを使います。

## 外部経路 {#external-routes}

ルーターは OSPF の外の経路を OSPF に持ち込めます。OSPF チャネルのエクスポートフィルターが static 経路と `protocol direct` のプレフィックスを選び、それらが外部経路になります。このルーターは AS 境界ルーター（ASBR）になります。BIRD は外部経路をタイプ 2、メトリック 10000 にします。birdc では ` E2 (150/M1/10000)` と表示され（M1 は ASBR までの距離）、フィルターからは `source = RTS_OSPF_EXT2` に見えます。エリア内の経路とほかのエリアからの経路は、外部経路に勝ちます。

```bird
protocol ospf v2 core {
  ipv4 { import all; export where source = RTS_STATIC; };
  area 0 {
    interface "eth3";
  };
}
```

## stub エリアと NSSA {#stub-and-nssa-areas}

stub エリアには外部経路が入りません。代わりに ABR がデフォルト経路（`0.0.0.0/0`、コストは `default cost`、指定がなければ 1000）を送ります。`summary yes` がなければ ABR はそれ以外を何も送らないので、エリアのルーターに見えるのは自分のエリアとデフォルト経路だけです。NSSA（not-so-stubby area）もデフォルト経路を受け取り、さらに独自の ASBR を持てます。その外部経路は NSSA の中をタイプ 7 として流れ、ABR の 1 台（トランスレーター）がそれをネットワークのほかの部分向けの通常の外部経路に変えます。ABR が複数あれば `translator yes` のものが変換し、なければルーター ID の最も高いものが変換します。

エリア 0 は stub にも NSSA にもできません。エリアのすべてのルーターがその種類で一致していなければ、互いの hello を捨てます。ネイバーは現れず、BIRD は `area type mismatch` をログに書きます。

```bird
protocol ospf v2 branch {
  area 1 {
    stub;
    default cost 50;
    interface "eth3";
  };
}
```

## 仮想リンク {#virtual-links}

どのエリアもエリア 0 に接していなければなりません。接していないエリアは、別のエリアを通る仮想リンクでつなぎます。両端で、通過するエリアの中に相手を指す `virtual link ROUTER-ID;` を書きます。両端が通過エリアの中で互いに到達できると、リンクはバックボーンのリンク（`show ospf neighbors` では `vlink1`）として up し、そのコストは通過エリア内での距離になり、遠い側のエリアのルーターが ABR になります。stub エリアと NSSA は通過エリアにできません。

```bird
protocol ospf v2 core {
  area 1 {
    interface "eth3";
    virtual link 10.255.0.1;
  };
  area 2 {
    interface "eth4";
  };
}
```

## 等コスト経路 {#equal-cost-paths}

ある宛先への経路が複数あってコストが同じとき、BIRD はそのすべてを保持し（ECMP。`ecmp yes`、next hop は最大 16 個）、カーネルがトラフィックをそれらに分けます。`ip route` は経路ごとに `nexthop` 行を持つ 1 本の経路を、`birdc show route` は経路ごとに `via` 行を表示します。各フローは 1 本の経路にとどまるので、ping と traceroute はそのうちの 1 本をたどります。多数のフローはインターフェースの `ecmp weight` に比例してすべての経路に広がります。next hop が落ちると、その分はすぐにほかの経路へ移ります。`ecmp no` は経路を 1 本だけにします。static 経路は複数の `via` を取れ、BGP の経路はカーネルプロトコルの `merge paths` でカーネル上のマルチパスになります。

```text
root@br1:~# ip route show 10.255.0.4/32
10.255.0.4/32 proto bird metric 32
	nexthop via 10.0.12.1 dev eth3 weight 1
	nexthop via 10.0.13.1 dev eth4 weight 1
```

## 認証 {#authentication}

インターフェースに `authentication simple`（平文パスワード、OSPFv2 のみ）または `authentication cryptographic`（鍵付きダイジェスト）と `password "TEXT";` を書くと、隣接関係を守れます。両端の種類とパスワードが同じでなければなりません。違うと互いのパケットを捨てます。`show ospf neighbors` ではネイバーが `Init` になり、経路は交換されず、BIRD は `Authentication failed for nbr … - wrong password` をログに書きます。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" {
      authentication cryptographic;
      password "s3cret";
    };
  };
}
```

## ブロードキャストセグメント {#broadcast-segments}

同じスイッチにインターフェースをつないだルーターは、1 つのセグメントを共有します。そこで代表ルーター（DR）とバックアップ（BDR）を選びます。`priority` の高いものが勝ち（既定値は 1、`priority 0` は DR になりません）、次にルーター ID の高いものが勝ちます。どのルーターも DR と BDR とは `Full` のネイバーになり、どちらでもないルーターどうしは `2-Way` のままで、これは正常です。2 台のルーターを結ぶケーブルには DR は要りません。

## stub インターフェース {#stub-interfaces}

stub（パッシブ）インターフェースは、プレフィックスを広報しますがネイバーを作りません。ループバックは常に stub です。ほかの会社に向いたインターフェースも stub にするか、OSPF から外してください。事業者や顧客と OSPF ネイバーを作ることは決して望ましくありません。

## OSPF のバージョン {#ospf-versions}

OSPFv2 は IPv4 を、OSPFv3 は IPv6 を運びます。デュアルスタックのネットワークでは両方を動かします。BIRD ではこれらは `protocol ospf v2` と `protocol ospf v3` の 2 つのプロトコルです。[BIRD の OSPF](bird-protocols.md#ospf) を参照してください。

## 確認 {#checking}

`birdc show ospf neighbors` で、すべてのネイバーが `Full` 状態（スイッチ上で DR でも BDR でもないルーターどうしは `2-Way`）であることを確かめます。`birdc show ospf interface` は各インターフェースのエリア、状態、コストを表示し、`birdc show route protocol NAME` は OSPF が計算した経路を一覧します。ネイバーがいなければ、リンクが up していること（`ip link`）、両側に同じサブネットのアドレスがあること、両側がそのインターフェースで同じエリアの OSPF を動かしていることを確認してください。`Init` のまま止まっているネイバーは、認証の種類かパスワードが違います。まったく現れないネイバーは、種類の違うエリアにいるのかもしれません。
