---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` controls the two services the game models: `bird` and `systemd-networkd`.

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
```

`restart`, `reload-or-restart` and `try-restart` do the same as `reload`. If `bird.conf` has an error, the job fails; run `systemctl status bird` or `birdc configure` to see the message. Listing units and other verbs are not supported.

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl reload systemd-networkd
```
