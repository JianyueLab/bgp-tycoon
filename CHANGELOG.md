# Changelog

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
