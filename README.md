# bgp-tycoon

Pixel-art BGP management sim in the browser.

Spec: `specs/2026-12-01-bgp-tycoon-design.md` in the JianyueLab workspace repo.

## Packages

- `packages/sim`: deterministic simulation core. No DOM, no wall clock, no floating point.

## Commands

    bun install
    bun run check   # tsc
    bun run lint    # sim purity lint
    bun test
