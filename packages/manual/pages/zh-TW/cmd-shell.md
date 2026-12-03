---
title: Shell 基礎
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout
---
`linux-bird` 路由器提供一個類似 bash 的 root shell。它一次執行一行指令。

## 命令列 {#command-lines}

- 字詞以空格分隔。用 `'…'` 或 `"…"` 把字詞括起來可保留其中的空格；`\` 跳脫一個字元。
- 字詞開頭的 `#` 表示註解開始。
- `|` 把一個指令的輸出送給下一個指令。只有 [grep、head 與 tail](cmd-filters.md) 會讀取管線。
- 不支援重新導向（`>`、`<`）、`;`、`&`、`&&`、`||`、反引號和 `$( )`。
- 真正的 Linux 有、但遊戲省略的指令，例如 `chmod`、`ln`、`sudo`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig` 和 `vtysh`，會印出 `not supported by the game`。未知的指令會印出 `command not found`。

檔案系統中存放路由器需要的東西：`/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`，以及保存最後一次套用設定的 `/run`。你的家目錄是 `/root`。要建立檔案，就用 `vi` 開啟它再儲存。`touch`、`mkdir`、`rmdir`、`rm`、`cp` 和 `mv` 用來管理檔案與目錄：請參閱[檔案指令](cmd-files.md)。

## 指令 {#commands}

```help help
Usage: help
List the shell's commands. Use man <topic> for a manual page.
```

```help ls
Usage: ls [-l] [-a] [PATH]...
List directory contents.
  -l  long listing with size
  -a  include names starting with '.'
```

```help cd
Usage: cd [DIR]
Change the working directory. Without DIR, go to /root.
```

```help pwd
Usage: pwd
Print the working directory.
```

```help cat
Usage: cat FILE...
Print files.
```

```help echo
Usage: echo [-n] [TEXT]...
Print the text.
```

```help hostname
Usage: hostname
Print the host name from /etc/hostname. To change it, edit that file.
```

```help history
Usage: history [-c]
List the commands typed in this session.
  -c  clear the history
```

```help clear
Usage: clear
Clear the screen.
```

```help exit
Usage: exit
Log out and return to the workstation.
```

```help logout
Usage: logout
Log out and return to the workstation.
```

## 範例 {#examples}

```text
root@br1:~# ls -l /etc/systemd/network
root@br1:~# cat /etc/bird/bird.conf
root@br1:~# cd /var/log
root@br1:/var/log# history
```
