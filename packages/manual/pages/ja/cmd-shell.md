---
title: シェルの基本
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout
---
`linux-bird` ルーターでは、bash 風の root シェルを使えます。一度に 1 つのコマンドラインを実行します。

## コマンドライン {#command-lines}

- 単語はスペースで区切ります。スペースを含めたい単語は `'…'` または `"…"` で囲みます。`\` は 1 文字をエスケープします。
- 単語の先頭の `#` はコメントの始まりです。
- `|` はコマンドの出力を次のコマンドに渡します。パイプを読むのは [grep、head、tail](cmd-filters.md) だけです。
- リダイレクト（`>`、`<`）、`;`、`&`、`&&`、`||`、バッククォート、`$( )` はサポートされていません。
- 実際の Linux にはあってもゲームでは省かれているコマンド（`chmod`、`ln`、`sudo`、`ssh`、`curl`、`tcpdump`、`ifconfig`、`netstat`、`ss`、`dig`、`vtysh` など）は `not supported by the game` と表示します。未知のコマンドは `command not found` と表示します。

ファイルシステムには、ルーターに必要なものが入っています: `/etc/hostname`、`/etc/systemd/network/`、`/etc/bird/bird.conf`、`/var/log/bird.log`、そして最後に適用した設定が保存される `/run` です。ホームディレクトリは `/root` です。ファイルを作るには、`vi` で開いて保存します。`touch`、`mkdir`、`rmdir`、`rm`、`cp`、`mv` でファイルとディレクトリを管理できます。[ファイル操作コマンド](cmd-files.md) を参照してください。

## コマンド {#commands}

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

## 例 {#examples}

```text
root@br1:~# ls -l /etc/systemd/network
root@br1:~# cat /etc/bird/bird.conf
root@br1:~# cd /var/log
root@br1:/var/log# history
```
