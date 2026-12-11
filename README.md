# BGP Tycoon

Play at https://play-bgp.jianyuelab.net. v3 (27.x) is a full rewrite: a pixel-art desktop OS in the
browser where you SSH into a Linux + BIRD router, write systemd-networkd and `bird.conf` files, and run a
small network business. Releases are listed in [CHANGELOG.md](CHANGELOG.md).

## Running

Requires Bun 1.4.5.

```bash
bun install
bun run dev      # Vite dev server, then open the URL it prints
bun run check    # type-check every package
bun run test
bun run build    # static site in packages/desktop/dist
```

The game is a static site with no server. The simulation runs in a Web Worker. Saves are kept in
the browser's IndexedDB (in memory for the tab when the browser has none), and settings in
`localStorage`.

## What M1 contains

You run `r1.city1` for a small company: AS64512, `203.0.113.0/24` and `2001:db8:100::/48`.
Story mail walks you through four jobs:

1. **Upstream A.** Bring up BGP with Upstream A (AS64600, cabled on `eth1`) over IPv4 and IPv6,
   and announce both prefixes.
2. **Traceroute.** Prove you are on the Internet with `traceroute 192.0.2.1`.
3. **Upstream B.** The next morning Upstream B (AS64700) is cabled on `eth2`. Bring up both
   sessions and keep A running.
4. **Prefer B.** Make outbound traffic leave through B by giving B's routes a higher
   `bgp_local_pref` than A's.

Each job ends when the network does what the mail asks; the game checks it after every
`networkctl reload`, `birdc configure` and End day. You configure everything by hand, as on a
real router:

- **systemd-networkd** files in `/etc/systemd/network/*.network`:
  - `[Match] Name=`
  - `[Network] Address=`
  - `[Link] MTUBytes=` (or `MTU=`)
  - `[Link] ActivationPolicy=`

  Apply them with `networkctl reload`.
- **BIRD 2** in `/etc/bird/bird.conf`. Apply it with `birdc configure`. The supported subset:
  - `router id` and `define`
  - `protocol device`, `direct`, `kernel`, `static`, `ospf v2/v3` and `bgp`
  - templates and channels
  - filters and functions made of `if … then …`, with `net ~`, `bgp_path ~`, communities and
    `source`, plus `bgp_local_pref`, `bgp_med`, prepend and community actions

  A config outside the subset is refused with a BIRD-style error that says what is not
  supported. A broken config is refused and the old one keeps running.
- **Tools:** `ip [-4|-6] [-br] addr|link|route`, `ping`, `traceroute`, `mtr`, `networkctl`,
  `systemctl status|reload|restart`, `birdc show protocols [all]|route [for X] [all]|ospf neighbors|status`.
  Also `ls`, `cat`, `cd`, `grep`, `head` and `tail` with pipes, `vi`, and `history`.

**The desktop:**

- Windows can be dragged, resized, maximised, minimised and closed.
- The menu bar shows the company, day and cash, and has New game, End day and Skip days. Skip days
  ends up to 30 days and stops at new mail or a critical alert. From M2 the **Apps** menu opens
  every app, and the alert light (green or red) opens Monitor.
- Apps: Terminal (tabs, history, Tab completion, vim and nano), Mail, Saves and Settings (UI scale 100–200%,
  font size 11–20 px). M2 adds DCIM, Monitor, Catalogue and Manual; M3 adds Browser, Finance and Tickets.

