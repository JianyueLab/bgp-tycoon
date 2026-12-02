/** M3 story mail (game `business/story.ts`). */
export const m3Mail = {
  "mail.m3.start.subject": "开始卖了：我们的第一个客户",
  "mail.m3.start.body": `两台路由器、两个上游、双路供电：我们可以开始卖 transit（上游互联网接入）了。

一家本地托管公司马上会给我们发来询价。请在邮件应用里报价：端口速率、commit（承诺带宽）、commit 和 burst
（超额）的每 Mbps 单价、期限和交付时间。市场价大约是：100 Mbps 以下每 Mbps {m100, money}，500 Mbps 以内 {m500, money}，
1 Gbps 以内 {m1000, money}；报价太高客户会去别家，太低我们在 transit 上就要亏钱。
上游 A 的成本是每 Mbps {aRate, money}，commit {aCommit} Mbps（超出部分 {aBurst, money}）；上游 B 是 {bRate, money}（超出部分 {bBurst, money}）。

Dana`,
  "mail.m3.lost.subject": "回复：开始卖了：{name} 去了别家",
  "mail.m3.lost.body": `我们丢了 {name}。另一家托管公司也来询价了，这次要拿下。

Dana`,
  "mail.m3.signed.subject": "回复：开始卖了 — {name} 已签约",
  "mail.m3.signed.body": `{name} 签约了。现在要在截止日前交付，否则每逾期一个工作日都要付违约金：

1. 发送 LOA（授权书，点他们邮件上的按钮）。之后数据中心会把他们的线路列为 cross-connect
   {xc}。
2. 在 DCIM 中把这条 cross-connect 订到配线架 p1 的一个空闲端口（远程协助）。如果没有库存了，就订一个 LR optic
   和一根跳线。
3. 交付后，把 optic 插进 r1 的一个空闲端口（eth4 是空的），再用跳线接到那个配线架端口。
4. 他们会发来 ASN、前缀和链路地址。在 RIR 门户中检查他们的 route object，把他们的 ASN 加入我们的
   as-set {asSet}，这样上游才会接受他们的前缀；然后在 r1 上配置会话，用 import 过滤器只接受他们的前缀。
   把我们的路由发给他们，并把他们的前缀宣告给上游。

Dana`,
  "mail.m3.live.subject": "回复：开始卖了 — {name} 已上线",
  "mail.m3.live.body": `{name} 的会话已建立，开始计费：他们的第一张发票会在下个月第一天发出。{shown, select, yes {通过我们的上游也能看到他们的前缀了。} other {但我们的上游还没有收到他们的前缀：检查我们的 as-set 是否包含 AS{asn}，以及 r1 是否向上游宣告了 {prefix4} 和 {prefix6}。}}

从现在起，询价、续约、故障和通知会源源不断地到来：请留意 邮件和工单。

Dana`,
  "mail.m3.visible.subject": "我们已在全球可见",
  "mail.m3.visible.body": `现在各地的 looking glass 都能看到经由你们的 {prefix4}。干得漂亮！

{name}`,
  "mail.m3.invoice.subject": "我们的第一张发票：{bill}",
  "mail.m3.invoice.body": `我们给 {name} 开出了第 {month} 月的发票 {bill}：{total, money}（95th 为 {p95} Mbps，commit 为
{commit} Mbps）。财务应用里有明细、我们的 P&L 和现金预测。

销售 → 开通 → 计费的闭环跑通了。继续保持！

Dana`,
} as const;
