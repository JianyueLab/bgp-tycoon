---
title: Terminal
section: Apps
order: 1
topics: terminal
---
The Terminal gives you a command line on your workstation and, through `ssh`, on your routers.

## Tabs

Each Terminal window has tabs. A new tab starts on the workstation. The tab title shows where you are: `workstation`, or the host name of the router you are logged in to. Close a tab with its × button or by typing `exit` on the workstation. You can open several Terminal windows from the menu.

## The workstation

The workstation shell only knows a few commands:

|Command|What it does|
|---|---|
|`ssh <host>`|Log in to a device. The host can be its full host name (`br1.ald1`), the short name (`br1`) or its id.|
|`help`|List the commands and your devices.|
|`clear`|Clear the screen.|
|`exit`|Close the tab.|

See [ssh](cmd-ssh.md).

## Router shells

After `ssh` you are root on the router, in a bash-like shell. The prompt shows the short host name and the working directory, for example `root@br1:~#`. `exit` or `logout` returns to the workstation. The [command reference](cmd-shell.md) lists every command.

A [vx-edge](ds-vx-edge.md) has no shell: `ssh` opens its [vendor-x CLI](vx-cli.md), with the prompt `noc@cr1>` (`noc@cr1#` in configuration mode). `exit` from operational mode returns to the workstation.

## Line editing

- Up and Down arrows walk through the command history of the session.
- Tab completes command names and file names.
- Left and Right arrows, Home and End move in the line; Alt+B and Alt+F move by word; Backspace and Delete delete.
- `clear` clears the screen.

## Pager

`man <topic>` shows a manual page in a pager, in place of the shell until you quit it. The bottom line shows the page title and which lines you are looking at.

|Key|What it does|
|---|---|
|Space or `f`|Next page|
|`b`|Previous page|
|Enter, Down or `j`|One line down|
|Up or `k`|One line up|
|`g` / `G`|Top / end of the page|
|`/` word Enter|Search forward for the word; matches are highlighted. An empty search repeats the last one.|
|`n` / `N`|Next / previous match|
|`q` or Ctrl+C|Quit and return to the shell|

## Editing files

`vi FILE` (or `vim FILE`) in a router shell, and `file edit FILE` on a [vendor-x](vx-cli.md) router, run vim on the file in the same tab; `nano FILE` (or `editor FILE`) runs nano. The editor draws in the terminal, as on a real server. When it ends, the shell comes back with the screen as you left it. While it runs, an **Exit editor** button in the tab strip ends it for the keys your browser keeps. See [Editing files](app-editor.md).
