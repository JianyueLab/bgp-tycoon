---
title: Shell basics
section: Command reference
order: 1
topics: shell, bash, help, ls, cd, pwd, cat, echo, hostname, history, clear, exit, logout, redirection, variables, glob, export, unset, env, printenv, true, false, which, type, sudo
---
A `linux-bird` router gives you a root shell that works like a small bash: command lists, pipes, redirection, variables, globs and history. Its messages are bash's and GNU coreutils'.

## Command lines

- Words are separated by spaces. `'…'` keeps everything literal; `"…"` keeps spaces but still expands `$NAME` and `$(…)`; `\` escapes one character.
- `#` at the start of a word begins a comment.
- `;` runs commands one after another. `&&` runs the next command only if the previous one succeeded, `||` only if it failed; they bind equally, left to right.
- `|` sends one command's output to the next. Every command reads a pipe; the [text tools](cmd-filters.md) and [awk and sed](cmd-awk-sed.md) work on it.
- Background jobs (`&`), subshells `( … )`, groups `{ … }`, here-documents (`<<`), `if`, `for`, `while`, `case` and functions print `is not supported by the game`.
- Commands real Linux has but the game leaves out, such as `chmod`, `ln`, `ssh`, `curl`, `tcpdump`, `ifconfig`, `netstat`, `ss`, `dig` and `vtysh`, print `not supported by the game`. Unknown commands print `command not found` (exit status 127).

The file system holds what the router needs: `/etc/hostname`, `/etc/systemd/network/`, `/etc/bird/bird.conf`, `/var/log/bird.log`, and `/run`, where the last applied configuration is kept. Your home directory is `/root`. Write a file with `vi`, `nano` or a redirection. `touch`, `mkdir`, `rmdir`, `rm`, `cp`, `mv` and `find` manage files and directories: see [File commands](cmd-files.md).

## Expansion

The shell expands each command just before running it, in bash's order: `~` becomes `/root`; `$NAME` and `${NAME}` become the variable's value (nothing when it is not set); `$(command)` and `` `command` `` become the command's output without its final newlines; results outside quotes are split at spaces; `*`, `?` and `[…]` match file names, sorted. A name starting with `.` matches only an explicit `.`, and a pattern that matches nothing stays as typed. `$?` is the exit status of the last command, `$$` the shell's process id, `$0` is `bash` and `$#` is `0`.

## Redirection

| Syntax | Effect |
|---|---|
| `> FILE` | write standard output to FILE |
| `>> FILE` | append standard output to FILE |
| `< FILE` | read standard input from FILE |
| `2> FILE`, `2>> FILE` | write or append standard error |
| `2>&1` | send standard error where standard output goes |
| `&> FILE` | both streams to FILE |

`/dev/null` swallows what is written to it and reads as empty. Writing under `/run` or `/var/log` fails with `Read-only file system`. A file written under `/etc` changes nothing until you apply it with `networkctl reload` or `birdc configure`, the same as a file saved in an editor.

## History

`history` lists the lines of this session. `!!` is the last line, `!N` line N, `!-N` the N-th last, `!TEXT` the last line starting with TEXT, and `!$` the last word of the last line. The shell prints the expanded line before it runs it.

## Variables

`NAME=value` sets a shell variable; `NAME=value command` sets it for that one command. `export NAME[=value]` puts a variable in the environment that `env` and `printenv` show; `unset NAME` removes it; `set` lists every variable. A new session has `HOME`, `USER`, `LOGNAME`, `HOSTNAME`, `PWD`, `PATH`, `SHELL` and `TERM`; `cd` keeps `PWD` and `OLDPWD` up to date, and `cd -` goes back.

## Commands

```help help
Usage: help
List the shell's commands and syntax. Use man <topic> for a manual page.
```

```help ls
Usage: ls [-lahRtd1F] [--color[=WHEN]] [PATH]...
List directory contents.
  -l  long listing with size
  -a  include names starting with '.'
  -h  with -l, sizes in K and M
  -R  list subdirectories recursively
  -t  sort by modification time (all files have the same time, so by name)
  -d  list directories themselves, not their contents
  -1  one name per line (the default when the output is not the terminal)
  -F  append / to directory names
```

```help cd
Usage: cd [DIR|-]
Change the working directory. Without DIR, go to $HOME; cd - goes back to $OLDPWD and prints it.
```

```help pwd
Usage: pwd
Print the working directory.
```

```help cat
Usage: cat [-n] [FILE]...
Print files; with no FILE, or when FILE is -, read standard input.
  -n  number all output lines
```

```help echo
Usage: echo [-neE] [TEXT]...
Print the text.
  -n  do not print the trailing newline
  -e  interpret \n, \t, \\ and \c (stop output)
  -E  do not interpret escapes (default)
```

```help hostname
Usage: hostname [-s|-f|-i|-I]
Print the host name from /etc/hostname. To change it, edit that file.
  -s  short name, up to the first dot
  -f  full name as written in /etc/hostname
  -i  the address of the host name (127.0.1.1)
  -I  IPv4 addresses of the interfaces that are up
```

```help history
Usage: history [-c]
List the commands typed in this session.
!! repeats the last one, !N line N, !-N the N-th last, !TEXT the last starting with TEXT, !$ its last word.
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

```help export
Usage: export [NAME[=VALUE]]...
Put variables in the environment of the commands you run. Without NAME, list them as declare -x lines.
```

```help unset
Usage: unset NAME...
Remove shell variables.
```

```help set
Usage: set
List every shell variable as NAME=value. Shell options are not supported.
```

```help env
Usage: env
Print the environment: the exported variables, and any NAME=value written before env.
```

```help printenv
Usage: printenv [NAME]...
Print the values of environment variables, or the whole environment.
```

```help true
Usage: true
Do nothing, successfully (exit status 0).
```

```help false
Usage: false
Do nothing, unsuccessfully (exit status 1).
```

```help which
Usage: which NAME...
Print where each command is installed; exit status 1 if one is not found.
```

```help type
Usage: type NAME...
Tell whether each NAME is a shell builtin or a program, and where it is.
```

```help sudo
Usage: sudo COMMAND [ARG]...
Run COMMAND. You are root already, so this is the same as running it directly.
```

## Examples

```text
root@br1:~# birdc show route | grep -c unicast
root@br1:~# cp /etc/bird/bird.conf ~/bird.conf.bak && vi /etc/bird/bird.conf
root@br1:~# ip -brief addr > ~/addr.txt
root@br1:~# cd /var/log; tail -n 20 bird.log
root@br1:~# echo $(hostname -s) has $(ls /etc/systemd/network | wc -l) network files
root@br1:~# birdc configure check || less /var/log/bird.log
```
