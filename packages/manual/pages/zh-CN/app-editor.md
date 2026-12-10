---
title: 编辑文件
section: Apps
order: 2
topics: editor
---
路由器上带有 Debian 13 服务器的两个编辑器：vim 9.1 和 GNU nano 8。在路由器 shell 中输入 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上输入 `file edit <file>`，会运行 vim；`nano <file>` 和 `editor <file>`（Debian 的默认编辑器）运行 nano。不指定文件时，两者都从一个空缓冲区开始，保存时再询问文件名。`vim +42 <file>` 从第 42 行开始（`vim + <file>` 从最后一行开始）；`nano +42,5 <file>` 从第 42 行第 5 列开始；`nano -l` 显示行号。编辑器运行在你输入命令的那个 [终端](app-terminal.md) 标签页里，像真实服务器上一样直接绘制在终端中。退出后，标签页回到 shell，屏幕保持原样，提示符等待下一条命令。打开文件期间，其他标签页和窗口照常可用。

保存会把文件写到路由器上，但不会应用它：修改 networkd 文件后运行 `networkctl reload`，修改 `bird.conf` 后运行 `birdc configure`。不允许你修改的文件以只读方式打开。另存为或读入其他文件时输入的文件名，相对于启动编辑器时 shell 所在的目录。如果另一个编辑器保存了你正打开的文件，你下次保存时会先收到警告：nano 显示 `File was modified since you opened it`，vim 显示 `WARNING: The file has been changed since reading it!!!`。

## vim {#vim}

vim 启动后处于普通模式，按键就是命令。`i` 在光标前开始输入，`a` 在光标后，`o` 在新的一行；Esc 返回普通模式。最底行在输入时显示 `-- INSERT --`，也会显示 `"bird.conf" 42L, 1024B written` 之类的消息，右侧显示光标位置（行、列）和你在文件中的位置。vim 使用 Debian 的默认设置：开启语法高亮，不显示行号（输入 `:set nu` 显示，`:set nonu` 隐藏）。

|按键|作用|
|---|---|
|`h` `j` `k` `l` 或方向键|向左、下、上、右移动。|
|`w` `b` `e`，`0` `^` `$`|下一个词、上一个词、词尾；行首、第一个非空白字符、行尾。|
|`gg`、`G`、`:42`|第一行、最后一行、第 42 行。|
|`x`、`dd`、`dw`、`D`|删除一个字符、一行、一个词、行的其余部分。|
|`cw`、`cc`、`r`|修改一个词、修改一行、替换一个字符。|
|`yy`、`p`、`P`|复制一行；粘贴到光标之后或之前。|
|`u`、Ctrl+R、`.`|撤销、重做、重复上一次修改。|
|`v`、`V`|按字符或按行选择，然后用 `d`、`y`、`c`、`>` 或 `<`。|
|Ctrl+V|选择一个列块。`d`、`y`、`c` 和 `r` 作用于该块，`I` 在每行的块前插入，`A` 在块后追加，`$` 延伸到每行行尾，`o` 和 `O` 移到另一个角；`p` 把块按块粘贴回去。|
|`qa` … `q`、`@a`、`@@`|把按键录制到寄存器 `a`，回放（`3@a` 回放三次），再回放一次上一个。|
|Ctrl+A、Ctrl+X|给光标处或其后的数字加一、减一（`5` Ctrl+A 加五）；在可视模式下作用于每个选中的行。|
|Ctrl+O、Ctrl+I 或 Tab|回到跳转（`G`、`gg`、搜索、`n`、`%`、`:42`、标记）之前的位置，再前进；`''` 回到上一个位置。|
|`/text`、`n`、`N`|向前搜索、下一个匹配、上一个匹配（`?text` 向后搜索）。|
|`:%s/old/new/g`|把文件中所有的 `old` 替换成 `new`。|
|Ctrl+G|显示文件名、状态以及当前在文件中的位置。|

命令可以带次数：`3dd` 删除三行，`5j` 向下移动五行。

