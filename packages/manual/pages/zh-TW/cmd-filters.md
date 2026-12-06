---
title: 文字工具
section: Command reference
order: 2
topics: grep, head, tail, pipe, wc, sort, uniq, tee, cut, tr, less, more
---
這些指令讀取你指定的檔案，或讀取標準輸入：也就是管線中前一個指令的輸出，或用 `<` 指定的檔案。兩者都沒有時，會顯示 `reading from the terminal is not supported by the game`。awk 和 sed 請參閱 [awk 與 sed](cmd-awk-sed.md)。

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

## 正規表示式 {#regular-expressions}

`grep` 把樣式當作（GNU 的）基本正規表示式讀取：`.` 比對任意字元，`*` 表示重複，`^` 和 `$` 是錨點，還有 `[…]` 和 `[[:digit:]]` 之類的字元類別。`\( \)`、`\{N,M\}`、`\|`、`\+` 和 `\?` 是運算子；不加反斜線時它們是一般字元。加上 `-E` 則正好相反，與 `egrep` 一樣。`-F` 依輸入的原樣尋找文字。有行符合時 `grep` 以結束狀態 0 結束，沒有符合時為 1，出錯時為 2。

## 分頁 {#paging}

`less` 和 `more` 用分頁器開啟一個檔案或管線送來的內容。位於管線中間，或輸出被重新導向時，它們會把文字原樣傳下去。

## 範例 {#examples}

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
