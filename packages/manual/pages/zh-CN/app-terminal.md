---
title: 终端
section: Apps
order: 1
topics: terminal
---
终端为你提供工作站上的命令行，并可通过 `ssh` 登录到路由器上的命令行。

## 标签页 {#tabs}

每个终端窗口都有标签页。新标签页从工作站开始。标签页标题显示你所在的位置：`workstation`，或当前显示提示符的设备的主机名。点击标签页的 × 按钮，或在工作站上输入 `exit`，即可关闭标签页。如果标签页里的编辑器有未保存的修改，会先询问你选择 **保存**、**放弃** 还是 **取消**；关闭窗口、读取存档和新游戏时也一样。可以从菜单打开多个终端窗口。

## 工作站 {#the-workstation}

工作站 shell 只认识少数几个命令：

|命令|作用|
|---|---|
|`ssh <host>`|登录设备。主机可以是完整主机名（`br1.ald1`）、短名称（`br1`）或其 id；前面加 `root@` 也可以。|
|`ping <host>`|检查设备是否应答：`br1 is alive`。|
|`ls`|列出你可以登录的设备。|
|`history`|在这个标签页中输入过的命令；`history -c` 清空。|
|`help`|列出命令和你的设备。|
|`clear`|清屏。|
|`exit`|关闭标签页。|

参见 [ssh](cmd-ssh.md)。

## 路由器 shell {#router-shells}

`ssh` 之后，你就以 root 身份进入了路由器上一个类似 bash 的 shell。提示符显示短主机名和工作目录，例如 `root@br1:~#`。在这里用 `ssh` 可以再登录到另一台设备，标签页标题也随之改变；`exit` 或 `logout` 返回上一层——上一台设备，或者在最底层时返回工作站。[命令参考](cmd-shell.md) 列出了所有命令。

`cp -i`、`mv -i` 和 `rm -i` 在覆盖或删除之前，会在终端这一行上询问（`cp: overwrite 'b'?`）：输入 `y` 或 `yes` 继续，其他任何输入跳过该文件，Ctrl+C 放弃这一行剩下的部分。

[vx-edge](ds-vx-edge.md) 没有 shell：`ssh` 会打开它的 [vendor-x CLI](vx-cli.md)，提示符为 `noc@cr1>`（配置模式下为 `noc@cr1#`）。在操作模式下 `exit` 返回你登录前的位置。

## 行编辑 {#line-editing}

- 上下方向键浏览当前主机的历史：工作站自己的历史，或设备的历史——设备的历史由所有登录共享，也就是它的 `history` 命令显示的内容。
- Ctrl+R 随着输入向后搜索这份历史。再按 Ctrl+R 找更早的匹配；Enter 运行；Esc 或方向键把它留在行里继续编辑；Ctrl+G 恢复原来的行。
- Tab 补全命令名、文件名、`ssh` 目标，以及 `birdc`、`systemctl`、`ip`、`networkctl` 的子命令。
- 左右方向键、Home 和 End 在行内移动；Alt+B 和 Alt+F 按单词移动；Backspace 和 Delete 删除。
- Ctrl+U 和 Ctrl+K 剪切到行首或行尾，Alt+Backspace 和 Alt+D 剪切光标前或后的单词；Ctrl+Y 粘贴最后剪切的内容。Ctrl+W 被浏览器占用，请用 Alt+Backspace。
- Alt+. 插入上一条命令的最后一个单词；再按一次换成更早那条命令的。
- `clear` 清屏。

## 分页器 {#pager}

`man <topic>` 和 `less <file>` 在分页器中显示文本，退出之前它会代替 shell 显示。最底行显示标题和当前查看的行。

|按键|作用|
|---|---|
|Space、`f` 或 Page Down|下一页|
|`b` 或 Page Up|上一页|
|Enter、Down 或 `j`|下移一行|
|Up 或 `k`|上移一行|
|`g` / `G`|页首 / 页尾|
|`/` 模式 Enter|向后搜索正则表达式，匹配处会高亮。空搜索重复上一次搜索。|
|`?` 模式 Enter|向前搜索。|
|`n` / `N`|沿搜索方向 / 反方向的下一个匹配|
|`q` 或 Ctrl+C|退出并返回 shell|

搜索区分大小写。`less -i` 和 `man -i` 在模式不含大写字母时忽略大小写；`less -I` 总是忽略。窗口大小改变时，分页器会重新折行。

## 编辑文件 {#editing-files}

在路由器 shell 中输入 `vi FILE`（或 `vim FILE`），或在 [vendor-x](vx-cli.md) 路由器上输入 `file edit FILE`，会在同一个标签页里用 vim 打开文件；`nano FILE`（或 `editor FILE`）则用 nano 打开。编辑器和在真实服务器上一样，直接绘制在终端里。退出后，shell 回来，屏幕保持原样。编辑器运行时，标签栏中的 **退出编辑器** 按钮可以代替被浏览器占用的按键来退出它。参见 [编辑文件](app-editor.md)。