**Money:** every day costs $50 per rack in use (since M4; one rack in M1). Since M3, transit from A and B is billed monthly
instead of daily (see [What M3 contains](#what-m3-contains)).

**Saves:**

- The game autosaves to the `autosave` slot about a second after any change. It reopens from
  there on the next visit; a new game starts when there is no autosave. An autosave that no longer
  loads is kept as `autosave-broken-<time>` and a banner says so.
- New game asks first, then clears the autosave. Named slots are kept.
- Save and Load keep named slots, each with the window layout and settings.
- M2 changed the save format: an M1 save is refused (an M1 autosave is kept aside with the banner).

## What M2 contains

M2 adds the physical layer. Links exist because cables, optics and power say so: a link is up when
both ports are joined end to end through patch cables, patch panels and cross-connects, the optics
match in type, speed and fibre, both interfaces are configured and up, and both devices have power.
M1's links are real cables placed when the game starts, so M1 plays as before.

After M1 the CTO's mail walks you through five more jobs:

1. **Order r2.** In the Catalogue, order an `r-small` router, `SFP+-10G-LR` optics and single-mode
   patch cables. Orders arrive in the datacenter inventory after 3 working days.
2. **Rack it.** In DCIM, drag the router into Rack 2 and name it `r2`, connect one PSU to feed A and
   the other to feed B, insert optics, and cable r1 eth3 to r2 eth3 through patch panels p1 and p2.
3. **OSPF and iBGP.** Give r2 a loopback, address the r1–r2 link, run OSPF over eth3 and iBGP between
   the loopbacks with `next hop self`.
4. **Move Upstream B to r2.** The datacenter moves B's cross-connect to p2 port 1 (a remote hands
   ticket); you patch p2 port 1 to r2 eth2 and move the eth2 addresses and B sessions from r1 to r2.
   The technician lands it one port over. Monitor raises a LOS alert on r2 eth2; DCIM shows where
   the cross-connect really is; you order a correction.
5. **PDU maintenance.** Feed A in both racks goes off for a day. Dual-fed routers stay up; a
   single-fed one goes dark, and the closing mail says so.

**The new apps:**

- **DCIM:** floor plan → rack elevation → front panel. Drag devices from the inventory to a free U,
  click a port to insert or remove an optic, drag between ports and panel ports to cable, click a
  PSU to pick feed A, B or none. A searchable connection table shows every cable with its link
  state and received power; cross-connect moves and work in remote datacenters are remote hands
  tickets ($150, 1–2 working days, about one in ten done wrong while the mail still says done).
  Tripped feeds are reset from the rack view.
- **Monitor:** one sample a day, kept for 90 days. Tabs for alerts, per-link traffic in both
  directions with the 95th percentile, BGP and OSPF sessions, rack power per feed, and received
  optical power per port. Alert rules: link utilisation over 90%, a session that was up going down,
  optical LOS or low power on a configured port, a feed over 80%, a single-fed device, and a PDU
  trip. Alerts go firing → acknowledged → resolved.
- **Catalogue:** devices, optics and patch cables with prices; orders and their delivery days.
- **Manual:** contents, search and linked pages: getting started, every app, the BIRD 2 subset,
  networkd, every command, BGP/OSPF/iBGP/RPKI/IX/transit concepts, DCIM, cabling, optics and power,
  and datasheets. The **? Help** button in each window's title bar opens that app's page.

**In the terminal:** `man <topic>` shows a manual page in a pager (space, `b`, `/` search, `n`, `q`),
`<command> --help` and `birdc help` print short help. The game has no `rm`: to stop using an
interface, edit its `.network` file (remove the addresses, or `ActivationPolicy=down` in `[Link]`).

**Money:** each remote hands ticket costs $150; orders are paid when placed.

## What M3 contains

M3 turns the network into a business: customers enquire, sign, get provisioned onto the real
network and are billed; suppliers bill you; and cash below zero for 30 days ends the game.
M3 changed the save format again: M1 and M2 saves are refused.

The day after M2 ends, the CTO's mail starts the M3 story:

1. **Quote.** A hosting company's enquiry arrives with a quote form under it in Mail: port, commit,
   commit and burst rates, term and delivery days, filled in with a starting offer and compared
   with the market price. The customer answers the next working day: it accepts, counters once at
   10% less, or declines, from price, your reputation and delivery time.
2. **Sign and deliver.** **Send LOA** puts the customer's circuit in the meet-me room as
   `xc-cust-<id>`. In DCIM, click a free panel port and **Deliver** it there (remote hands), then
   insert an optic in a free r1 port and patch it to wherever the cross-connect landed.
3. **Configure.** The customer mails its link addresses, ASN and prefixes. In the RIR portal add its
   ASN to your as-set (upstreams accept its prefixes only then); on r1 add a networkd file and one
   BGP session per family with an import filter limited to its prefixes, send it your routes and
   announce its prefixes upstream. Billing starts the moment the session is up with both prefixes.
4. **Visible and invoiced.** The customer confirms, looking glasses see its prefix through your
   upstream, and the first invoice goes out on the first day of the next 28-day month.
5. **Open play.** Enquiries about weekly (more with a better reputation), real faults (M5), renewals
   30 days before a contract ends, supplier and PDU maintenance, IX peering requests and the yearly
   RIR fee keep coming. A customer whose session accepts more than its own prefixes eventually
   leaks someone else's prefix: a complaint, a security ticket and a security mark.

**The new apps:**

- **Tickets:** provisioning, fault and security tickets with filters, an SLA countdown in working
  days (2, 3 or 5 by priority) and a provisioning checklist with the customer's link details.
  Fault tickets carry the customer's symptom only (M5): diagnose with Terminal, Monitor and DCIM;
  the ticket closes once the network shows the problem gone. Faults in an upstream's or a
  customer's network end when you raise a ticket with them (a wrong guess earns "no fault found",
  and an upstream charges $150 for it), when you route around them, or days later when they notice
  themselves. Breached tickets cost reputation and SLA credits.
