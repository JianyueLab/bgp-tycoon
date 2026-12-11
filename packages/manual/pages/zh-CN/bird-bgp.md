---
title: BIRD 中的 BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
每个 BGP 邻居对应一个 protocol 块。BGP 的作用参见 [BGP](bgp.md)。

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## 选项 {#options}

|选项|含义|
|---|---|
|`local [ADDRESS] as N;`|你的 AS 号，以及可选的会话源地址。必填。|
|`neighbor ADDRESS as N;`|邻居的地址和 AS。必填。|
|`neighbor ADDRESS internal;`|iBGP 邻居：与你同一个 AS。|
|`source address ADDRESS;`|会话的本地地址。iBGP 请使用 loopback 地址。|
|`multihop [N];`|邻居不在直连网络上。|
|`direct;`|邻居必须在直连网络上。|
|`rr client;`|该 iBGP 邻居是路由反射器客户端。参见 [iBGP](ibgp.md#route-reflectors)。|

除非另行指定，eBGP 会话为 direct，iBGP 会话为 multihop。所有 BGP protocol 必须使用同一个本地 AS。会话的地址族取决于邻居地址：IPv6 邻居承载 `ipv6` channel。

计时器和行为类选项会被接受但忽略：`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`ttl security`、`enable route refresh`、`interpret communities` 等。

## 会话选项 {#session-options}

|选项|含义|
|---|---|
|`passive;`|BIRD 从不主动建立会话，而是等待邻居连接。两端都是 passive 时，会话永远建立不起来。|
|`allow local as [N];`|接受 AS path 中最多 N 次包含你自己 AS 的路由。省略 N 时完全关闭环路检查，与 BIRD 2.15 相同。通常这样的路由会作为环路被丢弃。|
|`disable after error;`|会话出错（邻居 AS 错误，或动作为 `restart` 的路由数量限制断开了会话）后，协议保持 `down`，直到 `birdc enable NAME`。|

```bird
protocol bgp upstream {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  passive;
  disable after error;
  ipv4 { import all; export none; };
}
```

## 导入与导出的默认值 {#import-and-export-defaults}

没有 channel 块时，会话会获得一个与邻居地址族对应的 channel。默认值遵循 RFC 8212，与 BIRD 2 相同：

|会话|导入默认|导出默认|
|---|---|---|
|eBGP（不同 AS）|none|none|
|iBGP（相同 AS）|all|none|

没有过滤器的 eBGP 会话可以建立，但不会交换任何路由。务必写好两个过滤器。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` 是 channel 选项，它把每条导出路由的 next hop 设为你自己的地址。在 iBGP 会话上这通常正是你想要的；参见 [iBGP](ibgp.md#next-hop-self)。写在 channel 之外时，BIRD 2 会报错。不支持 `next hop self ebgp`、`next hop self ibgp`、`next hop address` 和 `next hop keep`。

## 路由数量限制 {#route-limits}

channel 可以限制一个会话带进来或发出去的路由数量：

```bird
protocol bgp bit {
  local 185.232.112.1 as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    import limit 1000 action block;
    export none;
  };
}
```

`import limit N` 统计导入过滤器接受的路由，`receive limit N` 统计收到的每一条路由（设置了 `import keep filtered` 时，被拒绝的路由也计入），`export limit N` 统计发出的路由。`import limit off` 取消限制。会话超过 N 时，由 action 决定后果：

|Action|效果|
|---|---|
|`warn`|什么都不变，BIRD 只记一条日志。|
|`block`|超出 N 的路由被丢弃：`import limit` 把它们算作已过滤，`receive limit` 直接忘掉它们，`export limit` 不发送它们。|
|`restart`|会话被关闭，等待 BIRD 的错误等待时间后重新启动；如果情况没有变化，它会再次触发限制：会话反复振荡。|
|`disable`|默认值。会话被关闭并保持关闭，直到执行 `birdc enable NAME`，或下一次成功执行 `birdc configure`：与 BIRD 一样，即使文件没有改动，configure 也会重新启动这样的 protocol，并记下 `Enabling protocol NAME`。|

BIRD 会把每次触发写入 `/var/log/bird.log`，例如 `Protocol bit hits route import limit (1000), action: block`；被 receive 或 import 限制关闭的会话还会多一条 `bit: Route limit exceeded, shutting down`。`birdc show protocols` 把这样的会话显示为 `down`（disable）或 `start` 加 `Idle`（restart），并附上 `Automatic shutdown: Route limit exceeded`；邻居一侧看到的是 `Received: Maximum number of prefixes reached`。`birdc show protocols all bit` 在 channel 下列出各项限制，触发后标记为 `[HIT]`：

```text
    Import limit:   1000 [HIT]
      Action:       block
```

重启的会话先等 60 秒；持续失败时依次等 120、240、300 秒；距上次错误 300 秒后再出错，又从 60 秒开始。`show protocols all` 把等待时间显示为 `Error wait:       30.000/60`。游戏中一天之内时间是静止的：这样的会话当天剩下的时间都是 `Idle`，到第二天早上它已经振荡了一整夜，每次在日志中留下两行，直到邻居发来的路由变少。

## 模板 {#templates}

模板保存多个会话共用的设置。protocol 用 `from` 引用它：

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

protocol 中的选项会叠加到模板的选项上。模板本身也可以 `from` 另一个同类型的模板。

## 联盟 {#confederations}

大型 AS 可以拆分成若干成员 AS，它们之间运行 eBGP，但从外部看是一个 AS。每台路由器把 `local as` 设为自己的成员 AS，把 `confederation` 设为公开的 AS；与其他成员 AS 的会话再加上 `confederation member yes;`。在联盟内部，本地优先级、MED 和 next hop 原样传递，成员 AS 以括号形式出现在路径中（`BGP.as_path: (65002) 64600`）；在联盟外部只看得到联盟的 AS。`NO_EXPORT` 留在联盟内，`NO_EXPORT_SUBCONFED` 留在成员 AS 内。一台路由器的所有协议必须写同一个联盟。

```bird
protocol bgp core2 {
  local as 65001;
  confederation 207257;
  confederation member yes;
  neighbor 10.0.12.1 as 65002;
  ipv4 { import all; export all; };
}
```

## add paths {#add-paths}

通常路由器对每个前缀只向邻居发送最优路径。使用 channel 选项 `add paths`，两端约定收发多条路径：`tx` 发送所有路径，`rx` 接收它们，`on` 两者都做。路由反射器写 `add paths tx;`、客户端写 `add paths rx;` 时，客户端会收到所有路径，每条都有自己的路径 ID（`show route all` 中的 `BGP.path_id`）；`show protocols all` 会列出 ADD-PATH 能力。

```bird
protocol bgp client1 {
  local as 207257;
  neighbor 10.0.12.1 as 207257;
  rr client;
  ipv4 { import all; export all; add paths tx; };
}
```

## 动态邻居 {#dynamic-neighbours}

`neighbor range PREFIX as N;` 把协议变成监听者：它从不主动连接，每个从该范围内的地址、以 AS N 连接进来的邻居都会得到自己的会话，名为 `dynbgp1`、`dynbgp2` 等（`dynamic name "TEXT";` 可以改前缀）。派生出的会话继承监听者的 channel，并在 `show protocols` 中排在配置的协议之后。

```bird
protocol bgp customers {
  local as 207257;
  neighbor range 10.0.12.0/24 as 64600;
  dynamic name "cust";
  ipv4 { import all; export none; };
}
```

## 链路本地邻居 {#link-local-neighbours}

IPv6 会话可以在链路本地地址之间建立：写 `neighbor fe80::1%eth1 as N;`，或在邻居旁边写 `interface "eth1";`。接口是必需的，会话始终是直连的，写 `multihop` 是错误。通过它学到的路由，其 next hop 是该接口上邻居的链路本地地址。这种会话只承载 `ipv6` channel。

```bird
protocol bgp peer6 {
  local as 207257;
  neighbor fe80::5054:ff:fe00:201%eth1 as 25834;
  ipv6 { import all; export none; };
}
```

## default bgp_local_pref {#default-bgp-local-pref}

`default bgp_local_pref N;` 让来自 eBGP 邻居的路由在 import 过滤器运行前的本地优先级为 N，而不是 100。

## 不支持 {#not-supported}

`password`、`bfd`、`port`、`vrf`、`disabled`、每个 protocol 单独的 `router id`、`default bgp_med`、`gateway`、`igp table`、路由反射器的 cluster 选项，以及链路本地会话上的 `ipv4` channel。`neighbor … external`（任意远端 AS）也不支持。
