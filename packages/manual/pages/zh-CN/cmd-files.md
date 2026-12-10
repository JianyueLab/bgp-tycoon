---
title: 文件命令
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv, diff, find
---
这些命令用于在路由器上创建、复制、移动和删除文件与目录，输出的信息与 GNU coreutils 相同。要写入文件内容，请使用 [vi](cmd-vi.md)、[nano](cmd-nano.md) 或 `echo … > file` 这样的重定向（参见 [Shell 基础](cmd-shell.md#redirection)）。

`/run`（最近一次已应用的配置）和 `/var/log` 属于系统。任何会修改它们的操作都会以 `Read-only file system` 失败。系统目录（`/etc`、`/etc/bird`、`/etc/systemd/network`、`/root` 等）始终存在：对它们执行 `rm -r` 只会清空其中的内容。

一种常见用法是重命名 networkd 会忽略的文件：systemd-networkd 只读取名称以 `.network` 结尾的文件。

```text
root@br1:~# mv /etc/systemd/network/bit.conf /etc/systemd/network/20-bit.network
root@br1:~# networkctl reload
```

另一种用法是把 `bird.conf` 拆分成由它包含的多个文件（参见 [include](bird-overview.md#include)）：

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

## 查找文件 {#finding-files}

`find` 遍历目录，按给出路径时的写法，打印通过所有测试的每个路径。

```help find
Usage: find [PATH]... [-name GLOB] [-iname GLOB] [-type f|d] [-maxdepth N] [-mindepth N]
Print the files and directories below each PATH (default .) that match every test.
```

```text
root@br1:~# find /etc -name '*.network'
root@br1:~# find /etc/bird -type f
```

## 比较文件 {#comparing-files}

`diff` 逐行比较两个文件，输出格式与 GNU diff 相同。加上 `-u` 时输出 unified 格式，每处改动前后各带 3 行上下文。要查看与备份相比改了什么，这是最快的办法：

```text
root@br1:~# diff -u /etc/bird/bird.conf.bak /etc/bird/bird.conf
```

```help diff
Usage: diff [-u] FILE1 FILE2
Compare FILE1 and FILE2 line by line. Exit status 0 if they are the same, 1 if they differ, 2 on trouble.
  -u  unified format, with 3 lines of context
```
