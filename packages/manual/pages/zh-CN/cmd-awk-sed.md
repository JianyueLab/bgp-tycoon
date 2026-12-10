---
title: awk 和 sed
section: Command reference
order: 2
topics: awk, sed
---
路由器上有精简版的 `awk` 和 `sed`，用来整理命令输出。超出其范围的内容会显示 `is not supported by the game`。

## awk {#awk}

```help awk
Usage: awk [-F SEP] [-v NAME=VALUE] 'PROGRAM' [FILE]...
Run PROGRAM, a list of 'pattern { action }', on each line. The game supports a subset:
patterns: /re/, !/re/, BEGIN, END, comparisons with $N NR NF ~ !~ && || !
actions: print, printf "%s %d %f %x", NAME = expr, +=, ++, separated by ;
```

字段是 `$1`、`$2`、…、`$NF`（最后一个）和 `$0`（整行）；`NR` 是行号。看起来像数字的字段按数字比较。`-F` 设置字段分隔符（默认为连续的空格）。正则表达式是扩展正则表达式，与 `grep -E` 相同。不支持 `if`、循环、数组以及 `length()` 等函数。

## sed {#sed}

```help sed
Usage: sed [-n] [-E] [-i] [-e SCRIPT]... [SCRIPT] [FILE]...
Edit lines with SCRIPT. The game supports: s/re/rep/[g][p][i][N], p, d, q;
addresses N, $, /re/, A,B ranges and ! negation; commands joined by ;.
  -n  print only what p prints   -E  extended regex   -i  edit files in place
```

在替换文本中，`&` 表示整个匹配，`\1` 到 `\9` 表示分组。`s` 可以用任意字符作分隔符，处理路径时很方便：`s|/etc|/run|`。`-i` 按与重定向相同的规则把文件写回：不能写 `/run` 或 `/var/log` 下的文件，`/etc` 下改动过的文件要等重新加载才生效。

## 示例 {#examples}

```text
root@br1:~# birdc show protocols | awk '$4 != "up" {print $1}'
root@br1:~# ip -brief addr | awk '{print $1, $3}'
root@br1:~# awk -F= '/^Address/ {print $2}' /etc/systemd/network/10-eth1.network
root@br1:~# sed -n '/^protocol bgp/,/^}/p' /etc/bird/bird.conf
root@br1:~# sed -i 's/limit 1000/limit 2000/' /etc/bird/bird.conf && birdc configure
```
