# bgp-tycoon

Pixel-art BGP management sim in the browser.

Spec: `specs/2026-12-01-bgp-tycoon-design.md` in the JianyueLab workspace repo.

## Packages

- `packages/sim`: deterministic simulation core. No DOM, no wall clock, no floating point.
- `packages/web`: the browser game. Vite, Preact for the DOM, Canvas 2D for the map. The sim runs in a Web Worker.
- `packages/server`: the daily challenge and leaderboard server. Bun, `bun:sqlite`. It also serves the built web client.

## Commands

    bun install
    bun run check   # tsc for sim, web and server
    bun run lint    # sim purity lint
    bun run test    # bun test with a 60 s per-test timeout
    bun run build   # static build into packages/web/dist

## Run locally

    bun install
    bun run dev

This starts the server on port 8080 (`DAILY_SECRET=dev-secret`, data in `.temp/dev-data`) and Vite, which proxies `/daily`, `/runs` and `/leaderboard` to it. Ctrl-C stops both.
Open the URL Vite prints, usually `http://localhost:5173/`.
The game needs a window at least 960 pixels wide.
In development, `__bgp.fastForward()` in the browser console runs the current game to its end at once.

## Server

    DAILY_SECRET=… bun run --cwd packages/server start

| Variable | Default | Meaning |
|---|---|---|
| `DAILY_SECRET` | required | Derives each day's seed; keep it secret or players can see future seeds. |
| `PORT` | `8080` | Listen port. |
| `DATA_DIR` | `./data` | Directory of `bgp-tycoon.sqlite`. |
| `STATIC_DIR` | `packages/web/dist` | Built web client, served for every other path. |
| `TRUST_PROXY` | unset | `1` takes the client IP from `CF-Connecting-IP`, else the last `X-Forwarded-For` entry. |

| Endpoint | Does |
|---|---|
| `GET /daily` | `{ date, seed, simVersion }` for today (UTC). |
| `POST /runs` | Body `{ nickname, seed, simVersion, actions, claimedScore }`. Returns `{ date, simVersion, score, hash, endReason, rank }`; `rank` is null outside the top 100. |
| `GET /leaderboard?date=YYYY-MM-DD` | Top 100 for that day and sim version, best score per nickname. |
| `GET /healthz` | `ok`. |

Errors are `{ error: { code, message } }`. Nicknames are 1–24 letters, digits, spaces or `-_.`. A run may use today's or yesterday's seed. Submissions are limited to 10 per IP per 10 minutes, bodies to 2 MiB and replays to 10 seconds.

Anti-cheat: the server replays the action log from the seed and records its own score; the client's `claimedScore` is only logged when it differs.
Nothing stops a player from finding a good action log offline, but every submitted score is one the sim really produces.

## Keyboard

| Key | Action |
|---|---|
| Space | Pause or resume |
| 1 | 1 tick per second |
| 2 | 2 ticks per second |
| 3 | 4 ticks per second |

On the map, drag to pan, use the mouse wheel to zoom (1×, 2×, 3×) and click a city to select it.
The game pauses by itself when an event needs your attention.

## Gameplay

You run a young network, AS64512, in a ten-year game. You start with one PoP in your home city and $500,000. Build reach, buy transit, peer, sign customers and keep the network up when events hit. Money is in whole dollars; per-Mbps prices are in cents.

**Start screen.** Continue resumes the saved game. Saves from an older sim version are discarded with a notice. New free play starts a game from the seed in the box (random by default, editable); the same seed gives the same world. Starting a new game deletes the old save. Daily challenge fetches today's seed from the server and starts a game everyone plays the same day; Leaderboard shows today's board.

**Top bar and hint.** The top bar shows your AS, the date, cash, the speed and the latest log line. While the tutorial is on, the line under it shows the current step.

**Map and city panel.** Click a city to open it above the right tabs. The panel shows population (relative, 1–100), the IX if the city has one, and every AS present, by kind and then ASN. From here you build or close a PoP and join or leave the IX. Buttons are disabled when the action cannot apply, for example when you cannot afford it.

**Peers.** Transit lists your upstream links: provider, city, capacity, a utilisation bar, the monthly cost (`max(commit, load) × price`), Upgrade and Cancel. Buy transit picks a tier-1 or tier-2 present in one of your PoP cities, the city, and the capacity. Peering lists your settlement-free links, and Request peering offers every network at your IXes you do not yet peer with. The most willing networks come first, each labelled with its policy. Tier-1s never peer, and a refusal shows in the log.

**Customers.** Set your price in cents per Mbps per month (50–5000; Enter or leaving the box applies it). The market price and your reach are shown beside it. Each customer shows its city, the date it signed, load against commit, utilisation and a satisfaction bar. It also has two toggles: Prefix filter, which drops routes the customer should not send, and Blackhole, which unlocks in year 4 or after the first DDoS.

**Policy.** For every live session you can set local-pref (0–1000), AS-path prepend (0–5) and MED (0–1000). Type a value and press Enter. Route origin validation drops RPKI-invalid routes, and Create ROA publishes a ROA for your prefix. Both unlock in year 3 or after the first hijack.

**Looking glass.** Choose any AS and any prefix to see every candidate route that AS holds, best first and marked `*`. Each route shows its AS path (hover for names), next-hop city, local-pref, MED, the relation it was learnt over, and its RPKI status (valid, invalid or not-found).

**Report.** Last month's revenue, transit, IX fees, rent and profit, plus net worth. The chart shows the last 12 months of profit, green above the line and red below.

