---
title: データシート - r-medium ルーター
section: Datasheets
order: 2
topics: r-medium
---
100G のアップリンクを備えた 1U のアグリゲーション兼ボーダールーターです。`linux-bird` パーソナリティ（systemd-networkd と BIRD 2 を搭載した Debian 風の Linux）で動作します。

## 仕様 {#specifications}

|項目|値|
|---|---|
|高さ|1U|
|ポート|SFP+（10 Gbit/s）× 24、`eth1`〜`eth24`。QSFP28（100 Gbit/s）× 4、`eth25`〜`eth28`|
|電源ユニット|2 基、ホットスワップ対応、給電系統ごとに 1 基|
|標準消費電力|350 W|
|パーソナリティ|`linux-bird`|
|価格|$22,000|

## 注記 {#notes}

- optic（光トランシーバー）は付属しません。SFP+ ポートには SFP+ optic を、QSFP28 ポートには QSFP28 optic を挿します。[optic](ds-optics.md) を参照してください。
- 両方の PSU を接続すると、各給電系統から 175 W ずつ消費します。一方の給電系統が落ちると、もう一方が 350 W すべてを供給します。
- QSFP28 ポートは、ルーター間のリンクや、10 Gbit/s を超える帯域が必要な事業者へのリンクに使います。
- 設定: アドレスは [networkd](networkd.md)、ルーティングは [BIRD](bird-overview.md)。
