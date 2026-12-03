import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "./codec.ts";
import { createGame, newState, type GameEngine } from "./engine.ts";
import { HINT_IDS, storyHint } from "./hints.ts";
import { apply, kit, m1Done, namesOf, r2Racked, step } from "./playkit.ts";
import { playerAddrs } from "./world.ts";
import { edit } from "./business/testkit.ts";

const hinted = (g: GameEngine) => g.view().mail.filter((m) => m.hint).map((m) => [english(m.subject), m.hint!.id]);
const mailWith = (g: GameEngine, id: string) => g.view().mail.findLast((m) => m.hint?.id === id)!;

/**
 * A level-3 snippet's files: sections under `# <dev>: <path>` or `# <path>` headers (whole files) and
 * `# <dev>: add to <path>` (appended to the device's file). Other sections (DCIM, portal steps) are skipped.
 */
function snippetFiles(g: GameEngine, snippet: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  let target: { dev: string; path: string; add: boolean } | null = null;
  let body: string[] = [];
  const flush = () => {
    if (!target) return;
    const files = (out[target.dev] ??= {});
    const text = `${body.join("\n").trim()}\n`;
    files[target.path] = target.add ? `${files[target.path] ?? g.readFile(target.dev, target.path) ?? ""}\n${text}` : text;
  };
  for (const line of snippet.split("\n")) {
    if (!line.startsWith("# ")) {
      body.push(line);
      continue;
    }
    flush();
    body = [];
    const m = /^# (?:([a-z][a-z0-9.-]*): )?(add to )?(\/[^\s,]+)(?:,.*)?$/.exec(line);
    target = m ? { dev: m[1] ?? namesOf(g).routers[0]!, path: m[3]!, add: m[2] !== undefined } : null;
  }
  flush();
  return out;
}

