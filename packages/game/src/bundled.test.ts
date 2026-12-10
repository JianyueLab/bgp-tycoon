import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { KERNEL_WARNING } from "@bgp-tycoon/persona";
import { edit } from "./business/testkit.ts";
import { newState } from "./engine.ts";
import { HINT_IDS, storyHint } from "./hints.ts";
import { kit, m1Done } from "./playkit.ts";
import { birdStub } from "./world.ts";

/** A complete BIRD config names a router id and runs BGP or OSPF. */
const complete = (text: string): boolean => /router id/.test(text) && /protocol (bgp|ospf)/.test(text);
const runs = (text: string): boolean => /protocol device/.test(text) && /protocol kernel/.test(text);

describe("bundled BIRD configs (spec 1.2)", () => {
  test("a new router's stub bird.conf runs a device and a kernel protocol", () => {
    expect(runs(birdStub("r1"))).toBe(true);
  });

  test("every hint reference holding a complete bird.conf runs a device and a kernel protocol", () => {
    const s = newState(1);
    expect(HINT_IDS.filter((id) => complete(english(storyHint(s, id).snippet)) && !runs(english(storyHint(s, id).snippet)))).toEqual([]);
  });

  test("a save whose BIRD config has no kernel protocol warns on load, and its BIRD routes leave the FIB", () => {
    const g = m1Done(1);
    const k = kit(g);
    expect(g.shell(k.r1, "t", "ip route").output).toContain("proto bird");
    edit(g, (s) => {
      const d = s.world.devices.find((x) => x.id === k.r1)!;
      for (const p of ["/etc/bird/bird.conf", "/run/bird/bird.conf"]) d.fs[p] = d.fs[p]!.replace(/^protocol kernel .*\n/gm, "");
    });
    expect(g.readFile(k.r1, "/var/log/bird.log")!.trimEnd().split("\n").at(-1)).toBe(KERNEL_WARNING);
    expect(g.shell(k.r1, "t", "ip route").output).not.toContain("proto bird");
  });

  test("a version 8 save whose BIRD config has no kernel protocol gains one on load and keeps its BIRD routes", () => {
    const g = m1Done(1);
    const k = kit(g);
    const before = g.shell(k.r1, "t", "ip route").output.split("\n").filter((l) => l.includes("proto bird")).length;
    expect(before).toBeGreaterThan(0);
    edit(g, (s) => {
      s.version = 8;
      const d = s.world.devices.find((x) => x.id === k.r1)!;
      for (const p of ["/etc/bird/bird.conf", "/run/bird/bird.conf"]) d.fs[p] = d.fs[p]!.replace(/^protocol kernel .*\n/gm, "");
    });
    expect(g.shell(k.r1, "t", "ip route").output.split("\n").filter((l) => l.includes("proto bird")).length).toBe(before);
    expect(g.readFile(k.r1, "/etc/bird/bird.conf")).toContain("protocol kernel { ipv6 { export all; }; }");
  });

  test("a BIRD router in storage from an older save runs today's rules too", () => {
    const g = m1Done(1);
    const k = kit(g);
    edit(g, (s) => {
      const i = s.world.devices.findIndex((x) => x.id === k.r1);
      const d = s.world.devices.splice(i, 1)[0]!;
      delete d.applied!.kernel;
      s.world.stored = [...(s.world.stored ?? []), d];
    });
    expect(edit(g, (s) => s.world.stored?.find((x) => x.id === k.r1)?.applied?.kernel)).toBeDefined();
  });
});
