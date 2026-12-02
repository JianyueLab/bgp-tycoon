# bgp-tycoon

Pixel-art network operator game in the browser. You run a young network, AS64512, at router level: rent racks,
buy routers, order circuits and transit, peer at IXes, sign customers, and configure every router yourself in
BIRD 2 syntax.

Spec: `specs/2026-12-01-bgp-tycoon-v2-design.md` in the JianyueLab workspace repo.

## Packages

- `packages/core`: dual-stack IP library (addresses, prefixes, longest-prefix match, address allocator) and the
  shared world, route and config types. No dependencies, no game logic.
- `packages/bird`: the BIRD 2 config dialect: `bird.conf` → `CompiledConfig` with BIRD-style diagnostics, plus the
  filter interpreter. See `packages/bird/README.md`.
- `packages/engine`: the router-level simulation: world generator, network computation, the day-by-day game
  (state, actions, economy, events, score, saves) and the BIRD CLI formatters. See `packages/engine/README.md`.
- `packages/web`: the browser game. Vite, Preact for the DOM, Canvas 2D for the map. The engine runs in a Web
  Worker; the main thread only renders.

## Commands

    bun install
    bun run check   # tsc for every package
    bun run test    # bun test with a 60 s per-test timeout
    bun run build   # static build into packages/web/dist

## Play locally

    bun install
    bun run dev

Open the URL Vite prints, usually `http://localhost:5173/`. The game needs a desktop browser window at least
960 pixels wide. In development the store is on `window.__bgp` in the browser console.

## Start screen

- **New game**: a seed (random by default, editable; the same seed gives the same world) and a difficulty.
- **Saves**: the autosave and three slots. Each shows day, cash, score, difficulty, seed and when it was written.
  Continue loads it; Export downloads it as a `.json` file; Import reads such a file into a slot; Delete asks
  once more before it removes the save.

## Difficulty

| Difficulty | Configs |
|---|---|
| Easy | Every config change is written and applied for you; you watch and learn. |
| Normal | Each new asset appends a commented config snippet to the router's draft (OSPF interface, iBGP, transit, peer or customer session with starter filters). Nothing applies until you uncomment, edit and apply it. |
| Hard | Nothing is written for you. Events are 1.5 times as likely. |

## Orientation and Help

**Orientation.** A quest card over the top right of the map walks a new player through nine steps: select your
router, apply a config (Easy: open Config and read the generated one), order transit, get the transit session into
the config (Easy: look at the generated one), see it Established with `show protocols`, look up a route with
`show route for <ip>`, sign a customer, filter the customer (an import that is not `all`), and open Bills and Score.
Each step says why it matters and has a Show me button that switches to the right view or tab and highlights the
control. Steps complete by themselves when their condition holds and stay complete. The card collapses (▾) and hides
(×). It is on for Easy and Normal and off for Hard; progress and the hidden flag are saved with the game.

**Help** (top bar) opens the manual — interface, economy and billing with a worked commit and 95th-percentile
example, the supported BIRD syntax, terminal commands, events and how to respond, and a glossary — and shows, hides,
skips or resets the orientation. About 25 terms (local-pref, MED, commit, 95th percentile, route server, PNI, RPKI, …)
are dotted-underlined in the UI; hover or focus one for a one-line explanation.

## Keyboard and mouse

| Key | Action |
|---|---|
| Space | Pause or resume |
| 1 / 2 / 3 | 1, 2 or 4 days per second |
| Tab | World or My network map |
| Escape | Close the open dialog |
| Ctrl+Enter | Check the config in the editor |
| ↑ / ↓ | Terminal history |
| Ctrl+L | Clear the terminal |

Keys typed into the editor, the terminal or any input field are not game shortcuts. On the map, drag to pan,
use the mouse wheel to zoom (1×, 2×, 3×) and click a router to select it.

## Screen

**Top bar.** AS and name, day, cash (red when negative; hover for the monthly profit), score (mean of the last
30 days), speed, the map toggle, the Build menu (with the number of open offers), Save, Help, and the latest alert.

