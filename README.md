# bgp-tycoon

Pixel-art BGP management sim in the browser.

Spec: `specs/2026-12-01-bgp-tycoon-design.md` in the JianyueLab workspace repo.

## Packages

- `packages/sim`: deterministic simulation core. No DOM, no wall clock, no floating point.
- `packages/web`: the browser game. Vite, Preact for the DOM, Canvas 2D for the map. The sim runs in a Web Worker.

## Commands

    bun install
    bun run check   # tsc for sim and web
    bun run lint    # sim purity lint
    bun test
    bun run build   # static build into packages/web/dist

## Run locally

    bun install
    bun run dev

Open the URL Vite prints, usually `http://localhost:5173/`.
The game needs a window at least 960 pixels wide.

## Keyboard

| Key | Action |
|---|---|
| Space | Pause or resume |
| 1 | 1 tick per second |
| 2 | 2 ticks per second |
| 3 | 4 ticks per second |

On the map, drag to pan, use the mouse wheel to zoom (1×, 2×, 3×) and click a city to select it.
The game pauses by itself when an event needs your attention.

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
