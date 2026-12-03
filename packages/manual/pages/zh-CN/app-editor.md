---
title: 编辑文件
section: Apps
order: 2
topics: editor
---
路由器上装着 Debian 13 服务器自带的两个编辑器：vim 9.1 和 GNU nano 8。在路由器 shell 中运行 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上运行 `file edit <file>`，会启动 vim；运行 `nano <file>` 或 `editor <file>`（Debian 的默认编辑器）会启动 nano。编辑器在你输入命令的那个[终端](app-terminal.md)标签页里运行，像在真实服务器上一样直接绘制在终端里：只用键盘，不用鼠标。退出后标签页回到 shell，屏幕保持原样，提示符等待下一条命令。打开文件期间，其他标签页和窗口照常可用。

保存会把文件写到路由器上，但不会应用它：修改 networkd 文件后运行 `networkctl reload`，修改 `bird.conf` 后运行 `birdc configure`。没有权限修改的文件以只读方式打开。

## vim {#vim}

vim 启动时处于普通模式，按键都是命令。`i` 在光标前开始输入，`a` 在光标后开始输入，`o` 在新的一行开始输入；按 Esc 回到普通模式。最底行在输入时显示 `-- INSERT --`，也会显示 `"bird.conf" 42L, 1024B written` 这样的消息，右侧显示光标位置（行、列）和在文件中的位置。vim 使用 Debian 的默认设置：语法高亮开启，不显示行号（输入 `:set nu` 显示，`:set nonu` 隐藏）。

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

修改只读文件时会警告 `W10: Warning: Changing a readonly file`，`:w` 会以 `E45: 'readonly' option is set (add ! to override)` 拒绝。

## nano {#nano}

nano 在顶部显示文件名，在底部显示命令；`^` 表示 Ctrl，`M-` 表示 Alt。直接打字即可输入文字，方向键移动光标。

|按键|作用|
|---|---|
|Ctrl+O 或 F3|写入文件：按 Enter 确认文件名，nano 会提示 `[ Wrote 42 lines ]`。|
|Ctrl+X 或 F2|退出。有未保存的修改时 nano 会询问 `Save modified buffer?`：`Y` 保存，`N` 放弃，Ctrl+C 取消。|
|Ctrl+F 或 F6|向前搜索（Ctrl+B 向后；Alt+F 和 Alt+B 查找下一个和上一个匹配）。|
|Ctrl+K、Ctrl+U|剪切当前行、粘贴。|
|Alt+U、Alt+E|撤销、重做。|
|Ctrl+G 或 F1|帮助。|

## 退出编辑器按钮 {#exit-button}

浏览器会自己占用一些按键（Ctrl+W、Ctrl+T 和 Ctrl+N，有些系统上还有 Ctrl+Q），这些按键到不了编辑器。编辑器运行时，终端的标签栏上会显示**退出编辑器**按钮。没有未保存的修改时会直接退出；有修改时会先询问：**保存并退出**、**不保存退出**或**取消**。只读文件会直接关闭。

## 高亮 {#highlighting}

vim 会以默认配色方案的颜色高亮文件：`/etc/bird` 下的文件按 BIRD 配置，`.network` 文件按 systemd 单元，vendor-x 路由器上的文件（位于 `/var/tmp`，或以 `.set` 结尾）按 vendor-x 配置，`.sh` 文件按 shell 脚本。其他文件是纯文本。Debian 自带的 nano 不做任何高亮。
