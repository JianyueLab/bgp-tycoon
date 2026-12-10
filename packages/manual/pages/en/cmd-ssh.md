---
title: ssh
section: Command reference
order: 11
topics: ssh, workstation
---
`ssh` logs in to one of your devices: from the workstation in a [Terminal](app-terminal.md) tab, or from a router to another device.

```help ssh
Usage: ssh [USER@]HOST
Log in to a device. HOST is its host name (br1.ald1), short name (br1) or id.
```

The workstation's `help` and `ls` list your devices. On a router, `ssh` opens a session on the other device inside the current one, as a real ssh does, and the tab title follows. `exit` there comes back to the router you came from, and what you typed after `ssh` on that line runs then. A name that is not one of your devices gives `ssh: Could not resolve hostname x: Name or service not known`. The game does not check that the network can reach the device; ssh options and remote commands are not supported.

```text
root@br1:~# ssh br2
root@br2:~# exit
logout
Connection to br2.ald1 closed.
root@br1:~#
```
