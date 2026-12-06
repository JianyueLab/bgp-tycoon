---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` runs vim on a file on the router, full-screen in the Terminal tab you typed it in; quitting vim brings the shell back. A file that does not exist yet is created when you save, as long as its directory exists. Without a file vim starts on an empty buffer: `:w FILE` names it. `vim` is the same command. See [Editing files](app-editor.md) for the keys.

```help vi
Usage: vi [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
  +LINE  start on that line (+ alone: the last line)
```

```help vim
Usage: vim [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

Give at most one file. Files you may not change open read-only. Saving does not apply the change: run `networkctl reload` or `birdc configure` afterwards.

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi +12 /etc/systemd/network/30-eth3.network
```
