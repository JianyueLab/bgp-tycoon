# Changelog

## v27.7.0 — 2026-12-11

Saves from 27.6.x load unchanged (save format version 9).

- **Equal-cost multipath:** OSPF keeps every equal-cost path (`ecmp yes|no [limit N]`, `ecmp weight N`), static routes take several `via` with weights, and the kernel protocol's `merge paths` merges equal BGP routes. `ip route` prints `nexthop` lines and accepts `ip route add … nexthop via …`; `birdc show route` prints one `via` line per next hop. Traffic splits over the next hops by weight and moves at once when one fails; ping and traceroute follow one path per flow.
- **OSPF areas:** external routes through the OSPF channel's export filter (type 2, ` E2` in birdc, `RTS_OSPF_EXT2`), `stub` and `nssa` areas with the ABR's default route, `summary`, `default cost` and NSSA translation (`translator`); a mismatched area type forms no adjacency and is logged.
- **OSPF virtual links and authentication:** `virtual link ROUTER-ID` through a transit area; `authentication simple|cryptographic` with `password`, a mismatch leaving the neighbour in `Init` with BIRD's log line.
- **MTU:** on a link whose MTUs differ, large frames towards the smaller MTU are lost and throughput drops (Monitor shows the loss); a BGP session whose UPDATEs do not fit stalls on `Hold timer expired`. The customer-mtu fault and the slow-internet story run on this model; their outcome is unchanged.
- **Advanced BGP:** confederations (`confederation`, `confederation member`), `add paths rx|tx|on`, dynamic neighbours (`neighbor range`, `dynamic name`), link-local neighbours (`neighbor fe80::…%eth1`, `interface`) and `default bgp_local_pref`.
- **Manual:** OSPF, BIRD protocols, BGP in BIRD, ip, ping and troubleshooting pages updated in all four languages.

## v27.6.1 — 2026-12-10

- The acquisition generation test has a 30 s timeout.

## v27.6.0 — 2026-12-07

Saves from 27.5.x and earlier (save format version 8) load as version 9: a BIRD router whose configuration has no `protocol kernel` gains one for IPv4 and IPv6 in `/etc/bird/bird.conf` and its running copy, so its routes stay in the kernel. In a version 9 save, a BIRD configuration with BGP or OSPF and no `protocol kernel` logs `Warning: no kernel protocol, routes are not exported to the kernel` on load, and its routes stay out of the kernel until a kernel protocol is added.

- **BIRD's kernel and device protocols matter.** Only routes a kernel protocol exports reach the kernel table and the FIB (`ip route` shows `proto kernel`, `static` and `bird` with metrics); without `protocol device` BIRD sees no interfaces.
- **A real BIRD filter language:** reading `net.len`, `bgp_path.first`/`last`/`len`, `bgp_med`, `bgp_origin`, `gw`, `ifname`; comparisons; writing `bgp_next_hop`, `bgp_origin`, `-empty-`; `case`; local variables; functions with typed arguments; community wildcards and ranges; `defined()`; `print`/`printn` to the BIRD log; BIRD 2.15's type errors and runtime errors.
- **Well-known communities** NO_EXPORT, NO_ADVERTISE and NO_EXPORT_SUBCONFED are honoured by every router.
- **BGP options:** `passive`, `allow local as [N]` and `disable after error` now work.
- **OSPF areas and switches:** per-area SPF with ABR summaries (intra-area routes win), DR/BDR election by priority on switch segments, `2-Way` neighbours.
- **birdc:** `disable`, `restart`, `reload [in|out]`, `show interfaces [summary]`, `show ospf interface|state|topology`, `show route PREFIX` and `count`; the Since column tracks restarts.
- **ip route:** selectors (`dev`, `via`, `proto`, `scope`, `table`, `exact`/`match`/`root`) and `add`, `del`, `replace` of runtime static routes.
- **systemctl restart bird** restarts every protocol; `restart systemd-networkd` drops runtime routes.
- **systemd-networkd:** `Gateway=`, `[Address]`, `[Route]`, and `.netdev` VLANs and bonds.
- **Manual:** BIRD protocols, filters, BGP, birdc, ip, systemctl, networkd and OSPF pages updated in all four languages.

## v27.5.0 — 2026-12-07

Saves from 27.4.x load unchanged (save format version 8).

- **Unsaved edits are protected.** Closing a tab or a Terminal window, Load and New game ask first when an editor
  holds unsaved changes (Save, Discard or Cancel); leaving the page asks the browser to confirm.
- **Line editing like bash:** history per host (a device's history is the one its `history` shows; `history -c`
  clears it), Ctrl+R reverse search, Ctrl+Y pastes what Ctrl+U, Ctrl+K, Alt+Backspace or Alt+D cut, Alt+. inserts the
  last word of the previous command. Tab completes the subcommands of `birdc`, `systemctl`, `ip` and `networkctl`,
  and `ssh root@` host names.
