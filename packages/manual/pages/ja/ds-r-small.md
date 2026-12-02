---
title: データシート - r-small ルーター
section: Datasheets
order: 1
topics: r-small
---
小規模な PoP やエッジ拠点向けの、コンパクトな 1U ルーターです。`linux-bird` パーソナリティ（systemd-networkd と BIRD 2 を搭載した Debian 風の Linux）で動作します。

## 仕様 {#specifications}

|項目|値|
|---|---|
|高さ|1U|
|ポート|SFP+（10 Gbit/s）× 8、`eth1`〜`eth8`|
|電源ユニット|2 基、ホットスワップ対応、給電系統ごとに 1 基|
|標準消費電力|180 W|
|パーソナリティ|`linux-bird`|
|価格|$6,000|

## 注記 {#notes}

- optic（光トランシーバー）は付属しません。使うポートごとに SFP+ optic を 1 つ発注してください。[optic](ds-optics.md) を参照してください。
- 両方の PSU を接続すると、各給電系統から 90 W ずつ消費します。一方の給電系統が落ちると、もう一方が 180 W すべてを供給します。
- ポートはフロントパネルの左から右へ番号が付いています。`lo` はループバックインターフェースです。
- 設定: アドレスは [networkd](networkd.md)、ルーティングは [BIRD](bird-overview.md)。
