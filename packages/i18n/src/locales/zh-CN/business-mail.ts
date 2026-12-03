/** Business mail (game `business/mails.ts`). */
export const businessMail = {
  "mail.enquiry.what.hosting": "我们运营着几个机柜的 Web 和应用服务器，大部分流量是发往访客的出站流量。",
  "mail.enquiry.what.eyeball": "我们在本市销售家庭宽带，大部分流量是从互联网流入、发往我们用户的。",
  "mail.enquiry.what.enterprise": "我们需要为办公室和几项对外服务提供可靠的互联网接入。",
  "mail.enquiry.subject": "询价：{mbps} Mbps IP transit（含 BGP）",
  "mail.enquiry.body": `{company} 您好：

{what}我们正在 City1 数据中心寻找 IP transit（上游互联网接入）：

  预计流量：   峰值约 {mbps} Mbps
  BGP：        需要，我们有自己的 AS（AS{asn}）和前缀
  交付：       签约后 {days} 个工作日内
  期限：       {months} 个月

能否给我们一份报价（端口速率、commit、commit 与 burst 的每 Mbps 单价、期限、交付时间）？
希望在第 {due} 天前收到答复。

{name}`,
  "mail.counter.subject": "回复：询价：{mbps} Mbps IP transit — 还价",
  "mail.counter.body": `感谢您的报价。价格比我们的预期略高。如果按以下条件，我们今天就可以签约：

  Commit：  {commit} Mbps，每 Mbps {commitRate, money}
  Burst：   超出 commit 部分每 Mbps {burstRate, money}（95th 计费）
  端口 {port} Mbps，{months} 个月，{days} 个工作日内交付。

请接受此还价，或在第 {due} 天前发来新的报价。

{name}`,
  "mail.answer.subject": "回复：询价：{mbps} Mbps IP transit",
  "mail.answer.decline": `感谢您的报价，但我们已决定选择另一家供应商。

{name}`,
  "mail.answer.expired": `我们没能及时收到您的回复，已与另一家供应商签约。

{name}`,
  "mail.signed.subject": "已签约：{port} Mbps transit（{contract}）",
  "mail.signed.body": `好消息：我们接受您的报价。合同 {contract} 已签署：

  端口 {port} Mbps，commit {commit} Mbps，单价 {commitRate, money}，burst {burstRate, money}
  期限 {months} 个月，交付截止第 {due} 天（逾期交付：每个工作日 {penalty, money}）

请把 LOA（授权书）发给数据中心，以便订购连到您那边的 cross-connect。
您的开通工单号是 {ticket}。

{name}`,
  "mail.loa.subject": "已收到 LOA：{name}，cross-connect {xc}",
  "mail.loa.body": `您好：

我们已收到 {company} 为 {name} 出具的 LOA（授权书）。对方的线路已作为 cross-connect {xc}
进入我们的 meet-me room（运营商互联机房），但尚未接到您那边。

请在 DCIM 中把它订到您机柜里一个空闲的配线架端口上（远程协助作业）。然后在路由器端口插入一个光模块（optic），
再用跳线接到该配线架端口。

City1 数据中心 NOC`,
  "mail.cabled.subject": "我方 BGP 参数（AS{asn}）",
  "mail.cabled.body": `您好：

我方这一侧的 cross-connect 已点亮。BGP 参数如下：

            IPv4               IPv6
  链路网段  {link4} {link6}
  您方      {you4} {you6}
  我方      {us4} {us6}

  我方 AS：      AS{asn}
  您方 AS：      AS{playerAsn}
  我方前缀：     {prefix4}, {prefix6}

两个前缀的 route object 和 ROA 都已登记在 IRR 中（origin AS{asn}）。请向我们发送 full table
（至少也要 default route），并把我们的前缀继续宣告出去。
{vx}
{name}`,
  "mail.cabled.vx": `
我们的路由器是 vx-edge（vendor-x）。供参考，我方这一侧的会话配置如下：

{snippet}

策略名称是我们自己的，您那边的会不一样。
`,
  "mail.live.subject": "我们已上线（{contract}）",
  "mail.live.body": `与您之间的会话已经建立，我们也收到了您的路由。谢谢！

服务自第 {live} 天起视为已交付，计费从当天开始。{late, plural, =0 {} one {这比约定晚了 # 个工作日。} other {这比约定晚了 # 个工作日。}}

{name}`,
  "mail.cancel.subject": "已取消：{contract}",
  "mail.cancel.body": `我们的端口应在第 {due} 天交付，但已过去 {late} 个工作日仍无法使用。我们无法再等下去了：
现取消合同 {contract}，并已与另一家供应商签约。

{name}`,
} as const;
