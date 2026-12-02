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
|`ssh <host>`|Log in to a device. The host can be its full host name (`r1.city1`), the short name (`r1`) or its id.|
|`help`|List the commands and your devices.|
|`clear`|Clear the screen.|
|`exit`|Close the tab.|

See [ssh](cmd-ssh.md).

## Router shells

After `ssh` you are root on the router, in a bash-like shell. The prompt shows the short host name and the working directory, for example `root@r1:~#`. `exit` or `logout` returns to the workstation. The [command reference](cmd-shell.md) lists every command.

## Line editing

- Up and Down arrows walk through the command history of the session.
- Tab completes command names and file names.
- Left and Right arrows, Home and End move in the line; Alt+B and Alt+F move by word; Backspace and Delete delete.
- `clear` clears the screen.

## Pager

`man <topic>` shows a manual page in a pager. Space shows the next page, `/` searches for a word and `q` quits.