- **ssh between devices.** `ssh HOST` on a router opens a session inside the current one; `exit` comes back one
  level. Closing a tab ends all of its sessions. The workstation gains `history`, `ls` and `ping`.
- **`cp -i`, `mv -i` and `rm -i` ask** on the terminal line; Ctrl+C at the question abandons the line.
- **Pager:** Page Up/Page Down, `?` and `n`/`N` with regular expressions, `less -i`/`-I` and `man -i`, re-wrapping
  when the window changes size.
- **nano:** syntax colouring (Alt+Y), line numbers (Alt+N, `nano -l`), soft wrap (Alt+S), mouse support (Alt+M),
  `+LINE,COLUMN`, saving under another name, reading a file in with Ctrl+R; a buffer without a file asks for a name.
- **vim:** blockwise Visual mode (Ctrl+V), macros (`q`, `@`), Ctrl+A/Ctrl+X, the jump list (Ctrl+O/Ctrl+I), `:g`,
  `:v`, `:m`, `:t`, `:sort`, `:normal`, `:set ft`, `:w FILE`, `:r FILE`, `+N`.
- **Both editors** warn before saving over a file another editor saved since.
- **Manual:** Terminal, Editing files, nano, vi and ssh pages updated in all four languages.

## v27.4.0 — 2026-12-05

Saves from 27.3.x load unchanged (save format version 8; devices gain an optional install day, read as day 1 when absent).

- **The router shell is a small bash.** Command lists with `;`, `&&` and `||`; redirection (`>`, `>>`, `<`, `2>`,
  `2>>`, `2>&1`, `&>`, `/dev/null`); variables, `export`, `unset`, `set`, `env`, `printenv`, `$?`; `~`, `$VAR`,
  `${VAR}`, `$(…)` and backquotes; globs on the router's files; history expansion (`!!`, `!n`, `!-n`, `!text`, `!$`);
  `cd -`. Every command reads a pipe. Background jobs, subshells, here-documents, `if`/`for`/`while`/`case` and
  functions say they are not supported. Messages are bash's.
- **birdc `where` filters need quotes.** The shell reads the line first, so `(`, `<`, `>`, `|`, `&` and `*` in a filter
  mean what they mean in bash (an unquoted `(` says `'(' is not supported by the game`). Quote the filter, as on a real
  router: `birdc 'show route where bgp_path ~ [= * 64600 * =]'`.
- **grep uses regular expressions** (basic by default, `-E`, `-F`) with GNU's options `-iwxolLqshHrR`, `-e`,
  `-A/-B/-C`, `--color`.
- **New text tools:** `wc`, `sort`, `uniq`, `tee`, `cut`, `tr`, a subset of `awk` and `sed`, `less` and `more` on
  files and pipes, `find`. `head`/`tail` take `-n +N`, `-n -N` and `-c`; `cat` reads standard input and takes `-n`.
- **New commands and flags:** `which`, `type`, `whoami`, `id`, `uname`, `date` and `uptime` on the game clock,
  `true`, `false`, `sudo`; `echo -n -e -E`, `hostname -s -f -i -I`, `ls -h -R -t -d -1 -F`, `cp -a -p`, `mv -n -f`.
  `cp`/`mv`/`rm -i` say they are not supported yet.
- **Manual:** Shell basics, Text tools, awk and sed, System information and File commands rewritten in all four
  languages; every command has `--help`.

## v27.3.0 — 2026-12-04

Saves from 27.2.x are refused (save format version 8).

- **Chapter 7: the acquisition.** Three mornings after chapter 6 closes, the CEO (a new cast member) proposes
  buying a regional ISP in a third city. Due diligence in its data room and on its routers with a read-only login,
  a graded report, offers against a seller that accepts, counters or walks away, financing with cash and a bank
  loan, then the closing hands over its routers, site, customers, contracts and address space.
- **The migration, checked on the network.** A circuit to the bought site and BGP between the two ASNs; the target's
  routers on our AS with `local-as` towards their customers, who change nothing; OSPF and iBGP into the backbone;
  their prefixes and their customers' announced from our AS with ROAs and route objects to match and nothing left on
  the old AS; the old AS returned to the RIR and notice on the redundant upstream contract. Customers cut off on any
  morning of the migration lower its grade. Guided-mode hints in three levels, with BIRD and vendor-x references in
  the world's names.
- **Board reviews and endings.** A board meeting every four quarters rates growth, margin, uptime, security, OKRs and
  reputation; its mood sets the capex limit, larger orders and the acquisition price need an approved capex request,
  and a hostile board warns. After chapter 7 a final review picks the ending: IPO, acquired, independent, or CEO
  replaced, on a full-screen dialog with the player's record, then free play.
- **vendor-x and BIRD.** vendor-x `local-as` (private, alias, no-prepend-global-as), `show bgp neighbor`, and
  read-only logins; BIRD `local as` per protocol.
- **Carriers and Map.** Carrier portals sell circuits from home and from the second city to the bought site, priced
  by distance; Map draws the bought city with its routers, upstream and customers.
