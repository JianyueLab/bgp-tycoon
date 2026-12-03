---
title: grep、head 与 tail
section: Command reference
order: 2
topics: grep, head, tail, pipe
---
这三条命令读取文件，或读取管道中前一条命令的输出。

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

不带 `-E` 时，`grep` 把模式当作普通文本查找。指定多个文件时，每行以文件名开头。没有任何匹配时，`grep` 以状态码 1 退出。

## 示例 {#examples}

```text
root@br1:~# birdc show route | grep 185.232.112
root@br1:~# grep -i error /var/log/bird.log
root@br1:~# birdc show protocols | grep -v Established
root@br1:~# tail -n 5 /var/log/bird.log
root@br1:~# birdc show route all | head -20
```
