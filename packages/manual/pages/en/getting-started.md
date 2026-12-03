---
title: Getting started
section: Getting started
order: 1
topics: intro, desktop
---
You run a small network operator. You own one autonomous system, a block of IPv4 and IPv6 addresses, and routers in a datacenter. Your job is to connect the network to the Internet, keep it up, and grow it without running out of money.

The game looks like a desktop computer. Everything you do happens in apps on that desktop: you read mail, log in to routers from the [Terminal](app-terminal.md), edit configuration files with `vi` [right in the Terminal](app-editor.md), and look after the physical side in [DCIM](app-dcim.md).

## The desktop

The taskbar runs along the bottom. On the left, the raised **NetOS** button opens the Start menu. In the middle, each open window has a button: the pressed one is the focused window, and a click raises, minimises or restores it. On the right, the tray shows the game day, your cash, the alert light, the number of open todos and, in guided mode, a light bulb. The light is green when all is clear and red when an alert is firing; click it to open [Monitor](app-monitor.md) and see why. Click the todo count to open [Todo](app-todo.md).

The Start menu has your company name at the top. **Apps** opens apps: Terminal, Mail, Browser, DCIM, Monitor, [Map](app-map.md), Finance, [OKR](app-okr.md), [Board](board.md), Tickets, [Todo](app-todo.md), [IPAM](app-ipam.md), Catalogue, [Notes](app-notes.md), [Calendar](app-calendar.md), Manual and Settings. Below it are **New game**, **Saves**, **Settings** and **Help** (the Manual, guided mode and the desktop tour), then **End day** and **Skip days**. The everyday apps also have icons on the desktop: double-click one, or select it with the arrow keys and press Enter. The **? Help** button in a window's title bar opens that app's page in the Manual.

Windows can be dragged by their title bar, resized from the edges, minimised to the taskbar, maximised to fill the screen above the taskbar, and closed with the buttons at the right of the title bar. Alt+W closes the focused window. You can open several Terminal windows at once. The window layout is saved with your game.

## The working day

Time only moves when you end the day.

1. In the morning, new mail arrives and overnight results settle: deliveries, finished remote hands jobs, alerts and costs.
2. During the day you act freely. Typing commands, editing files and placing cables take no game time. Some things take working days: deliveries, remote hands and work done by other companies.
3. **End day** in the Start menu simulates the rest of the day: traffic, costs and events. Then the next morning starts.
4. **Skip days** ends days until something new happens, such as new mail. A critical alert also stops it.

Both ask first, listing anything still open (unread mail, firing alerts, tickets due, files unsaved in vim or nano); press Enter for OK or Escape to cancel. [Settings](app-settings.md) can turn the question off.

## Money

Cash goes down every day for rack rent. Transit and other contracts are billed once a month, and buying devices, optics, cables and remote hands costs money at the time you order. Keep an eye on the cash figure in the tray and on [Finance](app-finance.md): if cash stays below zero for 30 days in a row, the company is bankrupt. See [Transit](transit.md) for how network services are priced and [Billing and bankruptcy](billing.md) for how bills work.

## What to do first

Read your mail. The first messages tell you what is already in place and what the company wants from you next. When you need to configure a router, the [first upstream walkthrough](first-upstream.md) shows the usual steps, and [Adding a second router](second-router.md) covers the physical work that comes later. Stuck? In [guided mode](guided-mode.md) each of the CTO's project mails has a **Hint** button.

Every command in a router shell has a manual page. Type `man <topic>` in a router shell, for example `man birdc`, or run a command with `--help` for a short summary. The [Manual app](app-manual.md) shows the same pages with search and links.

## Faults and side stories

Once your network runs on its own, things start to break: optics, patches and power in your datacenter, and routers in other people's networks. Customers report what they see in [Tickets](app-tickets.md); [Troubleshooting faults](troubleshooting.md) shows how to find the cause.

Now and then someone you work with mails about something outside the company's plan: a customer with an odd problem, a colleague's change to undo, a datacenter observation. These side stories are optional. Each mail says what is wrong and by when. The story ends well when the network shows the problem solved, badly when the day passes first, and you can click **Decline** on its mail to leave it to someone else, which may cost a little goodwill. Only one runs at a time.