**Log.** Every event, newest first, coloured by kind. Entries with a longer explanation have a Why? button that reopens it.

**Traceroute.** Pick a source AS and a destination prefix, then Trace. You get one line per hop with the AS, the city and the cumulative latency. The last line says whether the traffic was delivered, dropped or hijacked.

**Tutorial.** Eight steps: build a PoP in a city with a tier-1, buy transit, join an IX, request peering, wait for your first customer, open the looking glass on your own AS, run a traceroute, and turn on a prefix filter. Each step ticks off when its condition holds. Hide tutorial removes the hint line.

**Explainer.** Major events pause the game and open an explanation. Closing it keeps the game paused; press Space to resume.

**End screen.** When the ten years are up or you go bankrupt, the end screen shows the reason, your final net worth, the months played and your best month. After a daily challenge it also asks for a nickname (remembered for next time); Submit sends the run, then shows the server's score, your rank and the leaderboard. New game starts again with a random seed.

**Saving.** The game saves to `localStorage` every 30 ticks and when the page closes. The save includes tutorial progress and profit history.

## Sim API

Import everything from `packages/sim/src/index.ts`.

- `createEngine(seed)` returns an `Engine` for a new game.
- `Engine.state` is the `GameState`. The other fields are caches.
- `step(engine, actions)` applies `actions` in order, then advances one tick.
- `step` throws `ActionError` if an action is invalid or the run has ended.
- `step` is not atomic. If one action throws, the actions before it stay applied and the tick does not advance.
- For all-or-nothing batches, apply actions one by one with `applyAction`, then call `step(engine, [])`. The web worker does this.
- `applyAction(engine, action)` applies one action without advancing time.
- A rejected action throws `ActionError` before any state change.
- Malformed input (not an object, unknown `type`, a missing or wrongly typed field) is rejected the same way.
- `routesOf(engine)` and `trafficOf(engine)` return derived routes and traffic.
- Derived data never enters `GameState`.

### Actions

| Action | Arguments | Unlock |
|---|---|---|
| `buildPop` | `city` | none |
| `closePop` | `city` | none |
| `buyTransit` | `provider`, `city`, `mbps` | none |
| `joinIx` | `ix` | none |
| `leaveIx` | `ix` | none |
| `requestPeering` | `asn`, `ix` | none |
| `upgradeLink` | `link`, `mbps` | none |
| `cancelLink` | `link` | none |
| `setPrice` | `pricePerMbps` (50..5000 cents) | none |
| `setSessionPolicy` | `link`, optional `localPref` (0..1000), `prepend` (0..5), `med` (0..1000) | none |
| `setCustomerFilter` | `link`, `enabled` | none |
| `setRov` | `enabled` | `rov` |
| `createRoa` | none | `roa` |
| `setBlackhole` | `customer`, `enabled` | `blackhole` |

- Capacity `mbps` is 100..100000 in steps of 100.
- `rov` and `roa` unlock at tick 730, or at the first hijack.
- `blackhole` unlocks at tick 1095, or at the first DDoS.

### Replay and hashing

- `replay(seed, log, simVersion)` re-runs a whole game and returns `{ state, score, hash }`.
- `log` is a list of `{ tick, action }` sorted by tick.
- `replay` throws `ActionError` if `simVersion` differs or the log is invalid.
- `stateHash(state)` is FNV-1a 32 of the canonical JSON, as 8 hex chars.
- The hash covers the whole state, log text included.
- Changing a balance value, a log message or any simulation rule changes hashes of existing runs.
- Bump `SIM_VERSION` in `balance.ts` with every such change, so stored logs are not replayed against new rules.

## Deploy

Live at https://play-bgp.jianyuelab.net, on the `jyl-tyo` cluster in namespace `bgp-tycoon`.

**Once, before the first deploy.** An operator applies `k8s/bootstrap.yaml` with an Omni/OIDC kubeconfig. It creates the namespace and lets the CI deployer (`web/deployer`) deploy into it. The deployer cannot create namespaces itself.

**Secrets.** Repo secret `DAILY_SECRET` seeds the daily challenge. Rotating it changes today's seed and splits today's leaderboard, so do not rotate it casually. Org secrets `KUBECONFIG_B64` and `GHCR_PULL_TOKEN` are shared with other apps. The k8s Secrets `runtime` and `ghcr-pull` are rewritten from these on every deploy; never edit them by hand.

**What a deploy does.** `.github/workflows/deploy.yml` runs on every push to `main` and on manual dispatch:

1. Runs `check.yml` (check, lint, test, build).
2. Builds the `Dockerfile` and pushes `ghcr.io/jianyuelab/bgp-tycoon:<commit sha>`.
3. Applies the `ghcr-pull` and `runtime` Secrets, then `k8s/app.yaml` with the image tag filled in.
4. Waits up to 600 s for the rollout.
5. Smoke-checks `/healthz` and `/daily` through Cloudflare. The zone WAF challenges User-Agents without `Mozilla/`, so the check sends one.

One replica with the `Recreate` strategy: SQLite on the 1 Gi Longhorn volume at `/data` is single-writer, and the rate limiter lives in process memory. The container runs as uid 1000 with a read-only root filesystem.

**Monitoring.** Uptime monitor "BGP Tycoon" (category Projects) checks `/healthz` every 60 s on https://status.jianyuelab.net.

## Licence

MIT. See `LICENSE`.
