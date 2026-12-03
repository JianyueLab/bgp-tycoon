---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` は、ルーター上のファイルを GNU nano で開きます。nano はコマンドを入力したターミナルのタブいっぱいに表示され、終了するとシェルに戻ります。`editor` も nano を起動します。Debian の既定のエディタだからです。まだ存在しないファイルは、ディレクトリが存在すれば保存時に作成されます。キー操作は [ファイルの編集](app-editor.md) を参照してください。

```help nano
Usage: nano FILE
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
```

```help editor
Usage: editor FILE
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

ファイルはちょうど 1 つ指定してください。変更できないファイルは読み取り専用で開きます。保存しても変更は適用されません。その後 `networkctl reload` または `birdc configure` を実行してください。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
