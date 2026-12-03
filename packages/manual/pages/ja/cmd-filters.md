---
title: grep、head、tail
section: Command reference
order: 2
topics: grep, head, tail, pipe
---
この 3 つのコマンドは、ファイル、またはパイプで前にあるコマンドの出力を読み込みます。

```help grep
Usage: grep [-ivEcn] PATTERN [FILE]...
Print lines containing PATTERN.
  -i  ignore case
  -v  print lines that do not match
  -E  PATTERN is a regular expression
  -c  print the number of matching lines
  -n  start each line with its line number
```

```help head
Usage: head [-n N] [FILE]...
Print the first N lines (default 10). -N is short for -n N.
```

```help tail
Usage: tail [-n N] [FILE]...
Print the last N lines (default 10). -N is short for -n N.
```

`-E` がなければ、`grep` はパターンをプレーンテキストとして探します。複数のファイルを指定すると、各行の先頭にファイル名が付きます。一致するものがなければ、`grep` は終了ステータス 1 で終了します。

## 例 {#examples}

```text
root@br1:~# birdc show route | grep 185.232.112
root@br1:~# grep -i error /var/log/bird.log
root@br1:~# birdc show protocols | grep -v Established
root@br1:~# tail -n 5 /var/log/bird.log
root@br1:~# birdc show route all | head -20
```
