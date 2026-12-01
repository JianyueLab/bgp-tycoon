import type { World } from "@bgp-tycoon/sim";
import type { View } from "../../protocol.ts";
import { livePlayerLinks } from "./common.ts";

/** Decision 9, in order. */
export const TUTORIAL_STEPS = [
  "Build a PoP in a city with a tier-1",
  "Buy transit",
  "Join an IX",
  "Request peering",
  "Get your first customer (wait)",
  "Open the Looking glass on your own AS",
  "Run a traceroute",
  "Enable a prefix filter on a customer",
] as const;

/** Saved with the game (`ui.tutorial`). The panels set the two flags; `done` comes from `tutorialProgress`. */
export interface TutorialUi {
  /** Indexes of completed steps, ascending. Completed steps stay done. */
  done: number[];
  /** A looking glass query was run on the player's own AS. */
  lookingGlassOwn: boolean;
  /** A traceroute was run. */
  traceroute: boolean;
  hidden: boolean;
}

export function emptyTutorial(): TutorialUi {
  return { done: [], lookingGlassOwn: false, traceroute: false, hidden: false };
}

export interface TutorialStep {
  text: string;
  done: boolean;
}

export interface TutorialProgress {
  steps: TutorialStep[];
  /** First step not done; -1 when all are done. */
  current: number;
  /** `ui.done` plus the steps whose condition holds now, ascending: store it back into `ui.done`. */
  done: number[];
}

export function tutorialProgress(world: World, view: View, ui: TutorialUi): TutorialProgress {
  const P = world.playerAsn;
  const home = world.ases.find((a) => a.asn === P)?.home;
  const links = livePlayerLinks(world, view);
  const holds = [
    view.pops.some((c) => c !== home && world.ases.some((a) => a.kind === "tier1" && a.cities.includes(c))),
    links.some((l) => l.rel === "p2c" && l.b === P),
    view.ixMemberships.length > 0,
    links.some((l) => l.rel === "p2p"),
    view.customers.length > 0,
    ui.lookingGlassOwn,
    ui.traceroute,
    view.customers.some((c) => view.sessions[c.link]?.allowPrefixes !== undefined),
  ];
  const steps = TUTORIAL_STEPS.map((text, i) => ({ text, done: ui.done.includes(i) || holds[i] === true }));
  const done: number[] = [];
  steps.forEach((s, i) => {
    if (s.done) done.push(i);
  });
  return { steps, current: steps.findIndex((s) => !s.done), done };
}
