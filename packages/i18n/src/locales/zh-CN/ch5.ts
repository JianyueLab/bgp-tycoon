import type { ch5 as en } from "../en/ch5.ts";

/** Chapter 5, the big incident (game `ch5/`): story mail, the review form, its grading and guided-mode hints. */
export const ch5: { readonly [K in keyof typeof en]: string } = {
  "mail.ch5.time": "第 {day} 天 {time}",
  "mail.ch5.start.subject": "事件：{name} 无法访问 — 全员处理",
  "mail.ch5.start.body": `出问题了，而且不只是我们的问题。

目前知道的：

  {dropped}  监控：我们这边发往 {name}（{prefix}）的流量掉了。
  {called}  {name} 来电：互联网上大部分地方都访问不到他们的站点。
  {jumped}  我们与 {upstream} 的会话从 {before} 条路由变成了 {after} 条。

我们的路由器上什么都没改。在对任何人解释之前，先确认：从我们的一台路由器向 {name} 的一台服务器 {addr} 做 traceroute，
再在 birdc 里看它走的路由。我想知道数据包去了哪里，以及我们对 {prefix} 有哪些路由。`,
  "mail.ch5.confirmed.subject": "Re: 事件：{name} — 确认是劫持",
  "mail.ch5.confirmed.body": `这就清楚了：两件事同时发生，都是经由 {upstream} 来的。

1. 劫持。{hijacker}（AS{hijackerAsn}）宣告了 {halves, list}，也就是 {name} 前缀的两半。更具体的路由胜出，
   所以我们自己的路由器把 {name} 的流量发给了 {upstream}，流量在他们的网络里消失了。
2. 路由泄漏（route leak）。{leaker}（AS{leakerAsn}）向 {upstream} 和 {other} 购买 transit，正把从 {other}
   收到的路由以更具体前缀的形式转给 {upstream}：这就是我们 {upstream} 会话上路由数暴涨的原因。

只要把路由与 ROA 比对，这两者都过不来。第一步是我们自己的事：我们宣告的每个前缀都需要在 RIR 门户里有一个 ROA。
包括我们自己的地址空间（{own, list}）和客户的（{customers, list}）：客户的空间与服务商无关，但我们是他们的赞助 LIR，
所以他们的 ROA 由我们签发。ROA 说明哪个 AS 可以发起某个前缀、最长到多长；max length 保持与前缀长度相同。

缓存第二天早上才发布新的 ROA，所以现在就做。`,
  "mail.ch5.compete.subject": "可选方案：我们自己宣告 {prefix} 的更具体前缀",
  "mail.ch5.compete.body": `在 ROA 生效前的这一天里，有件事可以马上做：我们自己宣告 {halves, list}，指向 {name}。这样我们的路由器会优先
使用自己对这两半的路由，收到我们宣告的网络也会有两条同样具体的路由可选，而不只是劫持者那一条。

这是应急措施。{upstream} 修好劫持后，我们宣告的东西必须撤回：没人应该永远为 {name} 多背两条路由，而且我们的
ROA 也不覆盖它们。`,
  "mail.ch5.cache": "  {name}：{v4} 和 {v6}，端口 {port}",
  "hint.ch5-rov.cache": "{addr} 端口 {port}",
  "mail.ch5.rov.subject": "Re: 事件 — RPKI 与路由起源验证",
  "mail.ch5.rov.body": `ROA 已经建好。现在让我们的路由器用上它们。每个上游都运行一个公开的 RPKI 缓存：

{caches, lines}

在每台路由器上：配置 ROA 表，每个缓存一个 RPKI 会话（端口 {port}），并在每个 eBGP 会话上（上游、客户和对等方都一样）
让 import 拒绝 RPKI invalid 的路由。当一个 ROA 覆盖了某条路由，但起源 AS 或长度不符时，这条路由就是 invalid：
{name} 的 ROA 一到达缓存，那条劫持路由正是这种情况。没有人签发 ROA 的路由仍是 unknown，照样通过。`,
  "mail.ch5.ticket.subject": "Re: 事件 — 向 {short} 提交工单",
  "mail.ch5.ticket.body": `我们的路由器现在会丢弃 invalid 的路由，但 {upstream} 仍从它的客户那里接受它们并传给其他所有人，所以在 {upstream}
加上过滤之前，{name} 在互联网的很多地方仍然无法访问。

每个问题向 {short} 的 NOC 提交一张工单：先是劫持，再是泄漏。他们一次只处理我们的一张工单，所以第二张要等第一张
答复后才能提交。写具体：谁宣告了什么，从什么时候开始，以及你希望他们做什么。`,
  "mail.ch5.limits.subject": "Re: 事件 — import limit",
  "mail.ch5.limits.body": `{leaker} 对 {upstream} 做的事也可能发生在我们身上：一个配置出错的客户或对等方给我们发来 full table。
给每个客户和对等会话的每个地址族都加上 import limit：足够容纳他们现在发送的数量，远低于 full table，而且动作是
停掉会话，而不只是告警。我们的上游发来的是 full table，所以上游不加这种限制。`,
  "mail.ch5.withdraw.subject": "Re: 事件 — 撤回我们对 {prefix} 的更具体前缀",
  "mail.ch5.withdraw.body": `{name} 的劫持已经修好，但我们仍在宣告 {halves, list}。请撤回：删除这些路由并重新加载配置。它们消失后，
我们就可以关闭这次事件了。`,
  "mail.ch5.review.subject": "事后复盘：{name}",
  "mail.ch5.review.body": `{upstream} 的 RFO 到了，一切恢复正常。趁细节还没忘，请写一份事后复盘：原因是什么，各件事发生在什么时间（时间取自
RFO），我们做了什么，以及应该改变什么。表单在下面；我当天就会看，财务也会看。`,
  "mail.ch5.rfo.subject": "RFO：经由 {short} 的路由泄漏与劫持（影响 {name}）",
  "mail.ch5.rfo.body": `{company} NOC 您好：

以下是贵方所报事件的故障原因报告（RFO）。

{prefix} 被劫持
  开始：  {hijackStart}
  结束：  {hijackEnd}
  原因：  我方客户 {hijacker}（AS{hijackerAsn}）宣告了 {halves, list}。该客户会话上的前缀过滤自早前一次变更后
          未再更新，接受任何前缀。
  处理：  在该会话上部署了基于 IRR 和 RPKI 数据的前缀过滤。已联系该客户。

路由泄漏
  开始：  {leakStart}
  结束：  {leakEnd}
  原因：  同时接入我方和 {other} 的我方客户 {leaker}（AS{leakerAsn}）泄漏了其流量工程软件生成的、来自 {other}
          的路由的更具体前缀。其会话没有前缀数量限制。
  处理：  在该会话上部署了前缀过滤和最大前缀数量限制。

后续：我们将在本季度内为所有客户会话启用 RPKI 起源验证。

时间均为我方 NOC 当地时间。对贵方客户造成的影响，我们深表歉意。

{upstream} 网络运维`,

  "mail.ch5.graded.subject": "Re: 事后复盘 — 评级 {grade}",
  "mail.ch5.graded.body": `谢谢你的复盘。我给它评 {grade}（100 分中 {score} 分）：原因 {cause}/30，时间线 {timeline}/30，我们做了什么
{actions}/20，改进 {improvements}/20。

{n, plural, =0 {我没有要补充的：它与实际发生的一致，就这样交给董事会。} other {有出入的地方：

{fixes, lines}

交给董事会之前，我会把这些改掉。}}

{name} 已经看过摘要。`,
  "mail.ch5.graded.missedCause": "  - 原因中漏掉了：{what}",
  "mail.ch5.graded.wrongCause": "  - 不是原因：{what}",
  "mail.ch5.graded.time": "  - {what}：按 RFO 是 {when}",
  "mail.ch5.graded.missedAction": "  - 我们做了但没列出：{what}",
  "mail.ch5.graded.claimedAction": "  - 我们没做过：{what}",
  "mail.ch5.graded.harmful": "  - 这会让情况更糟：{what}",
  "mail.ch5.graded.missedImprovement": "  - 值得加上：{what}",
  "mail.ch5.finance.subject": "{name} 事件：代价",
  "mail.ch5.finance.body": `你好：

复盘我看过了。到目前为止，这次事件让我们付出了 {credits, money} 的 SLA 赔偿，还有所有参与者的时间。

{grade, select, A {写得很清楚：董事会会很高兴看到我们清楚发生了什么、要改变什么。我们在客户中的声誉也因此更好。} B {写得不错，董事会可能会问一两个问题，仅此而已。} C {董事会会要求更多细节，才能放心。} other {董事会并不放心，读到它的客户也会看低我们。}}`,

  "ch5.review.row.hijackStart": "劫持开始",
  "ch5.review.row.leakStart": "泄漏开始",
  "ch5.review.row.hijackEnd": "劫持结束",
  "ch5.review.row.leakEnd": "泄漏结束",
  "ch5.review.cause.hijack": "{hijacker}（AS{hijackerAsn}）经由 {upstream} 宣告了 {prefix} 的更具体前缀，而 {upstream} 没有过滤",
  "ch5.review.cause.leak": "同时接入 {upstream} 和 {other} 的 {leaker}（AS{leakerAsn}）向 {upstream} 泄漏了更具体前缀",
  "ch5.review.cause.otherLeak": "{other} 向我们泄漏了 full table",
  "ch5.review.cause.customerMisannounce": "{name} 宣告了错误的前缀",
  "ch5.review.cause.fibre": "我们到 {upstream} 的链路光纤故障",
  "ch5.review.cause.rpkiBroke": "我们的 RPKI 配置丢弃了 valid 的路由",
  "ch5.review.cause.ddos": "针对 {name} 的 DDoS 攻击",
  "ch5.review.action.roa": "我们为自己和客户的前缀创建了 ROA",
  "ch5.review.action.rov": "我们在每个 eBGP 会话上拒绝 RPKI invalid 的路由",
  "ch5.review.action.limits": "我们给客户和对等会话设置了 import limit",
  "ch5.review.action.ticket": "我们向 {upstream} 的 NOC 提交了工单",
  "ch5.review.action.shutUpstream": "我们关掉了与 {upstream} 的会话",
  "ch5.review.action.compete": "我们自己宣告了 {prefix} 的更具体前缀",
  "ch5.review.action.withdraw": "我们事后撤回了自己的更具体前缀",
  "ch5.review.improvement.keepRov": "在每个 eBGP 会话上保持 ROV，并监控 RPKI 缓存",
  "ch5.review.improvement.roaOnProvision": "接入客户的当天就创建它的 ROA",
  "ch5.review.improvement.limitsEverywhere": "每个新的客户和对等会话都加 import limit",
  "ch5.review.improvement.alerting": "对我们和客户前缀的更具体前缀发出告警",
  "ch5.review.improvement.upstreamFilters": "要求 {upstream} 按 IRR 和 RPKI 过滤它的客户，并持续跟进",
  "ch5.review.improvement.rpkiOff": "把 RPKI 关掉：它会丢路由",
  "ch5.review.improvement.keepMoreSpecifics": "继续宣告客户前缀的更具体前缀，以防万一",
  "ch5.review.improvement.maxLength32": "把我们 ROA 的 max length 提高到 /32，让更具体前缀始终 valid",
  "error.ch5.reviewNotDue": "目前没有需要提交的事后复盘",
  "error.ch5.reviewNoCause": "请至少勾选一个原因",
  "error.ch5.reviewTimeline": "时间线的每一项都需要日期和时间",

  "review.form": "事后复盘",
  "review.cause": "原因",
  "review.timeline": "时间线",
  "review.day": "日期",
  "review.time": "时间",
  "review.actions": "我们做了什么",
  "review.improvements": "我们要改什么",
  "review.summary": "摘要（不计分）",
  "review.send": "提交复盘",
  "review.sent": "复盘已提交：评级 {grade}，100 分中 {score} 分。",
  "review.notDue": "还没到写复盘的时候。",

  "hint.ch5-confirm": `登录 {dev}，向 {addr} 做 traceroute：看数据包从哪个上游出去、停在哪里。然后运行
birdc show route for {addr} all：胜出的路由不是来自客户的 {prefix}，而是更具体的路由，它的 BGP.as_path 会告诉你
是谁发起的。birdc show protocols all {proto} 会统计来自 {upstream} 的路由数。`,
  "hint.snippet.ch5-confirm": `ssh {dev}
traceroute {addr}
birdc show route for {addr} all
birdc show protocols all {proto}`,
  "hint.ch5-roa": `在 RIR 门户（浏览器，ROA 标签页）中，为我们的每个前缀，以及 {name} 和其他每个客户的每个前缀各创建一个 ROA：
前缀、等于前缀长度的 max length，以及发起它的 AS（我们的空间用我们的 AS，客户的空间用客户的 AS）。起源写错会让
前缀立刻变成 invalid，所以请复制 AS 号。`,
  "hint.snippet.ch5-roa": `浏览器：portal.rir.example → ROA → 创建 ROA
{n, plural, =0 {每个前缀都已有 valid 的 ROA。} other {{rows, lines}}}`,
  "hint.ch5-roa.row": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch5-rov": `在每台路由器上：声明 roa4 和 roa6 表，为每个缓存加一个 protocol rpki（{caches, list}），并让每个 eBGP 的 import
拒绝 invalid 路由。import all 改成 import where roa_check(...) != ROA_INVALID；过滤器则把 "{line4}"（IPv6 为 "{line6}"）
作为第一条语句。用 birdc show protocols（缓存为 Established）和 birdc show route filtered 检查。`,
  "hint.snippet.ch5-rov": `验证是每个 eBGP 通道 import 的第一条语句：
  IPv4: {line4}
  IPv6: {line6}
{nManual, plural, =0 {} other {请手动编辑 {manual, list}：它们的 bird.conf 形式是参考配置无法改写的。}}
{vx, lines}

{files}`,
  "hint.ch5-rov.vx": `在 {dev}（vendor-x）上：set routing-options validation group rpki session {cache} port {port}，一个含有
from validation-state invalid then reject 这一 term 的 policy-statement rov，并把 rov 放在 {groups, list} 的 import 最前面。`,
  "hint.ch5-ticket": `打开 {upstream} 最近的一封邮件，或在工单应用里，向他们提交工单：宣告了什么、谁宣告的、从什么时候开始（时间见 CTO 的
邮件），以及你希望他们做什么：过滤他们的客户。他们答复后，再提交第二张。`,
  "hint.snippet.ch5-ticket": `工单 → 供应商工单 → {upstream}

第一张：
  {hijacker}（AS{hijackerAsn}）经由贵方网络宣告 {halves, list}，即我方客户 {prefix} 的更具体前缀。RPKI invalid
  （{prefix} 的 ROA 起源是另一个 AS）。请过滤贵方客户的会话。

第二张（等第一张答复后）：
  {leaker}（AS{leakerAsn}）向贵方泄漏了从 {other} 学到的路由的更具体前缀。请过滤该会话并设置前缀数量限制。`,
  "hint.ch5-limits": `在每个客户和对等通道中加上 import limit N action block（或 restart、disable）：N 高于该会话现在发送的数量，
低于这里的 full table（IPv4 {full4} 条路由，IPv6 {full6} 条）。不要限制上游。`,
  "hint.snippet.ch5-limits": `{nManual, plural, =0 {每个客户和对等通道都加上限制：} other {请手动编辑 {manual, list}；其他路由器上每个客户和对等通道都加上限制：}}

{files}`,
  "hint.ch5-compete": `可选：加一个 static protocol，经由 {name} 的路由器包含 {halves, list}，并让 announce 过滤器把它们宣告出去；我们的
路由器会优先使用它们而不是劫持路由。劫持修好后删除该 protocol（并 birdc configure）。`,
  "hint.snippet.ch5-compete": `# {dev}: add to /etc/bird/bird.conf
{bird}`,
  "hint.ch5-review": `答案都在邮件里：原因看 CTO 的第一封邮件和确认劫持的回复，四个时间看 {upstream} 的 RFO，我们做了什么看你自己的操作。
只勾选真正发生的事。`,
  "hint.snippet.ch5-review": `原因：{hijacker} 和 {leaker} 做了什么（确认邮件）
时间线：{upstream} RFO 中的开始和结束行
我们做了什么：只选真正做过的
我们要改什么：能阻止它的措施，不要选削弱验证的`,
};
