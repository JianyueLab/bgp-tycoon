import type { deal as en } from "../en/deal.ts";

/** M7 Task 2, the acquisition deal (game `deal/`): mail, the due-diligence and offer form, loans in Finance, errors. */
export const deal: { readonly [K in keyof typeof en]: string } = {
  "mail.deal.start.subject": "盡職調查：{name}",
  "mail.deal.start.body": `你好：

董事會同意我們考慮收購 {name}（AS{asn}）。在出價之前，我們先做盡職調查：對方的資料室已在瀏覽器中開放（財務報表、客戶名單、合約、網路拓撲圖），對方的路由器也可以唯讀登入。

對方自己提供的數字：

  客戶：              {customers}
  每月營收：          {revenue, money}
  每月成本：          {costs, money}
  每月利潤：          {margin, money}

像他們這樣的公司，我們以 {months} 個月的利潤估值：{base, money}。對方開價 {ask, money}。

你找到的每一個真實問題都會從我們的出價中扣除；對方能駁倒的指控只會讓談判更難。請在下面的報告中勾選你的發現，並為每項寫一則備註。報告送出後，就可以出價了。`,
  "mail.deal.report.subject": "回覆：盡職調查：{name}",
  "mail.deal.report.body": `感謝你的報告。

{found, plural, =0 {沒有一項發現站得住腳。} other {有 # 項發現站得住腳。}}{wrong, plural, =0 {} other {有 # 項我們無法證實，賣方會就此反駁。}}

  估值：                 {base, money}
  發現的問題：          -{discount, money}
  對我們合理的價格：     {fair, money}
  對方開價：             {ask, money}

報告得分：{score} 分（滿分 100）。

請在下面出價。對方會逐一回覆，最多談 {rounds} 輪。銀行可以貸款支付部分價格，其餘用現金。`,
  "mail.deal.counter.subject": "回覆：貴方對 {name} 的出價",
  "mail.deal.counter.body": `您好：

感謝貴方 {offer, money} 的出價，我們無法接受。我們願以 {counter, money} 出售。

這是第 {round} 輪，共 {rounds} 輪。`,
  "mail.deal.walk.subject": "回覆：貴方對 {name} 的出價",
  "mail.deal.walk.body": `您好：

{last, select, yes {經過幾輪談判我們仍未能達成一致，貴方 {offer, money} 的出價也沒有改變這一點。} other {貴方 {offer, money} 的出價與本公司的價值相差太遠，我們認為沒有必要繼續談下去。}}
我們決定中止談判。從第 {day} 天起，我們也許願意再談。`,
  "mail.deal.accept.subject": "回覆：貴方對 {name} 的出價：接受",
  "mail.deal.accept.body": `您好：

我們接受貴方 {price, money} 的出價。我們的律師今天會把文件寄給貴方簽署。`,
  "mail.deal.reopen.subject": "{name}：重新談判",
  "mail.deal.reopen.body": `您好：

我們願意就出售 {name} 重新談判。我們的開價是 {ask, money}。和之前一樣，最多談 {rounds} 輪。`,
  "mail.deal.closed.subject": "{name} 歸我們了",
  "mail.deal.closed.body": `你好：

今天已簽約：我們以 {price, money} 收購了 {name}。

  現金支付：        {cash, money}
  {loan, plural, =0 {沒有銀行貸款。} other {銀行貸款 {id}：{loan, money}，年利率 {rate}%，每月付息，{months} 個月後到期；可在「財務」中提前還款，不另收費。}}

{customers, plural, other {# 份客戶合約}}和{suppliers, plural, =0 {0 份供應商合約} other {# 份供應商合約}}已轉到我們名下，從今天起由我們開立發票和付款（每月約 {revenue, money} 的營收）。它們在「財務」的「合約」中。`,
  "mail.deal.missed.subject": "{name}：接手之後發現的問題",
  "mail.deal.missed.body": `你好，

他們的網路現在歸我們了，我又從頭檢查了一遍。{n, plural, =0 {你的報告抓到了每一個真實問題。做得好。} other {你的報告漏掉了下面這些，我們為它們多付了錢：

{lines, lines}

本來大約可以省下 {cost, money}。下次請逐台路由器、逐份合約地檢查。}}`,
  "mail.deal.missed.line": "  - {what}：{subject}（{impact, money}）",

  "deal.finding.no-import-filter": "某個客戶的 BGP 會話沒有 import filter",
  "deal.finding.stale-static": "過時的靜態路由",
  "deal.finding.missing-roa": "有前綴沒有 ROA",
  "deal.finding.single-upstream": "只有一個上游（transit 沒有備援）",
  "deal.finding.expiring-contract": "一份大客戶合約即將到期",
  "deal.finding.no-prefix-limit": "eBGP 會話沒有 prefix limit",
  "deal.finding.stale-irr": "IRR route object 缺漏或錯誤",
  "deal.finding.overdue-invoices": "有客戶拖欠發票",

  "ledger.deal.purchase": "收購 {name}",
  "ledger.loan.drawn": "撥付貸款 {id}",
  "ledger.loan.interest": "貸款 {id} 利息",
  "ledger.acq.staff": "{name} 員工成本",
  "ledger.loan.repaid": "償還貸款 {id}",

  "error.deal.none": "目前沒有進行中的收購",
  "error.deal.reported": "盡職調查報告已經送出過了",
  "error.deal.noReport": "請先送出盡職調查報告",
  "error.deal.closed": "交易已經完成",
  "error.deal.walked": "賣方已中止談判，直到第 {day} 天",
  "error.deal.price": "出價必須是大於零的整數美元",
  "error.deal.financing": "現金和貸款必須是整數美元，且加起來等於出價",
  "error.deal.loanShare": "銀行最多貸出價格的 {share}%：{max, money}",
  "error.deal.cash": "現金不足：可用 {cash, money}",
  "error.deal.capex": "出價 {total, money} 超過董事會的資本支出上限 {limit, money}：請先申請董事會核准這個價格",
  "deal.capex.limit": "董事會的資本支出上限是 {limit, money}：更高的價格需要董事會核准。{approved, select, none {} other {已核准至 {amount, money}。}}",
  "deal.capex.ask": "申請董事會核准 {price, money}",
  "deal.capex.reason": "收購 {name}",
  "deal.capex.sent": "資本支出申請 {id} 已送出；董事會將在第 {day} 天回覆。",
  "error.loan.none": "沒有貸款 {id}",
  "error.loan.repaid": "貸款 {id} 已經還清",
  "error.loan.amount": "還款金額須為整數美元，且不超過餘額 {balance, money}",
  "error.loan.cash": "現金不足以支付還款和應付利息",

  "deal.form": "收購",
  "deal.none": "目前沒有進行中的收購。",
  "deal.summary": "{name}（AS{asn}）：{customers} 個客戶，每月營收 {revenue, money}，成本 {costs, money}。",
  "deal.valuation": "估值",
  "deal.margin": "每月利潤",
  "deal.base": "估值（{months} 個月的利潤）",
  "deal.discount": "發現的問題",
  "deal.fair": "對我們合理的價格",
  "deal.ask": "對方開價",
  "deal.report": "盡職調查報告",
  "deal.note": "備註",
  "deal.file": "送出報告",
  "deal.filed": "報告已送出：{found} 項發現成立，{wrong} 項不成立；得分 {score}（滿分 100）。",
  "deal.offer": "出價",
  "deal.price": "價格",
  "deal.cash": "現金",
  "deal.loan": "銀行貸款",
  "deal.loanTerms": "銀行最多貸出價格的 {share}%，年利率 {rate}%，{months} 個月後到期。今天的現金：{cash, money}。",
  "deal.send": "送出出價",
  "deal.acceptAsk": "照對方開價出價：{ask, money}",
  "deal.rounds": "談判輪次",
  "deal.roundRow": "第 {day} 天：出價 {offer, money}（現金 {cash, money}，貸款 {loan, money}）— {answer, select, accept {已接受} counter {對方開價 {counter, money}} other {對方中止了談判}}",
  "deal.roundsLeft": "還剩 {n} 輪。",
  "deal.walked": "賣方中止了談判。從第 {day} 天起，對方也許願意再談。",
  "deal.closed": "第 {day} 天以 {price, money} 收購。",
  "deal.sent": "出價已送出：{answer, select, accept {已接受} counter {對方開價 {counter, money}} other {對方中止了談判}}。",

  "finance.tab.loans": "貸款",
  "finance.noLoans": "沒有貸款。",
  "finance.loan": "貸款",
  "finance.principal": "借款額",
  "finance.balance": "餘額",
  "finance.loanRate": "利率",
  "finance.loanRatePct": "年利率 {rate}%",
  "finance.loanDue": "到期",
  "finance.interestPaid": "已付利息",
  "finance.repay": "還款",
  "finance.repayAmount": "{id} 的還款金額",
  "finance.repaid": "第 {day} 天已還清",
  "finance.repayDone": "已償還 {id} 的 {amount, money}。",
  "finance.loanNote": "每月第一天依未還餘額支付利息；餘額在到期日償還，也可以提前還款，不另收費。",
};
