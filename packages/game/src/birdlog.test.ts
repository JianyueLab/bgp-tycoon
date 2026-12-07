import { describe, expect, test } from "bun:test";
import { createGame } from "./engine.ts";
import { apply, kit, namesOf } from "./playkit.ts";

describe("BIRD filter prints in the log (spec 1.5)", () => {
  test("print output is written after birdc configure, once per configure, at most 100 entries", () => {
    const g = createGame();
    g.newGame(1);
    const k = kit(g);
    const n = namesOf(g);
    const printed = () => g.readFile(k.r1, "/var/log/bird.log")!.split("\n").filter((l) => l.startsWith("<INFO> export "));
    const conf = k.birdA().replace("filter announce { if source", 'filter announce { print "export ", net; if source');
    apply(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": conf });
    const lines = printed();
    expect(lines).toContain(`<INFO> export ${n.prefix4}`);
    expect(lines.length).toBeLessThanOrEqual(100);
    g.endDay();
    expect(printed()).toEqual(lines);
    g.shell(k.r1, "t", "birdc configure");
    expect(printed().length).toBeGreaterThan(lines.length);
    expect(printed().slice(-lines.length)).toEqual(lines);
  });

  test("a configure writes at most 100 print entries", () => {
    const g = createGame();
    g.newGame(1);
    const k = kit(g);
    // Three prints per imported route: over 150 entries for the upstream's routes.
    const conf = k.birdA().replaceAll("import all", 'import filter { print "in ", net; print "in ", net; print "in ", net; accept; }');
    apply(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": conf });
    expect(g.readFile(k.r1, "/var/log/bird.log")!.split("\n").filter((l) => l.startsWith("<INFO> in "))).toHaveLength(100);
  });
});
