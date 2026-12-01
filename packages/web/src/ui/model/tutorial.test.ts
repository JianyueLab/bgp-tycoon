import { describe, expect, test } from "bun:test";
import { newGame, playedGame } from "./fixture.ts";
import { emptyTutorial, TUTORIAL_STEPS, tutorialProgress, type TutorialProgress } from "./tutorial.ts";

const doneOf = (p: TutorialProgress) => p.steps.map((s) => s.done);

describe("tutorialProgress", () => {
  test("a new game is on step 1", () => {
    const g = newGame();
    const p = tutorialProgress(g.world, g.view, emptyTutorial());
    expect(TUTORIAL_STEPS.length).toBe(8);
    expect(p.steps.map((s) => s.text)).toEqual([...TUTORIAL_STEPS]);
    expect(doneOf(p)).toEqual([false, false, false, false, false, false, false, false]);
    expect(p.current).toBe(0);
    expect(p.done).toEqual([]);
  });

  test("steps 1-4 follow PoP, transit, IX and peering", () => {
    const p = playedGame();
    const progress = tutorialProgress(p.world, p.view, emptyTutorial());
    expect(doneOf(progress).slice(0, 4)).toEqual([true, true, true, true]);
    expect(progress.current).toBe(4);
    expect(progress.done).toEqual([0, 1, 2, 3]);

    // A PoP only counts in a city with a tier-1.
    const noTier1 = { ...p.world, ases: p.world.ases.filter((a) => a.kind !== "tier1") };
    expect(tutorialProgress(noTier1, p.view, emptyTutorial()).steps[0]!.done).toBe(false);
  });

  test("step 5 completes with the first customer, 6 and 7 from UI flags, 8 with a prefix filter", () => {
    const g = playedGame();
    for (let i = 0; i < 40 && g.view.customers.length === 0; i++) g.run(30);
    const c = g.view.customers[0]!;
    let ui = emptyTutorial();
    let p = tutorialProgress(g.world, g.view, ui);
    expect(p.steps[4]!.done).toBe(true);
    expect(p.current).toBe(5);

    ui = { ...ui, lookingGlassOwn: true };
    p = tutorialProgress(g.world, g.view, ui);
    expect(p.steps[5]!.done).toBe(true);
    expect(p.current).toBe(6);

    ui = { ...ui, traceroute: true };
    p = tutorialProgress(g.world, g.view, ui);
    expect(p.steps[6]!.done).toBe(true);
    expect(p.current).toBe(7);

    g.act({ type: "setCustomerFilter", link: c.link, enabled: true });
    p = tutorialProgress(g.world, g.view, ui);
    expect(doneOf(p)).toEqual([true, true, true, true, true, true, true, true]);
    expect(p.current).toBe(-1);
    expect(p.done).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  test("completed steps stay done after the condition stops holding", () => {
    const g = playedGame();
    const ui = { ...emptyTutorial(), done: tutorialProgress(g.world, g.view, emptyTutorial()).done };
    g.act({ type: "cancelLink", link: g.transitLink });
    g.act({ type: "leaveIx", ix: g.ix });
    const p = tutorialProgress(g.world, g.view, ui);
    expect(doneOf(p).slice(0, 4)).toEqual([true, true, true, true]);
    expect(p.current).toBe(4);
  });

  test("the current step is the first not done, even when later ones are", () => {
    const g = newGame();
    const p = tutorialProgress(g.world, g.view, { ...emptyTutorial(), traceroute: true });
    expect(p.steps[6]!.done).toBe(true);
    expect(p.current).toBe(0);
    expect(p.done).toEqual([6]);
  });
});
