---
title: ウォークスルー - 2 台目のルーターの追加
section: Getting started
order: 3
topics: tutorial-dc
---
ルーターが 1 台だけでは単一障害点になります。このウォークスルーでは、同じデータセンターの別のラックに 2 台目のルーターを追加し、2 台をつないで、その間で OSPF と iBGP を動かします。

## 1. ハードウェアを発注する {#1-order-the-hardware}

[カタログ](app-catalogue.md) を開きます。2 台目のルーターには次のものが必要です。

- ルーター本体（例: [r-small](ds-r-small.md)）
- 使うすべてのポート用の光モジュール（optic）。1 台目のルーターへのリンク用に 1 つ、新しいリンクの両端に 1 つずつ
- 適切なファイバーの種類と長さのパッチケーブル

光モジュールとファイバーは一致させる必要があります。データセンター内の短いリンクには通常、マルチモードファイバーで SR の光モジュールを使います。[光モジュール](dc-optics.md) を参照してください。発注品は 3 営業日後にデータセンターの在庫に届き、メールで知らせが来ます。

## 2. ラックへの搭載、電源、ケーブル接続 {#2-rack-power-and-cable-it}

[DCIM](app-dcim.md) を開いてラックに移動し、在庫からルーターを空いている U 位置へドラッグします。ホスト名 `br2.ald1` を入力して **設置** をクリックします。続いて次の作業をします。

1. 各 PSU をクリックし、PSU 1 を給電系統 A に、PSU 2 を給電系統 B につなぎます。両方の PSU が 1 つの給電系統にある機器は単一給電となり、その給電系統が落ちると停止します。[ラックと電源](dc-racks-power.md) を参照してください。
2. ポートをクリックして光モジュールを挿します。
3. 新しいルーターのポートから 1 台目のルーターのポートへドラッグしてケーブルを作ります。別々のラックにあるルーターは通常、パッチパネルを介して接続します。[ケーブル配線](dc-cabling.md) を参照してください。

自社のデータセンターでは、これらの操作はすぐに反映されます。遠隔地のデータセンターでは、操作ごとに [リモートハンズ](remote-hands.md) のチケットになります。

## 3. リンクにアドレスを付ける {#3-address-the-link}

リンクの両端にアドレスを付け、各ルーターにループバックアドレスを付けます。iBGP（同一 AS 内の BGP）セッションはループバックを使います。ルーター間に経路が 1 つでもある限り、ループバックはアップしたままだからです。

たとえば br2 では次のようにします。

```networkd 10-lo.network
[Match]
Name=lo

[Network]
Address=185.232.112.2/32
```

```networkd 20-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
```

## 4. OSPF と iBGP {#4-ospf-and-ibgp}

OSPF はルーター間でループバックを運び、iBGP はインターネットの経路を運びます。br1（ループバック `185.232.112.1`）では次のとおりです。

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

br2 はアドレスを入れ替えた同じ設定にします。`birdc show ospf neighbors` と `birdc show protocols` で確認します。ネイバーは `Full` に、BGP セッションは `Established` になるはずです。

`next hop self` は重要です。これがないと、br2 は next hop が br1 の上流（br2 からは到達できないアドレス）の経路を学習してしまいます。[iBGP](ibgp.md#next-hop-self) を参照してください。

## 5. 上流を移す {#5-move-an-upstream}

上流を新しいルーターに移すには、データセンターでの cross-connect の変更が必要です。DCIM で発注してから、インターフェースのアドレスと BGP セッションを br1 の設定から br2 の設定に移します。ゲームには `rm` がありません。br1 からアドレスを外すには `.network` ファイルを編集し、使わなくなったポートは `[Link]` の `ActivationPolicy=down` で停止するか、DCIM でケーブルを外します。設定済みのポートでケーブルがどこにもつながっていない光モジュールは LOS（信号断）になります。リモートハンズから作業完了の報告があったら、`ip link` と `birdc show protocols` で自分でリンクを確認してください。リモートハンズはときどきミスをします。リンクがダウンしたままなら、DCIM の接続テーブルとモニターの受信光パワーで原因を突き止めてください。
