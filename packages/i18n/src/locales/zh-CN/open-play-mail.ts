/** Open-play mail (game `business/generator.ts`, `leaks.ts`). */
export const openPlayMail = {
  "mail.renewed.subject": "已续约：{contract}，至第 {end} 天",
  "mail.renewed.body": `谢谢，我们很高兴再续 {months} 个月。

{name}`,
  "mail.supplierRenewed.subject": "合同 {contract} 已续约至第 {end} 天",
  "mail.supplierRenewed.body": `您的 transit 合同 {contract} 已按相同条款自动续约 {months} 个月。

{name}`,
  "mail.renewal.subject": "{contract} 续约",
  "mail.renewal.body": `我们的合同 {contract} 将于第 {end} 天到期。我们希望按相同条款再续约 {months} 个月。

{name}`,
  "mail.goodbye.subject": "再见：{contract} 已结束",
  "mail.goodbye.body": `我们的合同到期未续，因此我们已换到另一家供应商，并关闭了我方的链路。

{name}`,
  "mail.supplierMaintenance.subject": "您的 transit 端口计划维护，第 {day} 天",
  "mail.supplierMaintenance.body": `您好：

我们将在第 {day} 天升级您 transit 端口所在的线卡。当天端口将中断。
请确保您的流量可以切换到另一个上游。

上游 {label} NOC`,
  "mail.peering.subject": "来自 {name} 的 peering 请求",
  "mail.peering.body": `您好：

{name} 已加入 City1 IX，希望与 {company} 建立 peering（对等互联）。我们采用开放的 peering 策略，
也接入了 route server。详情请见 IX 门户。

{name} Peering`,
  "mail.pduMaintenance.subject": "计划维护：PDU 供电路 {feed}，第 {day} 天",
  "mail.pduMaintenance.body": `您好：

第 {day} 天我们将检修 {racks, list} 中供电路 {feed} 的 PDU。供电路 {feed} 将全天断电。
只接供电路 {feed} 的设备将会断电。

City1 数据中心 NOC`,
  "mail.rirAnnual.subject": "年度会员费及注册信息检查",
  "mail.rirAnnual.body": `您的年度会员费 {fee, money} 已扣除。

请检查您的 route object 和 ROA 是否与您宣告的内容一致。{n, plural, =0 {所有分配都已有 ROA。} other {以下分配没有 ROA：{without}。}}

RIR 地址管理员`,
  "mail.leak.subject": "我方 {prefix} 经由 AS{playerAsn} 被劫持",
  "mail.leak.body": `您好：

我们的客户反映，从您的网络发往 {prefix} 的流量始终到不了我们这里。您的路由器把它发给了
AS{asn}（{name}），而后者向您宣告了我们的前缀。请过滤您客户的宣告：
只接受登记在他们名下的前缀。

此事已作为针对 AS{playerAsn} 的安全事件记录在案。

上游 {label} NOC`,
  "mail.leakFixed.subject": "我们误宣告了 {prefix}",
  "mail.leakFixed.body": `抱歉：我们路由器配置中的一处笔误宣告了不属于我们的 {prefix}。现已修正。

{name}`,
} as const;
