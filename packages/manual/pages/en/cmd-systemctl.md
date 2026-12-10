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
  restart  bird: start BIRD again, every protocol afresh; systemd-networkd: as reload
```

`reload` applies the configuration, as `birdc configure` or `networkctl reload` do. `restart bird` stops and starts BIRD: it reads `bird.conf`, starts every protocol afresh (disabled ones included; BGP sessions reconnect), and logs `Shutting down`, `Shutdown completed` and `Started`, with no reconfigure lines. `restart systemd-networkd` reapplies every link and drops the routes added with `ip route`. `reload-or-restart` acts as `reload`, `try-restart` as `restart`. If `bird.conf` has an error, the job fails and BIRD keeps running its configuration; run `systemctl status bird` or `birdc configure` to see the message. Listing units and other verbs are not supported.

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl restart bird
root@br1:~# systemctl reload systemd-networkd
```