**Map.** World shows cities, datacenters, IXes, the faint backbones of the other networks and your network
bright. My network shows only your routers, placed at their datacenters, and your links coloured by
utilisation of their busier direction (links are full duplex; green below 70 %, amber below 90 %, red above;
dashed red when down), with BGP sessions as dotted lines to their peers (red when down).

**Router panel** (right). Hostname, model, datacenter and ports used. The interfaces table lists addresses
(IPv4 and IPv6), what each port connects to and its load; the transit table shows each contract's terms
("1 Gbps commit / 10G port"), today's load and the period's running 95th percentile; the circuits table lists the
backbone circuits with speed and load. Both have Resize. The sessions table lists every BGP session with peer,
state and info. Open config, Open terminal and Sell (asks first).

**Build menu.** Rent rack, Buy router, Order circuit, Join IX, Order transit, Request peering and Offers. Each
dialog shows the setup and monthly cost before you confirm; a refusal is shown in the dialog. Circuits and
transit ports come in 1G, 10G, 25G, 40G, 100G and 400G, as far as the routers' ports allow. Order transit shows
the port, the commit and its cost, the burst rate and the estimated bill; Order circuit and Order transit also list
what you have, with Resize. **Resize** changes a circuit's speed, or a transit contract's port and commit, at once
and without a setup fee. Offers are customers who want to buy from you: accept one onto a router of your choice,
or decline it.

**Save.** Writes the game, together with your unapplied editor drafts, to one of the three slots. The game also
autosaves every 30 days, after every action and when the tab is hidden.

## Bottom tabs

**Config.** The selected router's `bird.conf` draft with highlighting, line numbers and diagnostic markers in
the gutter. Check compiles the draft without applying it and lists diagnostics (click one to jump to its line).
Apply compiles and applies it; on failure nothing changes. Revert reloads the draft. Diff vs applied shows a
unified diff against the running config. History lists every applied version (day and note) with Diff and
Rollback.

**Terminal.** A read-only `birdc` on the selected router, prompt `bird@<hostname>>`. Keywords may be abbreviated
(`sh ro for 1.1.1.1`); anything else answers `syntax error, unexpected …`.

| Command | Shows |
|---|---|
| `show protocols [all] [<name>]` | Every protocol with state and info; `all` adds neighbour, channels, filters and route counts |
| `show route [all] [count] [for <ip>\|<prefix>] [<prefix>] [table master4\|master6] [protocol <name>]` | The routing table; `for` does a longest-prefix match, `all` adds `BGP.*` attributes |
| `show ospf neighbors [<name>]` | OSPF neighbours; a down neighbour carries the mismatch reason |
| `show ospf state [<name>]` | Routers of each OSPF area with distance and adjacency costs |
| `show interfaces` | Interfaces with state and addresses |
| `help` | The command list |
| `clear` | Clears the terminal |

**Log.** Everything that happened, newest first, coloured by kind. Events have a Why? button that explains what
broke and the BIRD-level fix.

**Bills.** Last month's ledger itemised (rack, router, power, cross-connect, metro, long-haul, IX, transit commit
and burst,
customer), with income, expenses and profit, and a chart of the last 12 months of profit: green above the line,
red below, the current month faded.

**Score.** The five components of today's score with their weights: availability (customer traffic delivered),
latency, stability (oscillating routes, session flaps), security (leaks and foreign origins you announce) and
financial (profit or runway), and the daily total of the last 30 days.

## Rules in brief

You start with $250,000, one rack and one router in your home city. Racks, routers (power), circuits, IX ports
and transit bill monthly on day 30, 60, …; customers pay per Mbps delivered. Transit is a port with a commit: you
pay the commit, plus the 95th percentile of the month's daily load above it at 1.25 × the commit rate (the
busiest day of 30 is free). RPKI unlocks on day 365, or at the
first hijack. After 60 consecutive days with negative cash you are bankrupt and the game ends. Events (fibre cuts,
IX outages, route leaks, hijacks, DDoS) hit at random and last a few days.

## Deploy

`Dockerfile` and `k8s/` are the unused v1 image and manifests; v2 Plan 7 replaces them with a static deploy.

## Licence

MIT. See `LICENSE`.
