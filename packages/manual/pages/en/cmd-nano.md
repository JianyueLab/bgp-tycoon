---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` runs GNU nano on a file on the router, full-screen in the Terminal tab you typed it in; exiting nano brings the shell back. `editor` runs nano too: it is Debian's default editor. A file that does not exist yet is created when you save, as long as its directory exists. See [Editing files](app-editor.md) for the keys.

```help nano
Usage: nano FILE
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
```

```help editor
Usage: editor FILE
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

Give exactly one file. Files you may not change open read-only. Saving does not apply the change: run `networkctl reload` or `birdc configure` afterwards.

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
