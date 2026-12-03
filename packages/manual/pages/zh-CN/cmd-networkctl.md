---
title: networkctl
section: Command reference
order: 8
topics: networkctl
---
`networkctl` 显示 systemd-networkd 管理的链路，并应用其配置。

```help networkctl
Usage: networkctl [list [IFACE...] | status [IFACE...] | reload]
  list     one line per link (the default)
  status   addresses, MTU, state and the .network file of each link
  reload   check and apply /etc/systemd/network/*.network
```

## 状态 {#states}

|OPERATIONAL|含义|
|---|---|
|`routable`|up，有载波且有地址|
|`carrier`|up，有载波但没有地址|
|`no-carrier`|up 但没有载波：检查线缆、光模块（optic）和对端|
|`off`|管理性关闭，或未受管理|

有 `.network` 文件匹配该接口时 SETUP 为 `configured`，没有时为 `unmanaged`。

## reload {#reload}

`networkctl reload` 检查每个文件。成功时立即应用并且不输出任何内容；失败时逐条输出问题，并保留之前的配置。不支持 `up`、`down`、`renew` 等其他子命令；请修改文件后 reload。参见 [networkd](networkd.md)。

```text
root@br1:~# networkctl
root@br1:~# networkctl status eth1
root@br1:~# networkctl reload
```
