---
title: vendor-x CLI
section: vendor-x reference
order: 1
topics: vendor-x, vx, junos, configure, commit-confirmed, rollback
---
`vendor-x` 是第二种设备系统，一个 Junos 风格的命令行。[vx-edge](ds-vx-edge.md) 运行的就是它。和其他路由器一样访问它：在[终端](app-terminal.md)标签页中 `ssh cr1`。它没有 shell：你用命令修改配置，提交（commit）后才生效。`/var/tmp` 中的文件可以让你在[编辑器](app-editor.md)里编写配置再加载；参见[文件](#files)。

## 模式 {#modes}

CLI 有两种模式，提示符会显示你处于哪一种：

|提示符|模式|在其中做什么|
|---|---|---|
|`noc@cr1>`|操作模式|查看路由器：`show bgp summary`、`show route`、`ping`、`traceroute`|
|`noc@cr1#`|配置模式|修改候选配置并提交|

`configure` 进入配置模式；`exit` 离开。在配置模式下，每条命令之后都有一行显示你在[配置层级](vx-hierarchy.md)中的位置，例如顶层为 `[edit]`，`edit` 之后则是 `[edit protocols bgp group bit]`。

```text
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1#
```

## 操作命令 {#operational-commands}

|命令|作用|
|---|---|
|`configure`|进入配置模式|
|`show bgp summary`|BGP 会话和路由计数；参见 [show 命令](vx-show.md)|
|`show route [destination] [exact] [protocol P] [table T]`|路由表|
|`show ospf neighbor`、`show ospf3 neighbor`|OSPF 邻接关系|
|`show interfaces terse [name]`|接口及其状态和地址|
|`show configuration [statement]`|已提交的配置；通过管道交给 `display set` 可显示为 set 命令|
|`show system commit`|提交历史|
|`show version`|主机名、型号和软件|
|`ping ADDRESS [count N] [source ADDRESS]`|除非用 `count` 指定，否则 ping 五次|
|`traceroute ADDRESS [source ADDRESS]`|到某地址的路径|
|`clear bgp neighbor [ADDRESS]`|重置与该邻居的 BGP 会话，或所有会话；不输出任何内容。被 `prefix-limit teardown` 保持在 `Idle` 的会话也会重新连接|
|`file list`、`file show FILE`|`/var/tmp` 中的文件|
|`file edit FILE`|在终端标签页内的编辑器中打开 `/var/tmp` 中的文件（不存在时新建）|
|`help`|简短的命令列表|
|`exit`、`quit`|登出|

关键字在不产生歧义的前提下可以缩写：`sh bgp sum` 就是 `show bgp summary`。CLI 不认识的单词会在其下方用 `^` 标出：

```text
noc@cr1> shwo version
        ^
unknown command.
```

## 配置命令 {#configuration-commands}

|命令|作用|
|---|---|
|`set STATEMENT`|添加一条语句，或修改其值|
|`delete STATEMENT`|删除一条语句及其下的所有内容；单独的 `delete` 清空当前层级|
|`edit STATEMENT`|下移到层级中的某一级；之后的 `set` 和 `delete` 都相对于该级|
|`up [N]`、`top`|上移一级（或 N 级），或回到顶层|
|`show [STATEMENT]`|从当前位置显示候选配置|
|`show` 通过管道交给 `compare`|候选配置相对已提交配置的改动|
|`show` 通过管道交给 `display set`|以 `set` 命令形式显示候选配置|
|`commit check`|检查候选配置但不应用|
|`commit`|检查并应用候选配置|
|`commit confirmed [N]`|应用候选配置，若 N 个工作日内未确认则回滚|
|`commit and-quit`|提交并离开配置模式|
|`rollback [N]`|把较早的配置加载到候选配置中|
|`load set FILE`|把文件中的 `set` 和 `delete` 命令应用到候选配置|
|`save FILE`|把候选配置以 `set` 命令形式写入文件|
|`run COMMAND`|执行一条操作命令，例如 `run show bgp summary`|
|`exit`|回到顶层，在顶层时则离开配置模式；`exit configuration-mode` 立即离开|

```text
[edit]
noc@cr1# edit protocols bgp group bit

[edit protocols bgp group bit]
noc@cr1# set peer-as 25834

[edit protocols bgp group bit]
noc@cr1# top
```

## 候选配置与已提交配置 {#candidate-and-committed-configuration}

路由器运行的是**已提交**的配置。`set` 和 `delete` 只修改**候选**配置，即你正在编辑的副本。在 `commit` 之前，网络上什么都不会变。每台路由器只有一份候选配置，由所有终端标签页共享，离开配置模式后也会保留：如果其中有未提交的改动，`configure` 会提示你。

`commit` 会先检查整个候选配置。如果有缺失或错误，它会逐条输出问题及其所属的层级，并且不做任何更改：

```text
noc@cr1# commit
[edit protocols bgp group bit] 'peer-as' is required
error: configuration check-out failed
```

`commit check` 执行同样的检查，但不应用任何内容。

## 提交历史与回滚 {#commit-history-and-rollback}

每次提交都会保留被替换的配置：最多 20 份，最新的在前。`show system commit` 会列出它们。`rollback 1` 把上次提交之前的配置加载到候选配置中，`rollback 2` 加载再往前的一份，依此类推；`rollback` 或 `rollback 0` 丢弃你未提交的改动。回滚结果和其他候选配置一样：用 `show | compare` 查看，用 `commit` 应用。

## commit confirmed {#commit-confirmed}

`commit confirmed N` 会立即应用候选配置，但只是试用。在 N 个工作日内（默认 1，即当天）再次运行 `commit` 即可确认。如果没人确认，第二天早上路由器会恢复到之前的配置，并给你发一封邮件。对可能把你自己隔离在外的改动使用它，例如在你唯一的上游上换新的导入策略。

## 帮助与补全 {#help-and-completion}

在行末输入 `?` 可以查看后面能接什么：

```text
noc@cr1# set protocols bgp group bit type ?
Possible completions:
  internal
  external
```

Tab 补全命令、关键字和固定取值。上下方向键浏览本次会话的历史。

## 错误 {#errors}

层级不允许的 `set` 会被拒绝，并给出层级、出错的单词和预期内容：

```text
noc@cr1# set protocols bgp grop bit
[edit protocols bgp]
  'grop'
    syntax error, expecting <statement>
```

真实 vendor-x 中有、但游戏没有建模的语句，例如 `protocols isis` 或 `firewall`，会提示 `not supported by the game`。参见[与 linux-bird 的区别](vx-differences.md)。

## 文件 {#files}

每台 vendor-x 路由器都有一个用于存放配置文件的 `/var/tmp` 目录。不含 `/` 的文件名指的就是那里的文件；其他位置的文件会被拒绝。

- `file edit cr1.set` 在同一标签页的[编辑器](app-editor.md)中以 vendor-x 高亮打开该文件。用 `:w`（或 Ctrl+S）保存，再用 `:q` 退出，回到 CLI。
- `load set cr1.set`（配置模式）逐行读取文件。每行是一条从层级顶层开始的 `set` 或 `delete` 命令；空行和以 `#` 开头的行会被跳过。只要有一行出错，就什么都不加载，错误信息会指出是哪一行。之后用 `show | compare` 查看结果，再 `commit`。
- `save cr1.set` 把候选配置以 `set` 命令形式写入文件：作为下次编辑的起点。
- `file show cr1.set` 输出文件内容，`file list` 列出所有文件。

```text
noc@cr1> file edit cr1.set
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1# load set cr1.set
load complete

[edit]
noc@cr1# show | compare
```
