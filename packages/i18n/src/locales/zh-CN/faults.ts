/** Real faults (game `faults/`): symptoms customers report, what the responsible party found, supplier tickets. */
export const faults = {
  "fault.linkDown.subject": "我们到你们的线路断了",
  "fault.linkDown.body": "从今天早上起，我们在线路 {xc} 上朝向你们的端口就没有 link 了。我们这边没有做任何改动，端口灯是灭的。",
  "fault.linkErrors.subject": "到你们的链路上有错包和丢包",
  "fault.linkErrors.body": "我们在线路 {xc} 上的端口每天统计到的入向错包越来越多，也能看到丢包。链路还在，但情况一天比一天糟。",
  "fault.remote.subject": "无法访问 {target}",
  "fault.remote.body": "从今天早上起我们无法访问 {target}（以及 {specific} 中的其他地址）；互联网上的其他地方都正常。",
  "fault.inbound.subject": "部分互联网访问不到我们",
  "fault.inbound.body": "我们放在 {target} 的监控探针说，我们在 {addr} 的服务器从今天早上起不再响应。其他地方的探针仍然能正常访问我们。",
  "fault.offline.subject": "我们断网了",
  "fault.offline.body": "昨晚维护之后，我们和你们的 BGP 会话一直没有建立起来，谁都访问不到我们。",
  "fault.offline.backbone.body": "从今天早上起，谁都访问不了我们，我们也访问不了任何地方。我们的路由器和到你们的链路看起来都正常，我们也没有做任何改动。",
  "fault.unreachable.subject": "没人能访问 {addr}",
  "fault.unreachable.body": "从今天早上起，很多用户都访问不到我们在 {addr} 的服务器。我们自己的网络看起来一切正常。",
  "fault.slow.subject": "从 {probe} 下载非常慢",
  "fault.slow.body": "从今天早上起，从 {probe} 传输数据慢得要命，ping 它的延迟也比平时高很多。其他网站都正常。",
  "fault.stall.subject": "大文件传输卡住",
  "fault.stall.body": "网页能打开，但大文件下载和 VPN 隧道几秒钟后就卡住。这是从我们更换路由器之后开始的。",
  "fault.full.subject": "什么都很慢",
  "fault.full.body": "我们的用户抱怨什么都很慢，我们的流量图显示朝向你们的端口整天都是满的。",
  "fault.flood.subject": "遭受攻击：{addr}",
  "fault.flood.body": "我们的一台服务器 {addr} 正遭受流量洪泛，我们连接上的其他业务都受到影响。",
  "fault.fixed": "我们这边已经恢复正常了。谢谢！",

  "fault.cause.upstream-session-reset": "我们边缘路由器的一次重置让与 {company} 的 BGP 会话处于管理性关闭状态。我们已将其恢复。",
  "fault.cause.upstream-filter": "我们这边的一次前缀过滤器更新把 {prefix} 从你们的会话中丢弃了。我们已修正过滤器。",
  "fault.cause.upstream-congestion": "我们的一条内部骨干链路跑满了，经过它的流量出现延迟和丢包。我们已扩容。",
  "fault.cause.customer-wrong-as": "我们的新路由器配置成了 AS{asn}，而不是我们自己的 AS：是笔误。我们已改正。",
  "fault.cause.customer-extra-prefix": "我们的路由器误宣告了 {halves}：那是别人的地址空间。我们已删除。",
  "fault.cause.customer-mtu": "我们的新路由器朝向你们的端口默认 MTU 是 {mtu}。我们已改回与你们一致。",
  "fault.cause.customer-saturation": "我们的一个备份任务发出的流量远超端口能承载的量。我们已调整时间并限速。",
  "fault.cause.remote-hijack": "{actor}（AS{actorAsn}）宣告了不属于它的 {halves}，而我们从它那里接受了这些路由。现在我们已将其过滤。",
  "fault.cause.route-leak": "{actor}（AS{actorAsn}）把 {halves} 泄露给了我们，我们又把它传了出去。现在我们已过滤这次泄露。",
  "fault.cause.ddos": "我们看到了发往你们地址的洪泛流量，现在已在我们的边缘把它过滤掉，不会再到达你们的端口。",

  "error.side.none": "没有支线故事 {story}",
  "error.side.closed": "支线故事 {story} 已结束",
  "side.slow-internet.offer.subject": "我们的用户说网速很慢",
  "side.slow-internet.offer.body": "自从上周我们装了新设备，用户就抱怨网页能打开，但大文件下载和视频通话会卡住。我们在 {addr} 的服务器看起来一切正常。能请你们检查一下你们那边吗？我们希望在第 {day} 天前解决。",
  "side.slow-internet.done.subject": "下载又快了",
  "side.slow-internet.done.body": "我们的用户又满意了：大文件下载和视频通话都正常。感谢你们仔细排查。",
  "side.slow-internet.failed.subject": "还是很慢，我们很失望",
  "side.slow-internet.failed.body": "已经过了第 {day} 天，用户仍在抱怨。我们只能告诉他们是供应商的问题。",
  "side.slow-internet.declined.subject": "明白，我们自己查",
  "side.slow-internet.declined.body": "明白。我们改去问设备厂商。",
  "side.intern-change.offer.subject": "{router} 昨天被改了点东西",
  "side.intern-change.offer.body": "从昨天下午起，{customer} 就访问不到 {target} 了。Jun 昨天登录过 {router}，可能试了些什么。他的 shell 历史和他可能做的备份都还在机器上。请找出改了什么，并在第 {day} 天前回滚。如果你不想处理，可以拒绝，我会让 Jun 自己撤销。",
  "side.intern-change.done.subject": "{router} 的事很抱歉",
  "side.intern-change.done.body": "真的很抱歉：我为了一个工单在测试黑洞路由，结果忘了删掉。谢谢你帮我收拾残局。以后动生产路由器之前我一定先问。",
  "side.intern-change.failed.subject": "我自己回滚了 {router}",
  "side.intern-change.failed.body": "到了第 {day} 天 {target} 还是访问不到，所以我自己删掉了 Jun 加的测试路由。以后别再让客户等这么久了。",
  "side.intern-change.declined.subject": "好的，让 Jun 撤销",
  "side.intern-change.declined.body": "没问题：Jun 已经把他加的测试路由从 {router} 上删掉了，其他配置都没动。",
  "side.intern-change.stuck.subject": "{router} 上 Jun 的路由：BIRD 加载不了配置文件",
  "side.intern-change.stuck.body": "我已经把 Jun 的测试路由从 {router} 的 /etc/bird/bird.conf 里删掉了，但 birdc configure 拒绝了这个文件：\n\n  {error}\n\n这不是 Jun 写的行，所以我留给正在改它的人处理。在文件能加载之前，BIRD 继续运行旧配置，Jun 的黑洞路由也还在，{target} 仍然无法访问。请修好错误后执行 birdc configure。",
  "side.fibre-degrading.offer.subject": "维护观察：{port} 的光功率在下降",
  "side.fibre-degrading.offer.body": "本周例行巡检时，我们记录到贵司端口 {port} 的接收光功率为 {rx} dBm，并且每天都在降低。这通常说明跳线或光模块（optic）脏污或损坏。请在链路中断前更换；建议在第 {day} 天前完成。如果希望由我们处理，请拒绝，我们的远程协助会换一根新跳线。",
  "side.fibre-degrading.done.subject": "观察已关闭：{port}",
  "side.fibre-degrading.done.body": "更换后 {port} 的接收光功率已恢复正常。我们已关闭该观察，无需进一步操作。",
  "side.fibre-degrading.failed.subject": "故障：{port} LOS",
  "side.fibre-degrading.failed.body": "贵司端口 {port} 今天早上信号丢失：接收光功率已低于光模块（optic）灵敏度。在更换跳线之前，该线路将保持中断。此情况已提前通知贵司。",
  "side.fibre-degrading.declined.subject": "远程协助：{port} 的跳线已更换",
  "side.fibre-degrading.declined.body": "按贵司要求，我们的远程协助已为 {port} 换上新跳线，接收光功率已恢复正常。",
} as const;

