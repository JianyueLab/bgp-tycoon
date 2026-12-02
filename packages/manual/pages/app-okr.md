---
title: OKR
section: Apps
order: 14
topics: okr, objectives, grade
---
The board runs the company on quarterly objectives and key results (OKRs). The OKR app shows this quarter's objectives with their progress, the grades of past quarters, and how many reference hints you have used.

## Quarters

A quarter is three billing months: 84 days, starting on a Monday. Quarter 1 (days 1–84) is onboarding and has no objectives. On the first morning of each later quarter the CTO mails two things: the grade of the quarter that just ended, and three new objectives.

Objectives are drawn from about sixteen templates and scaled to the size of the company. Only objectives that make sense today are drawn: no IX peering objective before you have a route server session to aim for, no customer objectives before the business has started. Examples:

|Objective|Done when|
|---|---|
|Sign N new customers|N customer contracts signed this quarter|
|Bring N customers live|N customers delivered (sessions up, billing started) this quarter|
|Both upstreams carry traffic|Monitor's latest sample shows traffic on links to both upstreams|
|At most N customer SLA breaches|no more than N service tickets breach their SLA this quarter|
|Gross margin of at least P%|revenue minus operating costs over revenue, for the quarter's billed months; see below|
|Every prefix has a ROA and a route object|each of your allocations has both, for your ASN; see [RIR and IRR](registry.md)|
|Zero security incidents|no route leak marks or security tickets this quarter|
|Add a dual-fed device|one more router racked with a PSU on each feed; see [Racks and power](dc-racks-power.md)|
|At least one IX peering session up|an Established session with an IX route server|
|Raise reputation to P%|your reputation reaches P% by the end of the quarter|
|Grow cash by $N, End the quarter with at least $N cash|measured on the morning of grading|
|Complete N project milestones|N more steps of the CTO's projects|

Progress is measured by the simulation, the same way the game checks story steps. It updates as you work and as days end.

## Gross margin

Gross margin counts operating money only: customer invoices as revenue; transit, rack rent, cross-connects, remote hands, IX ports and RIR fees as costs. Buying devices, optics and cables is a capital purchase (capex) and does not count against the margin, and neither does capital the board injects. Only months that have been billed count, so the margin appears from the second month of the quarter. [Finance](app-finance.md)'s P&L counts purchases as costs.

## Grades

The grade depends on how many of the three objectives are done on the first morning of the next quarter:

|Done|Grade|Budget|Reputation|
|---|---|---|---|
|3|A|+$20,000 capital|+5 points|
|2|B|+$10,000 capital|+2 points|
|1|C|no change|no change|
|0|D|−$10,000 cash|−5 points|

Capital is shown in Finance's ledger and is not revenue. Reputation affects how often customers enquire and how they answer your quotes; see [Quotes and contracts](sales.md).

## Hints

In [guided mode](guided-mode.md), story mail offers hints. The OKR app counts the reference configurations (level 3 hints) you have opened: this quarter and in the whole game. The count is shown and kept with each graded quarter. It never changes a grade.
