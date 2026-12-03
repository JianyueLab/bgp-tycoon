---
title: grep, head and tail
section: Command reference
order: 2
topics: grep, head, tail, pipe
---
These three commands read files or the output of the command before them in a pipe.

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

Without `-E`, `grep` looks for the pattern as plain text. With several files, each line starts with the file name. `grep` exits with status 1 when nothing matches.

## Examples

```text
root@br1:~# birdc show route | grep 185.232.112
root@br1:~# grep -i error /var/log/bird.log
root@br1:~# birdc show protocols | grep -v Established
root@br1:~# tail -n 5 /var/log/bird.log
root@br1:~# birdc show route all | head -20
```
