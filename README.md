# BGP Tycoon

**v3 is in progress.** v3 is a full rewrite: a pixel-art desktop OS in the browser where you
SSH into a Linux + BIRD router, write systemd-networkd and `bird.conf` files, and run a small
network business. Milestone M1 is under construction on branch `v3/m1`.

## Earlier versions

- `v1-archive` — the v1 simulation.
- `v2-archive` — v2, the last state of `main` before the rewrite.

Check one out with `git checkout v2-archive`.

## Layout

| Package | Purpose |
|---|---|
| `packages/net` | Vendor-neutral network core |
| `packages/persona` | Device personalities (`linux-bird`) |
| `packages/game` | World, scenario, mail, day loop, saves |
| `packages/desktop` | React desktop app (Vite) |

## Running

Requires Bun 1.4.5.

```bash
bun install
bun run dev      # Vite dev server
bun run check    # type-check every package
bun run test
bun run build    # static site in packages/desktop/dist
```

## License

MIT
