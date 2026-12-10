---
title: 檔案指令
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv, diff, find
---
這些指令用來在路由器上建立、複製、移動和刪除檔案與目錄，訊息與 GNU coreutils 相同。要寫入檔案內容，請使用 [vi](cmd-vi.md)、[nano](cmd-nano.md) 或 `echo … > file` 這類重新導向（請參閱 [Shell 基礎](cmd-shell.md#redirection)）。

`/run`（最後一次套用的設定）和 `/var/log` 屬於系統。任何會更動它們的操作都會以 `Read-only file system` 失敗。系統目錄（`/etc`、`/etc/bird`、`/etc/systemd/network`、`/root` 等）永遠存在：對它們執行 `rm -r` 只會清空其中的內容。

常見的用途之一是重新命名 networkd 會忽略的檔案：systemd-networkd 只讀取名稱以 `.network` 結尾的檔案。

```text
root@br1:~# mv /etc/systemd/network/bit.conf /etc/systemd/network/20-bit.network
root@br1:~# networkctl reload
```

另一種用途是把 `bird.conf` 拆成多個由它引入的檔案（請參閱 [include](bird-overview.md#include)）：

```text
root@br1:~# mkdir /etc/bird/peers
root@br1:~# vi /etc/bird/peers/bit.conf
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
Usage: rm [-r] [-f] [-i] FILE...
Remove files. A directory needs -r.
  -r, -R  remove directories and their contents
  -f      ignore files that do not exist
  -i      ask before each removal (not supported yet)
```

```help cp
Usage: cp [-r] [-a] [-p] [-i] SOURCE DEST
  or:  cp [-r] [-a] [-p] [-i] SOURCE... DIRECTORY
Copy SOURCE to DEST, or each SOURCE into DIRECTORY.
  -r, -R  copy directories and their contents
  -a      same as -r (every file has the same owner and time)
  -p      accepted
  -i      ask before replacing a file (not supported yet)
```

```help mv
Usage: mv [-f] [-n] [-i] SOURCE DEST
  or:  mv [-f] [-n] [-i] SOURCE... DIRECTORY
Rename SOURCE to DEST, or move each SOURCE into DIRECTORY.
  -f  replace without asking (the default)
  -n  never replace an existing file
  -i  ask before replacing a file (not supported yet)
```

## 尋找檔案 {#finding-files}

`find` 走訪目錄，依給定路徑時的寫法，印出通過所有測試的每個路徑。

```help find
Usage: find [PATH]... [-name GLOB] [-iname GLOB] [-type f|d] [-maxdepth N] [-mindepth N]
Print the files and directories below each PATH (default .) that match every test.
```

```text
root@br1:~# find /etc -name '*.network'
root@br1:~# find /etc/bird -type f
```

## 比較檔案 {#comparing-files}

`diff` 逐行比較兩個檔案，輸出格式與 GNU diff 相同。加上 `-u` 時輸出 unified 格式，每處變更前後各帶 3 行上下文。要查看和備份相比改了什麼，這是最快的方法：

```text
root@br1:~# diff -u /etc/bird/bird.conf.bak /etc/bird/bird.conf
```

```help diff
Usage: diff [-u] FILE1 FILE2
Compare FILE1 and FILE2 line by line. Exit status 0 if they are the same, 1 if they differ, 2 on trouble.
  -u  unified format, with 3 lines of context
```
