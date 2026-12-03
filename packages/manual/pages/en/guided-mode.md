---
title: Guided mode and the desktop tour
section: Getting started
order: 4
topics: guided, hints, tour
---
New players get two kinds of help: hints on the CTO's project mail, and a short tour of the desktop.

## Guided mode

Guided mode is on when a new game starts. Turn it off or on again from **NetOS → Help → Guided mode** on the taskbar; the choice is saved with the game. While it is on, a light bulb shows in the tray.

While it is on, every story message (the mails that start a step of the CTO's projects, from the first upstream to the first customer) shows a **Hint** button under its text. Each press reveals one more level:

1. **Approach**: what to do, in which app, and how to check it worked.
2. **Manual pages**: links to the pages that explain it. They open in the [Manual](app-manual.md).
3. **Reference configuration**: a working configuration for this step, with the addresses of your game. Type it in, or compare it with yours.

Levels stay revealed: the message keeps showing them. Opening level 3 is counted on the [OKR](app-okr.md) page, once per step, without any penalty. With guided mode off the buttons and revealed hints are hidden.

A reference configuration shows files as `# br1: /etc/systemd/network/30-eth3.network` followed by the whole file, and additions as `# br1: add to /etc/bird/bird.conf`. Steps done in apps (Catalogue, DCIM, the RIR portal) are written as short instructions.

## The desktop tour

The first time you open the game a row of bubbles points at the **NetOS** Start button, the **Apps** submenu, Mail, Terminal, DCIM, the desktop icons, the tray and **End day**. **Next** and **Back** move through it; **Skip tour** or Escape ends it. It does not come back on its own once you have finished or skipped it (this browser remembers it in its settings). **NetOS → Help → Desktop tour** shows it again.

## Help menu

|Item|What it does|
|---|---|
|Manual|Opens the Manual on [Getting started](getting-started.md)|
|Guided mode|Turns hints on story mail on or off|
|Desktop tour|Shows the tour again|
