---
title: データシート - vx-edge ルーター
section: Datasheets
order: 3
topics: vx-edge
---
多数の 10G ポートと 6 本の 100G アップリンクを備えた 1U のエッジ兼アグリゲーションルーターです。`vendor-x` パーソナリティ（候補設定、`commit`、`rollback` を備えた Junos 風の CLI）で動作します。

## 仕様 {#specifications}

|項目|値|
|---|---|
|高さ|1U|
|ポート|SFP+（10 Gbit/s）× 48、`xe-0/0/0`〜`xe-0/0/47`。QSFP28（100 Gbit/s）× 6、`et-0/0/48`〜`et-0/0/53`|
|電源ユニット|2 基、ホットスワップ対応、給電系統ごとに 1 基|
|標準消費電力|420 W|
|パーソナリティ|`vendor-x`|
|価格|$28,000|

## 注記 {#notes}

- optic（光トランシーバー）は付属しません。[optic](ds-optics.md) を参照してください。DCIM ではポートを末尾の番号（0〜53）で表示します。
- 両方の PSU を接続すると、各給電系統から 210 W ずつ消費します。一方の給電系統が落ちると、もう一方が 420 W すべてを供給します。
- ほかのルーターと同じく `ssh` でログインします。プロンプトは `noc@<name>>` です。設定: [vendor-x CLI](vx-cli.md) と [階層](vx-hierarchy.md)。
- OSPF と BGP で `linux-bird` ルーターと相互接続できます。[vendor-x と linux-bird の比較](vx-differences.md) を参照してください。
