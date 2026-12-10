---
title: 演练：你的第一个上游
section: Getting started
order: 2
topics: tutorial, walkthrough
---
本演练展示在 `linux-bird` 路由器上与 transit（上游互联网接入）服务商建立 BGP 会话的常规做法。这里的地址只是示例；请使用服务商邮件中给出的地址。

假设服务商已把他们的路由器接到你的 `eth1`，并告诉你：

- 链路上他们一侧的地址：`212.103.28.48` 和 `2a00:9e8:11c::30`，分别在一个 /31 和一个 /127 上；
- 你这一侧：`212.103.28.49` 和 `2a00:9e8:11c::31`；
- 他们的 AS 号：25834。

你自己的 AS 是 207257，宣告 `185.232.112.0/24` 和 `2a0e:b7c0:100::/48`。

## 1. 登录 {#1-log-in}

打开[终端](app-terminal.md)。第一个标签页是你的工作站。用 `ssh` 登录路由器：

```text
workstation$ ssh br1
root@br1:~#
```

## 2. 为接口配置地址 {#2-give-the-interfaces-addresses}

接口地址写在 `/etc/systemd/network` 下的 systemd-networkd 文件中。参见 [networkd 参考](networkd.md)。为 `eth1` 创建或编辑一个文件：

```text
root@br1:~# vi /etc/systemd/network/10-eth1.network
```

```networkd 10-eth1.network
[Match]
Name=eth1

[Network]
Address=212.103.28.49/31
Address=2a00:9e8:11c::31/127
```

用同样的方式给 loopback 配置路由器自己的地址，然后应用这些文件并检查结果：

```text
root@br1:~# networkctl reload
root@br1:~# ip -br addr
root@br1:~# ping -c 3 212.103.28.48
```

如果 ping 不通，用 `ip link` 检查链路是否 up。显示 `NO-CARRIER` 的链路有物理问题：参见[布线](dc-cabling.md)。

## 3. 配置 BIRD {#3-configure-bird}

路由配置在 `/etc/bird/bird.conf` 中。下面的配置向服务商宣告你的前缀，并接受对方发来的所有路由：

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }

# Hold your aggregates in the routing table so BGP has something to announce.
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static static6 {
  ipv6;
  route 2a0e:b7c0:100::/48 blackhole;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp bit6 {
  local as 207257;
  neighbor 2a00:9e8:11c::30 as 25834;
  ipv6 { import all; export where source = RTS_STATIC; };
}
```

`blackhole` 路由是一个常用技巧。它把整个聚合前缀放进路由表，让 BGP 可以导出它，同时丢弃发往你尚未使用的那部分地址空间的流量。指向真实主机的更具体路由仍然优先。

export 过滤器很重要。没有它，BIRD 不会向 eBGP 邻居导出任何路由（[RFC 8212](bird-bgp.md#import-and-export-defaults)）。而用 `export all` 的话，你会把从服务商学到的所有路由再宣告回互联网，从而成为别人的 transit。只导出你自己的前缀。

## 4. 应用并检查 {#4-apply-and-check}

```text
root@br1:~# birdc configure
root@br1:~# birdc show protocols
root@br1:~# birdc show route
```

`birdc configure` 会先检查文件。如果有错误，它会输出行号和列号，并继续运行旧配置。会话显示 `Established` 后，测试通往互联网的路径：

```text
root@br1:~# traceroute 212.103.174.1
```

## 5. 第二个上游 {#5-a-second-upstream}

在 `eth2` 上接入第二个服务商后，再添加两个会话。要让出向流量优先走某个服务商，可以在 import 过滤器中提高其路由的 local-pref：

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter from_b {
  bgp_local_pref = 200;
  accept;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp cft {
  local as 207257;
  neighbor 213.187.63.48 as 44527;
  ipv4 { import filter from_b; export where source = RTS_STATIC; };
}
```

除非过滤器修改，路由的 local-pref 都是 100，最高者胜出。参见 [BGP](bgp.md#best-path-selection)。
