---
title: awk 與 sed
section: Command reference
order: 2
topics: awk, sed
---
路由器上有精簡版的 `awk` 和 `sed`，用來整理指令輸出。超出其範圍的內容會顯示 `is not supported by the game`。

## awk {#awk}

```help awk
Usage: awk [-F SEP] [-v NAME=VALUE] 'PROGRAM' [FILE]...
Run PROGRAM, a list of 'pattern { action }', on each line. The game supports a subset:
patterns: /re/, !/re/, BEGIN, END, comparisons with $N NR NF ~ !~ && || !
actions: print, printf "%s %d %f %x", NAME = expr, +=, ++, separated by ;
```

欄位是 `$1`、`$2`、…、`$NF`（最後一個）和 `$0`（整行）；`NR` 是行號。看起來像數字的欄位依數字比較。`-F` 設定欄位分隔字元（預設為連續的空格）。正規表示式是延伸正規表示式，與 `grep -E` 相同。不支援 `if`、迴圈、陣列以及 `length()` 等函式。

## sed {#sed}

```help sed
Usage: sed [-n] [-E] [-i] [-e SCRIPT]... [SCRIPT] [FILE]...
Edit lines with SCRIPT. The game supports: s/re/rep/[g][p][i][N], p, d, q;
addresses N, $, /re/, A,B ranges and ! negation; commands joined by ;.
  -n  print only what p prints   -E  extended regex   -i  edit files in place
```

在取代文字中，`&` 表示整個符合的部分，`\1` 到 `\9` 表示群組。`s` 可以用任意字元當分隔字元，處理路徑時很方便：`s|/etc|/run|`。`-i` 依與重新導向相同的規則把檔案寫回：不能寫 `/run` 或 `/var/log` 下的檔案，`/etc` 下改過的檔案要等重新載入才生效。

## 範例 {#examples}

```text
root@br1:~# birdc show protocols | awk '$4 != "up" {print $1}'
root@br1:~# ip -brief addr | awk '{print $1, $3}'
root@br1:~# awk -F= '/^Address/ {print $2}' /etc/systemd/network/10-eth1.network
root@br1:~# sed -n '/^protocol bgp/,/^}/p' /etc/bird/bird.conf
root@br1:~# sed -i 's/limit 1000/limit 2000/' /etc/bird/bird.conf && birdc configure
```
