---
title: File commands
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv
---
These commands create, copy, move and delete files and directories on the router, with the same messages as GNU coreutils. To write a file's contents, use [vi](cmd-vi.md).

`/run` (the last applied configuration) and `/var/log` belong to the system. Anything that would change them fails with `Read-only file system`. The system directories (`/etc`, `/etc/bird`, `/etc/systemd/network`, `/root` and so on) always exist: `rm -r` on one only empties it.

A common use is renaming a file networkd ignores: systemd-networkd reads only names ending in `.network`.

```text
root@r1:~# mv /etc/systemd/network/upstream-a.conf /etc/systemd/network/20-upstream-a.network
root@r1:~# networkctl reload
```

Another is splitting `bird.conf` into files it includes (see [include](bird-overview.md#include)):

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
