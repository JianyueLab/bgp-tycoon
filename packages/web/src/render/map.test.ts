import { expect, test } from "bun:test";
import { createHandler } from "../worker/handler.ts";
import { createCamera, zoomAt } from "../camera.ts";
import type { FromWorker, View } from "../protocol.ts";
import type { World } from "@bgp-tycoon/sim";
import { alertCities, cityAt, cityPx, drawFrame } from "./map.ts";
import { PALETTE_COLOURS } from "./palette.ts";

function game(): { world: World; view: View; h: ReturnType<typeof createHandler> } {
  const out: FromWorker[] = [];
  const h = createHandler((m) => out.push(m));
  h.onMessage({ type: "new", seed: "map-seed" });
  const s = h.engine!.state;
  const me = s.world.ases.find((a) => a.asn === s.world.playerAsn)!;
  const t1 = s.world.ases.find((a) => a.kind === "tier1" && a.cities.some((c) => !me.cities.includes(c)))!;
  const city = t1.cities.find((c) => !me.cities.includes(c))!;
  h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
  h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider: t1.asn, city, mbps: 1000 } });
  const world = (out.filter((m) => m.type === "world").at(-1) as { world: World }).world;
  const view = (out.filter((m) => m.type === "view").at(-1) as { view: View }).view;
  return { world, view, h };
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

test("drawFrame draws only palette colours at every zoom", () => {
  const { world, view, h } = game();
  const s = h.engine!.state;
  const linkCity = world.links.at(-1)!.city;
  const withEvent: View = { ...view, events: [{ id: 1, kind: "fiberCut", start: 0, end: 5, links: [world.links.length - 1], asn: -1, prefix: -1, ix: -1 }] };
  expect(alertCities(world, withEvent).has(linkCity)).toBe(true);
  for (const zoom of [1, 2, 3] as const) {
    const styles: unknown[] = [];
    const camera = zoomAt(createCamera(1920, 1000), zoom, 960, 500);
    drawFrame(fakeCtx(styles), { world, view: withEvent, camera, time: 0, terrain: {} as CanvasImageSource, selectedCity: s.world.cities[0]!.id });
    expect(styles.length).toBeGreaterThan(0);
    for (const st of styles) expect(PALETTE_COLOURS as readonly unknown[]).toContain(st);
  }
});

test("cityAt picks the nearest city within 6 logical pixels", () => {
  const { world } = game();
  const c = world.cities[3]!;
  const p = cityPx(c);
  expect(cityAt(world, p.x + 2, p.y - 3)).toBe(c.id);
  expect(cityAt(world, -50, -50)).toBeNull();
});
