---
title: Shell 基础
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout, redirection, variables, glob, export, unset, env, printenv, true, false, which, type, sudo
---
`linux-bird` 路由器提供一个 root shell，用起来像一个小型 bash：支持命令列表、管道、重定向、变量、通配符和历史记录。它的提示信息与 bash 和 GNU coreutils 相同。

## 命令行 {#command-lines}

- 单词之间用空格分隔。`'…'` 让其中的内容全部按字面保留；`"…"` 保留空格，但仍会展开 `$NAME` 和 `$(…)`；`\` 转义一个字符。
- 单词开头的 `#` 表示注释开始。
- `;` 依次运行命令。`&&` 仅在前一条命令成功时运行下一条，`||` 仅在失败时运行；两者优先级相同，从左到右结合。
- `|` 把一条命令的输出交给下一条命令。每条命令都能读取管道；[文本工具](cmd-filters.md) 和 [awk 和 sed](cmd-awk-sed.md) 用来处理管道内容。
- 后台任务（`&`）、子 shell `( … )`、命令组 `{ … }`、here 文档（`<<`）、`if`、`for`、`while`、`case` 和函数会显示 `is not supported by the game`。
- 真实 Linux 有、但游戏省略的命令，如 `chmod`、`ln`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig` 和 `vtysh`，会显示 `not supported by the game`。未知命令显示 `command not found`（退出状态 127）。

文件系统包含路由器所需的内容：`/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`，以及保存最近一次已应用配置的 `/run`。你的主目录是 `/root`。用 `vi`、`nano` 或重定向来写文件。`touch`、`mkdir`、`rmdir`、`rm`、`cp`、`mv` 和 `find` 用于管理文件和目录，参见 [文件命令](cmd-files.md)。

## 展开 {#expansion}

shell 在运行每条命令之前按 bash 的顺序展开它：`~` 变成 `/root`；`$NAME` 和 `${NAME}` 变成变量的值（未设置时为空）；`$(command)` 和 `` `command` `` 变成该命令的输出，去掉末尾的换行；引号外的结果按空格拆分；`*`、`?` 和 `[…]` 匹配文件名并排序。以 `.` 开头的名字只能被显式的 `.` 匹配，什么都没匹配到的模式保持原样。`$?` 是上一条命令的退出状态，`$$` 是 shell 的进程 ID，`$0` 是 `bash`，`$#` 是 `0`。

## 重定向 {#redirection}

| 语法 | 作用 |
|---|---|
| `> FILE` | 把标准输出写入 FILE |
| `>> FILE` | 把标准输出追加到 FILE |
| `< FILE` | 从 FILE 读取标准输入 |
| `2> FILE`, `2>> FILE` | 写入或追加标准错误 |
| `2>&1` | 把标准错误送到标准输出所去的地方 |
| `&> FILE` | 两个流都写入 FILE |

写入 `/dev/null` 的内容会被丢弃，读取它得到空内容。在 `/run` 或 `/var/log` 下写入会以 `Read-only file system` 失败。写在 `/etc` 下的文件与在编辑器中保存的文件一样，在你用 `networkctl reload` 或 `birdc configure` 应用之前不会改变任何东西。

## 历史记录 {#history}

`history` 列出本次会话输入过的行。`!!` 是上一行，`!N` 是第 N 行，`!-N` 是倒数第 N 行，`!TEXT` 是最近一条以 TEXT 开头的行，`!$` 是上一行的最后一个单词。shell 会先显示展开后的行，再运行它。

## 变量 {#variables}

`NAME=value` 设置一个 shell 变量；`NAME=value command` 只为这一条命令设置它。`export NAME[=value]` 把变量放入环境，`env` 和 `printenv` 会显示它；`unset NAME` 删除变量；`set` 列出所有变量。新会话有 `HOME`、`USER`、`LOGNAME`、`HOSTNAME`、`PWD`、`PATH`、`SHELL` 和 `TERM`；`cd` 会更新 `PWD` 和 `OLDPWD`，`cd -` 返回上一个目录。

## 命令 {#commands}

```help help
Usage: help
List the shell's commands and syntax. Use man <topic> for a manual page.
```

```help ls
Usage: ls [-lahRtd1F] [--color[=WHEN]] [PATH]...
List directory contents.
  -l  long listing with size
  -a  include names starting with '.'
  -h  with -l, sizes in K and M
  -R  list subdirectories recursively
  -t  sort by modification time (all files have the same time, so by name)
  -d  list directories themselves, not their contents
  -1  one name per line (the default when the output is not the terminal)
  -F  append / to directory names
```

```help cd
Usage: cd [DIR|-]
Change the working directory. Without DIR, go to $HOME; cd - goes back to $OLDPWD and prints it.
```

```help pwd
Usage: pwd
Print the working directory.
```

```help cat
Usage: cat [-n] [FILE]...
Print files; with no FILE, or when FILE is -, read standard input.
  -n  number all output lines
```

```help echo
Usage: echo [-neE] [TEXT]...
Print the text.
  -n  do not print the trailing newline
  -e  interpret \n, \t, \\ and \c (stop output)
  -E  do not interpret escapes (default)
```

```help hostname
Usage: hostname [-s|-f|-i|-I]
Print the host name from /etc/hostname. To change it, edit that file.
  -s  short name, up to the first dot
  -f  full name as written in /etc/hostname
  -i  the address of the host name (127.0.1.1)
  -I  IPv4 addresses of the interfaces that are up
```

```help history
Usage: history [-c]
List the commands typed in this session.
!! repeats the last one, !N line N, !-N the N-th last, !TEXT the last starting with TEXT, !$ its last word.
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

```help export
Usage: export [NAME[=VALUE]]...
Put variables in the environment of the commands you run. Without NAME, list them as declare -x lines.
```

```help unset
Usage: unset NAME...
Remove shell variables.
```

```help set
Usage: set
List every shell variable as NAME=value. Shell options are not supported.
```

```help env
Usage: env
Print the environment: the exported variables, and any NAME=value written before env.
```

```help printenv
Usage: printenv [NAME]...
Print the values of environment variables, or the whole environment.
```

```help true
Usage: true
Do nothing, successfully (exit status 0).
```

```help false
Usage: false
Do nothing, unsuccessfully (exit status 1).
```

```help which
Usage: which NAME...
Print where each command is installed; exit status 1 if one is not found.
```

```help type
Usage: type NAME...
Tell whether each NAME is a shell builtin or a program, and where it is.
```

```help sudo
Usage: sudo COMMAND [ARG]...
Run COMMAND. You are root already, so this is the same as running it directly.
```

## 示例 {#examples}

```text
root@br1:~# birdc show route | grep -c unicast
root@br1:~# cp /etc/bird/bird.conf ~/bird.conf.bak && vi /etc/bird/bird.conf
root@br1:~# ip -brief addr > ~/addr.txt
root@br1:~# cd /var/log; tail -n 20 bird.log
root@br1:~# echo $(hostname -s) has $(ls /etc/systemd/network | wc -l) network files
root@br1:~# birdc configure check || less /var/log/bird.log
```
