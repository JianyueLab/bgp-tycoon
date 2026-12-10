---
title: File commands
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv, diff, find
---
These commands create, copy, move and delete files and directories on the router, with the same messages as GNU coreutils. To write a file's contents, use [vi](cmd-vi.md), [nano](cmd-nano.md) or a redirection such as `echo … > file` (see [Shell basics](cmd-shell.md#redirection)).

`/run` (the last applied configuration) and `/var/log` belong to the system. Anything that would change them fails with `Read-only file system`. The system directories (`/etc`, `/etc/bird`, `/etc/systemd/network`, `/root` and so on) always exist: `rm -r` on one only empties it.

A common use is renaming a file networkd ignores: systemd-networkd reads only names ending in `.network`.

```text
root@br1:~# mv /etc/systemd/network/bit.conf /etc/systemd/network/20-bit.network
root@br1:~# networkctl reload
```

Another is splitting `bird.conf` into files it includes (see [include](bird-overview.md#include)):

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

## Finding files

`find` walks directories and prints every path that passes all the tests, as the paths were given.

```help find
Usage: find [PATH]... [-name GLOB] [-iname GLOB] [-type f|d] [-maxdepth N] [-mindepth N]
Print the files and directories below each PATH (default .) that match every test.
```

```text
root@br1:~# find /etc -name '*.network'
root@br1:~# find /etc/bird -type f
```

## Comparing files

`diff` compares two files line by line, with GNU diff's output. `-u` prints the unified format, with three lines of context around each change. It is the quickest way to see what changed against a backup:

```text
root@br1:~# diff -u /etc/bird/bird.conf.bak /etc/bird/bird.conf
```

```help diff
Usage: diff [-u] FILE1 FILE2
Compare FILE1 and FILE2 line by line. Exit status 0 if they are the same, 1 if they differ, 2 on trouble.
  -u  unified format, with 3 lines of context
```
