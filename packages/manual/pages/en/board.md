---
title: The board
section: Business
order: 11
topics: board, capex, endings, free-play
---
The board of directors owns the company. It meets once a year to review how the company is doing, and its mood decides how much you may spend on equipment without asking. After the last chapter it holds a final review that decides how the game ends. The **Board** app (Start → Apps) shows the board's mood, the capex limit, past meetings, your capex requests and your record.

## Meetings

The board meets every four quarters: on day 339, day 675, day 1011 and so on, the Wednesday after the CTO grades the quarter (see [OKR](app-okr.md)). A week before each meeting the finance lead mails the board pack: the figures as they stand, and how she expects the board to react. Whatever you fix before the meeting day still counts. On the day, the board mails the minutes: each figure with its rating, the board's mood, the capex limit until the next meeting and, if things went badly, a formal warning. Meetings are in the [Calendar](app-calendar.md).

## The review

The board rates six things as good, fair or poor:

|Figure|Measured over|Good|Poor|
|---|---|---|---|
|Revenue growth|the last 12 billed months, against the 12 before|10% or more, or the first revenue|no revenue, or less than the year before|
|Operating margin|the last 12 billed months|20% or more|below zero, or no revenue|
|Customer uptime and SLA|days since the last meeting|99.5% uptime or more and at most 2 SLA breaches|below 98%, or 6 breaches or more|
|Security incidents|days since the last meeting|no customer route leaks|3 leaks or more|
|OKR results|quarters graded since the last meeting|average B (A counts 3, B 2, C 1, D 0)|average below C|
|Reputation|today|70% or more|below 40%|

Operating margin leaves equipment purchases out, as the OKR gross margin does. Customer uptime counts the days your live customers had a working link; outages show in [Monitor](app-monitor.md) and in each contract in [Finance](app-finance.md). A route leak counts when a customer's leak got through because its import filter was missing; see [Route leaks](leaks.md). Without a live customer, uptime is fair (poor with 6 SLA breaches or more).

## Mood and capex limit

Each good rating counts +1 and each poor one −1. The total sets the board's mood, and the mood sets the capex limit until the next meeting:

|Score|Mood|Capex limit|
|---|---|---|
|3 or more|confident|none|
|0 to 2|neutral|$30,000|
|−1 or −2|concerned|$15,000|
|−3 or less|hostile|$5,000, and a formal warning|

There is no limit before the first meeting. The limit applies to one equipment order in the [Catalogue](app-catalogue.md): an order above it is refused until the board approves it.

## Capex requests

To buy more than the limit at once, send a capex request in the Board app: the amount in whole dollars and what it is for. The board answers by mail three working days later. It approves unless it is hostile or the company does not have the cash. An approval covers one order of up to the amount, placed within 28 days; the Board app shows which order used it. Only one request can wait for an answer at a time.

## Warnings

A hostile board issues a formal warning. If the next meeting is hostile too, the board replaces the CEO, and the new management lets you go: the game ends. A meeting that is not hostile clears the warning.

## Endings

When chapter 7 is done, the board holds its final review a week later, with a board pack before it as usual; regular meetings stop. The final review rates the same figures and picks the ending:

|Ending|When|
|---|---|
|IPO|the board is confident, revenue over the last 12 months is at least $150,000 and the operating margin at least 20%|
|Independent and profitable|the board is confident or neutral and the operating margin is above zero|
|Acquired by a larger carrier|the board is concerned, or the company does not make money; the buyer is your main upstream|
|CEO replaced|the board is hostile, or concerned after a formal warning at its last meeting|

Bankruptcy, 30 days in a row with cash below zero, can end the game at any time; see [Billing and bankruptcy](billing.md).

Each ending fills the screen with what happened and your record: days played, cash, revenue and operating margin over the last 12 months, customer uptime, customers live, reputation, every OKR grade, SLA breaches and route leaks, and the number of board meetings. The Board app shows the same record at any time.

## Free play

After any ending except bankruptcy you can **Continue in free play**: the days go on, your network and customers stay, and there are no more board meetings and no capex limit. **New game** starts over. After bankruptcy you can start a new game, load a save, or look around the desktop.
