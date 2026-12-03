import type { sideM6 as en } from "../en/side-m6.ts";

/** M6 支线故事、黑洞与流量清洗（game `side/m6.ts`、`ddos/`）及桌面控件。 */
export const sideM6: { readonly [K in keyof typeof en]: string } = {
  "error.side.choice": "支线故事 {story} 没有选项 {choice}",
  "side.choice.match": "跟进价格",
  "side.choice.improve": "改善条款",
  "side.chose": "已发送，对方会邮件回复。",
  "side.letGo": "放他们走",

  "side.competitor-undercut.offer.subject": "{contract} 续约：{competitor} 给了我们报价",
  "side.competitor-undercut.offer.body": `您好：

我们的合同 {contract} 将于第 {end} 天到期。{competitor} 向我们报出了 transit（上游互联网接入）价格：commit 每 Mbps {theirRate, money}，burst {theirBurst, money}，期限 {months} 个月。我们目前付给贵司的是 {rate, money} 和 {burst, money}。

我们更愿意留下，贵司的服务一直不错。如果贵司能在第 {day} 天前跟进对方的价格，或给出更好的条件，我们就与贵司续约；否则我们将与 {competitor} 签约。`,
  "side.competitor-undercut.sales.subject": "{name} 可能要转投 {competitor}",
  "side.competitor-undercut.sales.body": `{name} 转来了 {competitor} 的报价：每 Mbps {theirRate, money}，我们是 {rate, money}，比我们低 20%。他们的合同 {contract} 光 commit 每月就有 {revenue, money} 收入。

第 {day} 天前我们可以选：

1. 跟进价格：commit {theirRate, money}，burst {theirBurst, money}，再续 {months} 个月。每月少赚 {matchLoss, money}。
2. 改善条款：只让一半折扣，commit {improveRate, money}，burst {improveBurst, money}，签 {improveMonths} 个月。每月少 {improveLoss, money}，但锁定时间更长。
3. 放他们走：他们第 {end} 天离开，{revenue, money} 也跟着走。

如果我们不回复，他们照样会和 {competitor} 签约。`,
  "side.competitor-undercut.match.subject": "我们留下：{contract} 已续约",
  "side.competitor-undercut.match.body": "感谢贵司跟进报价。{contract} 现续至第 {end} 天，自下一张发票起 commit 每 Mbps {rate, money}，burst {burst, money}。",
  "side.competitor-undercut.improve.subject": "我们留下：{contract} 续约 {months} 个月",
  "side.competitor-undercut.improve.body": "谢谢，更长的期限我们可以接受。{contract} 现续 {months} 个月至第 {end} 天，自下一张发票起 commit 每 Mbps {rate, money}，burst {burst, money}。",
  "side.competitor-undercut.margin.subject": "{contract} 的利润",
  "side.competitor-undercut.margin.body": "{contract} 现在每月 commit 收入为 {after, money}，比之前的 {before, money} 少 {loss, money}。客户和他们的 burst 收入都保住了。",
  "side.competitor-undercut.declined.subject": "我们将转到 {competitor}",
  "side.competitor-undercut.declined.body": "明白。我们已与 {competitor} 签约，将在 {contract} 于第 {end} 天到期时迁移流量。感谢贵司一直以来的服务。",
  "side.competitor-undercut.failed.subject": "没有回复，我们已与 {competitor} 签约",
  "side.competitor-undercut.failed.body": "我们请贵司在第 {day} 天前答复，但没有收到任何消息。我们已与 {competitor} 签约，将在 {contract} 于第 {end} 天到期时离开。",

  "side.ix-transit.offer.subject": "能给 AS{asn} 临时 transit 吗？",
  "side.ix-transit.offer.body": `你好：

我们的 transit（上游互联网接入）供应商正在迁移我们的端口，到第 {until} 天前我们都没有 transit。{company} 能否在此之前通过我们在 {ix} 现有的双边会话给我们提供临时 transit？

- 在这些会话上给我们发送 full table（完整路由表）。
- 只接受我们的前缀：{prefix4} 和 {prefix6}，origin AS{asn}。
- 不要把我们的前缀宣告到其他任何地方：我们的入向流量仍走其他链路，我们不想在互联网上看到 AS{playerAsn} 出现在我们前面。

我们这边已设置为接受你们发来的一切。这段时间我们愿意支付 {fee, money}。`,
  "side.ix-transit.done.subject": "不再需要 transit 了，谢谢",
  "side.ix-transit.done.body": "我们的新 transit 端口已经开通，出向流量已切回。感谢你们帮忙；约定的 {fee, money} 我们已经付了。",
  "side.ix-transit.failed.subject": "我们在别处找到了 transit",
  "side.ix-transit.failed.body": "我们需要在第 {day} 天前拿到 full table，但一直没有收到，所以向另一位成员买了 transit。没关系。",
  "side.ix-transit.broke.subject": "我们终止这次 transit",
  "side.ix-transit.broke.body": "你们提供的 transit 在第 {day} 天之前就断了：我们之间的会话不再传 full table，或者你们开始接收我们 {prefix4} 和 {prefix6} 以外的路由。我们等不了，已向另一位成员买了 transit，这次的费用不会支付。",
  "side.ix-transit.declined.subject": "明白",
  "side.ix-transit.declined.body": "明白，谢谢告知。我们去问问其他成员。",
  "side.ix-transit.leak.subject": "你们在泄露我们的前缀",
  "side.ix-transit.leak.body": "我们请你们不要把 {prefix4} 和 {prefix6} 宣告到其他地方，现在它们却带着 AS{playerAsn} 出现在 AS{asn} 前面。请立刻停止。我们终止这项安排，也不会付费。",
  "side.ix-transit.leakNotice.subject": "AS{playerAsn} 的路由泄露：{prefix4}",
  "side.ix-transit.leakNotice.body": `我们在与 AS{playerAsn} 的会话上的过滤器丢弃了 AS path 为 {playerAsn} {asn} 的 {prefix4} 和 {prefix6}。

这些前缀并未登记在你们名下。请修正你们的 export 策略。此次泄露已记录在 AS{playerAsn} 名下。`,

  "side.ddos-extortion.threat.subject": "付钱，否则 {name} 下线",
  "side.ddos-extortion.threat.body": `我们是 {crew}。

第 {day} 天，我们会用 {gbps} Gbps 让 {name}（AS{asn}）下线。你们的网络挡不住。

在那之前把 2 BTC 转到 {wallet}，就什么都不会发生。去打听一下：我们说到做到。`,
  "side.ddos-extortion.offer.subject": "关于 {name} 的勒索邮件：别付钱",
  "side.ddos-extortion.offer.body": `我们收到一封勒索信，威胁要打 {name}。我们从不付钱：付了只会招来下一封。这种威胁大多是空话，但也有真的，所以第 {day} 天要做好准备。

如果真来了，洪泛流量会先塞满我们到某个上游的端口，然后才到 {name}，所以在我们自己的路由器上丢弃没用。有两个办法：

1. 在上游把被攻击的地址黑洞掉：把这个 /32 带上 BLACKHOLE community 65535:666 宣告给上游。我们的上游对我们和客户地址空间内的主机路由都会执行。这个地址会断，其余一切正常。
2. 在上游的门户里给客户的前缀订购流量清洗（scrubbing）。要花钱，但什么都不会断。

如果你不想处理，可以拒绝，我现在就向 {upstream} 买紧急清洗（{fee, money}）。`,
  "side.ddos-extortion.attack.subject": "我们的链路满了，{addr} 无法访问",
  "side.ddos-extortion.attack.body": "从今天一早起，我们到贵司的链路完全被占满，服务器 {addr} 没有响应，其他一切都慢得不行。这看起来就是之前有人威胁要发动的攻击。请帮帮我们：需要在第 {day} 天前止住。",
  "side.ddos-extortion.noc.subject": "针对 {addr} 的流量型攻击",
  "side.ddos-extortion.noc.body": "我们看到约 {gbps} Gbps 的 UDP 流量进入我们的网络，目标是 {addr}，全部发往你们的端口 {iface}。该端口已饱和。",
  "side.ddos-extortion.done.subject": "攻击已得到控制",
  "side.ddos-extortion.done.blackhole": "我们的链路恢复了余量，一切正常，只有 {addr} 在攻击期间无法访问。谢谢。地址可以恢复时请告诉我们。",
  "side.ddos-extortion.done.scrub": "我们的链路恢复了余量，一切正常，{addr} 也正常：流量清洗把攻击挡掉了。谢谢。",
  "side.ddos-extortion.over.subject": "攻击者放弃了",
  "side.ddos-extortion.over.body": "干得好：洪泛流量已经打不到我们，{crew} 也转移了目标。客户想要回 {addr} 时，记得撤回黑洞路由。",
  "side.ddos-extortion.failed.subject": "被攻击了三天",
  "side.ddos-extortion.failed.body": "我们的链路满了三天，{addr} 一直离线，而贵司那边毫无变化。我们的客户都注意到了。我们正在重新考虑选择。",
  "side.ddos-extortion.declined.subject": "我已向 {upstream} 订购清洗",
  "side.ddos-extortion.declined.body": "我已经为 {name} 向 {upstream} 订购了紧急流量清洗：{fee, money}。如果攻击来了，他们会在流量到达我们之前清洗掉。",
  "mail.supplierTicket.advisedSubject": "[{id}] 正在遭受流量型攻击",
  "ticket.log.supplierAdvised": "{party}：已确认攻击并提供缓解方案（工单 {id}）",
  "side.ddos-extortion.ticket.body": `工单 {id}：我们看到约 {gbps} Gbps 的 UDP 流量型攻击正发往 {addr}，你们的端口已饱和。

我们不在 transit 端口上过滤攻击流量。有两个选择：

1. RTBH：把 {addr}/32 带上 BLACKHOLE community 65535:666 宣告给我们，我们会在边缘丢弃发往它的流量。
2. 流量清洗：在我们的客户门户中为 {prefix} 订购 DDoS 防护（7 天 {fee, money}），正常流量照常送达。

本工单不收费。`,

  "error.scrub.upstream": "没有已接通的上游 {upstream}",
  "error.scrub.prefix": "{prefix} 不在你或在线客户的 IPv4 地址空间内",
  "error.scrub.running": "{prefix} 的流量清洗已在进行，持续到第 {until} 天",
  "ledger.scrub": "流量清洗 {id}：{name}，{prefix}",
  "ledger.scrubEmergency": "紧急流量清洗：{name}，{prefix}",
  "ledger.sideTransit": "临时 transit：{name}",
  "mail.scrub.subject": "{prefix} 的流量清洗 {id} 已启用",
  "mail.scrub.body": `订单 {id}：{prefix} 的 DDoS 流量清洗（scrubbing）现已启用，持续到第 {until} 天结束。

进入我们网络、目标为 {prefix} 的攻击流量会在到达你们端口之前被清洗；正常流量照常送达。已收费：{fee, money}。`,

  "supplier.ddos": "DDoS 防护",
  "supplier.ddosText": "按需流量清洗：进入我们网络、目标为该前缀的攻击流量会在到达你们端口之前被清洗。对于你们已登记前缀内的主机路由，我们也执行 BLACKHOLE community 65535:666。",
  "supplier.ddosPrice": "每个前缀 {fee, money}，{days} 天",
  "supplier.ddosPrefix": "前缀",
  "supplier.ddosOrder": "订购清洗",
  "supplier.ddosOrdered": "已为 {prefix} 订购清洗 {id}。",
  "supplier.ddosOrders": "{name} 清洗订单",
  "supplier.ddosRow": "{id}：{prefix}，第 {day} 天至第 {until} 天",
  "supplier.ddosNone": "没有清洗订单。",
};
