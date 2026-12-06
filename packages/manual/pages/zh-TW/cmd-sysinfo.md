---
title: 系統資訊
section: Command reference
order: 2
topics: whoami, id, uname, date, uptime
---
這些指令描述路由器本身。路由器在 x86_64 上執行 Debian 12，你以 `root` 身分登入。它的時鐘跟隨遊戲：每個遊戲日你從 09:00 開始工作，路由器使用 UTC。

```help whoami
Usage: whoami
Print the user name (root).
```

```help id
Usage: id [-u|-g|-G] [-n]
Print user and group ids.
```

```help uname
Usage: uname [-asnrvmo]
Print system information; without options the kernel name.
  -a  everything below
  -s  kernel name     -n  host name     -r  kernel release
  -v  kernel version  -m  machine       -o  operating system
```

```help date
Usage: date [+FORMAT]
Print the in-game date and time (09:00 UTC on every game day).
FORMAT: %Y year, %m month, %d day, %H:%M:%S time, %F = %Y-%m-%d, %T = %H:%M:%S, %a weekday, %b month name.
```

```help uptime
Usage: uptime
Show how long the router has run since it was racked, the users and the load.
```

## 範例 {#examples}

```text
root@br1:~# date +%F
root@br1:~# uptime
root@br1:~# uname -a
```
