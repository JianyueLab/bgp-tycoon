---
title: Shell 基础
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout
---
`linux-bird` 路由器提供一个类似 bash 的 root shell，每次执行一行命令。

## 命令行 {#command-lines}

- 单词之间用空格分隔。用 `'…'` 或 `"…"` 引起来可以保留单词中的空格；`\` 转义一个字符。
- 单词开头的 `#` 表示注释开始。
- `|` 把一条命令的输出交给下一条命令。只有 [grep、head 和 tail](cmd-filters.md) 读取管道。
- 不支持重定向（`>`、`<`）、`;`、`&`、`&&`、`||`、反引号和 `$( )`。
- 真实 Linux 中有、游戏却没有实现的命令，例如 `chmod`、`ln`、`sudo`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig` 和 `vtysh`，会输出 `not supported by the game`。未知命令输出 `command not found`。

文件系统中只有路由器需要的内容：`/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`，以及保存最近一次已应用配置的 `/run`。主目录是 `/root`。要创建文件，用 `vi` 打开并保存即可。`touch`、`mkdir`、`rmdir`、`rm`、`cp` 和 `mv` 用来管理文件和目录：参见[文件命令](cmd-files.md)。

## 命令 {#commands}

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

## 示例 {#examples}

```text
root@br1:~# ls -l /etc/systemd/network
root@br1:~# cat /etc/bird/bird.conf
root@br1:~# cd /var/log
root@br1:/var/log# history
```
