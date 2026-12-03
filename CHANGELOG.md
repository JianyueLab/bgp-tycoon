# Changelog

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