describe("story hints", () => {
  test("every M1–M3 step has three levels with manual links and a reference", () => {
    const s = newState(1);
    expect(HINT_IDS).toEqual(["upstream-a", "traceroute", "prefer-b", "r2-order", "r2-core", "move-b", "maintenance", "m3-quote", "m3-deliver", "m3-visible"]);
    for (const id of HINT_IDS) {
      const h = storyHint(s, id);
      expect(english(h.approach).length).toBeGreaterThan(40);
      expect(h.manual.length).toBeGreaterThan(0);
      for (const href of h.manual) expect(href).toMatch(/^[a-z0-9-]+\.md(#[a-z0-9-]+)?$/);
      expect(english(h.snippet).length).toBeGreaterThan(20);
    }
  });

  test("story mail carries its hint; levels are revealed one at a time and level 3 is counted once", () => {
    const g = createGame();
    g.newGame(1);
    expect(g.view().guided).toBe(true);
    expect(hinted(g)).toEqual([["Welcome to " + g.view().company, "upstream-a"]]);
    const welcome = mailWith(g, "upstream-a");
    expect(welcome.hint).toEqual({ id: "upstream-a", level: 0 });
    expect(g.revealHint(welcome.id)).toBe(1);
    expect(mailWith(g, "upstream-a").hint).toMatchObject({ level: 1 });
    expect(english(mailWith(g, "upstream-a").hint!.approach!)).toContain("networkctl reload");
    expect(mailWith(g, "upstream-a").hint!.manual).toBeUndefined();
    expect(g.revealHint(welcome.id)).toBe(2);
    expect(mailWith(g, "upstream-a").hint!.manual).toContain("first-upstream.md");
    expect(g.revealHint(welcome.id)).toBe(3);
    const { a } = kit(g);
    expect(english(mailWith(g, "upstream-a").hint!.snippet!)).toContain(`neighbor ${playerAddrs(a).peer4} as ${a.asn};`);
    expect(g.revealHint(welcome.id)).toBe(3);
    expect(g.okrView().level3Total).toBe(1);
    // The onboarding quarter has no objectives: nothing to record against yet.
    expect(g.okrView().current).toBeNull();
    // The upstream's provisioning mail is not a story step.
    expect(() => g.revealHint(g.view().mail[1]!.id)).toThrow("has no hint");
  });

  test("guided mode off hides hints and refuses reveals; the choice survives save and load", () => {
    const g = createGame();
    g.newGame(1);
    g.setGuided(false);
    expect(g.view().guided).toBe(false);
    expect(hinted(g)).toEqual([]);
    expect(() => g.revealHint(g.view().mail[0]!.id)).toThrow("guided mode is off");
    const h = createGame();
    h.load(g.save());
    expect(h.view().guided).toBe(false);
    h.setGuided(true);
    expect(hinted(h)).toHaveLength(1);
  });

  test("a level-3 hint in quarter 2 is recorded on the OKR page", () => {
    const g = createGame();
    g.newGame(3);
    edit(g, (s) => {
      s.day = 84;
    });
    g.endDay();
    expect(g.okrView().current?.quarter).toBe(2);
    const id = mailWith(g, "upstream-a").id;
    for (let i = 0; i < 3; i++) g.revealHint(id);
    expect(g.okrView().current?.level3Hints).toBe(1);
    expect(g.okrView().level3Total).toBe(1);
  });

  test("M1 references complete their steps", () => {
    const g = createGame();
    g.newGame(5);
    const s = () => decodeState(g.save());
    for (const [dev, files] of Object.entries(snippetFiles(g, english(storyHint(s(), "upstream-a").snippet)))) apply(g, dev, files);
    expect(step(g)).toBe(3);
    g.shell(kit(g).r1, "t", english(storyHint(s(), "traceroute").snippet).split("\n")[1]!);
    expect(step(g)).toBe(4);
    g.endDay();
    for (const [dev, files] of Object.entries(snippetFiles(g, english(storyHint(s(), "prefer-b").snippet)))) apply(g, dev, files);
    expect(step(g)).toBe(5);
  });

  test("the M2 OSPF and iBGP reference brings the core up", () => {
    const g = r2Racked(7);
    expect(step(g)).toBe(7);
    const files = snippetFiles(g, english(storyHint(decodeState(g.save()), "r2-core").snippet));
    const { b, r1, r2 } = kit(g);
    expect(Object.keys(files)).toEqual([r1, r2]);
    for (const [dev, f] of Object.entries(files)) apply(g, dev, f);
    expect(step(g)).toBe(8);
    expect(english(mailWith(g, "move-b").subject)).toBe(`Re: A second router: ${r2} — move ${b.short}`);
  });

  test("the M3 reference sessions and filter apply on r1", () => {
    const g = m1Done(9);
    const files = snippetFiles(g, english(storyHint(decodeState(g.save()), "m3-deliver").snippet));
    const announce = /filter announce \{[\s\S]*?\n\}/.exec(english(storyHint(decodeState(g.save()), "m3-deliver").snippet))![0];
    const { r1 } = kit(g);
    const bird = files[r1]!["/etc/bird/bird.conf"]!.replace(/filter announce \{[^\n]*\}/, announce);
    expect(() => apply(g, r1, { ...files[r1], "/etc/bird/bird.conf": bird })).not.toThrow();
    expect(g.shell(r1, "t", "birdc show protocols").output).toContain("cust_c1");
  });

  test("a save with an unknown hint or level is refused", () => {
    const s = newState(1);
    s.mail[0]!.hint = "nope";
    expect(() => decodeState(encodeState(s))).toThrow("a mail message is malformed");
    const t = newState(1);
    t.guided.revealed["upstream-a"] = 4 as 3;
    expect(() => decodeState(encodeState(t))).toThrow("a revealed hint is malformed");
    const w = newState(1);
    w.guided.level3 = 1.5;
    expect(() => decodeState(encodeState(w))).toThrow("the guided mode state is malformed");
    const u = newState(1) as unknown as Record<string, unknown>;
    delete u.guided;
    expect(() => decodeState(encodeState(u as never))).toThrow("save is incomplete");
    const v3 = { ...newState(1), version: 3 };
    expect(() => decodeState(encodeState(v3))).toThrow("save version 3 is not supported (expected 6)");
  });
});