- **Browser:** an address bar and bookmarks for three kinds of site. `portal.rir.example`:
  allocations and applications for more IPv4/IPv6 space (3–5 working days, or a request for more
  information), ROAs, `route`/`route6` objects with their RPKI state, and your as-set; changes
  rebuild the upstream and route server filters at once. `portal.upstream-a.net` and `-b.net`: your
  port, contracts, bills and price list. `my.city1-ix.net`: members, route servers, port prices and
  peering requests (read-only: you have no IX port yet).
- **Finance:** monthly P&L, cash and the count of days below zero, every bill with its lines,
  contracts with commit, rates and 95th percentile, a 3-month cash forecast and the ledger.
- **Mail** gains action buttons: the quote form, accept counter-offer, send LOA, open ticket, renew.

**Money:** contracts are billed monthly (28-day months starting on a Monday): commit × rate plus
burst above the commit at the 95th percentile of Monitor's daily samples, pro-rated for part
months. Upstream A costs $1.85 per Mbps on a 600 Mbps commit with $2.50 burst, B $2.55 with $3.50 burst;
rack rent is paid daily. Late customer deliveries cost a penalty per working day. After 30
consecutive mornings below zero the company is bankrupt and a game-over screen offers a new game or
a save.

The manual has new pages for Browser, Finance and Tickets, a Business section (quotes and contracts,
provisioning, route leaks), and concept pages on the RIR and IRR and on billing and bankruptcy.

## What M4 contains

M4 adds quarterly objectives, a second router personality, a map and help for new players. M4 changed
the save format again (version 4): M3 saves are refused.

**OKRs.** A quarter is three billing months (84 days). Quarter 1 is onboarding; on the first morning of
each later quarter the CTO grades the last one and mails three new objectives, drawn from 16 templates
that fit the company's state and size (sign or bring customers live, gross margin, cash, SLA breaches,
ROAs and route objects, dual-fed devices, IX peering, reputation, more routers, story milestones…).
Three done is an A, two a B, one a C, none a D. An A or B brings a capital injection ($20,000 or $10,000)
and a D a $10,000 budget cut; A, B and D also move reputation. The **OKR** app shows this quarter's objectives with live progress
(in dollars, percent or counts), the graded history with its budget and reputation effects, and how
many reference hints were used.

**vendor-x.** The catalogue sells a `vx-edge` (1U, 48×SFP+, 6×QSFP28, $28,000). Its ports are
`xe-0/0/0`–`xe-0/0/47` and `et-0/0/48`–`et-0/0/53`, and it runs vendor-x, a Junos-style CLI: `ssh` to
it and you land in operational mode (`noc@r3>`); `configure` enters configuration mode, where `set`,
`delete`, `edit`, `up` and `top` build a candidate configuration. `show | compare`, `commit check`,
`commit`, `commit confirmed N` (rolled back the next morning unless confirmed within N working days),
`rollback N` and `commit and-quit` work as on the real thing; `show interfaces terse`, `show ospf
neighbor`, `show route` and `show bgp summary` read the live network. `file edit` opens a
set-format file in vim, and `load set` and `save` move it in and out of the configuration.
A vx-edge joins linux-bird routers over OSPF/OSPFv3 and iBGP; the manual's vendor-x section covers the hierarchy,
policies, show commands and where the game differs. One generated customer, `enterprise-vx`, runs vendor-x and
mails a Junos-style snippet.

