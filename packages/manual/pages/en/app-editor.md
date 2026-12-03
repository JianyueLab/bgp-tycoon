---
title: Editing files
section: Apps
order: 2
topics: editor
---
`vi <file>` or `vim <file>` in a router shell, and `file edit <file>` on a [vendor-x](vx-cli.md) router, open the file in the editor. The editor fills the [Terminal](app-terminal.md) tab you typed the command in, as vi does on a real terminal. When you quit it, the tab shows the shell again with the screen as you left it, and the prompt waits for your next command. Other tabs and windows keep working while a file is open.

## Status line

The bottom of the editor has two lines. The status line shows the file name, its type (for example `BIRD`), `modified` when there are unsaved changes, `read-only` for files you cannot change, the Vim mode (`NORMAL`, `INSERT`, `VISUAL`) and the keys for saving and quitting. Its buttons do the same with the mouse: **Save**, **Quit**, **Diff** and **Vim**. The line below shows messages, such as how much was written.

## Saving

Type `:w` in Vim mode, press Ctrl+S (Cmd+S on a Mac), or click **Save**. Saving writes the file to the router. It does not apply it: run `networkctl reload` after changing networkd files and `birdc configure` after changing `bird.conf`.

Files you may not change open read-only: you can read and search them, but not change or save them.

## Quitting

|Key|What it does|
|---|---|
|`:q`|Quit. Refused when there are unsaved changes.|
|`:wq`|Save and quit.|
|`:x` or `ZZ`|Save if there are changes, then quit.|
|`:q!` or `ZQ`|Quit without saving.|
|Ctrl+Q|Quit, with Vim mode off. With unsaved changes it asks first: `y` saves and quits, `n` quits without saving, Esc keeps editing.|

**Quit** asks the same question as Ctrl+Q.

## Vim mode

The editor starts in Vim mode, with Vim key bindings: it opens in normal mode, `i` starts inserting text and Esc goes back to normal mode. Click **Vim** to turn Vim mode off for this file; the editor then works like an ordinary text box, and Ctrl+S and Ctrl+Q save and quit.

## Highlighting

Files under `/etc/bird` are highlighted as BIRD configuration. `.network` files are highlighted as INI-style networkd files. Files on a vendor-x router (in `/var/tmp`, or any file ending in `.set`) are highlighted as vendor-x configuration: commands, statements, interface names and addresses. Other files are plain text.

## Indentation

Tab inserts two spaces at the cursor (in Vim mode, while inserting), the indent used in every example in this manual. With several lines selected, Tab indents all of them and Shift+Tab removes one level. With Vim mode off, press Esc and then Tab to move keyboard focus out of the editor.

## Diff

Type `:diff` in Vim mode, or click **Diff**, to compare your changes with the saved file before saving. Do it again to hide the comparison.
