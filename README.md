# BGP Tycoon

**v3 is in progress.** v3 is a full rewrite: a pixel-art desktop OS in the browser where you
SSH into a Linux + BIRD router, write systemd-networkd and `bird.conf` files, and run a small
network business. Milestone M1 is on branch `v3/m1`; M2 (the datacenter) is on branch `v3/m2`.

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
  `systemctl status|reload`, `birdc show protocols [all]|route [for X] [all]|ospf neighbors|status`.
  Also `ls`, `cat`, `cd`, `grep`, `head` and `tail` with pipes, `vi`, and `history`.

**The desktop:**

- Windows can be dragged, resized, maximised, minimised and closed.
- The menu bar shows the company, day and cash, and has New game, End day and Skip days. Skip days
  ends up to 30 days and stops at new mail or a critical alert. From M2 the **Apps** menu opens
  every app, and the alert light (green or red) opens Monitor.
- Apps: Terminal (tabs, history, Tab completion), Editor (BIRD and networkd highlighting, vim
  mode, diff against the saved file), Mail, Saves and Settings (UI scale 100–200%, font size
  11–20 px). M2 adds DCIM, Monitor, Catalogue and Manual.

**Money:** every day costs $50 for the rack and $40 for transit from A, plus $55 for B once it is
cabled.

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
| Up / Down, Ctrl+P / Ctrl+N | History |
| Left / Right, Ctrl+B / Ctrl+F, Alt+B / Alt+F | Move by character or by word |
| Ctrl+A / Ctrl+E | Start / end of line |
| Ctrl+U / Ctrl+K / Ctrl+W | Delete to start of line, to end of line, the previous word |
| Ctrl+C | Abandon the line |
| Ctrl+D | Log out of the device |
| Ctrl+L | Clear the screen |

**Editor** (opened by `vi FILE` in a device session)

| Key | Action |
|---|---|
| Ctrl+S / Cmd+S | Save the file to the device |
| `:w`, `:wq`, `:x`, `:q`, `:q!` | Vim mode: save, save and close, close (`:q` refuses with unsaved changes), discard |

Saving only writes the file. Run `networkctl reload` or `birdc configure` in the terminal to
apply it.

## Layout

| Package | Purpose |
|---|---|
| `packages/net` | Vendor-neutral network core: addressing, OSPF, BGP, forwarding, traffic |
| `packages/persona` | Device personalities: `linux-bird` (shell, networkd, BIRD compiler, birdc) |
| `packages/game` | World, scenario, mail, day loop, saves; `dc/` cables, optics, power, remote hands; `monitor/` samples and alerts |
| `packages/manual` | The manual: Markdown pages and their index, search, `man` and `--help` lookups |
| `packages/desktop` | React desktop app (Vite) and the worker hosting the game |

## Earlier versions

- `v1-archive` — the v1 simulation.
- `v2-archive` — v2, the last state of `main` before the rewrite.

Check one out with `git checkout v2-archive`.

## License

MIT
