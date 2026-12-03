---
title: networkctl
section: Command reference
order: 8
topics: networkctl
---
`networkctl` shows the links systemd-networkd manages and applies its configuration.

```help networkctl
Usage: networkctl [list [IFACE...] | status [IFACE...] | reload]
  list     one line per link (the default)
  status   addresses, MTU, state and the .network file of each link
  reload   check and apply /etc/systemd/network/*.network
```

## States

|OPERATIONAL|Meaning|
|---|---|
|`routable`|up with carrier and an address|
|`carrier`|up with carrier, no address|
|`no-carrier`|up but no carrier: check cables, optics and the far end|
|`off`|administratively down, or unmanaged|

SETUP is `configured` when a `.network` file matches the interface and `unmanaged` when none does.

## reload

`networkctl reload` checks every file. On success it applies them at once and prints nothing. On failure it prints each problem and keeps the previous configuration. `up`, `down`, `renew` and other verbs are not supported; change the files and reload. See [networkd](networkd.md).

```text
root@br1:~# networkctl
root@br1:~# networkctl status eth1
root@br1:~# networkctl reload
```
