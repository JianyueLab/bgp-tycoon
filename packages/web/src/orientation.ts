import { parseCommand, type Difficulty, type OrientationFacts } from "@bgp-tycoon/engine";

/**
 * The orientation quest: nine steps from selecting a router to reading the bills. Pure: the state-based conditions
 * read `OrientationFacts` (the engine's read-only helper, sent with every view); the UI-based ones read flags the
 * client records from what the player does (`flagFor`). A flag counts only while its step is the current one.
 */

/** A UI action the quest may count. */
export type OrientationEvent =
  | { kind: "select" }
  | { kind: "tab"; tab: string }
  | { kind: "terminal"; command: string; output: string };

/** What a step's Show me switches to and highlights (`data-orient` names). */
export interface ShowMe { tab?: "config" | "terminal" | "bills" | "score"; network?: boolean; buildMenu?: boolean; targets: string[] }

export interface StepContext { facts: OrientationFacts; flags: readonly string[]; difficulty: Difficulty }

export interface Step {
  title: string;
  why: string;
  /** What to do, for the current difficulty. */
  hint(difficulty: Difficulty): string;
  done(ctx: StepContext): boolean;
  /** The flag `event` sets while this step is current, or null. */
  flagFor?(event: OrientationEvent): string | null;
  show(difficulty: Difficulty): ShowMe;
}

/** Saved progress: completed step indexes (they stay complete), recorded flags, and whether the card is hidden. */
export interface OrientationProgress { done: number[]; flags: string[]; hidden: boolean }

/** True for `show protocols …` that the router answered (not a syntax error). */
export function isShowProtocols(command: string, output: string): boolean {
  return parsed(command)?.kind === "protocols" && !output.startsWith("syntax error");
}

/** True for `show route … for <ip|prefix>` whose answer holds a route. */
export function isRouteLookup(command: string, output: string): boolean {
  const c = parsed(command);
  return c?.kind === "route" && c.for !== null && output.includes("Table master");
}

function parsed(command: string) {
  try {
    return parseCommand(command);
  } catch {
    return null;
  }
}

const tabFlag = (tab: string, flag: string) => (ev: OrientationEvent) => (ev.kind === "tab" && ev.tab === tab ? flag : null);
const easy = (d: Difficulty) => d === "easy";

