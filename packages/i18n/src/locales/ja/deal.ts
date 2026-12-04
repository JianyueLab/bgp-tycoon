import type { deal as en } from "../en/deal.ts";

/** M7 Task 2, the acquisition deal (game `deal/`): mail, the due-diligence and offer form, loans in Finance, errors. */
export const deal: { readonly [K in keyof typeof en]: string } = {
  "mail.deal.start.subject": "デューデリジェンス：{name}",
  "mail.deal.start.body": `お疲れさまです。

取締役会は、{name}（AS{asn}）の買収を検討することに同意しました。価格を提示する前に、デューデリジェンスを行います。先方のデータルームがブラウザーで開いています（財務諸表、顧客リスト、契約、ネットワーク構成図）。先方のルーターにも読み取り専用でログインできます。

先方が示している数字です：

  顧客：              {customers}
  月間売上：          {revenue, money}
  月間コスト：        {costs, money}
  月間利益：          {margin, money}

このような会社は、利益の {months} か月分で評価します：{base, money}。先方の希望価格は {ask, money} です。

見つけた本当の問題は、どれも支払う価格から差し引かれます。先方が反証できる指摘は、交渉を難しくするだけです。見つけたものを下のレポートでチェックし、それぞれにメモを付けてください。提出すれば、価格を提示できます。`,
  "mail.deal.report.subject": "Re: デューデリジェンス：{name}",
  "mail.deal.report.body": `レポートをありがとうございます。

{found, plural, =0 {裏付けの取れた指摘はありませんでした。} other {# 件の指摘に裏付けが取れました。}}{wrong, plural, =0 {} other {# 件は裏付けが取れず、売り手はそこを突いてくるでしょう。}}

  企業価値：             {base, money}
  見つかった問題：      -{discount, money}
  当社にとっての適正価格：{fair, money}
  先方の希望価格：       {ask, money}

レポートの得点：100 点中 {score} 点。

下で価格を提示してください。先方は 1 回ずつ回答し、交渉は最大 {rounds} 回までです。価格の一部は銀行の融資で、残りは現金で支払います。`,
  "mail.deal.counter.subject": "Re: {name} に関するご提示",
  "mail.deal.counter.body": `拝啓

{offer, money} のご提示をありがとうございます。残念ながらお受けできません。当社は {counter, money} であれば売却いたします。

これは {rounds} 回中 {round} 回目です。`,
  "mail.deal.walk.subject": "Re: {name} に関するご提示",
  "mail.deal.walk.body": `拝啓

{last, select, yes {数回の交渉でも合意に至らず、{offer, money} のご提示でもそれは変わりませんでした。} other {{offer, money} のご提示は当社の価値からあまりにかけ離れており、交渉を続ける意味はないと考えます。}}
交渉を打ち切らせていただきます。{day} 日目以降であれば、改めてお話しできるかもしれません。`,
  "mail.deal.accept.subject": "Re: {name} に関するご提示：承諾",
  "mail.deal.accept.body": `拝啓

{price, money} のご提示をお受けいたします。本日、弁護士より署名用の書類をお送りします。`,
  "mail.deal.reopen.subject": "{name}：交渉再開",
  "mail.deal.reopen.body": `拝啓

{name} の売却について、改めてお話しする用意があります。希望価格は {ask, money} です。前回と同じく、交渉は最大 {rounds} 回までといたします。`,
  "mail.deal.closed.subject": "{name} の買収が完了しました",
  "mail.deal.closed.body": `お疲れさまです。

本日署名しました。{name} を {price, money} で買収しました。

  現金での支払い：  {cash, money}
  {loan, plural, =0 {銀行融資はありません。} other {銀行融資 {id}：{loan, money}、年利 {rate}%、利息は毎月、{months} か月後に返済期日。財務アプリから追加費用なしで繰り上げ返済できます。}}

顧客契約 {customers} 件と仕入先契約 {suppliers} 件が当社に移りました。本日から当社が請求し、支払います（月におよそ {revenue, money} の売上）。財務アプリの「契約」にあります。`,
  "mail.deal.missed.subject": "{name}：買収後にわかったこと",
  "mail.deal.missed.body": `お疲れさまです。

先方のネットワークが当社のものになったので、もう一度すべて見直しました。{n, plural, =0 {レポートは本当の問題をすべて押さえていました。お見事です。} other {レポートはこれらを見落としていて、その分を価格で払ってしまいました：

{lines, lines}

およそ {cost, money} を節約できたはずです。次回は、ルーターと契約を 1 つずつすべて確認してください。}}`,
  "mail.deal.missed.line": "  - {what}：{subject}（{impact, money}）",

  "deal.finding.no-import-filter": "import filter のない顧客の BGP セッションがある",
  "deal.finding.stale-static": "古いスタティックルート",
  "deal.finding.missing-roa": "ROA のないプレフィックスがある",
  "deal.finding.single-upstream": "上流が 1 社だけ（transit の冗長性がない）",
  "deal.finding.expiring-contract": "大口顧客の契約がまもなく終了する",
  "deal.finding.no-prefix-limit": "prefix limit のない eBGP セッション",
  "deal.finding.stale-irr": "IRR の route object がない、または誤っている",
  "deal.finding.overdue-invoices": "請求書の支払いが遅れている顧客がいる",

  "ledger.deal.purchase": "{name} の買収",
  "ledger.loan.drawn": "融資 {id} の実行",
  "ledger.loan.interest": "融資 {id} の利息",
  "ledger.acq.staff": "{name} の人件費",
  "ledger.loan.repaid": "融資 {id} の返済",

  "error.deal.none": "進行中の買収はありません",
  "error.deal.reported": "デューデリジェンスのレポートは提出済みです",
  "error.deal.noReport": "先にデューデリジェンスのレポートを提出してください",
  "error.deal.closed": "取引は完了しています",
  "error.deal.walked": "売り手は {day} 日目まで交渉を打ち切っています",
  "error.deal.price": "提示額はゼロより大きい整数ドルにしてください",
  "error.deal.financing": "現金と融資は整数ドルで、合計が提示額と等しくなければなりません",
  "error.deal.loanShare": "銀行の融資は価格の {share}% まで：{max, money}",
  "error.deal.cash": "現金が足りません：利用可能額 {cash, money}",
  "error.deal.capex": "提示額 {total, money} は取締役会の設備投資の上限 {limit, money} を超えています。先に取締役会の承認を得てください",
  "deal.capex.limit": "取締役会の設備投資の上限は {limit, money} です。これを超える価格には承認が必要です。{approved, select, none {} other {{amount, money} まで承認済みです。}}",
  "deal.capex.ask": "{price, money} の承認を取締役会に申請",
  "deal.capex.reason": "{name} の買収",
  "deal.capex.sent": "設備投資の申請 {id} を送りました。取締役会は {day} 日目に回答します。",
  "error.loan.none": "融資 {id} はありません",
  "error.loan.repaid": "融資 {id} は返済済みです",
  "error.loan.amount": "返済額は整数ドルで、残高 {balance, money} 以下にしてください",
  "error.loan.cash": "返済額と未払い利息を払う現金が足りません",

  "deal.form": "買収",
  "deal.none": "進行中の買収はありません。",
  "deal.summary": "{name}（AS{asn}）：顧客 {customers} 社、月間売上 {revenue, money}、月間コスト {costs, money}。",
  "deal.valuation": "企業価値",
  "deal.margin": "月間利益",
  "deal.base": "企業価値（利益の {months} か月分）",
  "deal.discount": "見つかった問題",
  "deal.fair": "当社にとっての適正価格",
  "deal.ask": "先方の希望価格",
  "deal.report": "デューデリジェンスのレポート",
  "deal.note": "メモ",
  "deal.file": "レポートを提出",
  "deal.filed": "レポート提出済み：裏付けあり {found} 件、なし {wrong} 件、100 点中 {score} 点。",
  "deal.offer": "価格の提示",
  "deal.price": "価格",
  "deal.cash": "現金",
  "deal.loan": "銀行融資",
  "deal.loanTerms": "銀行は価格の {share}% まで、年利 {rate}%、{months} か月後返済で融資します。本日の現金：{cash, money}。",
  "deal.send": "提示を送る",
  "deal.acceptAsk": "先方の希望価格 {ask, money} で提示",
  "deal.rounds": "交渉の経過",
  "deal.roundRow": "{day} 日目：{offer, money} を提示（現金 {cash, money}、融資 {loan, money}）— {answer, select, accept {承諾} counter {先方は {counter, money} を要求} other {先方が交渉を打ち切り}}",
  "deal.roundsLeft": "残り {n} 回。",
  "deal.walked": "売り手は交渉を打ち切りました。{day} 日目以降に再開できるかもしれません。",
  "deal.closed": "{day} 日目に {price, money} で買収。",
  "deal.sent": "提示を送りました：{answer, select, accept {承諾} counter {先方は {counter, money} を要求} other {先方が交渉を打ち切り}}。",

  "finance.tab.loans": "融資",
  "finance.noLoans": "融資はありません。",
  "finance.loan": "融資",
  "finance.principal": "借入額",
  "finance.balance": "残高",
  "finance.loanRate": "金利",
  "finance.loanRatePct": "年利 {rate}%",
  "finance.loanDue": "返済期日",
  "finance.interestPaid": "支払済み利息",
  "finance.repay": "返済",
  "finance.repayAmount": "{id} の返済額",
  "finance.repaid": "{day} 日目に返済済み",
  "finance.repayDone": "{id} を {amount, money} 返済しました。",
  "finance.loanNote": "利息は毎月 1 日に未返済の残高に対して支払います。残高は返済期日に返済しますが、追加費用なしで繰り上げ返済もできます。",
};
