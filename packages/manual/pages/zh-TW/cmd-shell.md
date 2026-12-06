---
title: Shell 基礎
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout, redirection, variables, glob, export, unset, env, printenv, true, false, which, type, sudo
---
`linux-bird` 路由器提供一個 root shell，用起來像一個小型 bash：支援指令清單、管線、重新導向、變數、萬用字元和歷史紀錄。它的訊息與 bash 和 GNU coreutils 相同。

## 命令列 {#command-lines}

- 單字之間以空格分隔。`'…'` 讓其中的內容全部依字面保留；`"…"` 保留空格，但仍會展開 `$NAME` 和 `$(…)`；`\` 跳脫一個字元。
- 單字開頭的 `#` 表示註解開始。
- `;` 依序執行指令。`&&` 只在前一個指令成功時執行下一個，`||` 只在失敗時執行；兩者優先順序相同，由左至右結合。
- `|` 把一個指令的輸出交給下一個指令。每個指令都能讀取管線；[文字工具](cmd-filters.md) 和 [awk 與 sed](cmd-awk-sed.md) 用來處理管線內容。
- 背景工作（`&`）、子 shell `( … )`、指令群組 `{ … }`、here 文件（`<<`）、`if`、`for`、`while`、`case` 和函式會顯示 `is not supported by the game`。
- 真實 Linux 有、但遊戲省略的指令，如 `chmod`、`ln`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig` 和 `vtysh`，會顯示 `not supported by the game`。未知的指令顯示 `command not found`（結束狀態 127）。

檔案系統包含路由器所需的內容：`/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`，以及儲存最近一次已套用設定的 `/run`。你的家目錄是 `/root`。用 `vi`、`nano` 或重新導向來寫入檔案。`touch`、`mkdir`、`rmdir`、`rm`、`cp`、`mv` 和 `find` 用來管理檔案和目錄，請參閱 [檔案指令](cmd-files.md)。

## 展開 {#expansion}

shell 在執行每個指令之前依 bash 的順序展開它：`~` 變成 `/root`；`$NAME` 和 `${NAME}` 變成變數的值（未設定時為空）；`$(command)` 和 `` `command` `` 變成該指令的輸出，去掉結尾的換行；引號外的結果依空格分割；`*`、`?` 和 `[…]` 比對檔名並排序。以 `.` 開頭的名稱只會被明確的 `.` 比對到，什麼都沒比對到的樣式保持原樣。`$?` 是上一個指令的結束狀態，`$$` 是 shell 的行程 ID，`$0` 是 `bash`，`$#` 是 `0`。

## 重新導向 {#redirection}

| 語法 | 作用 |
|---|---|
| `> FILE` | 把標準輸出寫入 FILE |
| `>> FILE` | 把標準輸出附加到 FILE |
| `< FILE` | 從 FILE 讀取標準輸入 |
| `2> FILE`, `2>> FILE` | 寫入或附加標準錯誤 |
| `2>&1` | 把標準錯誤送到標準輸出所去的地方 |
| `&> FILE` | 兩個串流都寫入 FILE |

寫入 `/dev/null` 的內容會被丟棄，讀取它得到空內容。在 `/run` 或 `/var/log` 下寫入會以 `Read-only file system` 失敗。寫在 `/etc` 下的檔案與在編輯器中儲存的檔案一樣，在你用 `networkctl reload` 或 `birdc configure` 套用之前不會改變任何東西。

## 歷史紀錄 {#history}

`history` 列出這次工作階段輸入過的行。`!!` 是上一行，`!N` 是第 N 行，`!-N` 是倒數第 N 行，`!TEXT` 是最近一行以 TEXT 開頭的行，`!$` 是上一行的最後一個單字。shell 會先顯示展開後的行，再執行它。

## 變數 {#variables}

`NAME=value` 設定一個 shell 變數；`NAME=value command` 只為這一個指令設定它。`export NAME[=value]` 把變數放進環境，`env` 和 `printenv` 會顯示它；`unset NAME` 刪除變數；`set` 列出所有變數。新的工作階段有 `HOME`、`USER`、`LOGNAME`、`HOSTNAME`、`PWD`、`PATH`、`SHELL` 和 `TERM`；`cd` 會更新 `PWD` 和 `OLDPWD`，`cd -` 回到上一個目錄。

## 指令 {#commands}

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

## 範例 {#examples}

```text
root@br1:~# birdc show route | grep -c unicast
root@br1:~# cp /etc/bird/bird.conf ~/bird.conf.bak && vi /etc/bird/bird.conf
root@br1:~# ip -brief addr > ~/addr.txt
root@br1:~# cd /var/log; tail -n 20 bird.log
root@br1:~# echo $(hostname -s) has $(ls /etc/systemd/network | wc -l) network files
root@br1:~# birdc configure check || less /var/log/bird.log
```