**Map.** A new app with two views: **City** places the datacenter, upstreams, IX and customers on a
city map with every link coloured by utilisation and traffic dots; **Logical** draws BGP sessions
between routers (upstreams above, your routers in the middle, customers below) with prefix counts.
Clicking your router offers DCIM, ssh and Monitor.

**Guided mode and the tour.** New games start in guided mode: every M1–M3 story mail has a Hint
button with three levels (the approach, manual pages, a reference configuration). Reference hints are
counted on the OKR page, without penalty. The Help menu turns guided mode off and replays the desktop
tour, which walks the menu bar, Apps, Mail, Terminal, DCIM and End day on a first start.

**Smaller changes:** Alt+W closes the focused window even after a click on the menu bar or taskbar,
and a window opened from another (a manual link in Mail) takes the keyboard; DCIM lists only
maintenance still to come.

## Balance

`packages/game/src/balance/` holds three scripted players that play through the same engine calls as the
desktop, from a new game through chapters 1–7 to an ending. **Cautious** answers enquiries that fit free ports and
its upstream commits at the market price, keeps a cash reserve and pays what the due-diligence report justifies.
**Aggressive** quotes every enquiry under market, buys a third router (r-medium) when the ports run out, borrows
all the bank lends and opens below the fair price. **Careless** sells without checking capacity, skips the careful
steps and pays the asking price. When a chapter needs a port and every router port is taken, each of them buys and
racks another router first. `balance.test.ts` plays one seed per archetype and asserts the targets as bounds.

After the M7 tuning, 12 seeds per archetype (medians):

| Archetype | Endings | Ending day | Cash at end | Min cash | Ch4 / Ch5 / Ch6 / Ch7 start | Faults | SLA breaches | Uptime | Acquisition price / loan |
|---|---|---|---|---|---|---|---|---|---|
| cautious | IPO 5, independent 4, none 2, bankrupt 1 | 390 | $44,698 | $32,852 | 57 / 124 / 131 / 365 | 26 | 0 | 99.89% | $116,500 / $37,864 |
| aggressive | independent 6, acquired 4, IPO 1, none 1 | 397 | $87,618 | $52,127 | 57 / 127 / 133 / 362 | 27 | 20 | 99.91% | $99,000 / $79,200 |
| careless | bankrupt 11, none 1 | 660 | −$12,186 | −$12,186 | 57 / 127 / 371 / never | 9 | 53 | 90.19% | — |

The cautious player's board stays confident; the aggressive player's starts concerned and at best turns neutral;
the careless player's turns hostile, and its earliest bankruptcy comes on day 451, well after chapter 4 starts.
Chapter 4 starts 28 mornings after the first invoice, chapter 5 56 mornings after chapter 4 closes and chapter 7
196 mornings after chapter 6 closes, so the chapters are spread over open play and the final review comes after
the first board meeting.

## What M5 contains

- **A realistic world.** Seeded fictional names that read like real ones: cities, datacenters
  (`Brennick Harbour DC4`), an IX (`Brennick Internet Exchange (BNIX)`), upstreams, customers, public-looking
  ASNs and address blocks. A fixed cast (CTO, finance lead, datacenter duty manager, upstream NOC, IX operations,
  an intern) signs its mail. Everything is fictional.
- **Real faults.** Once open play runs, a generator changes the simulated network: dirty patches losing light day
  by day, unplugged patches, failed optics, tripped PDU feeds; upstream session resets, an upstream filter dropping
  your customer's prefix, congestion inside an upstream; customer routers with the wrong AS, an extra prefix or a
  smaller MTU; full customer ports; hijacks, route leaks and floods from elsewhere. A fault ticket says only what
  the customer sees and gets its own mail thread. Diagnose with the Terminal, Monitor and DCIM; the ticket closes
  when the simulation no longer shows the symptom, however that came about.
