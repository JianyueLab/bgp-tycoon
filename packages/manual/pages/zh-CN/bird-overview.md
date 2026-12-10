---
title: BIRD 配置
section: BIRD reference
order: 1
topics: bird, bird.conf, include
---
`linux-bird` 路由器运行 BIRD 2，配置文件是 `/etc/bird/bird.conf`。游戏只理解 BIRD 2 的一个子集：这些页面上的所有内容都与真实的 BIRD 行为一致，而真实 BIRD 具备、游戏却没有建模的功能会被拒绝，错误信息以 `not supported by the game` 结尾。参见[不支持的 BIRD 功能](bird-unsupported.md)。

## 应用配置 {#applying-a-configuration}

编辑文件，然后运行 `birdc configure`。BIRD 会读取整个文件。如果有错误，它会输出一条带行号和列号的信息，写入 `/var/log/bird.log`，并继续运行之前的配置：

```text
root@br1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/bird.conf:12:3 syntax error, unexpected '}'
```

`birdc configure check` 只检查文件。`systemctl reload bird` 与 `birdc configure` 效果相同。参见 [birdc](cmd-birdc.md)。

## 结构 {#structure}

配置由一系列语句组成，每条语句以 `;` 或一个 `{ … }` 块结束：

|语句|用途|页面|
|---|---|---|
|`router id A.B.C.D;`|路由器在 OSPF 和 BGP 中的身份|下文|
|`define NAME = value;`|具名常量|[过滤器](bird-filters.md#constants)|
|`filter NAME { … }`|import 或 export 过滤器|[过滤器](bird-filters.md)|
|`function NAME() { … }`|可复用的过滤器片段|[过滤器](bird-filters.md#functions)|
|`protocol TYPE [NAME] { … }`|一个路由协议实例|[协议](bird-protocols.md)、[BGP](bird-bgp.md)|
|`template TYPE NAME { … }`|共用的协议设置|[BGP](bird-bgp.md#templates)|
|`include "PATH";`|在此处插入另一个文件|[下文](#include)|

符号（常量、过滤器、函数、模板、协议）共用一个命名空间，必须先定义后使用。`log`、`debug`、`timeformat` 和 `watchdog` 语句会被接受但忽略。

注释以 `#` 开头直到行尾，或用 `/* … */` 括起来。

## 包含文件 {#include}

形如 `include "PATH";` 的一行会被替换为文件 PATH 的内容，就像你直接在那里输入了这些内容一样。它可以出现在任何位置，包括 `{ … }` 块内部，但必须单独占一行：它前面只能有空格。

- 相对路径 PATH 以包含它的那个文件所在的目录为基准，因此在 `/etc/bird/bird.conf` 中，`include "peers/bit.conf";` 读取的是 `/etc/bird/peers/bit.conf`。
- PATH 可以含有通配符 `*`（任意字符）和 `?`（一个字符）；它们不会匹配 `/`，也不会匹配开头的 `.`。匹配到的文件按名称顺序包含。一个也没匹配到的模式不算错误。
- 不含通配符的 PATH 必须存在，否则配置会以 `Unable to open included file PATH: No such file or directory` 失败。
- 被包含的文件还可以再包含其他文件，连同 `bird.conf` 在内最多 8 层。嵌套更深，或者某个文件最终包含了它自己，都会以 `Max include depth reached` 失败。
- 被包含文件中的错误会带着该文件的路径、行号和列号报告。

```text
# /etc/bird/bird.conf
router id 185.232.112.1;
protocol device {}
include "peers/*.conf";

# /etc/bird/peers/bit.conf
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export none; };
}
```

如果该文件中 `local as 207257` 后面漏了 `;`：

```text
root@br1:~# mkdir /etc/bird/peers
root@br1:~# vi /etc/bird/peers/bit.conf
root@br1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/peers/bit.conf:3:3 syntax error, unexpected 'neighbor', expecting ';'
```

`birdc configure` 在运行时读取被包含的文件，并把每个文件的副本与已应用的配置一起保存，所以编辑被包含的文件不会改变任何东西，直到下一次运行 `birdc configure`。

## 没有 kernel 协议 {#no-kernel-protocol}

配置中有 BGP 或 OSPF 却没有 `protocol kernel` 时，BIRD 会在 `Reconfigured` 之后把下面这行写入 `/var/log/bird.log`，读取存档时也会再写一次：

```text
<WARN> Warning: no kernel protocol, routes are not exported to the kernel
```

BIRD 仍然学习和宣告路由，但没有一条进入内核路由表，所以路由器不会沿这些路由转发：`ip route` 只显示直连网络。请像下面的示例那样，为每个地址族加一个 kernel 协议。参见 [kernel](bird-protocols.md#kernel)。

## Router id {#router-id}

```bird
router id 185.232.112.1;
```

router id 是一个用来命名路由器的 IPv4 地址。没有 `router id` 时，BIRD 使用所有接口上最小的 IPv4 地址（忽略 `127.0.0.0/8`）。如果一个都没有，配置会以 `Cannot determine router ID, please configure it manually` 失败。请显式设为 loopback 地址，这样接口变化时它也不会变。

## 本手册中的示例地址 {#example-addresses-in-this-manual}

本手册的配置示例假定路由器具有以下地址，每个示例都针对这些地址做过检查：

|接口|地址|
|---|---|
|`lo`|`185.232.112.1/32`、`2a0e:b7c0:100::1/128`|
|`eth1`|`212.103.28.49/31`、`2a00:9e8:11c::31/127`（BIT）|
|`eth2`|`213.187.63.49/31`、`2a03:6f0:13f::31/127`（CFT）|
|`eth3`|`10.0.12.0/31`、`fd00:12::/127`（到 br2 的链路）|

## 完整示例 {#a-complete-example}

```bird
router id 185.232.112.1;

define OWN4 = [ 185.232.112.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```
