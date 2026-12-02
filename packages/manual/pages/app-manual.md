---
title: Manual
section: Apps
order: 9
topics: manual
---
The Manual app shows this manual.

- **Contents** on the left lists the sections and their pages.
- **Search** finds pages that contain every word you type. Pages whose title or topics match come first; each result shows the first line that matches.
- Links between pages open the linked page, and **Back** returns to the page before.
- The **? Help** button in any window's title bar opens the Manual on that app's page.

The same pages are available in a router shell: `man <topic>` opens a page in the pager, and `<command> --help` prints a short summary. Each page lists its topics, and `man` accepts any of them. For example `man ospf` and `man bird-ospf` open different pages: the first explains OSPF, the second shows how to configure it. See [man](cmd-man.md).