- **Supplier tickets.** When the cause sits with an upstream or a customer, raise a ticket with them from Tickets
  or under their mail: one open ticket per party, an answer in 1–2 working days, and "no fault found" costs $150
  (upstream) or goodwill (customer).
- **Chapter 4: join the IX.** Apply for a port on the IX portal, have the cross-connect delivered and patched in
  DCIM, bring up route-server sessions with import filters, request bilateral peering (a selective member declines
  a network this small), prefer peering over transit with local-pref, hold the peering share for five days, and
  read the finance lead's savings.
- **Side stories.** "Slow internet" (a customer's new equipment has a smaller MTU: find it with
  `ping -M do -s`, then match it or tell them), "the intern's change" (a test blackhole left on a router: shell
  history, `diff -u` against his backup, roll back) and "fibre degrading" (replace the patch before the link
  goes dark). Each comes by mail, can be declined, and fails at its deadline.
- **Win95 desktop and vi.** The desktop is a Windows 95 look-alike; `vi`/`vim` opens a full-screen editor inside
  the terminal tab.
- **More real commands.** `diff [-u]`, `grep -n`, and `birdc show route export NAME` (what a neighbour receives
  from you), with GNU and BIRD output and errors.

## What M6 contains

- **RPKI and ROV.** The upstreams run RPKI caches that publish yesterday's ROAs. BIRD `protocol rpki`, ROA
  tables and `roa_check()`, and vendor-x route validation drop invalid routes; upstreams and route servers filter
  on the published ROAs too.
- **Route limits.** BIRD `import limit` / `receive limit` and vendor-x `prefix-limit` stop a session that sends
  far more routes than it should (block, restart or disable).
- **Chapter 5: the big incident.** On the first working day 56 mornings after chapter 4 closes (with two
  upstreams cabled and a live customer), a hijack and a full-table leak arrive through a careless upstream:
  confirm it, sign ROAs, validate with RPKI, ticket the upstream, limit customer and peer sessions, then send a
  graded post-incident review.
- **Chapter 6: a second city.** Three mornings after the chapter 5 review is graded: a remote datacenter worked
  through remote hands, long-haul circuits from carrier portals, OSPF and iBGP across both cities, a local
  upstream, a dual-homed customer, hot and cold potato, and a fibre cut.
- **Side stories 4–6.** A competitor undercuts a renewal, an IX member asks for temporary transit, and a DDoS
  extortion mail; upstreams accept BLACKHOLE (RFC 7999) and sell scrubbing.
- **Editors.** Native `vim` and `nano` in the Terminal, with an Exit editor button.

## What M7 contains

- **Chapter 7: the acquisition.** On the first working day 196 mornings after chapter 6 closes, the CEO proposes
  buying a regional ISP in a third city: its data room in the Browser, read-only SSH into its vendor-x routers,
  a graded due-diligence report, offers and counters, cash and a bank loan, and the board's approval when the
  price is above its capex limit. The closing makes its routers, site, customers, contracts and address space
  yours.
- **The migration.** A circuit to the bought site and BGP between the two ASNs; your AS on its routers with
  `local-as` towards its customers; OSPF and iBGP into the backbone; its prefixes from your AS with ROAs and route
  objects fixed and the old AS withdrawn; the old AS returned and notice on its upstream contract. Every step is
  checked on the network; customers cut off during the migration lower its grade. Walkthrough in the manual
  (`acquisition-migration`).
- **Board reviews and endings.** Yearly board meetings set the capex limit and may warn; a final review after
  chapter 7 picks one of four endings, after which the game goes on in free play.
- **vendor-x `local-as`** and `show bgp neighbor`; BIRD `local as` per protocol.

## The router shell

v27.4.0 makes the `linux-bird` shell a small bash with bash's and GNU's messages: lists (`;`, `&&`, `||`), pipes
into any command, redirection (`>`, `>>`, `<`, `2>`, `2>&1`, `&>`, `/dev/null`), variables and `export`, `$?`,
`~`, `$VAR`, `$(…)`, globs over the router's files, and history expansion (`!!`, `!$`, …). Text tools: `grep`
(basic and extended regular expressions), `head`, `tail`, `cat`, `wc`, `sort`, `uniq`, `tee`, `cut`, `tr`, subsets
of `awk` and `sed`, `less`/`more`, `find`. `date` and `uptime` follow the game clock (day 1 is Monday 5 January
2026, 09:00 UTC). Left out on purpose, each with a `not supported by the game` message: background jobs, subshells,
here-documents, `if`/`for`/`while`/`case` and functions; `cp`/`mv`/`rm -i` ask on the terminal line. The
shell lives in `packages/persona/src/linux/sh/` (parser, expansion, executor) and `packages/persona/src/linux/text/`
(text tools).

