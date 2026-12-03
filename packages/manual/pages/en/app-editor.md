---
title: Editing files
section: Apps
order: 2
topics: editor
---
Routers come with the two editors of a Debian 13 server: vim 9.1 and GNU nano 8. `vi <file>` or `vim <file>` in a router shell, and `file edit <file>` on a [vendor-x](vx-cli.md) router, run vim; `nano <file>` and `editor <file>` (Debian's default editor) run nano. The editor runs inside the [Terminal](app-terminal.md) tab you typed the command in and draws in the terminal itself, exactly as on a real server: keyboard only, no mouse. When it ends, the tab shows the shell again with the screen as you left it, and the prompt waits for your next command. Other tabs and windows keep working while a file is open.

Saving writes the file to the router. It does not apply it: run `networkctl reload` after changing networkd files and `birdc configure` after changing `bird.conf`. Files you may not change open read-only.

## vim {#vim}

vim starts in Normal mode, where keys are commands. `i` starts inserting text before the cursor, `a` after it, `o` on a new line; Esc goes back to Normal mode. The bottom line shows `-- INSERT --` while you insert, messages such as `"bird.conf" 42L, 1024B written`, and on the right the cursor position (line, column) and where you are in the file. vim's settings are Debian's defaults: syntax highlighting on, no line numbers (type `:set nu` for them, `:set nonu` to hide them).

|Keys|What they do|
|---|---|
|`h` `j` `k` `l` or the arrow keys|Move left, down, up, right.|
|`w` `b` `e`, `0` `^` `$`|Next word, previous word, end of word; start of line, first non-blank, end of line.|
|`gg`, `G`, `:42`|First line, last line, line 42.|
|`x`, `dd`, `dw`, `D`|Delete a character, a line, a word, the rest of the line.|
|`cw`, `cc`, `r`|Change a word, change a line, replace one character.|
|`yy`, `p`, `P`|Copy a line; paste after or before the cursor.|
|`u`, Ctrl+R, `.`|Undo, redo, repeat the last change.|
|`v`, `V`|Select characters or lines, then `d`, `y`, `c`, `>` or `<`.|
|`/text`, `n`, `N`|Search forward, next match, previous match (`?text` searches backward).|
|`:%s/old/new/g`|Replace every `old` with `new` in the file.|
|Ctrl+G|Show the file name, its state and how far down you are.|

Commands take a count: `3dd` deletes three lines, `5j` moves down five.

|Command|What it does|
|---|---|
|`:w`|Save.|
|`:q`|Quit. With unsaved changes vim refuses: `E37: No write since last change (add ! to override)`.|
|`:wq`, `:x` or `ZZ`|Save and quit (`:x` and `ZZ` save only when there are changes).|
|`:q!` or `ZQ`|Quit without saving.|
|`:e!`|Throw away your changes and load the file again.|

Changing a read-only file warns `W10: Warning: Changing a readonly file`, and `:w` refuses with `E45: 'readonly' option is set (add ! to override)`.

## nano {#nano}

nano shows the file name at the top and its commands at the bottom; `^` means Ctrl and `M-` means Alt. Type to insert text; the arrow keys move the cursor.

|Keys|What they do|
|---|---|
|Ctrl+O or F3|Write the file: Enter confirms the name, and nano reports `[ Wrote 42 lines ]`.|
|Ctrl+X or F2|Exit. With unsaved changes nano asks `Save modified buffer?`: `Y` saves, `N` discards, Ctrl+C cancels.|
|Ctrl+F or F6|Search forward (Ctrl+B backward; Alt+F and Alt+B find the next and previous match).|
|Ctrl+K, Ctrl+U|Cut the line, paste.|
|Alt+U, Alt+E|Undo, redo.|
|Ctrl+G or F1|Help.|

## Exit editor button {#exit-button}

Your browser keeps some keys for itself (Ctrl+W, Ctrl+T and Ctrl+N, on some systems Ctrl+Q), so they never reach the editor. While an editor runs, the Terminal's tab strip shows an **Exit editor** button. Without unsaved changes it ends the editor at once. With unsaved changes it asks first: **Save and exit**, **Exit without saving** or **Cancel**. A read-only file just closes.

## Highlighting {#highlighting}

vim highlights files under `/etc/bird` as BIRD configuration, `.network` files as systemd units, files on a vendor-x router (in `/var/tmp`, or ending in `.set`) as vendor-x configuration, and `.sh` files as shell scripts, in the colours of vim's default colour scheme. Other files are plain text. nano, as Debian ships it, highlights nothing.
