import type { deal as en } from "../en/deal.ts";

/** M7 Task 2, the acquisition deal (game `deal/`): mail, the due-diligence and offer form, loans in Finance, errors. */
export const deal: { readonly [K in keyof typeof en]: string } = {
  "mail.deal.start.subject": "尽职调查：{name}",
  "mail.deal.start.body": `你好：

董事会同意我们考虑收购 {name}（AS{asn}）。在出价之前，我们先做尽职调查：对方的数据室已在浏览器中开放（财务报表、客户名单、合同、网络拓扑图），对方的路由器也可以只读登录。

对方自己给出的数字：

  客户：              {customers}
  每月收入：          {revenue, money}
  每月成本：          {costs, money}
  每月利润：          {margin, money}

像他们这样的公司，我们按 {months} 个月的利润估值：{base, money}。对方要价 {ask, money}。

你找到的每一个真实问题都会从我们的出价中扣除；对方能驳倒的指控只会让谈判更难。请在下面的报告中勾选你的发现，并为每项写一条备注。报告提交后，就可以出价了。`,
  "mail.deal.report.subject": "回复：尽职调查：{name}",
  "mail.deal.report.body": `感谢你的报告。

{found, plural, =0 {没有一项发现站得住脚。} other {有 # 项发现站得住脚。}}{wrong, plural, =0 {} other {有 # 项我们无法证实，卖方会就此反驳。}}

  估值：                 {base, money}
  发现的问题：          -{discount, money}
  对我们合理的价格：     {fair, money}
  对方要价：             {ask, money}

报告得分：{score} 分（满分 100）。

请在下面出价。对方会逐一答复，最多谈 {rounds} 轮。银行可以贷款支付部分价格，其余用现金。`,
  "mail.deal.counter.subject": "回复：贵方对 {name} 的出价",
  "mail.deal.counter.body": `您好：

感谢贵方 {offer, money} 的出价，我们无法接受。我们愿以 {counter, money} 出售。

这是第 {round} 轮，共 {rounds} 轮。`,
  "mail.deal.walk.subject": "回复：贵方对 {name} 的出价",
  "mail.deal.walk.body": `您好：

{last, select, yes {经过几轮谈判我们仍未能达成一致，贵方 {offer, money} 的出价也没有改变这一点。} other {贵方 {offer, money} 的出价与我们公司的价值相差太远，我们认为没有必要继续谈下去。}}
我们决定中止谈判。从第 {day} 天起，我们也许愿意再谈。`,
  "mail.deal.accept.subject": "回复：贵方对 {name} 的出价：接受",
  "mail.deal.accept.body": `您好：

我们接受贵方 {price, money} 的出价。我们的律师今天会把文件发给贵方签署。`,
  "mail.deal.reopen.subject": "{name}：重新谈判",
  "mail.deal.reopen.body": `您好：

我们愿意就出售 {name} 重新谈判。我们的要价是 {ask, money}。和之前一样，最多谈 {rounds} 轮。`,
  "mail.deal.closed.subject": "{name} 归我们了",
  "mail.deal.closed.body": `你好：

今天已签约：我们以 {price, money} 收购了 {name}。

  现金支付：        {cash, money}
  {loan, plural, =0 {没有银行贷款。} other {银行贷款 {id}：{loan, money}，年利率 {rate}%，每月付息，{months} 个月后到期；可在“财务”中提前还款，不另收费。}}

{customers, plural, other {# 份客户合同}}和{suppliers, plural, =0 {0 份供应商合同} other {# 份供应商合同}}已转到我们名下，从今天起由我们开票和付款（每月约 {revenue, money} 的收入）。它们在“财务”的“合同”中。`,
  "mail.deal.missed.subject": "{name}：接手之后发现的问题",
  "mail.deal.missed.body": `你好，

他们的网络现在归我们了，我又从头检查了一遍。{n, plural, =0 {你的报告抓住了每一个真实问题。干得漂亮。} other {你的报告漏掉了下面这些，我们为它们多付了钱：

{lines, lines}

本来大约可以省下 {cost, money}。下次请逐台路由器、逐份合同地检查。}}`,
  "mail.deal.missed.line": "  - {what}：{subject}（{impact, money}）",

  "deal.finding.no-import-filter": "某个客户的 BGP 会话没有 import filter",
  "deal.finding.stale-static": "过时的静态路由",
  "deal.finding.missing-roa": "有前缀没有 ROA",
  "deal.finding.single-upstream": "只有一个上游（transit 没有冗余）",
  "deal.finding.expiring-contract": "一份大客户合同即将到期",
  "deal.finding.no-prefix-limit": "eBGP 会话没有 prefix limit",
  "deal.finding.stale-irr": "IRR route object 缺失或错误",
  "deal.finding.overdue-invoices": "有客户拖欠发票",

  "ledger.deal.purchase": "收购 {name}",
  "ledger.loan.drawn": "提取贷款 {id}",
  "ledger.loan.interest": "贷款 {id} 利息",
  "ledger.acq.staff": "{name} 员工成本",
  "ledger.loan.repaid": "偿还贷款 {id}",

  "error.deal.none": "目前没有进行中的收购",
  "error.deal.reported": "尽职调查报告已经提交过了",
  "error.deal.noReport": "请先提交尽职调查报告",
  "error.deal.closed": "交易已经完成",
  "error.deal.walked": "卖方已中止谈判，直到第 {day} 天",
  "error.deal.price": "出价必须是大于零的整数美元",
  "error.deal.financing": "现金和贷款必须是整数美元，且加起来等于出价",
  "error.deal.loanShare": "银行最多贷出价格的 {share}%：{max, money}",
  "error.deal.cash": "现金不足：可用 {cash, money}",
  "error.deal.capex": "出价 {total, money} 超过董事会的资本支出上限 {limit, money}：请先申请董事会批准这个价格",
  "deal.capex.limit": "董事会的资本支出上限是 {limit, money}：更高的价格需要董事会批准。{approved, select, none {} other {已批准至 {amount, money}。}}",
  "deal.capex.ask": "申请董事会批准 {price, money}",
  "deal.capex.reason": "收购 {name}",
  "deal.capex.sent": "资本支出申请 {id} 已发出；董事会将在第 {day} 天答复。",
  "error.loan.none": "没有贷款 {id}",
  "error.loan.repaid": "贷款 {id} 已经还清",
  "error.loan.amount": "还款金额须为整数美元，且不超过余额 {balance, money}",
  "error.loan.cash": "现金不足以支付还款和应付利息",

  "deal.form": "收购",
  "deal.none": "目前没有进行中的收购。",
  "deal.summary": "{name}（AS{asn}）：{customers} 个客户，每月收入 {revenue, money}，成本 {costs, money}。",
  "deal.valuation": "估值",
  "deal.margin": "每月利润",
  "deal.base": "估值（{months} 个月的利润）",
  "deal.discount": "发现的问题",
  "deal.fair": "对我们合理的价格",
  "deal.ask": "对方要价",
  "deal.report": "尽职调查报告",
  "deal.note": "备注",
  "deal.file": "提交报告",
  "deal.filed": "报告已提交：{found} 项发现成立，{wrong} 项不成立；得分 {score}（满分 100）。",
  "deal.offer": "出价",
  "deal.price": "价格",
  "deal.cash": "现金",
  "deal.loan": "银行贷款",
  "deal.loanTerms": "银行最多贷出价格的 {share}%，年利率 {rate}%，{months} 个月后到期。今天的现金：{cash, money}。",
  "deal.send": "发送出价",
  "deal.acceptAsk": "按对方要价出价：{ask, money}",
  "deal.rounds": "谈判轮次",
  "deal.roundRow": "第 {day} 天：出价 {offer, money}（现金 {cash, money}，贷款 {loan, money}）— {answer, select, accept {已接受} counter {对方要价 {counter, money}} other {对方中止了谈判}}",
  "deal.roundsLeft": "还剩 {n} 轮。",
  "deal.walked": "卖方中止了谈判。从第 {day} 天起，对方也许愿意再谈。",
  "deal.closed": "第 {day} 天以 {price, money} 收购。",
  "deal.sent": "出价已发送：{answer, select, accept {已接受} counter {对方要价 {counter, money}} other {对方中止了谈判}}。",

  "finance.tab.loans": "贷款",
  "finance.noLoans": "没有贷款。",
  "finance.loan": "贷款",
  "finance.principal": "借款额",
  "finance.balance": "余额",
  "finance.loanRate": "利率",
  "finance.loanRatePct": "年利率 {rate}%",
  "finance.loanDue": "到期",
  "finance.interestPaid": "已付利息",
  "finance.repay": "还款",
  "finance.repayAmount": "{id} 的还款金额",
  "finance.repaid": "第 {day} 天已还清",
  "finance.repayDone": "已偿还 {id} 的 {amount, money}。",
  "finance.loanNote": "每月第一天按未还余额支付利息；余额在到期日偿还，也可以提前还款，不另收费。",
};
