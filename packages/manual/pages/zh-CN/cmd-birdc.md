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
  show route [all] [[for] ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [count] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes,
                                     count prints only how many
  show interfaces [summary]          interfaces BIRD knows
  show ospf interface|neighbors|state|topology [NAME]
                                     OSPF interfaces, neighbours and database
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable|disable|restart NAME|all    start, stop or restart a protocol
  reload [in|out] NAME|all           run a protocol's filters again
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

按路由表列出 BIRD 的路由（`master4`、`master6`，然后是每种类型的第一个 ROA 表）。前缀的最优路由标有 `*`。方括号中是协议、优先级，对 BGP 还有起源 AS 和 origin 代码（`i` IGP、`e` EGP、`?` incomplete）。OSPF 路由显示 ` I`（区域内）或 ` IA`（来自其他区域）、优先级和度量，以及宣告它的路由器的 router id。

- `for ADDRESS`（或 `for PREFIX`）显示覆盖它的最长前缀：也就是路由器实际使用的路由。
- 只写前缀时只显示这个网络，没有则显示 `Network not found`。只写地址是语法错误。
- `protocol NAME` 只列出一个协议的路由。
- `export NAME` 列出 BIRD 经过导出过滤器后发给 BGP 邻居 NAME 的路由：即该邻居从你这里收到的内容。
- `table NAME` 列出一个表，例如 ROA 表：`show route table r4`。
- `filtered` 列出被导入过滤器拒绝的路由，适用于设置了 `import keep filtered` 的 channel。
- `count` 只按表显示数量：`X of Y routes for Z networks`，即显示的路由数、表中的路由数和网络数，有多个表时最后给出总计。
- `where CONDITION` 列出满足过滤条件的路由，例如 `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。它要写在行尾。请给整条命令加引号：shell 不接受未加引号的 `(`，而 birdc 会把参数拼成一行。
- `all` 添加属性：`BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community` 和 OSPF 度量。

## show ospf {#show-ospf}

- `show ospf neighbors [NAME]` 列出每个 OSPF 邻居的 router id、优先级、状态和角色、接口和地址。已建立邻接的邻居为 `Full`。在交换机上，既不是 DR 也不是 BDR 的两台路由器之间保持 `2-Way`，这是正常的；参见 [OSPF](ospf.md#broadcast-segments)。
- `show ospf interface [NAME]` 显示每个 OSPF 接口：类型（连到路由器的线缆为 `ptp`，交换机或 loopback 为 `broadcast`）、区域、状态（`PtP`、`DR`、`Backup`、`DROther`、`Loopback`）、优先级和开销，broadcast 接口上还显示 DR 和 BDR。
- `show ospf state [NAME]` 打印每个区域的链路状态数据库：能到达的每台路由器及其距离和链路（`router`、`network`、`stubnet`，以及区域边界路由器汇总进该区域的路由 `xnetwork`），以及每个交换机网段及其 DR。`show ospf topology [NAME]` 与之相同，但不含 stub 网络和汇总路由。

## show interfaces {#show-interfaces}

`show interfaces` 列出 BIRD 通过 device 协议知道的接口：状态、索引、标志、MTU，以及每个地址和它的作用域；`Preferred` 标出 BIRD 在该地址族中使用的地址。`show interfaces summary` 每个接口一行，显示首选的 IPv4 和 IPv6 地址。没有 `protocol device` 时列表为空。

```text
root@br1:~# birdc show interfaces summary
root@br1:~# birdc show ospf interface
```

## configure {#configure}

`birdc configure` 读取 `/etc/bird/bird.conf`。成功时输出 `Reconfigured`；出错时输出带行号和列号的信息，并保留旧配置。`configure check` 只检查文件。`configure soft` 与 `configure` 相同。不支持读取其他文件（`configure "file"`）。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable, disable, restart, reload {#enable-disable-restart-reload}

- `birdc disable NAME` 停止一个协议：BIRD 撤回它的路由，BGP 邻居看到 `Administrative shutdown`，`show protocols` 显示它为 `down`。它一直停着，直到 `birdc enable NAME`、一次成功的 `birdc configure` 或 `systemctl restart bird`。
- `birdc enable NAME` 重新启动一个协议：你停掉的、动作为 `disable` 的路由数量限制停掉的，或 `disable after error` 停掉的。它输出 `NAME: enabled`；其他协议回答 `NAME: already enabled`。
- `birdc restart NAME` 重启一个协议：BGP 会话断开后重新建立，Since 列显示重启的时间。
- `birdc reload [in|out] NAME` 重新运行协议的过滤器。游戏在任何变化时都会重新运行所有过滤器，所以它只输出 `NAME: reloading`。

用 `all` 代替名称会作用于所有协议。每条命令都会在 `/var/log/bird.log` 中记一行，例如 `Disabling protocol NAME`。成功的 `birdc configure`（或 `systemctl reload bird`）无论文件是否改动，也会重新启动所有被停掉的协议，并在 `Reconfiguring` 和 `Reconfigured` 之间记录 `Enabling protocol NAME`。
