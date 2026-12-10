---
title: awk and sed
section: Command reference
order: 2
topics: awk, sed
---
The router has small versions of `awk` and `sed` for reshaping command output. Anything outside them prints `is not supported by the game`.

## awk

```help awk
Usage: awk [-F SEP] [-v NAME=VALUE] 'PROGRAM' [FILE]...
Run PROGRAM, a list of 'pattern { action }', on each line. The game supports a subset:
patterns: /re/, !/re/, BEGIN, END, comparisons with $N NR NF ~ !~ && || !
actions: print, printf "%s %d %f %x", NAME = expr, +=, ++, separated by ;
```

Fields are `$1`, `$2`, …, `$NF` (the last) and `$0` (the whole line); `NR` is the line number. Fields that look like numbers compare as numbers. `-F` sets the field separator (default: runs of spaces). Regular expressions are extended, as with `grep -E`. `if`, loops, arrays and functions such as `length()` are not supported.

## sed

```help sed
Usage: sed [-n] [-E] [-i] [-e SCRIPT]... [SCRIPT] [FILE]...
Edit lines with SCRIPT. The game supports: s/re/rep/[g][p][i][N], p, d, q;
addresses N, $, /re/, A,B ranges and ! negation; commands joined by ;.
  -n  print only what p prints   -E  extended regex   -i  edit files in place
```

In the replacement, `&` is the whole match and `\1` to `\9` the groups. Any character may delimit `s`, which helps with paths: `s|/etc|/run|`. `-i` writes the file back with the same rules as a redirection: nothing under `/run` or `/var/log`, and a changed file under `/etc` waits for a reload.

## Examples

```text
root@br1:~# birdc show protocols | awk '$4 != "up" {print $1}'
root@br1:~# ip -brief addr | awk '{print $1, $3}'
root@br1:~# awk -F= '/^Address/ {print $2}' /etc/systemd/network/10-eth1.network
root@br1:~# sed -n '/^protocol bgp/,/^}/p' /etc/bird/bird.conf
root@br1:~# sed -i 's/limit 1000/limit 2000/' /etc/bird/bird.conf && birdc configure
```
