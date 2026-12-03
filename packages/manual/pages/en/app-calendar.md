---
title: Calendar
section: Apps
order: 15
topics: calendar, reminder
---
The Calendar app shows the game calendar a month at a time: what is due, what ends and what is planned, worked out from the state of the game, plus reminders you set yourself. Open it from Start → Apps → Calendar.

## The game calendar

Day 1 is a Monday. Monday to Friday are working days; Saturdays and Sundays are not, and SLAs, delivery dates and replies count working days only. The calendar is split into billing months of exactly four weeks (28 days), so every month starts on a Monday: month 1 is days 1–28, month 2 days 29–56, and so on. Three months make a quarter of 84 days; see [OKR](app-okr.md#quarters).

The title bar of the month shows the month, its quarter and its days. **◀** and **▶** move a month back or forward; **Today** returns to today's month. Weekend days are shaded, today has a blue frame and past days have grey numbers.

## Events

Each day lists what the game knows about it. Nothing here is a separate schedule: an event moves or disappears when the thing it comes from changes.

|Event|On the day|
|---|---|
|Bill day|the first day of each month, when last month's invoices and bills are issued; see [Billing](billing.md)|
|Quarter end|the last day of a quarter; the CTO grades it and sets new objectives the next morning|
|Contract end|the last day of a contract's term, customer or supplier|
|Delivery|a customer's delivery date while the service is not live yet, and an order arriving at a datacenter|
|Maintenance|a planned PDU feed maintenance in one of your racks, or an upstream's maintenance taking its port down|
|Ticket deadline|the SLA date of an open service ticket ([Tickets](app-tickets.md#sla)), a remote hands job, and the day an upstream or customer answers your ticket|
|Side story|the last working day to finish a side story you have accepted; see [Faults and side stories](getting-started.md#faults-and-side-stories)|

A day cell shows the first two events by kind and how many more there are. Finished work drops out: a resolved ticket, a delivered order or an ended side story no longer has a deadline.

## Day details

Click a day to see everything on it, with the full text of each event, whether it is a working day, and its reminders.

## Reminders

On today or any later day, type a note and press **Add reminder**. A reminder is saved with the game and shows in the day's cell and details; **Delete** removes it. Notes are up to 120 characters. Past days take no new reminders.

On the morning a reminder falls due, a calendar icon appears in the system tray with a note listing today's reminders. Click either to open Calendar on today. Closing the note keeps the icon; the note comes back when you add another reminder for today. A reminder also stops **Skip days** on its morning, as new mail and critical alerts do.
