---
title: 编辑器
section: Apps
order: 2
topics: editor
---
在路由器 shell 中运行 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上运行 `file edit <file>` 时，会打开编辑器。它编辑的是该路由器上的文件。

## 保存 {#saving}

点击**保存**，或按 Ctrl+S（Mac 上为 Cmd+S）。保存会把文件写入路由器，但不会应用它：修改 networkd 文件后要运行 `networkctl reload`，修改 `bird.conf` 后要运行 `birdc configure`。

状态栏显示文件类型（例如 `BIRD`），有未保存的改动时显示 `modified`，不可修改的文件显示 `read-only`。

## 语法高亮 {#highlighting}

`/etc/bird` 下的文件按 BIRD 配置高亮。`.network` 文件按 INI 风格的 networkd 文件高亮。vendor-x 路由器上的文件（位于 `/var/tmp`，或任何以 `.set` 结尾的文件）按 vendor-x 配置高亮：命令、语句、接口名和地址。其他文件为纯文本。

## 缩进 {#indentation}

Tab 会在光标处插入两个空格，这也是本手册所有示例使用的缩进。选中多行时，Tab 会把它们全部缩进一级，Shift+Tab 则减少一级缩进。如果想让键盘焦点离开编辑器，先按 Esc，再按 Tab。

## Vim 模式 {#vim-mode}

勾选 **Vim** 即可使用 Vim 键位。在 Vim 模式下：

- `:w` 保存；
- `:q` 关闭，有未保存的改动时拒绝关闭；
- `:wq` 保存并关闭；
- `:q!` 不保存直接关闭。

## 对比 {#diff}

勾选**与已保存版本对比**，可以在保存前把你的改动与已保存的文件进行比较。
