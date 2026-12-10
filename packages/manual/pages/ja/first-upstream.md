---
title: ウォークスルー - 最初の上流
section: Getting started
order: 2
topics: tutorial, walkthrough
---
このウォークスルーでは、`linux-bird` ルーターで transit（インターネット接続の仕入れ）事業者との BGP セッションを立ち上げる一般的な手順を紹介します。ここでのアドレスは例です。実際には上流事業者からのメールに書かれたアドレスを使ってください。

事業者が自社ルーターをあなたの `eth1` にケーブル接続し、次の情報を送ってきたとします。

- 先方のリンクアドレス: `212.103.28.48` と `2a00:9e8:11c::30`（/31 と /127）
- あなたのリンクアドレス: `212.103.28.49` と `2a00:9e8:11c::31`
- 先方の AS 番号: 25834

自社の AS は 207257 で、`185.232.112.0/24` と `2a0e:b7c0:100::/48` を広報します。

## 1. ログイン {#1-log-in}

[ターミナル](app-terminal.md) を開きます。最初のタブはワークステーションです。`ssh` でルーターにログインします。

```text
workstation$ ssh br1
root@br1:~#
```

## 2. インターフェースにアドレスを付ける {#2-give-the-interfaces-addresses}

インターフェースのアドレスは、`/etc/systemd/network` 以下の systemd-networkd ファイルに書きます。[networkd リファレンス](networkd.md) を参照してください。`eth1` 用のファイルを作成または編集します。

```text
root@br1:~# vi /etc/systemd/network/10-eth1.network
```

```networkd 10-eth1.network
[Match]
Name=eth1

[Network]
Address=212.103.28.49/31
Address=2a00:9e8:11c::31/127
```

同じ方法でループバックにルーター自身のアドレスを付けたら、ファイルを適用して結果を確認します。

```text
root@br1:~# networkctl reload
root@br1:~# ip -br addr
root@br1:~# ping -c 3 212.103.28.48
```

ping が失敗したら、`ip link` でリンクがアップしているか確認してください。`NO-CARRIER` のリンクには物理的な問題があります。[ケーブル配線](dc-cabling.md) を参照してください。

## 3. BIRD を設定する {#3-configure-bird}

ルーティングの設定は `/etc/bird/bird.conf` にあります。次の設定は、自社のプレフィックスを事業者に広報し、事業者から送られてくるものをすべて受け入れます。

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }

# Hold your aggregates in the routing table so BGP has something to announce.
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static static6 {
  ipv6;
  route 2a0e:b7c0:100::/48 blackhole;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp bit6 {
  local as 207257;
  neighbor 2a00:9e8:11c::30 as 25834;
  ipv6 { import all; export where source = RTS_STATIC; };
}
```

`blackhole` 経路はよく使われる手法です。集約プレフィックス全体をルーティングテーブルに入れて BGP でエクスポートできるようにし、まだ使っていないアドレス空間宛てのトラフィックを捨てます。実際のホストへのより詳細な経路はそれでも優先されます。

エクスポートフィルターは重要です。フィルターがなければ、BIRD は eBGP ネイバーに何もエクスポートしません（[RFC 8212](bird-bgp.md#import-and-export-defaults)）。`export all` にすると、事業者から学習したものをすべてインターネットに再広報してしまい、ほかのネットワークの transit になってしまいます。自社のプレフィックスだけをエクスポートしてください。

## 4. 適用して確認する {#4-apply-and-check}

```text
root@br1:~# birdc configure
root@br1:~# birdc show protocols
root@br1:~# birdc show route
```

`birdc configure` はまずファイルをチェックします。エラーがあれば行と列を表示し、古い設定のまま動作を続けます。セッションが `Established` になったら、インターネットへの経路をテストします。

```text
root@br1:~# traceroute 212.103.174.1
```

## 5. 2 つ目の上流 {#5-a-second-upstream}

`eth2` に 2 つ目の事業者がいる場合は、セッションを 2 つ追加します。送信方向のトラフィックで一方の事業者を優先するには、インポートフィルターでその経路の local preference を上げます。

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter from_b {
  bgp_local_pref = 200;
  accept;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp cft {
  local as 207257;
  neighbor 213.187.63.48 as 44527;
  ipv4 { import filter from_b; export where source = RTS_STATIC; };
}
```

フィルターで変更しない限り経路の local preference は 100 で、最も高いものが選ばれます。[BGP](bgp.md#best-path-selection) を参照してください。
