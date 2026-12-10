---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` は、ルーター上のファイルを GNU nano で開きます。入力したターミナルのタブ全体に表示され、nano を終了するとシェルに戻ります。`editor` も nano を起動します。Debian の既定のエディタだからです。まだないファイルは、ディレクトリがあれば保存したときに作られます。ファイルを指定しなければ空のバッファで始まり、保存するときに名前を聞かれます。キーは [ファイルの編集](app-editor.md) を参照してください。

```help nano
Usage: nano [-l] [+LINE[,COLUMN]] [FILE]
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
  -l              show line numbers
  +LINE[,COLUMN]  start at that line and column
```

```help editor
Usage: editor [-l] [+LINE[,COLUMN]] [FILE]
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

指定できるファイルは 1 つまでです。変更を許されていないファイルは読み取り専用で開きます。保存しても変更は適用されません。後で `networkctl reload` か `birdc configure` を実行してください。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# nano -l +40 /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
