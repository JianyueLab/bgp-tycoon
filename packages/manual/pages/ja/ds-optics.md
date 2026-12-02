---
title: データシート - optic
section: Datasheets
order: 3
topics: SFP+-10G-SR, SFP+-10G-LR, QSFP28-100G-SR4, QSFP28-100G-LR4
---
ルーターのポートに挿す着脱式の光トランシーバー（optic）です。リンクの両端は同じ型番にしなければなりません。リンクの設計方法は [optic と光パワー](dc-optics.md) を参照してください。

|型番|フォームファクター|速度|ファイバー|到達距離|送信|受信感度|価格|
|---|---|---|---|---|---|---|---|
|`SFP+-10G-SR`|SFP+|10G|マルチモード|300 m|−2.5 dBm|−9.9 dBm|$30|
|`SFP+-10G-LR`|SFP+|10G|シングルモード|10 km|−1.0 dBm|−14.4 dBm|$60|
|`QSFP28-100G-SR4`|QSFP28|100G|マルチモード|100 m|−1.0 dBm|−10.3 dBm|$120|
|`QSFP28-100G-LR4`|QSFP28|100G|シングルモード|10 km|+1.0 dBm|−10.6 dBm|$350|

## パワーバジェット {#power-budget}

パワーバジェットは送信パワーから受信感度を引いたもので、リンクが許容できる損失です。`SFP+-10G-SR` は 7.4 dB、`SFP+-10G-LR` は 13.4 dB、`QSFP28-100G-SR4` は 9.3 dB、`QSFP28-100G-LR4` は 11.6 dB です。

損失: マルチモードファイバー 3.5 dB/km、シングルモードファイバー 0.4 dB/km、パッチパネルまたは cross-connect ごとに 0.5 dB。

## 選び方 {#choosing}

- 1 つのデータセンター内: マルチモードファイバーで SR。
- 事業者への cross-connect: 事業者の指定どおり。通常はシングルモードファイバーで LR。
- 100G リンク: [r-medium](ds-r-medium.md) または [vx-edge](ds-vx-edge.md) の QSFP28 ポート。
