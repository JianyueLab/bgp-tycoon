/** M7 Task 2, the acquisition deal (game `deal/`): mail, the due-diligence and offer form, loans in Finance, errors. */
export const deal = {
  "mail.deal.start.subject": "Due diligence: {name}",
  "mail.deal.start.body": `Hello,

The board has agreed that we look at buying {name} (AS{asn}). Before we name a price we do our due diligence: their
data room is open in the Browser (financials, customer list, contracts, network diagram), and their routers take a
read-only login.

Their numbers as they state them:

  Customers:          {customers}
  Revenue a month:    {revenue, money}
  Costs a month:      {costs, money}
  Margin a month:     {margin, money}

We value a business like theirs at {months} months of margin: {base, money}. They ask {ask, money}.

Every real problem you find comes off what we pay; claims they can disprove make them harder to deal with. Tick what
you found in the report below and add a note for each. Once it is filed, you can make an offer.`,
  "mail.deal.report.subject": "Re: Due diligence: {name}",
  "mail.deal.report.body": `Thank you for the report.

{found, plural, =0 {None of the findings holds up.} one {One finding holds up.} other {# findings hold up.}} {wrong, plural, =0 {} one {One we could not substantiate; the seller will push back on it.} other {# we could not substantiate; the seller will push back on them.}}

  Valuation:             {base, money}
  Problems found:       -{discount, money}
  Fair price for us:     {fair, money}
  Their asking price:    {ask, money}

Report score: {score} of 100.

Make an offer below. They answer each one, and they will not go more than {rounds} rounds. The bank lends part of
the price; the rest is cash.`,
  "mail.deal.counter.subject": "Re: Your offer for {name}",
  "mail.deal.counter.body": `Dear Sirs,

Thank you for your offer of {offer, money}, which we cannot accept. We would sell for {counter, money}.

This is round {round} of {rounds}.`,
  "mail.deal.walk.subject": "Re: Your offer for {name}",
  "mail.deal.walk.body": `Dear Sirs,

{last, select, yes {We have not been able to agree after several rounds, and your offer of {offer, money} does not change that.} other {Your offer of {offer, money} is so far from the value of our company that we see no point in going on.}}
We are breaking off the talks. We may be ready to talk again from day {day}.`,
  "mail.deal.accept.subject": "Re: Your offer for {name}: accepted",
  "mail.deal.accept.body": `Dear Sirs,

We accept your offer of {price, money}. Our lawyers will send the papers for signature today.`,
  "mail.deal.reopen.subject": "{name}: talks",
  "mail.deal.reopen.body": `Dear Sirs,

We are ready to talk again about the sale of {name}. Our asking price is {ask, money}. As before, we will go up to {rounds} rounds.`,
  "mail.deal.closed.subject": "{name} is ours",
  "mail.deal.closed.body": `Hello,

We signed today: {name} is ours for {price, money}.

  Paid in cash:      {cash, money}
  {loan, plural, =0 {No bank loan.} other {Bank loan {id}:  {loan, money} at {rate}% a year, interest monthly, due in {months} months; repay early at no cost in Finance.}}

{customers, plural, one {One customer contract} other {# customer contracts}} and {suppliers, plural, =0 {no supplier contract} one {one supplier contract} other {# supplier contracts}} moved to us; we bill and pay them from today
(about {revenue, money} a month of revenue). They are in Finance under Contracts.`,
  "mail.deal.missed.subject": "{name}: what we found after the takeover",
  "mail.deal.missed.body": `Hi,

Now that their network is ours, I went through everything again. {n, plural, =0 {Your report caught every real problem. Nicely done.} other {Your report missed these, and we paid for them in the price:

{lines, lines}

That is about {cost, money} we could have kept. Next time, go through every router and every contract.}}`,
  "mail.deal.missed.line": "  - {what}: {subject} ({impact, money})",

  "deal.finding.no-import-filter": "A customer BGP session has no import filter",
  "deal.finding.stale-static": "Stale static routes",
  "deal.finding.missing-roa": "Prefixes without a ROA",
  "deal.finding.single-upstream": "A single upstream (no transit redundancy)",
  "deal.finding.expiring-contract": "A large customer contract ends soon",
  "deal.finding.no-prefix-limit": "eBGP sessions without a prefix limit",
  "deal.finding.stale-irr": "Missing or wrong IRR route objects",
  "deal.finding.overdue-invoices": "Customers behind on their invoices",

  "ledger.deal.purchase": "Purchase of {name}",
  "ledger.loan.drawn": "Loan {id} drawn",
  "ledger.loan.interest": "Interest on loan {id}",
  "ledger.acq.staff": "{name} staff",
  "ledger.loan.repaid": "Loan {id} repaid",

  "error.deal.none": "no acquisition is under way",
  "error.deal.reported": "the due-diligence report has been filed already",
  "error.deal.noReport": "file the due-diligence report first",
  "error.deal.closed": "the deal has closed",
  "error.deal.walked": "the seller has broken off the talks until day {day}",
  "error.deal.price": "the offer must be a whole number of dollars above zero",
  "error.deal.financing": "cash and loan must be whole dollars that add up to the offer",
  "error.deal.loanShare": "the bank lends at most {share}% of the price: {max, money}",
  "error.deal.cash": "not enough cash: {cash, money} available",
  "error.deal.capex": "an offer of {total, money} is above the board's capex limit of {limit, money}: ask the board to approve the price first",
  "deal.capex.limit": "The board's capex limit is {limit, money}: a higher price needs its approval.{approved, select, none {} other { Approved up to {amount, money}.}}",
  "deal.capex.ask": "Ask the board to approve {price, money}",
  "deal.capex.reason": "Acquisition of {name}",
  "deal.capex.sent": "Capex request {id} sent; the board answers on day {day}.",
  "error.loan.none": "no loan {id}",
  "error.loan.repaid": "loan {id} is repaid already",
  "error.loan.amount": "repay a whole number of dollars, at most the balance of {balance, money}",
  "error.loan.cash": "not enough cash for the repayment and the interest owed",

  "deal.form": "Acquisition",
  "deal.none": "No acquisition is under way.",
  "deal.summary": "{name} (AS{asn}): {customers} customers, revenue {revenue, money} and costs {costs, money} a month.",
  "deal.valuation": "Valuation",
  "deal.margin": "Margin a month",
  "deal.base": "Valuation ({months} months of margin)",
  "deal.discount": "Problems found",
  "deal.fair": "Fair price for us",
  "deal.ask": "Their asking price",
  "deal.report": "Due-diligence report",
  "deal.note": "Note",
  "deal.file": "File the report",
  "deal.filed": "Report filed: {found} findings hold up, {wrong} do not; score {score} of 100.",
  "deal.offer": "Offer",
  "deal.price": "Price",
  "deal.cash": "Cash",
  "deal.loan": "Bank loan",
  "deal.loanTerms": "The bank lends up to {share}% of the price at {rate}% a year, due in {months} months. Cash today: {cash, money}.",
  "deal.send": "Send the offer",
  "deal.acceptAsk": "Offer their price, {ask, money}",
  "deal.rounds": "Rounds",
  "deal.roundRow": "Day {day}: offered {offer, money} ({cash, money} cash, {loan, money} loan) — {answer, select, accept {accepted} counter {they asked {counter, money}} other {they walked away}}",
  "deal.roundsLeft": "{n, plural, one {One round left.} other {# rounds left.}}",
  "deal.walked": "The seller broke off the talks. They may talk again from day {day}.",
  "deal.closed": "Bought on day {day} for {price, money}.",
  "deal.sent": "Offer sent: {answer, select, accept {accepted} counter {they ask {counter, money}} other {they walked away}}.",

  "finance.tab.loans": "Loans",
  "finance.noLoans": "No loans.",
  "finance.loan": "Loan",
  "finance.principal": "Borrowed",
  "finance.balance": "Balance",
  "finance.loanRate": "Rate",
  "finance.loanRatePct": "{rate}% a year",
  "finance.loanDue": "Due",
  "finance.interestPaid": "Interest paid",
  "finance.repay": "Repay",
  "finance.repayAmount": "Amount to repay on {id}",
  "finance.repaid": "Repaid on day {day}",
  "finance.repayDone": "Repaid {amount, money} of {id}.",
  "finance.loanNote": "Interest is paid on the first day of every month on what is still owed; the balance is repaid on its due day unless you repay earlier, at no extra cost.",
} as const;
