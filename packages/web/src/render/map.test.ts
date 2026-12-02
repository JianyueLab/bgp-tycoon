import { describe, expect, test } from "bun:test";
import type { World } from "@bgp-tycoon/core";
import { createCamera, zoomAt } from "../../camera.ts";
import { PALETTE, PALETTE_COLOURS } from "../../render/palette.ts";
import type { FromWorker, View } from "../protocol.ts";
import { createHandler } from "../worker/handler.ts";
import { alertCities, cityPx, datacenterPx, drawFrame, routerAt, routerPx, utilColour } from "./map.ts";

/** A game with two player routers in the home datacenter joined by a circuit. */
function game(): { world: World; view: View } {
  const out: FromWorker[] = [];
  const h = createHandler((m) => out.push(m));
  h.onMessage({ type: "new", seed: "v2-map", difficulty: "easy" });
  const w = h.engine!.state.world;
  const home = w.routers.find((r) => r.asn === w.playerAsn)!;
  h.onMessage({ type: "action", reqId: 1, action: { type: "buyRouter", datacenter: home.datacenter, model: "small" } });
  const [first, second] = h.engine!.state.routers.map((o) => o.router);
  h.onMessage({ type: "action", reqId: 2, action: { type: "orderCircuit", a: first!, b: second!, mbps: 10_000 } });
  const world = out.findLast((m) => m.type === "world")!;
  const view = out.findLast((m) => m.type === "view")!;
  expect(out.filter((m) => m.type === "actionResult").every((m) => m.ok)).toBe(true);
  return { world: (world as { world: World }).world, view: (view as { view: View }).view };
}

function fakeCtx(styles: unknown[]): CanvasRenderingContext2D {
  return {
    imageSmoothingEnabled: true,
    set fillStyle(v: unknown) {
      styles.push(v);
    },
    fillRect() {},
    setTransform() {},
    drawImage() {},
  } as unknown as CanvasRenderingContext2D;
}

describe("v2 map", () => {
  test("both views draw only palette colours at every zoom", () => {
    const { world, view } = game();
    const mine = world.routers.filter((r) => r.asn === world.playerAsn);
    for (const mode of ["world", "network"] as const) {
      for (const zoom of [1, 2, 3] as const) {
        const styles: unknown[] = [];
        const camera = zoomAt(createCamera(1920, 1000), zoom, 960, 500);
        drawFrame(fakeCtx(styles), { mode, world, view, camera, time: 0, terrain: {} as CanvasImageSource, selectedRouter: mine[0]!.id });
        expect(styles.length).toBeGreaterThan(0);
        for (const st of styles) expect(PALETTE_COLOURS as readonly unknown[]).toContain(st);
      }
    }
  });

  test("routers sit at their datacenter, spread apart, and routerAt picks them", () => {
    const { world } = game();
    const [a, b] = world.routers.filter((r) => r.asn === world.playerAsn);
    const pa = routerPx(world, a!.id);
    const pb = routerPx(world, b!.id);
    expect(pa).toEqual(datacenterPx(world, a!.datacenter));
    expect(pa).not.toEqual(pb);
    expect(routerAt(world, pa.x + 1, pa.y)).toBe(a!.id);
    expect(routerAt(world, pb.x, pb.y - 1)).toBe(b!.id);
    expect(routerAt(world, -50, -50)).toBeNull();
    const c = cityPx(world.cities[world.datacenters[a!.datacenter]!.city]!);
    expect(Math.abs(pa.x - c.x) + Math.abs(pa.y - c.y)).toBeLessThan(16);
  });

  test("utilisation colours: green < 70 %, amber < 90 %, red above", () => {
    expect(utilColour(0.5)).toBe(PALETTE.green);
    expect(utilColour(0.75)).toBe(PALETTE.amber);
    expect(utilColour(0.95)).toBe(PALETTE.red);
  });

  test("alertCities marks the ends of a cut link and the IX city of an outage", () => {
    const { world, view } = game();
    const link = world.links[view.links[0]!.id]!;
    const city = world.datacenters[world.routers[link.a.router]!.datacenter]!.city;
    const ev = { id: 1, start: 0, end: 5, link: null, ix: null, customer: null, edits: [], ddosMbps: 0 };
    const cut: View = { ...view, events: [{ ...ev, kind: "fibreCut", link: link.id }] };
    expect([...alertCities(world, cut)]).toEqual([city]);
    const outage: View = { ...view, events: [{ ...ev, kind: "ixOutage", ix: 0 }] };
    expect([...alertCities(world, outage)]).toEqual([world.ixes[0]!.city]);
  });
});
