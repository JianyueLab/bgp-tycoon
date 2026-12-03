---
title: grep、head 與 tail
section: Command reference
order: 2
topics: grep, head, tail, pipe
---
這三個指令讀取檔案，或讀取管線中前一個指令的輸出。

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

沒有 `-E` 時，`grep` 會把樣式當成純文字搜尋。有多個檔案時，每一行開頭會加上檔名。沒有任何符合時，`grep` 以狀態碼 1 結束。

## 範例 {#examples}

```text
root@br1:~# birdc show route | grep 185.232.112
root@br1:~# grep -i error /var/log/bird.log
root@br1:~# birdc show protocols | grep -v Established
root@br1:~# tail -n 5 /var/log/bird.log
root@br1:~# birdc show route all | head -20
```
