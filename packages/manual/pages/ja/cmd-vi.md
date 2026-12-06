---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` は、ルーター上のファイルを vim で開きます。入力したターミナルのタブ全体に表示され、vim を終了するとシェルに戻ります。まだないファイルは、ディレクトリがあれば保存したときに作られます。ファイルを指定しなければ空のバッファで始まり、`:w FILE` で名前が付きます。`vim` も同じコマンドです。キーは [ファイルの編集](app-editor.md) を参照してください。

```help vi
Usage: vi [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
  +LINE  start on that line (+ alone: the last line)
```

```help vim
Usage: vim [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

指定できるファイルは 1 つまでです。変更を許されていないファイルは読み取り専用で開きます。保存しても変更は適用されません。後で `networkctl reload` か `birdc configure` を実行してください。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi +12 /etc/systemd/network/30-eth3.network
```