export const STEPS: readonly Step[] = [
  {
    title: "Select your router",
    why: "Everything you configure lives on a router. Your first one sits in a rack in your home city.",
    hint: () => "Switch the map to My network and click your router.",
    done: ({ flags }) => flags.includes("select"),
    flagFor: (ev) => (ev.kind === "select" ? "select" : null),
    show: () => ({ network: true, targets: ["map", "map-toggle"] }),
  },
  {
    title: "Apply a config",
    why: "A router does nothing until it runs a bird.conf. The config tells BIRD which routes to originate and which neighbours to talk to.",
    hint: (d) => (easy(d) ? "Easy writes and applies it for you: open the Config tab and read it." : "Open the Config tab, read the starter draft and press Apply."),
    done: ({ facts, flags, difficulty }) => facts.configured.length > 0 && (!easy(difficulty) || flags.includes("config-open")),
    flagFor: tabFlag("config", "config-open"),
    show: (d) => ({ tab: "config", targets: easy(d) ? ["tab-config"] : ["config-apply"] }),
  },
  {
    title: "Order transit",
    why: "Transit is how you reach the rest of the Internet: a provider carries your traffic for a monthly commit.",
    hint: () => "Build → Order transit. A 1 Gbps commit on a 10G port is plenty to start.",
    done: ({ facts }) => facts.transit.length > 0,
    show: () => ({ buildMenu: true, targets: ["build", "build-transit"] }),
  },
  {
    title: "Configure the transit session",
    why: "Ordering transit only lays the circuit. BGP needs a session to the provider in your config before any route flows.",
    hint: (d) =>
      easy(d)
        ? "Open the Config tab and find the generated up_… session to your provider."
        : "The order appended a commented snippet to the draft: remove one leading \"# \" from each code line and Apply.",
    done: ({ facts, flags, difficulty }) => facts.transit.some((t) => t.sessions.length > 0) && (!easy(difficulty) || flags.includes("session-open")),
    flagFor: tabFlag("config", "session-open"),
    show: () => ({ tab: "config", targets: ["config-editor"] }),
  },
  {
    title: "Check the session is up",
    why: "A configured session is not a working one. BIRD shows each protocol's state; Established means routes are being exchanged.",
    hint: () => "Wait for the session to come up (unpause), then run show protocols in the Terminal.",
    done: ({ facts, flags }) => facts.transit.some((t) => t.sessions.some((x) => x.established)) && flags.includes("show-protocols"),
    flagFor: (ev) => (ev.kind === "terminal" && isShowProtocols(ev.command, ev.output) ? "show-protocols" : null),
    show: () => ({ tab: "terminal", targets: ["terminal-input", "sessions"] }),
  },
  {
    title: "Look up a route",
    why: "The routing table decides where each packet goes. A lookup shows the best route and the AS path it came over.",
    hint: () => "In the Terminal run show route to list the table, then show route for an address inside one of the prefixes it lists.",
    done: ({ flags }) => flags.includes("route-lookup"),
    flagFor: (ev) => (ev.kind === "terminal" && isRouteLookup(ev.command, ev.output) ? "route-lookup" : null),
    show: () => ({ tab: "terminal", targets: ["terminal-input"] }),
  },
  {
    title: "Sign a customer",
    why: "Customers pay you per Mbps delivered; transit and racks only cost money.",
    hint: () => "Build → Offers lists networks that want to buy from you. Accept one onto your router.",
    done: ({ facts }) => facts.customers.length > 0,
    show: () => ({ buildMenu: true, targets: ["build", "build-offers"] }),
  },
  {
    title: "Filter the customer",
    why: "Never trust a customer's announcements: an import that accepts all lets them leak or hijack routes through you.",
    hint: (d) =>
      easy(d)
        ? "Easy generates a prefix filter for the customer session; wait for it to be applied."
        : "Uncomment the customer snippet in the draft (its import filter accepts only the customer's blocks) and Apply.",
    done: ({ facts }) => facts.customers.some((c) => c.sessions.length > 0 && c.sessions.every((x) => !x.importAll)),
    show: () => ({ tab: "config", targets: ["config-editor"] }),
  },
  {
    title: "Read the bills and the score",
    why: "Bills show where the money goes each month; the score shows how well you serve your customers.",
    hint: () => "Open the Bills tab, then the Score tab.",
    done: ({ flags }) => flags.includes("bills") && flags.includes("score"),
    flagFor: (ev) => (ev.kind === "tab" ? (ev.tab === "bills" ? "bills" : ev.tab === "score" ? "score" : null) : null),
    show: () => ({ targets: ["tab-bills", "tab-score"] }),
  },
];

/** A new game's progress: shown on Easy and Normal, hidden on Hard. */
export function initialProgress(difficulty: Difficulty): OrientationProgress {
  return { done: [], flags: [], hidden: difficulty === "hard" };
}

/** The first step not completed, or null when all are. */
export function currentStep(p: OrientationProgress): number | null {
  const i = STEPS.findIndex((_, k) => !p.done.includes(k));
  return i < 0 ? null : i;
}

/** Records the flag `event` sets for the current step; returns `p` itself when nothing changes. */
export function recordEvent(p: OrientationProgress, event: OrientationEvent): OrientationProgress {
  const i = currentStep(p);
  const flag = i === null ? null : (STEPS[i]!.flagFor?.(event) ?? null);
  if (flag === null || p.flags.includes(flag)) return p;
  return { ...p, flags: [...p.flags, flag] };
}

/** Completes steps in order while the current one's condition holds; returns `p` itself when nothing changes. */
export function advance(p: OrientationProgress, facts: OrientationFacts, difficulty: Difficulty): OrientationProgress {
  let out = p;
  for (let i = currentStep(out); i !== null && STEPS[i]!.done({ facts, flags: out.flags, difficulty }); i = currentStep(out)) {
    out = { ...out, done: [...out.done, i] };
  }
  return out;
}

/** Every step completed and the card hidden. */
export function skipAll(p: OrientationProgress): OrientationProgress {
  return { ...p, done: STEPS.map((_, i) => i), hidden: true };
}

/** Validates saved or imported progress field by field; undefined when it is not progress at all. */
export function progressOf(value: unknown): OrientationProgress | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const done = Array.isArray(v.done) ? [...new Set(v.done.filter((x): x is number => Number.isInteger(x) && x >= 0 && x < STEPS.length))] : [];
  const flags = Array.isArray(v.flags) ? [...new Set(v.flags.filter((x): x is string => typeof x === "string"))] : [];
  return { done, flags, hidden: v.hidden === true };
}
