---
title: 檔案指令
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv
---
這些指令用來在路由器上建立、複製、移動和刪除檔案與目錄，訊息與 GNU coreutils 相同。要寫入檔案內容，請使用 [vi](cmd-vi.md)。

`/run`（最後一次套用的設定）和 `/var/log` 屬於系統。任何會更動它們的操作都會以 `Read-only file system` 失敗。系統目錄（`/etc`、`/etc/bird`、`/etc/systemd/network`、`/root` 等）永遠存在：對它們執行 `rm -r` 只會清空其中的內容。

常見的用途之一是重新命名 networkd 會忽略的檔案：systemd-networkd 只讀取名稱以 `.network` 結尾的檔案。

```text
root@r1:~# mv /etc/systemd/network/upstream-a.conf /etc/systemd/network/20-upstream-a.network
root@r1:~# networkctl reload
```

另一種用途是把 `bird.conf` 拆成多個由它引入的檔案（請參閱 [include](bird-overview.md#include)）：

```text
root@r1:~# mkdir /etc/bird/peers
root@r1:~# vi /etc/bird/peers/upstream-a.conf
```

```help touch
Usage: touch [-c] FILE...
Create each FILE that does not exist, empty.
  -c  do not create any files
```

```help mkdir
Usage: mkdir [-p] DIRECTORY...
Create directories.
  -p  create parent directories as needed; no error if the directory exists
```

```help rmdir
Usage: rmdir DIRECTORY...
Remove empty directories.
```

```help rm
Usage: rm [-r] [-f] FILE...
Remove files. A directory needs -r.
  -r, -R  remove directories and their contents
  -f      ignore files that do not exist
```

```help cp
Usage: cp [-r] SOURCE DEST
  or:  cp [-r] SOURCE... DIRECTORY
Copy SOURCE to DEST, or each SOURCE into DIRECTORY.
  -r, -R  copy directories and their contents
```

```help mv
Usage: mv [-f] SOURCE DEST
  or:  mv [-f] SOURCE... DIRECTORY
Rename SOURCE to DEST, or move each SOURCE into DIRECTORY.
  -f  accepted; mv never asks before replacing a file
```
