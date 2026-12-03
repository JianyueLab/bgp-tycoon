---
title: 規格表 - 跳線
section: Datasheets
order: 4
topics: cables, fibre
---
兩端皆為 LC 接頭的雙芯光纖跳線。

|光纖|長度|價格|適用光模組（optic）|
|---|---|---|---|
|多模（MMF、OM4、水藍色外被）|1 m、3 m、10 m|$15、$20、$30|`SFP+-10G-SR`、`QSFP28-100G-SR4`|
|單模（SMF、OS2、黃色外被）|1 m、3 m、10 m|$15、$20、$30|`SFP+-10G-LR`、`QSFP28-100G-LR4`|

## 注意事項 {#notes}

- 光纖類型錯誤的線，即使其他一切都正確，也會出現 LOS（訊號遺失）。請參閱[接線](dc-cabling.md#link-state)。
- 選擇長度足夠的線：機櫃內 1 m，到相鄰機櫃或本機櫃的配線架 3 m，跨一整排 10 m。
- 這些長度的光纖損耗極小（10 m 多模損失 0.035 dB）；配線架和 cross-connect（交叉連接）損耗較大（各 0.5 dB）。
