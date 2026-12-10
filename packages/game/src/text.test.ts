import { describe, expect, test } from "bun:test";
import { english, isText, type Text } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "./balance/player.ts";
import { decodeState, encodeState } from "./codec.ts";
import { newState } from "./engine.ts";
import { m2Done } from "./playkit.ts";
import type { GameState } from "./state.ts";

/** Every `Text` in `v`, outermost first (nested params are rendered with their parent). */
function texts(v: unknown, out: Text[] = []): Text[] {
  if (isText(v)) out.push(v);
  else if (Array.isArray(v)) for (const x of v) texts(x, out);
  else if (v !== null && typeof v === "object") for (const x of Object.values(v)) texts(x, out);
  return out;
}

describe("player-facing text is stored as catalogue keys (STATE_VERSION 5)", () => {
  test("a year of open play stores only known keys, and every placeholder is filled", () => {
    const g = m2Done(7);
    const player = new Player(g, ARCHETYPES.aggressive);
    for (let i = 0; i < 200; i++) player.day();
    const s = decodeState(g.save());
    const all = texts(s);
    // Mail, tickets with their options and log, ledger, bills, OKRs: hundreds of texts by now.
    expect(all.length).toBeGreaterThan(300);
    const keys = new Set(all.map((t) => t.key));
    for (const k of ["mail.welcome.subject", "mail.enquiry.subject", "ledger.rackRent", "bill.line.commit", "ticket.log.opened", "mail.okr.issue.subject"]) expect(keys.has(k as Text["key"]), k).toBe(true);
    const unfilled = all.map(english).filter((x) => /\{[A-Za-z0-9]+\}/.test(x));
    expect(unfilled).toEqual([]);
  }, 60_000);

  test("saves with text that is not a known key, or plain strings, are refused", () => {
    const damaged = (f: (s: GameState) => void) => {
      const s = newState(1);
      f(s);
      return () => decodeState(encodeState(s));
    };
    expect(damaged((s) => Object.assign(s.mail[0]!, { subject: "Welcome" }))).toThrow("a mail message is malformed");
    expect(damaged((s) => Object.assign(s.mail[0]!, { body: { key: "no.such.key" } }))).toThrow("a mail message is malformed");
    expect(damaged((s) => Object.assign(s.mail[0]!, { subject: { key: "mail.welcome.subject", params: { company: null } } }))).toThrow("a mail message is malformed");
    expect(damaged((s) => Object.assign(s.ledger[0]!, { label: "Opening capital" }))).toThrow("a ledger entry is malformed");
    const old = { ...newState(1), version: 4 };
    expect(() => decodeState(encodeState(old))).toThrow("save version 4 is not supported (expected 9)");
    const v6 = { ...newState(1), version: 6 };
    expect(() => decodeState(encodeState(v6))).toThrow("save version 6 is not supported (expected 9)");
  });
});
