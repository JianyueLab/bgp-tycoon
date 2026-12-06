---
title: シェルの基本
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout, redirection, variables, glob, export, unset, env, printenv, true, false, which, type, sudo
---
`linux-bird` ルーターでは、小さな bash のように動く root シェルを使えます。コマンドリスト、パイプ、リダイレクト、変数、グロブ、履歴が使えます。メッセージは bash と GNU coreutils のものです。

## コマンドライン {#command-lines}

- 単語はスペースで区切ります。`'…'` は中身をすべて文字どおりに保ちます。`"…"` はスペースを保ちつつ、`$NAME` と `$(…)` は展開します。`\` は 1 文字をエスケープします。
- 単語の先頭の `#` はコメントの始まりです。
- `;` はコマンドを順に実行します。`&&` は直前のコマンドが成功したときだけ、`||` は失敗したときだけ次のコマンドを実行します。両者の優先順位は同じで、左から右へ結合します。
- `|` はコマンドの出力を次のコマンドに渡します。どのコマンドもパイプを読めます。パイプの処理には [テキストツール](cmd-filters.md) と [awk と sed](cmd-awk-sed.md) を使います。
- バックグラウンドジョブ（`&`）、サブシェル `( … )`、グループ `{ … }`、ヒアドキュメント（`<<`）、`if`、`for`、`while`、`case`、関数は `is not supported by the game` と表示します。
- 実際の Linux にはあってもゲームでは省かれているコマンド（`chmod`、`ln`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig`、`vtysh` など）は `not supported by the game` と表示します。未知のコマンドは `command not found` と表示します（終了ステータス 127）。

ファイルシステムには、ルーターに必要なものが入っています: `/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`、そして最後に適用した設定が保存される `/run` です。ホームディレクトリは `/root` です。ファイルを書くには `vi`、`nano`、またはリダイレクトを使います。`touch`、`mkdir`、`rmdir`、`rm`、`cp`、`mv`、`find` でファイルとディレクトリを管理できます。[ファイル操作コマンド](cmd-files.md) を参照してください。

## 展開 {#expansion}

シェルは各コマンドを実行する直前に、bash と同じ順序で展開します。`~` は `/root` になります。`$NAME` と `${NAME}` は変数の値になります（設定されていなければ空）。`$(command)` と `` `command` `` はコマンドの出力から末尾の改行を除いたものになります。引用符の外の結果はスペースで分割されます。`*`、`?`、`[…]` はファイル名に一致し、ソートされます。`.` で始まる名前は明示的な `.` にしか一致せず、何にも一致しないパターンは入力どおりに残ります。`$?` は直前のコマンドの終了ステータス、`$$` はシェルのプロセス ID、`$0` は `bash`、`$#` は `0` です。

## リダイレクト {#redirection}

| 構文 | 効果 |
|---|---|
| `> FILE` | 標準出力を FILE に書き込む |
| `>> FILE` | 標準出力を FILE に追記する |
| `< FILE` | 標準入力を FILE から読む |
| `2> FILE`, `2>> FILE` | 標準エラーを書き込む、または追記する |
| `2>&1` | 標準エラーを標準出力と同じ先に送る |
| `&> FILE` | 両方のストリームを FILE に送る |

`/dev/null` に書いたものは捨てられ、読むと空です。`/run` や `/var/log` の下への書き込みは `Read-only file system` で失敗します。`/etc` の下に書いたファイルは、エディタで保存したファイルと同じく、`networkctl reload` か `birdc configure` で適用するまで何も変えません。

## 履歴 {#history}

`history` はこのセッションの行を一覧表示します。`!!` は直前の行、`!N` は N 行目、`!-N` は N 個前の行、`!TEXT` は TEXT で始まる直近の行、`!$` は直前の行の最後の単語です。シェルは展開した行を表示してから実行します。

## 変数 {#variables}

`NAME=value` はシェル変数を設定します。`NAME=value command` はそのコマンド 1 回だけ設定します。`export NAME[=value]` は変数を環境に入れ、`env` と `printenv` に表示されるようにします。`unset NAME` は変数を削除し、`set` はすべての変数を一覧表示します。新しいセッションには `HOME`、`USER`、`LOGNAME`、`HOSTNAME`、`PWD`、`PATH`、`SHELL`、`TERM` があります。`cd` は `PWD` と `OLDPWD` を更新し、`cd -` で前のディレクトリに戻ります。

## コマンド {#commands}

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

## 例 {#examples}

```text
root@br1:~# birdc show route | grep -c unicast
root@br1:~# cp /etc/bird/bird.conf ~/bird.conf.bak && vi /etc/bird/bird.conf
root@br1:~# ip -brief addr > ~/addr.txt
root@br1:~# cd /var/log; tail -n 20 bird.log
root@br1:~# echo $(hostname -s) has $(ls /etc/systemd/network | wc -l) network files
root@br1:~# birdc configure check || less /var/log/bird.log
```
