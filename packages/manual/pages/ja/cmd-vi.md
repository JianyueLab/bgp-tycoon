---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` は、ルーター上のファイルを [エディタ](app-editor.md) で開きます。まだ存在しないファイルは、ディレクトリが存在すれば保存時に作成されます。`vim` も同じコマンドです。

```help vi
Usage: vi FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

```help vim
Usage: vim FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

ファイルはちょうど 1 つ指定してください。変更できないファイルは読み取り専用で開きます。保存しても変更は適用されません。その後 `networkctl reload` または `birdc configure` を実行してください。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
