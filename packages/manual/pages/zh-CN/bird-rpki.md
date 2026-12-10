---
title: BIRD 中的 RPKI
section: BIRD reference
order: 5
topics: bird-rpki, roa_check
---
BIRD 会把路由与 ROA（路由来源授权，参见 [RPKI](rpki.md)）比对。这些 ROA 由一台 RPKI 缓存服务器（也叫验证器）通过 RPKI-to-router 协议（RTR）发给它。三部分协同工作：ROA 表保存 ROA，`protocol rpki` 从缓存服务器把它们填进表里，导入过滤器中的 `roa_check` 把每条路由与它们比对。

## ROA 从哪里来 {#where-the-roas-come-from}

每个上游都在自己的网络里运行一台公共 RPKI 缓存服务器。它在端口 3323 上监听，地址是该上游 traceroute 目标所在前缀中的 `.10`：目标是 `212.103.174.1` 时，缓存服务器就是 `212.103.174.10`（IPv6 则是目标所在 /48 中的 `::10`）。路由器像访问互联网上任何其他主机一样，通过自己已有的路由到达它；缓存服务器也必须能回到路由器。

缓存服务器每天早上发布一次 ROA：RIR 门户中前一天结束时的 ROA（包括你和你客户的），再加上其他网络签发的 ROA。你今天创建的 ROA 明天才会到达缓存服务器，以及所有据此做验证的路由器。互联网上很大一部分地址根本没有 ROA，这类路由是 unknown（未知），而不是 invalid（无效）。

## ROA 表 {#roa-tables}

```bird
roa4 table r4;
roa6 table r6;
```

ROA 表必须先声明，后使用。每种类型的第一张表，是不写 `table` 的 `roa4` 和 `roa6` channel 的默认表。

## protocol rpki {#protocol-rpki}

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}
```

|选项|含义|
|---|---|
|`remote ADDRESS [port N];`|缓存服务器。每个 protocol 一台；要用两台缓存服务器，就写两个 protocol 填同一组表。请写地址：不支持主机名。|
|`port N;`|TCP 端口，不写时为 323。|
|`local address ADDRESS;`|连接的源地址；不写时用连接出去的那个接口的地址。缓存服务器必须能把应答路由回来：没有自己上游的路由器写它的 loopback，loopback 在我们宣告的地址块里。|
|`roa4 { table T; };`、`roa6 { table T; };`|这台缓存服务器填充的表。至少需要一个 channel。|
|`refresh [keep] N;`|两次检查更新之间的秒数，1–86400（默认 3600）。|
|`retry [keep] N;`|失败后重试前等待的秒数，1–7200（默认 600）。|
|`expire [keep] N;`|失去缓存服务器后 ROA 保留的秒数，600–172800（默认 7200）。|
|`transport tcp;`|默认值，也是唯一的传输方式。|

这些计时器会被检查，并在 `birdc show protocols all` 中显示。游戏中，能应答的缓存服务器总是同步的。失去缓存服务器（无路由、被拒绝、无应答）时，它的 protocol 变为 `start`，但它的 ROA 会留在表里，直到距上次更新过去 `expire` 秒，然后 BIRD 才把它们删除。游戏中的一天按 24 小时计：今天失去的缓存服务器，其 ROA 保留到第二天早上；设置 `expire 172800` 时再多保留一天。

常见错误：`IP address or hostname of cache server must be set`（没有 `remote`）、`Channel not specified`（没有 `roa4` 或 `roa6`）、`Routing table not specified`（channel 没写 `table`，也没有声明该类型的表）、`Incompatible table type`（在 `roa4` channel 中用了 `roa6` 表，或用了 `master4`）、`Only one cache server per protocol allowed`。

## roa_check {#roacheck}

```bird
roa4 table r4;
roa6 table r6;

filter from_upstream4 {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}

filter from_upstream6 {
  if roa_check(r6, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}
```

`roa_check(T, net, ASN)` 以起源 ASN 在表 T 中检查路由的前缀，返回 `ROA_VALID`、`ROA_INVALID` 或 `ROA_UNKNOWN`。用 `=`、`!=` 或集合比较结果：`roa_check(r4, net, bgp_path.last) ~ [ROA_VALID, ROA_UNKNOWN]`。

- `bgp_path.last` 是路由的起源 AS。对你自己的路由，请写你的 AS 号，例如在导出过滤器中写 `roa_check(r4, net, 207257)`，以免宣告你的 ROA 没有覆盖的前缀。
- 对 BGP 路由，`roa_check(r4)` 是 `roa_check(r4, net, bgp_path.last)` 的简写。对没有 AS path 的路由（static、direct、OSPF），它会引发过滤器运行时错误，路由被拒绝，所以不要在导出过滤器中使用它。
- 另一地址族的表总是返回 `ROA_UNKNOWN`：在 `ipv4` channel 中用 `roa4` 表，在 `ipv6` channel 中用 `roa6` 表。
- `roa_check(master4, …)` 和真实的 BIRD 一样能通过 `birdc configure`，但每次过滤器运行时都会失败：路由被拒绝，`/var/log/bird.log` 中记下 `filters, line N: Table type must be either ROA4 or ROA6`。

验证通常是每个 eBGP channel 一行：`import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;`，或者在已有导入过滤器的开头加一个 `if`。表发生变化时，BIRD 会重新检查路由（`rpki reload`，默认开启）。

## 查看无效路由 {#seeing-invalid-routes}

BIRD 不会把路由标记为无效：被导入过滤器拒绝的路由只是不出现在 `show route` 中。要看验证做了什么：

- 在 channel 中写 `import keep filtered;`，被拒绝的路由会另外保留下来。`birdc show route filtered` 列出它们，`birdc show protocols all NAME` 统计它们（`3 imported, 1 filtered, …`）。
- `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'` 列出仍在表中的无效路由，例如在开启验证之前。加上引号，shell 才不会拒绝 `(`。
- `birdc show route table r4` 列出 ROA；不带参数的 `birdc show route` 在 `master4` 和 `master6` 之后列出 ROA 表。两台缓存服务器填同一张表时，每条 ROA 按缓存服务器各列一次；第一台缓存服务器的那条是首选（`*`），`show route protocol rpki2` 只列出某一台的。
- `birdc show protocols` 显示每台缓存服务器：正常时是 `up` 和 `Established`，不正常时是 `start` 加 `Connecting`（无应答）或 `Transport-Error`（被拒绝或无路由）。`show protocols all rpki1` 还会显示缓存服务器的序列号、计时器和 ROA 数量。

```text
root@br1:~# birdc show protocols rpki1
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
rpki1      RPKI       ---        up     00:00:00      Established
root@br1:~# birdc show route table r4
BIRD 2.15 ready.
Table r4:
185.232.112.0/22-24 AS207257  [rpki1 00:00:00] * (100)
212.103.174.0/24-24 AS25834  [rpki1 00:00:00] * (100)
root@br1:~# birdc show route filtered
BIRD 2.15 ready.
Table master4:
212.103.174.0/25     unicast [bit 00:00:00] (100) [AS64666i]
	via 212.103.28.48 on eth1
```
