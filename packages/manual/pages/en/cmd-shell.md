---
title: Shell basics
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout
---
A `linux-bird` router gives you a bash-like root shell. It runs one command line at a time.

## Command lines

- Words are separated by spaces. Quote a word with `'…'` or `"…"` to keep spaces in it; `\` escapes one character.
- `#` at the start of a word begins a comment.
- `|` sends one command's output to the next. Only [grep, head and tail](cmd-filters.md) read a pipe.
- Redirection (`>`, `<`), `;`, `&`, `&&`, `||`, backquotes and `$( )` are not supported.
- Commands real Linux has but the game leaves out, such as `chmod`, `ln`, `sudo`, `ssh`, `curl`, `tcpdump`, `ifconfig`, `netstat`, `ss`, `dig` and `vtysh`, print `not supported by the game`. Unknown commands print `command not found`.

The file system holds what the router needs: `/etc/hostname`, `/etc/systemd/network/`, `/etc/bird/bird.conf`, `/var/log/bird.log`, and `/run`, where the last applied configuration is kept. Your home directory is `/root`. To create a file, open it with `vi` and save it. `touch`, `mkdir`, `rmdir`, `rm`, `cp` and `mv` manage files and directories: see [File commands](cmd-files.md).

## Commands

```help help
Usage: help
List the shell's commands. Use man <topic> for a manual page.
```

```help ls
Usage: ls [-l] [-a] [PATH]...
List directory contents.
  -l  long listing with size
  -a  include names starting with '.'
```

```help cd
Usage: cd [DIR]
Change the working directory. Without DIR, go to /root.
```

```help pwd
Usage: pwd
Print the working directory.
```

```help cat
Usage: cat FILE...
Print files.
```

```help echo
Usage: echo [-n] [TEXT]...
Print the text.
```

```help hostname
Usage: hostname
Print the host name from /etc/hostname. To change it, edit that file.
```

```help history
Usage: history [-c]
List the commands typed in this session.
  -c  clear the history
```

```help clear
Usage: clear
Clear the screen.
```

```help exit
Usage: exit
Log out and return to the workstation.
```

```help logout
Usage: logout
Log out and return to the workstation.
```

## Examples

```text
root@br1:~# ls -l /etc/systemd/network
root@br1:~# cat /etc/bird/bird.conf
root@br1:~# cd /var/log
root@br1:/var/log# history
```
