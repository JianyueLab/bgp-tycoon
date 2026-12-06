---
title: Terminal
section: Apps
order: 1
topics: terminal
---
The Terminal gives you a command line on your workstation and, through `ssh`, on your routers.

## Tabs

Each Terminal window has tabs. A new tab starts on the workstation. The tab title shows where you are: `workstation`, or the host name of the device whose prompt you see. Close a tab with its × button or by typing `exit` on the workstation. When an editor in the tab has unsaved changes you are asked first — **Save**, **Discard** or **Cancel** — and the same goes for closing the window, Load and New game. You can open several Terminal windows from the menu.

## The workstation

The workstation shell only knows a few commands:

|Command|What it does|
|---|---|
|`ssh <host>`|Log in to a device. The host can be its full host name (`br1.ald1`), the short name (`br1`) or its id; `root@` in front is fine.|
|`ping <host>`|Check that a device answers: `br1 is alive`.|
|`ls`|List the devices you can log in to.|
|`history`|The commands typed in this tab; `history -c` clears them.|
|`help`|List the commands and your devices.|
|`clear`|Clear the screen.|
|`exit`|Close the tab.|

See [ssh](cmd-ssh.md).

## Router shells

After `ssh` you are root on the router, in a bash-like shell. The prompt shows the short host name and the working directory, for example `root@br1:~#`. From there `ssh` logs in to another device and the tab title follows; `exit` or `logout` goes back one level — to the previous device or, at the bottom, to the workstation. The [command reference](cmd-shell.md) lists every command.

`cp -i`, `mv -i` and `rm -i` ask before they overwrite or remove, on the terminal line (`cp: overwrite 'b'?`): `y` or `yes` goes ahead, anything else skips that file, and Ctrl+C abandons the rest of the line.

A [vx-edge](ds-vx-edge.md) has no shell: `ssh` opens its [vendor-x CLI](vx-cli.md), with the prompt `noc@cr1>` (`noc@cr1#` in configuration mode). `exit` from operational mode goes back to where you came from.

## Line editing

- Up and Down walk through the history of the host you are on: the workstation's own, or the device's, which every login to it shares and its `history` command shows.
- Ctrl+R searches that history backwards as you type. Ctrl+R again finds an older match; Enter runs it; Esc or an arrow key keeps it for editing; Ctrl+G gives your line back.
- Tab completes command names, file names, `ssh` targets and the subcommands of `birdc`, `systemctl`, `ip` and `networkctl`.
- Left and Right, Home and End move in the line; Alt+B and Alt+F move by word; Backspace and Delete delete.
- Ctrl+U and Ctrl+K cut to the start or the end of the line, Alt+Backspace and Alt+D the word before or after the cursor; Ctrl+Y pastes what was cut last. Your browser keeps Ctrl+W, so use Alt+Backspace.
- Alt+. inserts the last word of the previous command; press it again for the command before.
- `clear` clears the screen.

## Pager

`man <topic>` and `less <file>` show text in a pager, in place of the shell until you quit it. The bottom line shows the title and which lines you are looking at.

|Key|What it does|
|---|---|
|Space, `f` or Page Down|Next page|
|`b` or Page Up|Previous page|
|Enter, Down or `j`|One line down|
|Up or `k`|One line up|
|`g` / `G`|Top / end of the page|
|`/` pattern Enter|Search forward for a regular expression; matches are highlighted. An empty search repeats the last one.|
|`?` pattern Enter|Search backward.|
|`n` / `N`|Next match in the search's direction / in the other direction|
|`q` or Ctrl+C|Quit and return to the shell|

Searches are case-sensitive. `less -i` and `man -i` ignore case unless the pattern has a capital letter; `less -I` always ignores it. When the window changes size, the pager wraps the text again.

## Editing files

`vi FILE` (or `vim FILE`) in a router shell, and `file edit FILE` on a [vendor-x](vx-cli.md) router, run vim on the file in the same tab; `nano FILE` (or `editor FILE`) runs nano. The editor draws in the terminal, as on a real server. When it ends, the shell comes back with the screen as you left it. While it runs, an **Exit editor** button in the tab strip ends it for the keys your browser keeps. See [Editing files](app-editor.md).