## The terminal

v27.5.0 makes the Terminal behave like a session on a real server: history per host with Ctrl+R, readline's kill
buffer (Ctrl+U, Ctrl+K, Alt+Backspace, Alt+D, Ctrl+Y) and Alt+., completion of `birdc`, `systemctl`, `ip` and
`networkctl` subcommands, `ssh` from one device to another (`exit` comes back one level), `-i` questions answered on
the terminal line, and a less-like pager with regular-expression search. nano gains syntax colouring, line numbers,
soft wrap and mouse support; vim gains blockwise Visual mode, macros, Ctrl+A/Ctrl+X, the jump list and `:g`, `:m`,
`:t`, `:sort`, `:normal`. Both save under another name and read other files in. Closing a tab or a window, Load and
New game ask before unsaved editor changes are lost. The engine keeps the terminal's sessions
(`packages/game/src/engine.ts`); the terminal lives in `packages/desktop/src/apps/terminal/`.

## Routing and network tools

v27.6.0 makes BIRD and the Linux network tools behave like the real ones: only routes a `protocol kernel` exports
reach the kernel table and the FIB (`ip route` shows `proto kernel`, `static` and `bird` with metrics), and without
`protocol device` BIRD sees no interfaces. Filters are a real BIRD filter language (reads, comparisons, writes,
`case`, local variables, typed functions, community wildcards, `print`) run by an interpreter in
`packages/net/src/filter.ts`. BGP honours `passive`, `allow local as` and `disable after error` and the well-known
communities; OSPF runs per area with ABR summaries and elects a DR/BDR on switches. New commands: `birdc disable`,
`restart`, `reload`, `show interfaces`, `show ospf interface|state|topology`, `show route … count`; `ip route`
selectors and `add|del|replace`; `systemctl restart`. systemd-networkd adds `Gateway=`, `[Address]`, `[Route]` and
`.netdev` VLANs and bonds.

v27.7.0 adds equal-cost multipath (OSPF `ecmp`, static `via … via`, the kernel protocol's `merge paths`, `ip route`
nexthop lists; traffic splits over the next hops and fails over), OSPF stub and NSSA areas with external routes,
virtual links and authentication, an MTU model (large frames lost on mismatched links, BGP sessions stalling on the
hold timer when an UPDATE does not fit, lower throughput shown in Monitor) that the customer-mtu fault now runs on, and
BGP confederations, add-paths, dynamic (`neighbor range`) and link-local neighbours and `default bgp_local_pref`.

## Languages

The game is in English, Simplified Chinese (`zh-CN`), Traditional Chinese (`zh-TW`) and Japanese (`ja`).
On first run it follows the browser's languages; **Settings › Language** switches at once, open
windows and mail already received included. The choice is kept in `localStorage`, not in saves, so
loading a save never changes it.