|命令|作用|
|---|---|
|`:w`|保存。|
|`:q`|退出。有未保存的修改时 vim 会拒绝：`E37: No write since last change (add ! to override)`。|
|`:wq`、`:x` 或 `ZZ`|保存并退出（`:x` 和 `ZZ` 只在有修改时保存）。|
|`:q!` 或 `ZQ`|不保存退出。|
|`:e!`|放弃修改，重新载入文件。|
|`:w FILE`、`:r FILE`|以 FILE 为名保存一份副本（已有的文件需要 `:w!`）；把 FILE 读入到光标下方。|
|`:g/pat/cmd`、`:v/pat/cmd`|对每个匹配的行（`:v`：不匹配的行）运行命令（`d`、`s/a/b/`、`normal A;`、`m0`、`t$`、`p`）。|
|`:m ADDR`、`:t ADDR`|把行移动或复制到第 ADDR 行下方（`0` 表示第一行之上）：`:5,8m0`、`:t.`。|
|`:sort`、`:sort n`、`:sort u`、`:sort!`|对整个文件或 `:3,9sort` 这样的范围排序：按数字、去重、倒序。|
|`:normal KEYS`|在范围内的每一行输入普通模式按键：`:%norm A;` 在每行末尾加上 `;`。|
|`:set ft=bird`|按 `bird`、`networkd`、`vx`、`sh` 或 `text` 高亮；`:set ft?` 显示当前设置。|

这些命令都可以用一次 `u` 撤销。修改只读文件会警告 `W10: Warning: Changing a readonly file`，`:w` 会以 `E45: 'readonly' option is set (add ! to override)` 拒绝。

## nano {#nano}

nano 在顶部显示文件名，在底部显示命令；`^` 表示 Ctrl，`M-` 表示 Alt。直接输入即可插入文字；方向键移动光标。

|按键|作用|
|---|---|
|Ctrl+O 或 F3|写入文件：按 Enter 确认文件名（输入另一个名字则另存为该名字），nano 会提示 `[ Wrote 42 lines ]`。|
|Ctrl+X 或 F2|退出。有未保存的修改时 nano 会询问 `Save modified buffer?`：`Y` 保存，`N` 放弃，Ctrl+C 取消。|
|Ctrl+F 或 F6|向前搜索（Ctrl+B 向后；Alt+F 和 Alt+B 查找下一个和上一个匹配）。|
|Ctrl+R|把另一个文件读入到光标处。|
|Ctrl+K、Ctrl+U|剪切当前行、粘贴。|
|Alt+U、Alt+E|撤销、重做。|
|Alt+Y|开关语法着色。|
|Alt+N|行号（`nano -l` 启动时就显示）。|
|Alt+S|软换行：长行在下面几行继续显示。|
|Alt+M|鼠标支持：点击即可把光标移到该处。|
|Ctrl+G 或 F1|帮助。|

## 退出编辑器按钮 {#exit-button}

浏览器会自己占用一些按键（Ctrl+W、Ctrl+T 和 Ctrl+N，有些系统上还有 Ctrl+Q），这些按键到不了编辑器：在 nano 中用 Ctrl+F 或 F6 搜索，在 shell 中用 Alt+Backspace 删除单词。编辑器运行时，终端的标签栏会显示 **退出编辑器** 按钮。没有未保存的修改时，它会立即退出编辑器。有未保存的修改时，会先询问：**保存并退出**、**不保存退出** 或 **取消**。只读文件会直接关闭。

## 高亮 {#highlighting}

vim 和 nano 会把 `/etc/bird` 下的文件按 BIRD 配置高亮，把 `.network` 文件按 systemd 单元高亮，把 vendor-x 路由器上的文件（位于 `/var/tmp`，或以 `.set` 结尾）按 vendor-x 配置高亮，把 `.sh` 文件按 shell 脚本高亮——vim 使用其默认配色方案的颜色，nano 使用它自己的颜色。其他文件为纯文本。vim 的 `:set ft=` 和 nano 的 Alt+Y 可以更改。
