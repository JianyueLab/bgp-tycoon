import type { ix as en } from "../en/ix.ts";

/** M5 Task 3 (IX)：端口与 peering 邮件、门户原因、错误与开通费。 */
export const ix: { readonly [K in keyof typeof en]: string } = {
  "mail.ixPort.subject": "{ix} 端口申请：{speed}",
  "mail.ixPort.body": `您好：

感谢您申请 {ix}（互联网交换中心）的 {speed} 端口。该端口用于 {dev} {iface}。

您在 peering（对等互联）LAN 上的地址：
  IPv4  {v4}
  IPv6  {v6}

请在 {iface} 上配置这些地址。我们已向您的机柜订购 cross-connect（交叉连接）{xc}：在 DCIM 中完成跳接后，端口将于次日早上开通，同时开始计费。

route server（路由服务器）（AS{rsAsn}）已为 AS{asn} 配置好会话：
  rs1  {rs1v4}  {rs1v6}
  rs2  {rs2v4}  {rs2v6}
它们只接受在 IRR（路由注册库）中有对应您的 AS 或 as-set 的 route object 的前缀。如需双边会话，请在成员门户中发送 peering 申请。`,
  "mail.ixLive.subject": "{ix} 端口已开通",
  "mail.ixLive.body": `您好：

您在 {ix} 的端口已开通，计费已开始。成员、route server 和 peering 申请都在门户 {site} 中。`,
  "mail.ixAccepted.subject": "与 {name} 的 peering：已接受",
  "mail.ixAccepted.body": `您好：

{name}（AS{asn}）很高兴与 {company} 建立 peering（对等互联）。我们已配置好我方：
  IPv4  {v4} 对端 {ours4}
  IPv6  {v6} 对端 {ours6}

请建立您那边的会话。我们按您的 IRR 数据过滤您的路由。`,
  "mail.ixDeclined.subject": "与 {name} 的 peering：已婉拒",
  "mail.ixDeclined.small": `您好：

感谢您的申请。{name} 采用选择性 peering（对等互联）政策，只与和互联网交换流量不少于 {mbps} Mbps 的网络互联。{company} 目前低于这一标准，欢迎网络规模扩大后再次申请。`,
  "mail.ixDeclined.restrictive": `您好：

感谢您的申请。{name} 采用限制性 peering（对等互联）政策，目前不与新网络互联。您可以通过您的 transit（上游互联网接入）供应商访问我们。`,
  "ix.decline.small": "您的流量低于对方门槛",
  "ix.decline.restrictive": "限制性政策",
  "error.ix.hasPort": "您在 {ix} 已有端口",
  "error.ix.speed": "{speed} 不是 IX 端口速率",
  "error.ix.iface": "{dev} 没有端口 {iface}",
  "error.ix.portType": "{speed} 端口需要 {type} 路由器端口，{dev} {iface} 不是",
  "error.ix.noMember": "AS{asn} 不是 {ix} 的成员",
  "error.ix.noPort": "您的 {ix} 端口尚未开通",
  "error.ix.requested": "您已经向 {name} 申请过 peering",
  "ledger.ixSetup": "{ix} {speed} 端口开通费",
  "mapApp.role.member": "IX 成员",
  "mapApp.role.fabric": "IX 交换矩阵",
};
