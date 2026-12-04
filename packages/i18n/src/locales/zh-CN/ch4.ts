import type { ch4 as en } from "../en/ch4.ts";

/** 第 4 章「加入 IX」：剧情邮件与引导模式提示（game `ix/story.ts`、`ix/hints.ts`）。 */
export const ch4: { readonly [K in keyof typeof en]: string } = {
  "mail.ch4.bills.subject": "我们的 transit 账单：上月 {total, money}",
  "mail.ch4.bills.body": `你好：

上个月的 transit（上游互联网接入）账单如下：

{rows, lines}

一个月就是 {total, money}，而且每多一个客户就涨一截。其中相当一部分流量来自 {ix} 上的网络，比如 {members, list}：
无论进出，每一兆比特我们都要付给上游。

{cto} 说我们可以在交换中心直接和这些网络交换流量。我很想看到 transit 这一项降下来，请随时告诉我进展。`,
  "mail.ch4.bills.row": "  {name}：{total, money}（95th（95 百分位计费）{p95} Mbps，commit（承诺带宽）{commit} Mbps）",
  "mail.ch4.start.subject": "在 {short} 做 peering：我们加入 IX 吧",
  "mail.ch4.start.body": `{finance} 说得对：发往 {short} 上各网络的流量都走我们的上游，每一兆比特都要花钱。在互联网交换中心（IX），
我们可以通过一个端口把流量直接交给对方。

计划如下：

1. 在 {short} 的成员门户（浏览器中打开 {site}）申请一个 {speed} 端口。{free, select, none {没有哪台路由器还有空闲的 SFP+ 端口：先再上架一台路由器。} other {{dev} {iface} 空着。}}开通费
   {setup, money}，端口开通当天起每月 {monthly, money}。
2. 跳接 {ix} 为我们订购的 cross-connect（交叉连接）。
3. 与两台 route server（路由服务器）建立 IPv4 和 IPv6 的 BGP 会话，并配好像样的导入过滤器。
4. 向成员申请双边 peering（对等互联）。
5. 确保 peering 胜过 transit（上游互联网接入），然后看流量迁移过来。

先从第 1 步开始，后面我会一步步发邮件给你。`,
  "mail.ch4.patch.subject": "Re: 在 {short} 做 peering — 跳接 {xc}",
  "mail.ch4.patch.body": `{short} 已为我们的数据中心订购了 cross-connect（交叉连接）{xc}。请在 DCIM 中让它送到 {panel} 的一个空闲端口
（远程协助），在 {dev} {iface} 插入 LR 光模块（optic），再把 {iface} 跳接到 cross-connect 实际落地的配线架端口。
链路起来后的第二天早上端口开通。`,
  "mail.ch4.rs.subject": "Re: 在 {short} 做 peering — route server",
  "mail.ch4.rs.body": `端口已开通。请在 {dev} {iface} 上配置我们的 LAN 地址：

  IPv4  {v4}
  IPv6  {v6}

然后与两台 route server（路由服务器）rs1 和 rs2（AS{rsAsn}）建立 BGP，每台每个地址族各一个会话。只发送我们自己的路由
（announce 过滤器），并过滤收到的路由：绝不接受对端发来的默认路由或我们自己的前缀，否则交换中心上一条错误的通告就会把
我们自己的流量拉走。四个会话全部建立后，我们就能收到 route server 上所有成员的路由。`,
  "mail.ch4.unfiltered.subject": "Re: 在 {short} 做 peering — 给 route server 加过滤",
  "mail.ch4.unfiltered.body": `与 route server 的会话已经建立，但那里的导入仍会接受默认路由或我们自己的前缀（{prefix4}、{prefix6}）。
在依赖交换中心之前，请给这些会话加上拒绝它们的导入过滤器。`,
  "mail.ch4.bilateral.subject": "Re: 在 {short} 做 peering — 双边会话",
  "mail.ch4.bilateral.body": `route server 搞定了：现在有 {rsCount} 个成员通过它们到达我们。

有些成员不用 route server，也有成员更喜欢直接建会话。请在门户（{site}）中向至少 {target} 个成员申请双边 peering，
例如 {suggest, list}。{selective} 采用选择性互联政策：照样申请，看看他们怎么说。

接受的成员会配置好他们那一侧，并用邮件发来地址；然后在 {dev} 上用同样的导入过滤器添加会话。`,
  "mail.ch4.localpref.subject": "Re: 在 {short} 做 peering — peering 优先于 transit",
  "mail.ch4.localpref.body": `与 {peers, list} 的双边会话已经建立。流量迁移之前还有一件事：成员也买 transit（上游互联网接入），所以我们的上游
同样带着他们的前缀，而来自 {upstream} 的路由 local-pref（本地优先级）是 200。现在 {example} 仍然从 transit 出去。

请给从交换中心学到的路由设一个比任何 transit 路由都高的 local-pref，例如 300，IPv4 和 IPv6 都要设。`,
  "mail.ch4.share.subject": "Re: 在 {short} 做 peering — 盯住占比",
  "mail.ch4.share.body": `现在 peering 胜出了。让它跑一阵：我希望交换中心连续 {days} 天承载我们至少 {target}% 的外部流量（transit 加 peering，
按较忙方向）。今天是 {pct}%。

监控里 IX 端口就在 transit 链路旁边。更多成员，无论经由 route server 还是双边会话，都能提高这个占比。`,
  "mail.ch4.savings.subject": "接入 {short} 之后的 transit：数字来了",
  "mail.ch4.savings.body": `你好：

各上游的 transit（上游互联网接入）流量 95th（95 百分位计费），对比 IX 端口开通前 {days} 天与最近 {days} 天：

{rows, lines}

按合同价格算，每月价值 {saving, money}：现在就少付 {burst, money} 的 burst（超额）费用，续约时把 commit（承诺带宽）
降到与流量相符，还能再省 {commit, money}。{speed} 端口每月 {fee, money}，所以
{ahead, select, yes {我们每月净省 {net, money}} other {我们每月仍净亏 {net, money}，等业务增长后就能扭转}}。

谢谢你，这是 transit 这一项第一次朝好的方向走。`,
  "mail.ch4.savings.row": "  {name}：{before} Mbps → {after} Mbps（commit {commit} Mbps），每月价值 {saving, money}",
  "mail.ch4.done.subject": "Re: 在 {short} 做 peering — 完成",
  "mail.ch4.done.body": `我们 {pct}% 的流量现在走 {short}，{finance} 也发来了 transit 的数字。发往成员的流量走近路，我们的 transit 链路
也有了增长空间。

婉拒我们的成员等我们规模大了可能会答应；门户里能看到哪些成员的流量仍走 transit。干得漂亮。`,
  "mail.ch4.retry.subject": "再问问 {name}？",
  "mail.ch4.retry.body": `我们的外部流量已达到 {mbps} Mbps，超过了 {name} 要求的 {min} Mbps。请在门户（{site}）中重新发送 peering 申请。`,

  "hint.ix-apply": `在浏览器中打开 {site}，在 端口 页面申请一个 {speed} 端口。选择 {dev} 和一个没插光模块也没接线的端口（{iface} 是空的）。开通费当场支付，月费从端口开通起计。交换中心会用邮件发来我们的 LAN 地址，并订购一条 cross-connect。`,
  "hint.ix-patch": "在 DCIM 中打开装有 {panel} 的机柜，点击一个空闲的配线架端口，把 cross-connect {xc} 送到那里（远程协助，1–2 个工作日）。如果手头没有，趁这段时间订购 LR 光模块和跳线。工单完成后，确认它实际落在哪里，在 {dev} {iface} 插入光模块，并跳接到那个配线架端口。端口第二天早上开通。",
  "hint.ix-rs": `在 {dev} 上，用一个 .network 文件把 {v4} 和 {v6} 配到 {iface}。在 bird.conf 中添加两个导入过滤器（IPv4、IPv6），拒绝默认路由、我们自己的前缀（{prefix4}、{prefix6}）以及长于 /24 或 /48 的前缀，其余接受。然后建四个 BGP 会话：rs1 和 rs2，AS{rsAsn}，每台每个地址族各一个，用这两个过滤器导入，用 announce 过滤器导出。"birdc show protocols" 应该显示四个都是 Established。`,
  "hint.ix-bilateral": `在 {site} 打开 成员，向至少 {target} 个成员申请 peering：开放型成员会在两个工作日内接受。{selective} 是选择型，在我们规模变大之前可能会婉拒。每封接受邮件都写着成员的地址：在 {dev} 上为每个地址族各加一个会话，使用 IX 导入过滤器。`,
  "hint.ix-bilateral.selective": "{member}，选择型：可能婉拒",
  "hint.ix-localpref": `在 {dev} 上执行 "birdc show route for {prefix} all"，会看到成员的前缀出现两次：一条来自交换中心，一条来自 transit，带着 {upstream} 的 local-pref 200。local preference 高者胜出，所以请在两个 IX 导入过滤器里把 bgp_local_pref 设到 200 以上（比如 300），再执行 "birdc configure"。`,
  "hint.ix-share": `不用配置，只需观察：监控中 {dev} {iface} 显示在 transit 链路旁边，占比按每条链路较忙的方向计算。如果一直偏低，就在 {site} 里找出流量仍走 transit 的成员，向他们申请 peering。`,
  "hint.ix-share.row": "  {member}：{status}",
  "hint.ix-share.rs": "经由 route server",
  "hint.ix-share.bilateral": "双边会话",
  "hint.ix-share.pending": "申请处理中",
  "hint.ix-share.restrictive": "走 transit：限制型，不做 peering",
  "hint.ix-share.declined": "走 transit：已婉拒，要求 {min} Mbps",
  "hint.ix-share.ask": "走 transit：去申请 peering",
  "hint.snippet.ix-apply": `浏览器：{site} → 端口
  路由器  {dev}
  端口    {iface}
  速率    {speed}
  → 申请`,
  "hint.snippet.ix-patch": `产品目录，{dc}：
  1 × SFP+-10G-LR
  1 × 跳线 SMF 3 m

DCIM：
  {panel} 端口 {port}：把 {xc} 送到这里
  光模块 SFP+-10G-LR 插入 {dev} {iface}
  跳线 {dev} {iface} → {panel} 端口 {port}（或 {xc} 实际落地的端口）`,
  "hint.snippet.ix-rs": `# {dev}：/etc/systemd/network/50-{iface}.network
{network}

# {dev}：添加到 /etc/bird/bird.conf
{bird}`,
  "hint.snippet.ix-bilateral": `浏览器：{site} → 成员 → 申请 peering
{members, lines}

# {dev}：每个成员接受后，添加到 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.ix-localpref": `# {dev}：在 /etc/bird/bird.conf 中替换 IX 过滤器
{filters}

birdc show route for {prefix} all`,
  "hint.snippet.ix-share": `监控：{dev} {iface}

{rows, lines}`,
  "cast.role.peeringCoordinator": "Peering 协调人",
};
