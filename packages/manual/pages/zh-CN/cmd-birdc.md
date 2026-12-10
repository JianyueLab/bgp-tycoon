---
title: birdc
section: Command reference
order: 10
topics: birdc
---
`birdc` 向正在运行的 BIRD 发送一条命令并输出其回复。不支持交互模式；命令总是要写在同一行里。

```help birdc
Usage: birdc COMMAND
  show protocols [all] [NAME]        protocol states; all adds BGP and RPKI details
  show route [all] [for ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes
  show ospf neighbors [NAME]         OSPF neighbours
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable NAME|all                    start again a protocol a route limit disabled
  help                               this summary
Words can be shortened while they stay unambiguous: birdc s p, birdc sh ro all.
```

## show protocols {#show-protocols}

```text
root@br1:~# birdc show protocols
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
device1    Device     ---        up     00:00:00
static1    Static     ---        up     00:00:00
bit BGP        ---        up     00:00:00      Established
```

对于 BGP，Info 列显示会话状态，未建立时还显示原因。参见 [BGP](bgp.md#session-states)。`show protocols all NAME` 会额外显示邻居地址和 AS、邻居的 router id、最近一次错误，以及每个 channel 的过滤器和路由计数。对于 RPKI 缓存服务器，它显示缓存服务器的状态，参见 [BIRD 中的 RPKI](bird-rpki.md#seeing-invalid-routes)。

## show route {#show-route}

按路由表（`master4`、`master6`，然后是每种类型的第一个 ROA 表）列出 BIRD 的路由。某个前缀的最优路由标有 `*`。括号中是协议、优先级，对于 BGP 还有起源 AS 和 origin 代码（`i` 为 IGP，`e` 为 EGP，`?` 为 incomplete）。

- `for ADDRESS` 显示覆盖该地址的最长前缀，也就是路由器实际使用的路由。
- `protocol NAME` 只列出某一个协议的路由。
- `export NAME` 列出 BIRD 经过导出过滤器后发给 BGP 邻居 NAME 的路由，也就是这个邻居从你这里收到的内容。
- `table NAME` 只列出一个表，例如 ROA 表：`show route table r4`。
- `filtered` 列出被导入过滤器拒绝的路由，只适用于配置了 `import keep filtered` 的 channel。
- `where CONDITION` 列出满足某个过滤器条件的路由，例如 `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。它必须写在行尾。shell 不接受没有引号的 `(`，所以要用引号把整条命令括起来；birdc 会把各个参数拼成一行命令。
- `all` 会显示属性：`BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community` 以及 OSPF metric。

## show ospf neighbors {#show-ospf-neighbors}

列出每个 OSPF 邻居的 router id、状态（建立邻接时为 `Full`）、接口和地址。

## configure {#configure}

`birdc configure` 读取 `/etc/bird/bird.conf`。成功时输出 `Reconfigured`；出错时输出带行号和列号的信息，并保留旧配置。`configure check` 只检查文件。`configure soft` 与 `configure` 相同。不支持读取其他文件（`configure "file"`）。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable {#enable}

`birdc enable NAME` 重新启动被 action 为 `disable` 的路由数量限制关闭的 BGP protocol，并输出 `NAME: enabled`；BIRD 会记下 `Enabling protocol NAME`。如果邻居发来的路由仍然太多，限制会再次把它关闭。其他 protocol 回答 `NAME: already enabled`。`enable all` 对所有 protocol 执行。不支持 `disable` 和 `restart`。成功执行 `birdc configure`（或 `systemctl reload bird`）时，无论文件是否改动，也会重新启动所有这样的 protocol，并在 `Reconfiguring` 与 `Reconfigured` 之间记下 `Enabling protocol NAME`。
