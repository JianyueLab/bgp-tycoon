/** Ledger and bill labels, the bankruptcy, orders and remote hands (game `finance/`, `physical.ts`, `day.ts`). */
export const ledger = {
  "ledger.opening": "初始资本",
  "ledger.rackRent": "机柜租金，{rack}",
  "ledger.order": "订单 {order}",
  "ledger.remoteHands": "远程协助 {ticket}，{dc}",
  "ledger.rirFee": "RIR 年度会员费",
  "ledger.invoice": "发票 {bill}：{name}，第 {month} 月",
  "ledger.bill": "账单 {bill}：{name}，第 {month} 月",
  "ledger.latePenalty": "逾期交付违约金：{name}",
  "ledger.capital": "注资：Q{quarter} OKR 评级 {grade}",
  "ledger.budgetCut": "削减预算：Q{quarter} OKR 评级 {grade}",
  "bill.line.commit": "Commit {mbps} Mbps × {rate, money}{partial, select, yes {（{month} 天中的 {days} 天）} other {}}",
  "bill.line.burst": "Burst 超出 commit {over} Mbps（95th {p95} Mbps）× {rate, money}{partial, select, yes {（{month} 天中的 {days} 天）} other {}}",
  "bill.line.credit": "SLA 补偿：{reason}",
  "credit.outage": "{n, plural, one {中断 # 天} other {中断 # 天}}",
  "gameOver.cash": "现金连续 {days} 天低于零",
  "mail.bankrupt.subject": "我们破产了",
  "mail.bankrupt.body": `我们的现金已连续 {days} 天低于零，银行已收回贷款。
公司即将清算。感谢你为这张网络所做的一切。

董事会`,
  "item.cable": "{fibre} 跳线，{m} m",
  "mail.order.line": "  {qty} × {item}",
  "mail.order.subject": "订单 {order} 已送达",
  "mail.order.body": `您好：

您的订单 {order} 已于今天送达 {dc} 数据中心库存：

{lines, lines}

感谢惠顾。
`,
  "mail.rh.doneSubject": "远程协助 {ticket}：已完成",
  "mail.rh.failedSubject": "远程协助 {ticket}：失败",
  "mail.rh.doneBody": `您好：

您的远程协助工单 {ticket}（{action}）已按要求完成。`,
  "mail.rh.failedBody": `您好：

您的远程协助工单 {ticket}（{action}）未能完成：{error}。`,
  "dc.action.install": "把 {model} 作为 {dev} 安装到 {rack} U{u}",
  "dc.action.uninstall": "把 {dev} 从机柜取下",
  "dc.action.insertOptic": "把 {optic} 插入 {dev} {port}",
  "dc.action.removeOptic": "从 {dev} {port} 拔出光模块",
  "dc.action.cable": "把 {a} 接到 {b}",
  "dc.action.uncable": "拆除线缆 {cable}",
  "dc.action.power": "把 {dev} PSU {psu} 接到供电路 {feed}",
  "dc.action.unpower": "断开 {dev} PSU {psu} 的供电",
  "dc.action.crossConnect": "把 cross-connect {xc} 移到 {panel} 端口 {port}",
  "dc.action.resetFeed": "复位 {rack} 的供电路 {feed}",
  "dc.end.port": "{dev} {port}",
  "dc.end.panel": "{panel} 端口 {port}",
  "dc.end.xc": "cross-connect {xc}",
} as const;
