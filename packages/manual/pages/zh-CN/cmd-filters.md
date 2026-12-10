---
title: 文本工具
section: Command reference
order: 2
topics: grep, head, tail, pipe, wc, sort, uniq, tee, cut, tr, less, more
---
这些命令读取你指定的文件，或读取标准输入：即管道中前一条命令的输出，或用 `<` 指定的文件。两者都没有时，会显示 `reading from the terminal is not supported by the game`。awk 和 sed 参见 [awk 和 sed](cmd-awk-sed.md)。

```help grep
Usage: grep [OPTION]... PATTERN [FILE]...
Print lines matching PATTERN, a basic regular expression.
  -E  extended regular expression     -F  fixed string
  -e PAT  pattern (repeatable)        -i  ignore case
  -v  select non-matching lines       -w  whole words    -x  whole lines
  -c  count matching lines            -n  line numbers
  -l  names of files with matches     -L  names of files without
  -o  only the matching part          -q  quiet: exit status only
  -s  no messages about unreadable files
  -h  no file names                   -H  always file names
  -r, -R  search directories (no FILE: the current directory)
  -A N, -B N, -C N  N lines of context after, before, around
  --color[=WHEN]  accepted; no colour
```

```help head
Usage: head [-n [-]N] [-c N] [FILE]...
Print the first 10 lines, or N; -n -N prints all but the last N. -N is short for -n N.
  -c N  the first N bytes
```

```help tail
Usage: tail [-n [+]N] [-c N] [FILE]...
Print the last 10 lines, or N; -n +N starts at line N. -N is short for -n N.
  -c N  the last N bytes
```

```help wc
Usage: wc [-lwcm] [FILE]...
Print line, word and byte counts; a total line for several files.
  -l  lines   -w  words   -c  bytes   -m  characters
```

```help sort
Usage: sort [-rnufh] [-k N[,M]] [-t SEP] [FILE]...
Sort lines in byte order.
  -r  reverse      -n  numeric       -h  human sizes (2K, 1G)
  -u  unique       -f  ignore case
  -k N[,M]  sort by fields N to M     -t SEP  field separator
```

```help uniq
Usage: uniq [-cdui] [INPUT [OUTPUT]]
Drop repeated adjacent lines.
  -c  prefix counts   -d  only repeated lines   -u  only unique lines   -i  ignore case
```

```help tee
Usage: tee [-a] FILE...
Copy standard input to each FILE and to standard output.
  -a  append
```

```help cut
Usage: cut -f LIST [-d SEP] [-s] [FILE]...
  or:  cut -c LIST [FILE]...
Print selected fields or characters of each line. LIST: N, N-M, N-, -M, comma-separated.
  -d SEP  field separator (default tab)   -s  skip lines without the separator
```

```help tr
Usage: tr [-ds] SET1 [SET2]
Translate, delete (-d) or squeeze (-s) characters of standard input.
SETs: a-z ranges, [:upper:] [:lower:] [:digit:] [:space:], \n \t escapes.
```

```help less
Usage: less [FILE]
Page through FILE or standard input: space next page, b back, / search, q quit.
```

```help more
Usage: more [FILE]
Page through FILE or standard input, like less.
```

## 正则表达式 {#regular-expressions}

`grep` 把模式当作（GNU 的）基本正则表达式读取：`.` 匹配任意字符，`*` 表示重复，`^` 和 `$` 是锚点，还有 `[…]` 和 `[[:digit:]]` 之类的字符类。`\( \)`、`\{N,M\}`、`\|`、`\+` 和 `\?` 是运算符；不带反斜杠时它们是普通字符。加上 `-E` 则正好相反，与 `egrep` 一样。`-F` 按输入的原样查找文本。有行匹配时 `grep` 以退出状态 0 结束，没有匹配时为 1，出错时为 2。

## 分页 {#paging}

`less` 和 `more` 用分页器打开一个文件或管道送来的内容。位于管道中间，或输出被重定向时，它们会把文本原样传下去。

## 示例 {#examples}

```text
root@br1:~# birdc show route | grep 185.232.112
root@br1:~# grep -i error /var/log/bird.log
root@br1:~# birdc show protocols | grep -vE 'Established|^Name'
root@br1:~# grep -rn 'neighbor' /etc/bird
root@br1:~# tail -n 5 /var/log/bird.log
root@br1:~# birdc show route all | less
root@br1:~# ip -brief addr | sort -k3 | cut -d' ' -f1
root@br1:~# grep -c . /etc/systemd/network/*.network
```
