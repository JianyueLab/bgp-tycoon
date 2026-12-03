---
title: 终端
section: Apps
order: 1
topics: terminal
---
终端为你提供工作站上的命令行，并可通过 `ssh` 进入路由器的命令行。

## 标签页 {#tabs}

每个终端窗口都有标签页。新标签页从工作站开始。标签标题显示你所在的位置：`workstation`，或你所登录路由器的主机名。点击 × 按钮或在工作站上输入 `exit` 可关闭标签页。可以从菜单打开多个终端窗口。

## 工作站 {#the-workstation}

工作站 shell 只认识几条命令：

|命令|作用|
|---|---|
|`ssh <host>`|登录设备。主机可以是完整主机名（`br1.ald1`）、短名称（`br1`）或其 id。|
|`help`|列出命令和你的设备。|
|`clear`|清屏。|
|`exit`|关闭标签页。|

参见 [ssh](cmd-ssh.md)。

## 路由器 shell {#router-shells}

`ssh` 之后，你以 root 身份进入路由器上一个类似 bash 的 shell。提示符显示短主机名和工作目录，例如 `root@br1:~#`。`exit` 或 `logout` 返回工作站。[命令参考](cmd-shell.md)列出了所有命令。

[vx-edge](ds-vx-edge.md) 没有 shell：`ssh` 打开的是它的 [vendor-x CLI](vx-cli.md)，提示符为 `noc@cr1>`（配置模式下为 `noc@cr1#`）。在操作模式下 `exit` 返回工作站。

## 行编辑 {#line-editing}

- 上下方向键浏览本次会话的命令历史。
- Tab 补全命令名和文件名。
- 左右方向键、Home 和 End 在行内移动；Alt+B 和 Alt+F 按单词移动；Backspace 和 Delete 删除字符。
- `clear` 清屏。

## 分页器 {#pager}

`man <topic>` 在分页器中显示手册页，退出之前分页器会取代 shell。底部一行显示页面标题和当前查看的行。

|按键|作用|
|---|---|
|Space 或 `f`|下一页|
|`b`|上一页|
|Enter、Down 或 `j`|下移一行|
|Up 或 `k`|上移一行|
|`g` / `G`|页首 / 页尾|
|`/` 单词 Enter|向后搜索该单词，匹配处会高亮。空搜索重复上一次搜索。|
|`n` / `N`|下一个 / 上一个匹配|
|`q` 或 Ctrl+C|退出并返回 shell|

## 编辑文件 {#editing-files}

在路由器 shell 中运行 `vi FILE`（或 `vim FILE`），或在 [vendor-x](vx-cli.md) 路由器上运行 `file edit FILE`，会在同一个标签页中用 vim 打开文件；`nano FILE`（或 `editor FILE`）则运行 nano。编辑器像在真实服务器上一样直接绘制在终端里。退出后回到 shell，屏幕内容保持原样。编辑器运行时，标签栏上的**退出编辑器**按钮可以代替被浏览器占用的按键结束它。参见[编辑文件](app-editor.md)。