export const tickets = {
  "ticket.log.opened": "已创建",
  "ticket.log.breached": "已违反 SLA（截止第 {due} 天）",
  "ticket.log.loaSent": "LOA 已发送给数据中心",
  "ticket.log.xcOrdered": "已订购 cross-connect：等待数据中心处理",
  "ticket.log.xcOrderedRh": "已订购 cross-connect（远程协助 {rh}）：等待数据中心处理",
  "ticket.log.lit": "客户线路已点亮",
  "ticket.log.xcDelivered": "cross-connect 已交付到 {panel} 端口 {port}：请用跳线接到路由器端口",
  "ticket.log.live": "BGP 已建立，已收到前缀{filtered, select, yes {，import 过滤器已就位} other {，但没有限制客户前缀的 import 过滤器}}；今天开始计费",
  "ticket.log.cancelled": "已关闭：{name} 在逾期 {late} 个工作日后取消",
  "ticket.log.left": "已关闭：客户已离开",
  "ticket.log.leakGone": "泄露的前缀已不再进入你的路由表",
  "ticket.log.symptomGone": "网络显示问题已消失",
  "ticket.log.supplierRaised": "已向 {party} 提交工单 {id}；对方将在第 {day} 天前答复",
  "ticket.log.supplierFixed": "{party} 在其网络中发现并修复了故障（工单 {id}）",
  "ticket.log.supplierNff": "{party}：未发现故障（工单 {id}）",
  "ticket.log.partyFixed": "{party} 自行发现并修复了其网络中的问题",
  "ticket.provision.subject": "开通 {name}（{port} Mbps，AS{asn}）",
  "ticket.provision.body": "在第 {due} 天前交付 {name} 的 {port} Mbps 端口：发送 LOA，订购 cross-connect，完成接线，然后建立 BGP，并用 import 过滤器只放行他们的前缀。",
  "ticket.fault.subject": "{name}：{subject}",
  "ticket.leak.subject": "路由泄露：AS{asn} 宣告了 {prefix}",
  "ticket.leak.body": "{name}（AS{asn}）宣告了 {prefix}，该前缀属于 {upstream}（AS{upAsn}），而你的路由器接受了它。请把该客户的 import 过滤器限制为其自有前缀（{prefix4}、{prefix6}）。泄露的路由不再进入你的路由表后，工单即解决。",
  "credit.ticketBreach": "工单 {ticket} 超出 SLA",
  "mail.fault.subject": "[{ticket}] {subject}",
  "mail.fault.body": `{symptom}

请帮忙看一下（工单 {ticket}）。

{name}`,
  "mail.fault.fixedSubject": "回复：[{ticket}] {subject} — 已修复",
  "mail.fault.fixedBody": `{text}

{name}`,
  "mail.supplierTicket.ackSubject": "[{id}] 已收到工单",
  "mail.supplierTicket.ackBody": `我们已收到你的工单 {id}：

  {note}

我们正在排查，将在第 {day} 天前答复。`,
  "mail.supplierTicket.fixedSubject": "[{id}] 已发现并修复故障",
  "mail.supplierTicket.fixedBody": `工单 {id}：我们在自己这边发现了问题。

{cause}`,
  "mail.supplierTicket.nffSubject": "[{id}] 未发现故障",
  "mail.supplierTicket.nffBody": `工单 {id}：我们检查了自己这边，没有发现故障。如果你仍然认为问题出在我们的网络中，请提供 traceroute 或其他证据。

根据我们的条款，未发现故障的排查将收取 {fee, money}。`,
  "mail.supplierTicket.nffCustomerBody": "工单 {id}：我们检查了自己这边的所有设备，没有发现问题。你确定问题出在我们这边吗？",
  "mail.supplierTicket.customerSigned": `{body}

{name}`,
  "mail.partyFixed.subject": "故障原因说明：我们这边的问题已解决",
  "mail.partyFixed.body": `我们的自查发现了一个可能影响到你们的问题；现已解决。

{cause}`,
  "ledger.nffFee": "未发现故障费用：{party} 工单 {id}",
} as const;
