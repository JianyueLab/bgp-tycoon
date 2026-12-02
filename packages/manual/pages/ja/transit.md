---
title: Transit、commit、95th
section: Concepts
order: 6
topics: transit, 95th-percentile, commit
---
transit（インターネット接続の仕入れ）事業者は、インターネット全体へのアクセスを販売します。full table（全経路）または default route を送ってくれ、あなたのプレフィックスをほかのすべてのネットワークに広報してくれます。

## transit の価格 {#how-transit-is-priced}

transit の契約には通常、次のものがあります。

- **ポート料金:** 物理的な接続の料金
- **commit:** 使うかどうかにかかわらず毎月支払う Mbps 単位の帯域（最低契約帯域）
- **burst 料金:** commit を超えた使用量に対する 1 Mbps あたりの料金

## 95th {#the-95th-percentile}

使用量は平均でもピークでも測りません。事業者は各方向のトラフィックレートを一定間隔でサンプリングします。月末にサンプルを並べ替え、上位 5% を捨て、残りの最大値が課金対象のレートになります。これが 95th（95 パーセンタイル課金）です。受信と送信のうち高いほうが請求されます。

この方式は短いスパイクを許容します。月の 5%（約 36 時間）までは、どれだけ高くても費用はかかりません。それより長く高い状態が続くと費用がかかります。

ゲームでは、[モニター](app-monitor.md) がリンクと方向ごとに毎日 1 回サンプルを取り、トラフィックのグラフに 95th の線を引きます。契約はそのサンプルから毎月請求されます。[課金と倒産](billing.md) を参照してください。上流はどちらも commit 600 Mbps で、Upstream A は 1 Mbps あたり $1.85（burst $2.50）、Upstream B は $2.55（burst $3.50）です。

## 例 {#example}

commit 1,000 Mbps を 1 Mbps あたり $0.50、burst 料金 1 Mbps あたり $0.70 とする契約で、その月の 95th が 1,300 Mbps だったとします。commit に 1,000 × $0.50 = $500、burst に 300 × $0.70 = $210 を支払い、合計 $710 にポート料金が加わります。

## 複数の上流 {#several-upstreams}

上流が 2 つあれば、送信方向のトラフィックの行き先を local preference で選べます。受信方向のトラフィックはインターネットのほかの部分が決めますが、AS path のプリペンドや事業者の community で動かせます。各上流のトラフィックを commit に近づけてください。使われない commit は無駄な出費で、大量の burst は高くつきます。[BGP](bgp.md#best-path-selection) を参照してください。
