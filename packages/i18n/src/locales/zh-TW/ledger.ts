import type { Messages } from "../en.ts";

/** Ledger and bill labels, the bankruptcy, orders and remote hands. */
export const ledger: Partial<Messages> = {
  "ledger.opening": "初始資本",
  "ledger.rackRent": "機櫃租金，{rack}",
  "ledger.order": "訂單 {order}",
  "ledger.remoteHands": "遠端協助 {ticket}，{dc}",
  "ledger.rirFee": "RIR 年度會費",
  "ledger.invoice": "發票 {bill}：{name}，第 {month} 個月",
  "ledger.bill": "帳單 {bill}：{name}，第 {month} 個月",
  "ledger.latePenalty": "逾期交付違約金：{name}",
  "ledger.capital": "注資：Q{quarter} OKR 評級 {grade}",
  "ledger.budgetCut": "預算刪減：Q{quarter} OKR 評級 {grade}",
  "bill.line.commit": "Commit {mbps} Mbps × {rate, money}{partial, select, yes {（{month} 天中的 {days} 天）} other {}}",
  "bill.line.burst": "超出 commit 的 burst {over} Mbps（95th {p95} Mbps）× {rate, money}{partial, select, yes {（{month} 天中的 {days} 天）} other {}}",
  "bill.line.credit": "SLA 抵扣：{reason}",
  "credit.outage": "{n, plural, other {# 個中斷日}}",
  "gameOver.cash": "現金連續 {days} 天低於零",
  "mail.bankrupt.subject": "我們破產了",
  "mail.bankrupt.body": `我們的現金已連續 {days} 天低於零，銀行已收回貸款。
公司正在進行清算。感謝你為這張網路所做的一切。

董事會`,
  "item.cable": "{fibre} 跳線，{m} m",
  "mail.order.line": "  {qty} × {item}",
  "mail.order.subject": "訂單 {order} 已到貨",
  "mail.order.body": `您好：

您的訂單 {order} 已於今天送達 {dc} 資料中心庫存：

{lines, lines}

感謝您的惠顧。
`,
  "mail.rh.doneSubject": "遠端協助 {ticket}：已完成",
  "mail.rh.failedSubject": "遠端協助 {ticket}：失敗",
  "mail.rh.doneBody": `您好：

您的遠端協助工單 {ticket}（{action}）已依要求完成。

City1 Datacenter NOC
`,
  "mail.rh.failedBody": `您好：

您的遠端協助工單 {ticket}（{action}）無法完成：{error}。

City1 Datacenter NOC
`,
  "dc.action.install": "將 {model} 以 {dev} 為名安裝在 {rack} U{u}",
  "dc.action.insertOptic": "將 {optic} 插入 {dev} {port}",
  "dc.action.removeOptic": "從 {dev} {port} 拔除 optic",
  "dc.action.cable": "將 {a} 接到 {b}",
  "dc.action.uncable": "拆除線纜 {cable}",
  "dc.action.power": "將 {dev} PSU {psu} 接到供電路 {feed}",
  "dc.action.unpower": "將 {dev} PSU {psu} 斷開",
  "dc.action.crossConnect": "將 cross-connect {xc} 移到 {panel} port {port}",
  "dc.action.resetFeed": "重設 {rack} 的供電路 {feed}",
  "dc.end.port": "{dev} {port}",
  "dc.end.panel": "{panel} port {port}",
  "dc.end.xc": "cross-connect {xc}",
};
