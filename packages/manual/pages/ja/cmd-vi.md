---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` は、ルーター上のファイルを vim で開きます。vim はコマンドを入力したターミナルのタブいっぱいに表示され、終了するとシェルに戻ります。まだ存在しないファイルは、ディレクトリが存在すれば保存時に作成されます。`vim` も同じコマンドです。キー操作は [ファイルの編集](app-editor.md) を参照してください。

```help vi
Usage: vi FILE
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

```help vim
Usage: vim FILE
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

ファイルはちょうど 1 つ指定してください。変更できないファイルは読み取り専用で開きます。保存しても変更は適用されません。その後 `networkctl reload` または `birdc configure` を実行してください。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
