---
title: networkctl
section: Command reference
order: 8
topics: networkctl
---
`networkctl` 顯示 systemd-networkd 管理的鏈路，並套用其設定。

```help networkctl
Usage: networkctl [list [IFACE...] | status [IFACE...] | reload]
  list     one line per link (the default)
  status   addresses, MTU, state and the .network file of each link
  reload   check and apply /etc/systemd/network/*.network
```

## 狀態 {#states}

|OPERATIONAL|意義|
|---|---|
|`routable`|已啟用、有載波且有位址|
|`carrier`|已啟用、有載波，沒有位址|
|`no-carrier`|已啟用但沒有載波：請檢查線纜、光模組（optic）和遠端|
|`off`|管理上關閉，或未受管理|

有 `.network` 檔案與介面相符時，SETUP 為 `configured`；沒有相符的檔案時為 `unmanaged`。

## reload {#reload}

`networkctl reload` 會檢查每個檔案。成功時立即套用，不印出任何東西。失敗時印出每個問題，並保留先前的設定。不支援 `up`、`down`、`renew` 等其他動詞；請修改檔案後重新載入。請參閱 [networkd](networkd.md)。

```text
root@br1:~# networkctl
root@br1:~# networkctl status eth1
root@br1:~# networkctl reload
```
