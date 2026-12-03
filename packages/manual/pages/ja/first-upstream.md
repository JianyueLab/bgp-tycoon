---
title: ウォークスルー - 最初の上流
section: Getting started
order: 2
topics: tutorial, walkthrough
---
このウォークスルーでは、`linux-bird` ルーターで transit（インターネット接続の仕入れ）事業者との BGP セッションを立ち上げる一般的な手順を紹介します。ここでのアドレスは例です。実際には上流事業者からのメールに書かれたアドレスを使ってください。

事業者が自社ルーターをあなたの `eth1` にケーブル接続し、次の情報を送ってきたとします。

- 先方のリンクアドレス: `198.51.100.0` と `2001:db8:ffff::`（/31 と /127）
- あなたのリンクアドレス: `198.51.100.1` と `2001:db8:ffff::1`
- 先方の AS 番号: 64600

自社の AS は 64512 で、`203.0.113.0/24` と `2001:db8:100::/48` を広報します。

## 1. ログイン {#1-log-in}

[ターミナル](app-terminal.md) を開きます。最初のタブはワークステーションです。`ssh` でルーターにログインします。

```text
workstation$ ssh r1
root@r1:~#
```

## 2. インターフェースにアドレスを付ける {#2-give-the-interfaces-addresses}

インターフェースのアドレスは、`/etc/systemd/network` 以下の systemd-networkd ファイルに書きます。[networkd リファレンス](networkd.md) を参照してください。`eth1` 用のファイルを作成または編集します。

```text
root@r1:~# vi /etc/systemd/network/10-eth1.network
```

```networkd 10-eth1.network
[Match]
Name=eth1

[Network]
Address=198.51.100.1/31
Address=2001:db8:ffff::1/127
```

同じ方法でループバックにルーター自身のアドレスを付けたら、ファイルを適用して結果を確認します。

```text
root@r1:~# networkctl reload
root@r1:~# ip -br addr
root@r1:~# ping -c 3 198.51.100.0
```

ping が失敗したら、`ip link` でリンクがアップしているか確認してください。`NO-CARRIER` のリンクには物理的な問題があります。[ケーブル配線](dc-cabling.md) を参照してください。

## 3. BIRD を設定する {#3-configure-bird}

ルーティングの設定は `/etc/bird/bird.conf` にあります。次の設定は、自社のプレフィックスを事業者に広報し、事業者から送られてくるものをすべて受け入れます。

```bird
router id 10.255.0.1;

protocol device {}

# Hold your aggregates in the routing table so BGP has something to announce.
protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

protocol static static6 {
  ipv6;
  route 2001:db8:100::/48 blackhole;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as 64600;
  ipv6 { import all; export where source = RTS_STATIC; };
}
```

`blackhole` 経路はよく使われる手法です。集約プレフィックス全体をルーティングテーブルに入れて BGP でエクスポートできるようにし、まだ使っていないアドレス空間宛てのトラフィックを捨てます。実際のホストへのより詳細な経路はそれでも優先されます。

エクスポートフィルターは重要です。フィルターがなければ、BIRD は eBGP ネイバーに何もエクスポートしません（[RFC 8212](bird-bgp.md#import-and-export-defaults)）。`export all` にすると、事業者から学習したものをすべてインターネットに再広報してしまい、ほかのネットワークの transit になってしまいます。自社のプレフィックスだけをエクスポートしてください。

## 4. 適用して確認する {#4-apply-and-check}

```text
root@r1:~# birdc configure
root@r1:~# birdc show protocols
root@r1:~# birdc show route
```

`birdc configure` はまずファイルをチェックします。エラーがあれば行と列を表示し、古い設定のまま動作を続けます。セッションが `Established` になったら、インターネットへの経路をテストします。

```text
root@r1:~# traceroute 192.0.2.1
```

## 5. 2 つ目の上流 {#5-a-second-upstream}

`eth2` に 2 つ目の事業者がいる場合は、セッションを 2 つ追加します。送信方向のトラフィックで一方の事業者を優先するには、インポートフィルターでその経路の local preference を上げます。

```bird
router id 10.255.0.1;

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

filter from_b {
  bgp_local_pref = 200;
  accept;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp upstream_b {
  local as 64512;
  neighbor 198.51.100.2 as 64700;
  ipv4 { import filter from_b; export where source = RTS_STATIC; };
}
```

フィルターで変更しない限り経路の local preference は 100 で、最も高いものが選ばれます。[BGP](bgp.md#best-path-selection) を参照してください。
