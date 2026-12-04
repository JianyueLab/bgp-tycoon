---
title: Finance
section: Apps
order: 11
topics: finance, ledger, forecast
---
Finance shows where your money goes and where it comes from. Its figures update as days end.

## Tabs

- **Overview:** your cash, the count of consecutive days below zero out of 30, and the monthly profit and loss: revenue, costs and net for each billing month so far, newest first. Bills count in the month of the service they charge for. Opening capital is not revenue.
- **Bills:** every invoice you sent to a customer and every bill a supplier sent you, newest first, with the month, the 95th percentile and the total. **Details** shows a bill's lines: commit, burst, SLA credits.
- **Contracts:** customers and suppliers, with port speed, commit, commit and burst rates, the 95th percentile on the latest bill, the term and the status: pending until delivered, live from the first billed day, or ended. Late deliveries and outage days are shown too.
- **Forecast:** this month and the next two: expected revenue, costs, net and the cash you will have after each month's bills are paid. It counts each contract at its commit plus burst at the 95th percentile of the last 28 days, and the daily costs such as rack rent.
- **Loans:** each bank loan with what was borrowed, the balance, the rate, the due day and the interest paid so far. **Repay** pays back part or all of a loan early, at no extra cost. See [Buying a company](acquisitions.md#financing).
- **Ledger:** every payment in and out, newest first.

A month in the game is 28 days, so it always starts on a Monday: month 1 is days 1 to 28, month 2 days 29 to 56, and so on. Bills for a month are issued on the first day of the next one.

Supplier contracts that came with an acquisition have a **Give notice** button under Contracts. Notice stops the automatic renewal: the contract runs to its last day, and the day after, the supplier ceases its cross-connect.

## Bankruptcy

When cash is below zero the Overview shows a red warning with the number of days left. After 30 consecutive mornings below zero the company is bankrupt. See [Billing and bankruptcy](billing.md#bankruptcy).
