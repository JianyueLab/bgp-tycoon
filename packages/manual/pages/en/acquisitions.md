---
title: Buying a company
section: Business
order: 9
topics: acquisition, valuation, loan
---
In chapter 7 your company buys a small regional ISP. The finance lead's mail opens the deal: it has the company's own numbers, what we think it is worth and what the seller asks. The form under that mail (and under every later mail about the deal) takes you through due diligence, the offer and the closing.

## Due diligence {#due-diligence}

Before you name a price, find out what you are buying. The seller's data room is open in the [Browser](app-browser.md): financials, the customer list, contracts and a network diagram. Their routers take a read-only login from the [Terminal](app-terminal.md): you can look at everything and change nothing.

Look for problems that cost money after the takeover:

|Finding|Where to look|
|---|---|
|A customer BGP session has no import filter|The router configuration: a customer neighbor with no import policy accepts anything the customer sends (see [Route leaks](leaks.md)).|
|Stale static routes|Static routes to customers that are gone, or to next hops nobody answers on.|
|Prefixes without a ROA|Their prefixes against the ROAs in the [RIR portal](registry.md).|
|A single upstream|One transit session on one router: no redundancy.|
|A large customer contract ends soon|The contracts in the data room: end dates within three months.|
|eBGP sessions without a prefix limit|The neighbors' families in the configuration.|
|Missing or wrong IRR route objects|Route objects in the RIR portal against the prefixes and origin AS.|
|Customers behind on their invoices|The financials: receivables overdue.|

Not every company has every problem. Tick only what you found.

## The report {#the-report}

Tick each finding in the report and add a note on where you saw it; the notes are kept with the report and not graded. **File the report** grades it at once against what is really wrong with the company:

- A finding that holds up takes its cost off the fair price.
- A finding that does not hold up gains nothing, and the seller, who can disprove it, holds out for more.
- A problem you missed is still there: you pay for it in the price. After the closing, the CTO's mail lists what the report missed and what it cost.

The score counts each of the eight findings that you ticked when the company has it, or left unticked when it does not. A report can be filed once.

## Valuation {#valuation}

A company like this is worth 12 months of its monthly margin (revenue less costs), to the nearest thousand dollars. The fair price for us is that valuation less the cost of the problems the report found. The seller's opening ask is the valuation plus a premium of 5 to 15%; it does not discount its own problems.

|Example|Amount|
|---|---|
|Revenue a month|$12,000|
|Costs a month|$7,000|
|Margin a month|$5,000|
|Valuation (12 months)|$60,000|
|Problems found (two)|-$6,000|
|Fair price for us|$54,000|

## Offers {#offers}

Once the report is filed, the form takes an offer: a price, and how much of it the bank lends (the rest is cash). The seller answers at once, by mail:

- **Accepts** an offer at or above its asking price, and may accept one above the lowest price it will take. That lowest price is near the fair price your report justifies, higher for each finding that did not hold up.
- **Counters** with a price between your offer and its ask; its counter becomes its new ask. **Offer their price** accepts it.
- **Walks away** from an offer far below its lowest price, and from the third offer of an approach if that one is still too low: it does not counter the last round.

After walking away, the seller will not talk for 28 days. Then it writes again with its last ask; the rounds start over, but its lowest price is 3% higher.

## Financing {#financing}

The bank lends up to 80% of the price at 9% a year. Interest is charged on the first day of each billing month for the days the money was owed; the balance is repaid automatically 36 months after the loan was drawn. In [Finance](app-finance.md), the **Loans** tab shows each loan's balance and the interest paid so far, and repays part or all of a loan early at no extra cost; the interest owed up to that day is paid with it.

The cash part must be in the bank on the day you offer. The price and the loan are capital: they are not revenue or costs in the profit and loss. The interest is a cost, and the forecast counts it.

After the first [board](board.md) meeting, the price is capex like any other purchase. If it is above the board's capex limit, the offer form says so and offers **Ask the board to approve** the price: that files a capex request for the acquisition, answered by mail in three working days. An approval covers any price up to its amount for 28 days; it is used by the offer the seller accepts. For an acquisition the board only checks that the company can pay the cash part, since the bank may lend the rest. Approvals for equipment orders do not count for the acquisition, nor the other way round.

## Closing {#closing}

An accepted offer closes the same day. The loan is drawn and the price paid. Every customer contract of the company becomes yours, with the months it has left, and is billed from that day like any other (see [Billing and bankruptcy](billing.md)); its supplier contracts, such as its transit, move to you as well. They are in Finance under **Contracts**. What happens to their network next is the rest of the chapter: see [Walkthrough - the acquisition](acquisition-migration.md). A customer contract bought this way renews on its old terms for another 12 months when it comes up.

The company's own costs come with it. Its site rack is rented at its colocation price, and its staff stay on the payroll, paid on the first day of each billing month as "<company> staff", until two billing months after the migration is done.
