import type { acq as en } from "../en/acq.ts";

/** M7 Task 1（收購目標）：資料室郵件與網站、RIR 入口網站裡的 ASN。 */
export const acq: { readonly [K in keyof typeof en]: string } = {
  "mail.acq.dataRoom.subject": "{target}：資料室與路由器存取",
  "mail.acq.dataRoom.body": `您好：

感謝 {company} 對 {target} 的關注。我們的資料室現已向您開放：

  資料室：    {site}（在瀏覽器中開啟）
  路由器：    {routers, list}
  登入帳號：  {user}（唯讀：在終端機裡執行 "ssh {user}@<router>"）

資料室裡有十二個月的財務資料、附合約的客戶名單、我們的上游合約、網路拓撲圖，以及 AS{asn} 的註冊資料。
這個路由器帳號可以執行 show 指令、ping 和 traceroute，不能變更任何設定。

請從容評估，期待您的報價。`,
  "mail.acq.asnReturned.subject": "AS{asn} 已退還註冊機構",
  "mail.acq.asnReturned.body": `親愛的會員：

應您的要求，原登記在 {holder} 名下、後轉讓給您的 AS{asn} 已退回可分配池，其 aut-num 物件已刪除。
請確認您的路由器都已不再使用它。`,

  "error.rir.asnNotHeld": "AS{asn} 未登記在您名下",
  "error.rir.asnObjects": "AS{asn} 仍被 {n} 個 route object 或 ROA 引用，請先刪除",
  "error.rir.asnSessions": "AS{asn} 仍在使用：{host} 以 AS{asn} 執行 BGP",
  "error.rir.asnAnnounced": "AS{asn} 仍在宣告：{prefix} 的起源 AS 是 AS{asn}",

  "rir.asnsTitle": "自治系統號碼（ASN）",
  "rir.asnHolder": "登記持有人",
  "rir.asnPrimary": "主要 ASN",
  "rir.returnAsn": "退還註冊機構",
  "rir.asnReturnedStatus": "AS{asn} 已退還註冊機構。",

  "dataroom.bookmark": "{name} 資料室",
  "dataroom.tagline": "機密：僅供盡職調查使用",
  "dataroom.overview": "概況",
  "dataroom.financials": "財務",
  "dataroom.customers": "客戶",
  "dataroom.contracts": "合約",
  "dataroom.network": "網路",
  "dataroom.resources": "號碼資源",
  "dataroom.intro": "{name} 是 {city} 的一家區域 ISP：AS{asn}，{prefix4} 和 {prefix6}，{customers} 家企業客戶接在 {dc} 的兩台路由器上，一家上游。",
  "dataroom.opened": "資料室於第 {day} 天開放。",
  "dataroom.owned": "所有權已於第 {day} 天轉讓給您。",
  "dataroom.lastMonth": "上月：營收 {revenue, money}，成本 {costs, money}，利潤 {margin, money}。",
  "dataroom.month": "月份",
  "dataroom.monthsAgo": "{n, plural, one {上個月} other {# 個月前}}",
  "dataroom.revenue": "營收",
  "dataroom.transit": "Transit",
  "dataroom.colocation": "託管與電力",
  "dataroom.staff": "人員",
  "dataroom.other": "其他",
  "dataroom.costs": "成本",
  "dataroom.margin": "利潤",
  "dataroom.financialsNote": "按月統計，單位為美元，最早的月份在前。",
  "dataroom.customer": "客戶",
  "dataroom.prefixes": "前綴",
  "dataroom.router": "路由器",
  "dataroom.contract": "合約",
  "dataroom.portSpeed": "連接埠",
  "dataroom.commit": "Commit",
  "dataroom.rates": "Commit / burst 單價",
  "dataroom.ratePair": "每 Mbps {commit, money} / {burst, money}",
  "dataroom.monthsLeft": "剩餘月數",
  "dataroom.overdue": "逾期未付",
  "dataroom.none": "無",
  "dataroom.upstreamTitle": "上游 transit",
  "dataroom.supplier": "供應商",
  "dataroom.circuit": "電路",
  "dataroom.term": "期限",
  "dataroom.termMonths": "{n} 個月",
  "dataroom.diagram": "網路拓撲圖",
  "dataroom.routersTitle": "路由器存取",
  "dataroom.login": "登入帳號",
  "dataroom.loginNote": "在終端機裡執行 \"ssh <login>@<router>\" 登入。成交之前，這個帳號是唯讀的。",
  "dataroom.roasTitle": "ROA",
  "dataroom.routesTitle": "Route object",
  "dataroom.noRoas": "沒有 ROA。",
};