Translated: the desktop, every app, mail and hints, OKRs, the manual, and the prose of `man` pages.
Left in English, as on real equipment: everything a device prints (shell, `birdc`, `networkctl`,
vendor-x CLI, the pager's key hints), configuration files, the `Usage:` blocks shown by `--help`,
product model names, and company and person names.

| What | Where |
|---|---|
| UI and mail strings | `packages/i18n/src/locales/<locale>/` (en is the source; a missing key falls back to en) |
| Manual pages | `packages/manual/pages/<locale>/`; then `bun run --cwd packages/manual gen` |
| Terminology | `packages/i18n/GLOSSARY.md`, binding for both |

`bun run test` checks that every translation uses known keys with the en placeholders, that every
translated manual page keeps its en page's code blocks, anchors, topics and section, and that its links
resolve. A page with no translation is shown in English.

## Keyboard

**Windows**

| Key | Action |
|---|---|
| Alt+W | Close the focused window |
| Enter on a title bar | Maximise or restore |
| Tab | Move between title bars and controls |

**Terminal** (`ssh r1.city1` from the workstation prompt; `exit` to return)

| Key | Action |
|---|---|
| Tab | Complete commands and file paths; lists the choices when there is more than one |
| Up / Down, Ctrl+P / Ctrl+N | History of the host you are on |
| Left / Right, Ctrl+B / Ctrl+F, Alt+B / Alt+F | Move by character or by word |
| Ctrl+A / Ctrl+E | Start / end of line |
| Ctrl+U / Ctrl+K | Cut to the start / end of the line |
| Alt+Backspace / Alt+D | Cut the word before / after the cursor (the browser keeps Ctrl+W) |
| Ctrl+Y | Paste what was cut last |
| Ctrl+R | Search the history backwards |
| Alt+. | Insert the last word of the previous command |
| Ctrl+C | Abandon the line |
| Ctrl+D | Log out of the device |
| Ctrl+L | Clear the screen |

**Editors** (`vi FILE` or `nano FILE` in a device session, `file edit FILE` on vendor-x)

| Key | Action |
|---|---|
| `:w`, `:wq`, `:x`, `:q`, `:q!` | vim: save, save and quit, quit (`:q` refuses with unsaved changes), discard |
| Ctrl+O, Ctrl+S, Ctrl+X | nano: write out (asks for the name), save, exit (asks about unsaved changes) |
| Exit editor button | Ends the editor for the keys the browser keeps (Ctrl+W, Ctrl+T, Ctrl+N) |

Saving only writes the file. Run `networkctl reload` or `birdc configure` in the terminal to
apply it.

## Layout

| Package | Purpose |
|---|---|
| `packages/i18n` | Locales, message catalogues, the formatter for messages, numbers and money, and the translation glossary |
| `packages/net` | Vendor-neutral network core: addressing, OSPF, BGP, forwarding, traffic |
| `packages/persona` | Device personalities: `linux-bird` (shell, networkd, BIRD compiler, birdc) and `vendor-x` (Junos-style CLI, set-format configuration, compiler, show commands) |
| `packages/game` | World, scenario, mail, day loop, saves; `dc/` cables, optics, power, remote hands; `monitor/` samples and alerts; `registry/` RIR, IRR and ROAs; `finance/` contracts, billing, forecast; `business/` customers, sales, provisioning, tickets, the event generator and the M3 story; `faults/` real faults, their schedule and supplier tickets; `okr/` quarterly objectives; `balance/` scripted players |
| `packages/manual` | The manual: Markdown pages and their index, search, `man` and `--help` lookups |
| `packages/desktop` | React desktop app (Vite) and the worker hosting the game |

## Deploy

Pushing a `v*` tag runs `.github/workflows/deploy.yml` (also runnable by hand): the `check` workflow, then an
image built from `Dockerfile` (Bun build, served by unprivileged nginx on :8080 with `deploy/nginx.conf`) pushed
as `ghcr.io/jianyuelab/bgp-tycoon:<tag>` and `:<sha>`, then `k8s/app.yaml` applied to namespace `bgp-tycoon` on
`jyl-tyo` with the `<sha>` image, a rollout wait and a smoke check of `/` and `/healthz`.

- Secrets: `KUBECONFIG_B64` and `GHCR_PULL_TOKEN` (the `ghcr-pull` pull secret is rewritten every deploy).
  There is no runtime Secret and no volume.
- First install: an operator applies `k8s/bootstrap.yaml` once (namespace and deployer RoleBinding).
- The zone WAF challenges User-Agents without `Mozilla/`; the smoke check sends one.
- The v1/v2 PVC `data` is still in the namespace and is not managed by `k8s/app.yaml`.

Release: bump `version` in every `package.json`, add a `CHANGELOG.md` section, merge, then
`git tag -s vX.Y.Z && git push origin vX.Y.Z`.

## Earlier versions

- `v1-archive` — the v1 simulation.
- `v2-archive` — v2, the last state of `main` before the rewrite.

Check one out with `git checkout v2-archive`.

## License

MIT