- **Finance.** A Loans tab with early repayment; notice on bought supplier contracts; bought customer contracts renew
  on their old terms.
- **Balance.** Chapters arrive at a steadier pace: chapter 4 after a month of open play, chapter 5 two months,
  chapter 6 four months and chapter 7 three months after the previous one. IX share target 28%; the acquisition is
  valued at 12 months of margin and the bank lends up to 80%; a hostile board's capex limit is $7,500 and the board
  turns neutral from score 2. The bought company keeps costing its site rack and staff until two billing months
  after the migration, in the forecast too.
- **Fixes.** RPKI sessions accept `local address`, and the chapter 5 reference uses the loopback on routers without
  an upstream; references pick a free SFP+ port and, when every port is taken, say to rack another router instead
  of inventing one; chapter 6 judges the potato with every upstream working and an upstream's maintenance day no
  longer counts as the drill's.

## v27.2.0 — 2026-12-03

Saves from 27.1.x are refused (save format version 7).

- **RPKI and ROV.** RPKI caches at the upstreams publish yesterday's ROAs; BIRD `protocol rpki`, ROA tables and
  `roa_check()`, vendor-x route validation; `birdc show route table`/`filtered`/`where`; upstreams and route servers
  filter on published ROAs.
- **Route limits.** BIRD `import limit` / `receive limit` and vendor-x `prefix-limit`, with block, restart and
  disable actions that keep their state (a disabled session stays down until `birdc enable` or a changed config).
- **Chapter 5: the big incident.** A hijack and a full-table leak through a careless upstream: confirm, sign ROAs,
  validate with RPKI, ticket the upstream, put import limits on customer and peer sessions, optionally compete with
  more-specifics, then a graded post-incident review with answers from the CTO and the finance lead. Starts three
  mornings after chapter 4 closes.
- **Second city.** A remote datacenter worked through remote hands, its own transit upstream, long-haul carrier
  portals in the Browser and long-haul circuits; city picker and backbone view in Map.
- **Chapter 6: second city.** A router and circuit in the second city, OSPF and iBGP across both, the city upstream,
  a dual-homed customer, hot and cold potato, and a long-haul fibre cut. Starts three mornings after the chapter 5
  review is graded.
- **Side stories 4–6.** A competitor undercutting a renewal, temporary transit for an IX member, and a DDoS
  extortion mail.
- **BLACKHOLE and scrubbing.** Upstreams accept the BLACKHOLE community (RFC 7999) on host routes (/32, /128);
  scrubbing orders from upstreams.
- **Editors.** Native `vim` and `nano` in the Terminal; an Exit editor button.
- **Intern rollback.** Declining or missing the intern story removes only Jun's lines and reconfigures BIRD, also
  when the file was already cleaned but not yet applied. When the player's own edit keeps the file from loading,
  Dana's mail quotes BIRD's error and leaves the fix to the player.

## v27.1.1 — 2026-12-03

- **Start menu.** Start submenus stay on screen, opening Windows 95-style toward the free side.
- **Apps icon.** Program-group icon for the Apps submenu.
- **Tests.** The fault test suite has a 30 s default timeout.

## v27.1.0 — 2026-12-03

First release of v3, a full rewrite as a static browser game at https://play-bgp.jianyuelab.net.

- **M1 — desktop OS and network core.** Pixel-art desktop OS; Terminal with SSH into a Linux + BIRD router
  (`linux-bird`): systemd-networkd, `bird.conf`, `birdc`, `networkctl`, `traceroute`; first scenario with two
  upstreams and local-pref; saves in IndexedDB.
- **M2 — datacenter.** DCIM with cables, patch panels, cross-connects, optics and power; remote hands; Monitor with
  samples and alerts; RIR, IRR and ROAs; the built-in manual, `man` and `--help`.
- **M3 — business.** Customers enquire, sign, are provisioned and billed; supplier bills; portals; Finance with
  forecast; game over after 30 days below zero cash.
- **M4 — growth.** Quarterly OKRs; `vendor-x` Junos-style router personality; Map; guided mode; balance pass.
- **Localisation.** English, Simplified Chinese, Traditional Chinese, Japanese.
- **Windows 95 desktop and vi.** Win95-style NetOS desktop; `vi`/`vim` full-screen editor inside the terminal tab;
  BIRD `include` and shell file commands.
- **M5 — realistic world.** Seeded fictional world and cast; real faults (optics, patches, power, upstream filters,
  hijacks, leaks, floods) with fault and supplier tickets; Chapter 4: join the IX; side stories; Calendar, Notes and
  Todo apps; `diff -u`, `grep -n`, `birdc show route export`.
- **Polish.** Code splitting (CodeMirror loaded on first `vi`), per-locale catalogues loaded on demand, i18n fixes,
  a flaky test fixed.
- **Deploy.** Static nginx image on `jyl-tyo`, deployed on `v*` tags; version shown in Settings.
