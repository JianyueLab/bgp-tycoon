import type { acq as en } from "../en/acq.ts";

/** M7 Task 1（收购目标）：数据室邮件与站点、RIR 门户里的 ASN。 */
export const acq: { readonly [K in keyof typeof en]: string } = {
  "mail.acq.dataRoom.subject": "{target}：数据室与路由器访问",
  "mail.acq.dataRoom.body": `您好：

感谢 {company} 对 {target} 的关注。我们的数据室现已向您开放：

  数据室：    {site}（在浏览器中打开）
  路由器：    {routers, list}
  登录账号：  {user}（只读：在终端里运行 "ssh {user}@<router>"）

数据室里有十二个月的财务数据、带合同的客户名单、我们的上游合同、网络拓扑图，以及 AS{asn} 的注册信息。
这个路由器账号可以运行 show 命令、ping 和 traceroute，不能修改任何配置。

请从容评估，期待您的报价。`,
  "mail.acq.asnReturned.subject": "AS{asn} 已退还注册机构",
  "mail.acq.asnReturned.body": `尊敬的会员：

应您的要求，原登记在 {holder} 名下、后转让给您的 AS{asn} 已退回可分配池，其 aut-num 对象已删除。
请确认您的路由器都已不再使用它。`,

  "error.rir.asnNotHeld": "AS{asn} 未登记在您名下",
  "error.rir.asnObjects": "AS{asn} 仍被 {n} 个 route object 或 ROA 引用，请先删除",
  "error.rir.asnSessions": "AS{asn} 仍在使用：{host} 以 AS{asn} 运行 BGP",
  "error.rir.asnAnnounced": "AS{asn} 仍在宣告：{prefix} 的起源 AS 是 AS{asn}",

  "rir.asnsTitle": "自治系统号（ASN）",
  "rir.asnHolder": "登记持有人",
  "rir.asnPrimary": "主 ASN",
  "rir.returnAsn": "退还注册机构",
  "rir.asnReturnedStatus": "AS{asn} 已退还注册机构。",

  "dataroom.bookmark": "{name} 数据室",
  "dataroom.tagline": "机密：仅供尽职调查使用",
  "dataroom.overview": "概况",
  "dataroom.financials": "财务",
  "dataroom.customers": "客户",
  "dataroom.contracts": "合同",
  "dataroom.network": "网络",
  "dataroom.resources": "号码资源",
  "dataroom.intro": "{name} 是 {city} 的一家区域 ISP：AS{asn}，{prefix4} 和 {prefix6}，{customers} 家企业客户接在 {dc} 的两台路由器上，一家上游。",
  "dataroom.opened": "数据室于第 {day} 天开放。",
  "dataroom.owned": "所有权已于第 {day} 天转让给您。",
  "dataroom.lastMonth": "上月：收入 {revenue, money}，成本 {costs, money}，利润 {margin, money}。",
  "dataroom.month": "月份",
  "dataroom.monthsAgo": "{n, plural, one {上个月} other {# 个月前}}",
  "dataroom.revenue": "收入",
  "dataroom.transit": "Transit",
  "dataroom.colocation": "托管与电力",
  "dataroom.staff": "人员",
  "dataroom.other": "其他",
  "dataroom.costs": "成本",
  "dataroom.margin": "利润",
  "dataroom.financialsNote": "按月统计，单位为美元，最早的月份在前。",
  "dataroom.customer": "客户",
  "dataroom.prefixes": "前缀",
  "dataroom.router": "路由器",
  "dataroom.contract": "合同",
  "dataroom.portSpeed": "端口",
  "dataroom.commit": "Commit",
  "dataroom.rates": "Commit / burst 单价",
  "dataroom.ratePair": "每 Mbps {commit, money} / {burst, money}",
  "dataroom.monthsLeft": "剩余月数",
  "dataroom.overdue": "逾期未付",
  "dataroom.none": "无",
  "dataroom.upstreamTitle": "上游 transit",
  "dataroom.supplier": "供应商",
  "dataroom.circuit": "电路",
  "dataroom.term": "期限",
  "dataroom.termMonths": "{n} 个月",
  "dataroom.diagram": "网络拓扑图",
  "dataroom.routersTitle": "路由器访问",
  "dataroom.login": "登录账号",
  "dataroom.loginNote": "在终端里运行 \"ssh <login>@<router>\" 登录。成交之前，这个账号是只读的。",
  "dataroom.roasTitle": "ROA",
  "dataroom.routesTitle": "Route object",
  "dataroom.noRoas": "没有 ROA。",
};
