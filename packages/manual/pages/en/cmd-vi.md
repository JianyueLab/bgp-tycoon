---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` opens a file on the router in the [editor](app-editor.md), full-screen in the Terminal tab you typed it in; quitting the editor brings the shell back. A file that does not exist yet is created when you save, as long as its directory exists. `vim` is the same command.

```help vi
Usage: vi FILE
Edit FILE full-screen in this terminal. Save with :w or Ctrl+S, quit with :q.
```

```help vim
Usage: vim FILE
Edit FILE full-screen in this terminal. Save with :w or Ctrl+S, quit with :q.
```

Give exactly one file. Files you may not change open read-only. Saving does not apply the change: run `networkctl reload` or `birdc configure` afterwards.

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
