---
title: Editor
section: Apps
order: 2
topics: editor
---
The Editor opens when you run `vi <file>` or `vim <file>` in a router shell, or `file edit <file>` on a [vendor-x](vx-cli.md) router. It edits files on that router.

## Saving

Click **Save**, or press Ctrl+S (Cmd+S on a Mac). Saving writes the file to the router. It does not apply it: run `networkctl reload` after changing networkd files and `birdc configure` after changing `bird.conf`.

The status line shows the file type (for example `BIRD`), `modified` when there are unsaved changes, and `read-only` for files you cannot change.

## Highlighting

Files under `/etc/bird` are highlighted as BIRD configuration. `.network` files are highlighted as INI-style networkd files. Files on a vendor-x router (in `/var/tmp`, or any file ending in `.set`) are highlighted as vendor-x configuration: commands, statements, interface names and addresses. Other files are plain text.

## Indentation

Tab inserts two spaces at the cursor, the indent used in every example in this manual. With several lines selected, Tab indents all of them and Shift+Tab removes one level. To move keyboard focus out of the editor instead, press Esc and then Tab.

## Vim mode

Tick **Vim** to use Vim key bindings. In Vim mode:

- `:w` saves,
- `:q` closes, and refuses when there are unsaved changes,
- `:wq` saves and closes,
- `:q!` closes without saving.

## Diff

Tick **Diff vs saved** to compare your changes with the saved file before saving.
