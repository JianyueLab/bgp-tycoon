import type { ch7 as en } from "../en/ch7.ts";

/** 第 7 章，收购（game `ch7/`）：剧情邮件、引导模式提示、财务中的合同解约通知。 */
export const ch7: { readonly [K in keyof typeof en]: string } = {
  "mail.ch7.start.subject": "一个提议：收购 {target}",
  "mail.ch7.start.body": `你好，

我想收购 {target}。他们是 {city} 的一家区域 ISP：有自己的 AS{asn}、自己的地址空间、两台路由器和 {customers} 家企业客户，
每月收入约 {revenue, money}。业主想退出，董事会已同意我们认真评估。

如果价格合适、网络不是一团糟，收购他们能让我们一步拿下第三座城市和一批客户。我需要你做的是：

1. 查看他们的数据室和路由器。他们的董事会今天会把访问权限发给你。
2. 在 {finance} 的邮件下提交尽职调查报告：你发现的每个问题都会从价格中扣除。
3. 然后我们出价。

收购完成后，{cto} 会和你一起规划迁移。我要的是建议，不是摘要。`,
  "mail.ch7.offer.subject": "Re: 一个提议：收购 {target} — 出价",
  "mail.ch7.offer.body": `谢谢你的报告。现在出价，用 {finance} 邮件下的同一个表单。

从低于对方要价的价格开始：他们预料到了。对方可能接受、还价或退出谈判；如果退出，几周后会回来，价格会稍高一点。
银行最多贷出价格的 {share}%，年利率 {rate}%；其余部分需要我们当天拿出现金。{limit, select, none {} other {

还有一件事：上次会议之后，超过 {amount, money} 的支出由董事会亲自批准。请先申请董事会批准这个价格（出价表单里有按钮），
并留出它答复所需的三个工作日。}}`,
  "mail.ch7.plan.subject": "迁移 {target}",
  "mail.ch7.plan.body": `他们是我们的了：{dc} 的 {edge1} 和 {edge2} 现在是我们的路由器，拥有完全权限；他们的 {customers}
家客户也成了我们的客户。迁入期间，每一家都必须保持在线。

计划如下：

1. 互联：一条从 {home}（或 {city}）到 {dc} 的电路，并在其上运行 AS{asn} 与 AS{old} 之间的 BGP。
2. 他们的路由器改用我们的 AS，对他们的客户用 local-as AS{old}：客户什么都不用改。
3. 他们的路由器加入我们的 OSPF 和 iBGP 骨干网。
4. 他们的前缀和他们客户的前缀从我们的 AS 发出：ROA 和 route object 随之更新，AS{old} 上什么都不留。
5. 把 AS{old} 还给注册机构，并对他们的上游合同发出解约通知。

运营商门户现在可以订购到 {dc} 的电路了。把我们的电路接到 {edge1} 的 {port}，就在他们的 transit 旁边。我每天早上都会检查客户；
任何一家断网都算我们的。`,
  "mail.ch7.localAs.subject": "Re: 迁移 {target} — local-as",
  "mail.ch7.localAs.body": `两个网络已经互通。现在是重头戏：{routers, list} 从今天起运行 AS{asn}，对他们的 {customers}
家客户则用 local-as 继续呈现 AS{old}。客户的路由器仍然期望 AS{old}，绝不能察觉任何变化：如果会话断开，AS 一对上就会恢复。

他们的 transit 暂时也在 AS{old} 上运行；在我们的骨干网接手之前，它继续承载他们的流量。`,
  "mail.ch7.backbone.subject": "Re: 迁移 {target} — 骨干网",
  "mail.ch7.backbone.body": `每个客户会话都已以 AS{asn} 加 local-as 建立。接下来，{routers, list} 加入骨干网：在互联链路上运行 OSPF，
开销设高一些；在他们和我们的环回地址之间建立 iBGP，这样他们能学到我们的路由，我们也能学到他们的。`,
  "mail.ch7.prefixes.subject": "Re: 迁移 {target} — 前缀与旧 AS",
  "mail.ch7.prefixes.body": `他们已经加入骨干网。现在是他们的地址空间：{prefix4} 和 {prefix6} 必须从 AS{asn} 发出，
他们 {customers} 家客户的前缀也要经由我们发出。

1. RIR 门户：为两个前缀添加 origin 为 AS{asn} 的 ROA 和 route object，并把他们客户的 ASN 加入我们的 as-set。
   然后删除所有指向 AS{old} 的 ROA 和 route object。
2. 从我们的路由器通告它们。
3. 从 AS{old} 撤回一切：断开与 {upstream} 的 transit 会话。他们的流量从此走我们的上游。

在撤掉旧 ROA 之前，给新 ROA 一天时间到达 RPKI 缓存，否则上游会在这期间丢弃这些前缀。`,
  "mail.ch7.retire.subject": "Re: 迁移 {target} — 退役 AS{old}",
  "mail.ch7.retire.body": `已经没有任何路由起源于 AS{old}。还剩两件事：

1. 在 RIR 门户（资源）归还 AS{old}。
2. 在财务（合同）中对 {upstream} 的合同 {contract} 发出解约通知。它持续到第 {end} 天；之后对方会拆除 cross-connect。`,
  "mail.ch7.done.subject": "Re: 迁移 {target} — 完成",
  "mail.ch7.done.body": `就这样：{target} 成了我们网络的一部分，AS{old} 已经退役，他们的客户与我们对等。

迁移用了 {days} 天。{outages, plural, =0 {没有任何客户在任何一天早上断网：评级 {grade}。} other {客户断网共计 {outages} 个客户·早晨，涉及 {customers} 家中的 {hit} 家：评级 {grade}。}}

干得好。董事会会想听听这件事。`,
  "mail.ch7.ceoDone.subject": "{target} 是我们的了",
  "mail.ch7.ceoDone.body": `你好，

{target} 已完全并入我们，迁移评级为 {grade}。董事会将在第 {day} 天进行最终审议：{finance} 正在准备材料。
无论他们作何决定，这是我们做过的最大的一件事。

谢谢你。`,
  "mail.ch7.down.subject": "{target}：{n, plural, one {有一家客户断网} other {有 # 家客户断网}}",
  "mail.ch7.down.body": `今天早上，以下 {n} 家客户没有往返 Internet 的路由：

{names, lines}

每个断网的客户·早晨都会计入迁移评级（目前共 {total} 个）。找出哪里坏了：他们在我们路由器上的会话，以及他们的前缀是否仍在通告。`,

  "mail.deal.notice.subject": "合同 {contract} 的解约通知",
  "mail.deal.notice.body": `尊敬的客户：

我们确认收到您对与 {name} 的合同 {contract} 的解约通知。该合同不再续约：服务于第 {end} 天结束，次日我们将拆除
cross-connect。您的最后一张账单涵盖截至当天的服务。`,
  "mail.deal.ceased.subject": "合同 {contract}：服务已终止",
  "mail.deal.ceased.body": `尊敬的客户：

与 {name} 的合同 {contract} 已结束。我们今天拆除了 cross-connect {xcs, list}；端口已无光。`,
  "error.deal.notice": "{contract} 不是随收购而来的供应商合同，或者已经发出过解约通知",

  "finance.notice": "解约通知",
  "finance.giveNotice": "发出解约通知",
  "finance.noticeGiven": "第 {day} 天已发出解约通知",

  "hint.ch7-diligence": `在浏览器中打开 {site}，读完每个部分：财务、每家客户和合同、上游合同、网络图和注册对象。然后以 {user}
登录 {edge1} 和 {edge2}，查看它们的 BGP 组、静态路由和策略。只勾选你亲眼看到的问题；卖方能反驳的发现会让你吃亏。`,
  "hint.snippet.ch7-diligence": `浏览器：{site}（财务、客户、合同、网络、号码资源）

终端，先在 {edge1} 上，再在 {edge2} 上：
  ssh {user}@{edge1}
  show bgp summary
  show configuration protocols bgp
  show configuration routing-options static
  show configuration policy-options
  show route protocol static

号码资源：{prefix4} 和 {prefix6} 各有 ROA 吗？有没有为没人通告的前缀留下的 route object？`,
  "hint.ch7-offer": `以报告给出的公允价格附近、低于对方要价的价格出价；还价通常落在两者之间。用现金加最多 {share}% 的银行贷款支付，
并为接下来几个月留足现金。如果价格超过董事会的资本支出上限，先申请董事会批准。`,
  "hint.snippet.ch7-offer": `邮件，财务主管关于 {target} 的表单：
  价格：公允价格，向下取整到千
  贷款：最多为价格的 {share}%；今天的现金 {cash, money}
{limit, select, none {} other {  超过 {amount, money}：先点“申请董事会批准”，等董事会答复后再出价
}}  发送出价；收到还价时，在你和对方的价格之间再出价，或接受对方的价格`,
  "hint.ch7-interconnect": `在运营商门户订购一条从 {home} 到 {dc} 的 10G 电路。我们这端接到 {router}，对方那端接到 {edge1} {port}
（那里用远程协助：先把一个 LR 光模块运到 {dc}）。两端各配一个 /31 和一个 /127 地址，然后每侧在 AS{asn} 与 AS{old} 之间建立两个
eBGP 会话：在 {edge1} 上建一个面向我们的组，只导出他们自己和他们客户的前缀。`,
  "hint.snippet.ch7-interconnect": `{portal}：在到 {dc} 的路由上订购 10G（{carrier}，约 {days} 个工作日）
产品目录：SFP+-10G-LR 光模块和 SMF 跳线，分别运到 {dc} 和本地
DCIM：
  在 {home} {homePort} 插入 SFP+-10G-LR，跳线 {home} {homePort} → {panelA}
  {dc}（远程协助）：在 {edge1} {port} 插入 SFP+-10G-LR，跳线 {edge1} {port} → {panelB}

{homeNet}

{homeBgp}

{vx}`,
  "hint.ch7-local-as": `在 {edge1} 和 {edge2} 上把我们的 AS{asn} 设为路由器的 AS，并在客户组上设置带 private 和 no-prepend-global-as
的 local-as {old}，这样客户继续看到 AS{old}，看不到我们的 AS。transit 暂时也用 local-as 保持在 AS{old} 上。与 {router} 的会话
变成 iBGP：两侧都改对端 AS；让 {edge1} 把 {edge2} 的路由反射给我们。`,
  "hint.snippet.ch7-local-as": `{vx1}

{vx2}

# {home}：在 /etc/bird/bird.conf 中替换 protocol bgp {proto} 和 {proto}_6
{homeBgp}`,
  "hint.ch7-backbone": `在互联链路两端运行 OSPF，开销设为 100，与我们的长途链路相同，使环回地址可达。然后在环回地址之间建立 iBGP：
{edge1} 和 {edge2} 各与 {router} 建立，next hop self。{edge1} 上的 "show ospf neighbor" 显示 {router} 为 Full；{edge2}
上的 "show bgp summary" 显示与 {router} 的会话为 Established。`,
  "hint.snippet.ch7-backbone": `# {home}：在 /etc/bird/bird.conf 中，protocol ospf 的 area 0 内
{homeOspf}

{homeIbgp}

{vx1}

{vx2}`,
  "hint.ch7-prefixes": `在 RIR 门户为两个前缀添加 origin 为 AS{asn} 的 ROA 和 route object，把客户的 ASN 加入 {asSet}；删除指向
AS{old} 的对象。把这些前缀加入 {router} 的 announce 过滤器。等新 ROA 到达缓存后（第二天早上），删除 {edge1} 上的 transit 组：
不能有任何路由经由 AS{old} 到达上游。`,
  "hint.ch7-prefixes.roa": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch7-prefixes.route": "  {prefix}  AS{asn}",
  "hint.snippet.ch7-prefixes": `RIR 门户，ROA：添加
  {prefix4}  max length 22  AS{asn}
  {prefix6}  max length 32  AS{asn}
RIR 门户，route object：添加
  {prefix4}  AS{asn}
  {prefix6}  AS{asn}
RIR 门户，as-set {asSet}：添加 {asns}
RIR 门户，第二天早上：删除这些 ROA
{oldRoas, lines}
以及这些 route object
{oldRoutes, lines}

# {home}：在 /etc/bird/bird.conf 中替换 filter announce
{announce}

第二天早上：
{vx}`,
  "hint.ch7-retire": `在 RIR 门户（资源）归还 AS{old}：只要还有东西在用它，注册机构就会拒绝。然后在财务（合同）中对 {upstream}
的合同发出解约通知。`,
  "hint.snippet.ch7-retire": `RIR 门户，资源：点 AS{old} 旁边的“退还注册机构”
财务，合同：对 {contract}（{upstream}）点“发出解约通知”`,
};
