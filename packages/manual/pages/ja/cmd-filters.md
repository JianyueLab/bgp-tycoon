---
title: テキストツール
section: Command reference
order: 2
topics: grep, head, tail, pipe, wc, sort, uniq, tee, cut, tr, less, more
---
これらのコマンドは、指定したファイルか標準入力を読みます。標準入力とは、パイプの前のコマンドの出力か、`<` で指定したファイルです。どちらもなければ `reading from the terminal is not supported by the game` と表示します。awk と sed については [awk と sed](cmd-awk-sed.md) を参照してください。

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

## 正規表現 {#regular-expressions}

`grep` はパターンを（GNU の）基本正規表現として読みます。`.` は任意の 1 文字、`*` は繰り返し、`^` と `$` はアンカー、`[…]` と `[[:digit:]]` などのクラスが使えます。`\( \)`、`\{N,M\}`、`\|`、`\+`、`\?` は演算子で、バックスラッシュなしで書くと普通の文字になります。`-E` を付けると `egrep` と同じく逆になります。`-F` は入力したとおりのテキストを探します。`grep` は一致した行があれば終了ステータス 0、なければ 1、問題があれば 2 で終了します。

## ページ表示 {#paging}

`less` と `more` は、ファイルやパイプから送られたものをページャーで開きます。パイプラインの途中にある場合や出力をリダイレクトした場合は、テキストをそのまま次に渡します。

## 例 {#examples}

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
