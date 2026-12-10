---
title: awk と sed
section: Command reference
order: 2
topics: awk, sed
---
ルーターには、コマンドの出力を整形するための小さな `awk` と `sed` があります。その範囲外のものは `is not supported by the game` と表示します。

## awk {#awk}

```help awk
Usage: awk [-F SEP] [-v NAME=VALUE] 'PROGRAM' [FILE]...
Run PROGRAM, a list of 'pattern { action }', on each line. The game supports a subset:
patterns: /re/, !/re/, BEGIN, END, comparisons with $N NR NF ~ !~ && || !
actions: print, printf "%s %d %f %x", NAME = expr, +=, ++, separated by ;
```

フィールドは `$1`、`$2`、…、`$NF`（最後のフィールド）と `$0`（行全体）です。`NR` は行番号です。数値に見えるフィールドは数値として比較されます。`-F` はフィールド区切りを設定します（デフォルトは連続するスペース）。正規表現は `grep -E` と同じく拡張正規表現です。`if`、ループ、配列、`length()` などの関数はサポートされていません。

## sed {#sed}

```help sed
Usage: sed [-n] [-E] [-i] [-e SCRIPT]... [SCRIPT] [FILE]...
Edit lines with SCRIPT. The game supports: s/re/rep/[g][p][i][N], p, d, q;
addresses N, $, /re/, A,B ranges and ! negation; commands joined by ;.
  -n  print only what p prints   -E  extended regex   -i  edit files in place
```

置換文字列では、`&` が一致した部分全体、`\1` から `\9` がグループです。`s` の区切りには任意の文字を使えるので、パスを扱うときに便利です: `s|/etc|/run|`。`-i` はリダイレクトと同じ規則でファイルに書き戻します。`/run` や `/var/log` の下には書けず、`/etc` の下で変更したファイルはリロードまで反映されません。

## 例 {#examples}

```text
root@br1:~# birdc show protocols | awk '$4 != "up" {print $1}'
root@br1:~# ip -brief addr | awk '{print $1, $3}'
root@br1:~# awk -F= '/^Address/ {print $2}' /etc/systemd/network/10-eth1.network
root@br1:~# sed -n '/^protocol bgp/,/^}/p' /etc/bird/bird.conf
root@br1:~# sed -i 's/limit 1000/limit 2000/' /etc/bird/bird.conf && birdc configure
```
