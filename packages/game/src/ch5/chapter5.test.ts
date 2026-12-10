import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit, netOf } from "../business/testkit.ts";
import { CAST } from "../cast.ts";
import { decodeState, encodeState } from "../codec.ts";
import type { GameEngine } from "../engine.ts";
import { halvesText } from "../faults/overlay.ts";
import { storyHint } from "../hints.ts";
import { send } from "../mail.ts";
import { apply, m2Done, namesOf, snippetFiles, subjects } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { competing, limitGap, rovGap } from "./checks.ts";
import { withLimits, withRov } from "./conf.ts";
import { TIMELINE_ROWS } from "./review.ts";
import { cast5, START_DELAY } from "./story.ts";

const SEED = 11;
const state = (g: GameEngine): GameState => decodeState(g.save());
const step = (g: GameEngine) => state(g).ch5.step;
const snippet = (g: GameEngine, id: string) => english(storyHint(state(g), id).snippet);
const lastMail = (g: GameEngine, subject: string) => g.view().mail.findLast((m) => english(m.subject) === subject)!;

/** M2 by script, the M3 story by a competent player, then chapter 4 marked done (its own test plays it). */
function ch4Done(): { g: GameEngine; day: () => void } {
  const g = m2Done(SEED);
  const archetype = { ...ARCHETYPES.cautious };
  const player = new Player(g, archetype);
  for (let i = 0; i < 80 && g.businessView().story < 5; i++) player.day();
  expect(g.businessView().story).toBe(5);
  edit(g, (s) => {
    s.ix.story = 7;
    // No random faults in the way of the scripted incident.
    s.faults.nextDay = 100_000;
    send(s, { thread: "ix-join", subject: tx("mail.ch4.done.subject", { short: s.names.ix.short }), body: tx("common.verbatim", { text: "done" }), from: tx("common.verbatim", { text: "cto" }) });
  });
  return { g, day: () => g.endDay() };
}

/** Days until the chapter reaches `n` (at most `max`). */
function until(g: GameEngine, n: number, max = 12): void {
  for (let i = 0; i < max && step(g) < n; i++) g.endDay();
  expect(step(g)).toBeGreaterThanOrEqual(n);
}

describe("chapter 5: the big incident", () => {
  test("played end to end with the guided-mode references: confirm, ROAs, RPKI and ROV, tickets, compete and withdraw, review", () => {
    const { g, day } = ch4Done();
    for (let i = 0; i < START_DELAY + 3 && step(g) === 0; i++) day();
    expect(step(g)).toBe(1);
    const s0 = state(g);
    const p = cast5(s0)!;
    const n = namesOf(g);
    const addr = /traceroute (\S+)/.exec(snippet(g, "ch5-confirm"))![1]!;
    const dev = /ssh (\S+)/.exec(snippet(g, "ch5-confirm"))![1]!;
    const proto = /show protocols all (\S+)/.exec(snippet(g, "ch5-confirm"))![1]!;
    const start = lastMail(g, `Incident: ${p.c.name} unreachable — all hands`);
    expect(english(start.from)).toContain(CAST.cto.name);
    expect(start.hint?.id).toBe("ch5-confirm");
    const jump = /went from (\d+) to (\d+) routes/.exec(english(start.body))!;
    expect(Number(jump[2]) - Number(jump[1])).toBeGreaterThan(20);

    // The hijack is real: our router's best route for the customer is a more-specific from the careless upstream.
    const route = g.shell(dev, "t", `birdc show route for ${addr} all`).output;
    expect(route).toContain(halvesText(p.c.prefix4)[0]!);
    expect(route).toContain(`BGP.as_path: ${p.u.asn} ${p.hijacker.asn}`);
    expect(g.shell(dev, "t", `birdc show protocols all ${proto}`).output).toMatch(/Routes:\s+\d+ imported/);
    // The leak: more-specifics with the leaker between the two upstreams in the path.
    expect(netOf(g).rib.get(dev)!.some((r) => r.bgp?.asPath.join(" ").startsWith(`${p.u.asn} ${p.leaker.asn} ${p.v.asn}`))).toBe(true);

    // 1. Confirm with traceroute.
    const trace = g.shell(dev, "t", `traceroute ${addr}`).output;
    expect(trace).not.toContain(addr.replace(/\.\d+$/, "") + " ");
    expect(step(g)).toBe(2);
    expect(subjects(g)).toContain(`Re: Incident: ${p.c.name} — confirmed hijack`);
    expect(subjects(g)).toContain(`Option: announce the more-specifics of ${p.c.prefix4} ourselves`);

    // Optional: compete with the more-specifics (an upstream hears them).
    const compete = snippetFiles(g, snippet(g, "ch5-compete"));
    for (const [d, f] of Object.entries(compete)) apply(g, d, f);
    expect(competing(state(g), netOf(g))).toBe(true);
    expect(state(g).ch5.competed).toBe(state(g).day);

    // 2. ROAs from the reference rows, in the RIR portal; customers' ROAs are signed for them (sponsoring LIR).
    const rows = [...snippet(g, "ch5-roa").matchAll(/^\s+(\S+)\s+max length (\d+)\s+AS(\d+)$/gm)];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) g.roaAdd(r[1]!, Number(r[2]), Number(r[3]));
    expect(step(g)).toBe(3);
    expect(g.registryView().roas.find((r) => r.prefix === p.c.prefix4)!.maintainer).toBe(p.c.name);
    const rovMail = english(lastMail(g, "Re: Incident — RPKI and route origin validation").body);
    for (const u of n.upstreams) expect(rovMail).toContain(u.name);

    // 3. RPKI caches and ROV on every eBGP import, from the reference files.
    for (const [d, f] of Object.entries(snippetFiles(g, snippet(g, "ch5-rov")))) apply(g, d, f);
    expect(rovGap(state(g), netOf(g))).toBeNull();
    expect(step(g)).toBe(4);
    expect(g.shell(dev, "t", "birdc show protocols").output).toMatch(/rpki_\S+\s+RPKI\s+---\s+up/);
    // The customer's ROA reaches the caches tomorrow: then the hijack is invalid and filtered on our routers.
    day();
    expect(netOf(g).filtered.get(dev)!.some((r) => r.bgp?.asPath.at(-1) === p.hijacker.asn)).toBe(true);
    expect(g.shell(dev, "t", `birdc show route for ${addr} all`).output).not.toContain(` ${p.hijacker.asn}`);

    // 4. Tickets with the careless upstream, one per problem; the NOC fixes each.
    g.raiseSupplierTicket(p.u.id, null, `AS${p.hijacker.asn} announces ${halvesText(p.c.prefix4).join(", ")}`);
    expect(() => g.raiseSupplierTicket(p.u.id, null, "the leak")).toThrow();
    for (let i = 0; i < 4 && state(g).faults.faults.find((f) => f.id === state(g).ch5.hijack)!.state === "active"; i++) day();
    g.raiseSupplierTicket(p.u.id, null, `AS${p.leaker.asn} leaks more-specifics`);
    expect(step(g)).toBe(5);
    expect(subjects(g)).toContain("Re: Incident — import limits");

    // 5. Import limits on every customer and peer session; upstreams stay unlimited.
    expect(limitGap(state(g), netOf(g))).not.toBeNull();
    for (const [d, f] of Object.entries(snippetFiles(g, snippet(g, "ch5-limits")))) apply(g, d, f);
    expect(limitGap(state(g), netOf(g))).toBeNull();
    expect(step(g)).toBe(6);
    expect(state(g).ch5.done.limits).toBe(state(g).day);

    // The RFO arrives the working day after the last fix; our more-specifics must go before the review.
    for (let i = 0; i < 6 && !state(g).ch5.rfo; i++) day();
    const rfo = english(lastMail(g, `RFO: route leak and hijack via ${p.u.short} affecting ${p.c.name}`).body);
    expect(rfo).toContain(`AS${p.hijacker.asn}`);
    expect(step(g)).toBe(6);
    expect(subjects(g)).toContain(`Re: Incident — withdraw our more-specifics of ${p.c.prefix4}`);
    const competeDev = Object.keys(compete)[0]!;
    apply(g, competeDev, { "/etc/bird/bird.conf": g.readFile(competeDev, "/etc/bird/bird.conf")!.replace(/\nprotocol static compete4 \{[^}]*\}\n?/, "\n") });
    expect(state(g).ch5.withdrawn).not.toBeNull();
    expect(step(g)).toBe(7);
    const review = lastMail(g, `Post-incident review: ${p.c.name}`);
    expect(review.action).toEqual({ kind: "review" });

    // 6. The review, answered from the mail: grade A, the CTO and finance answer, reputation goes up.
    const s = state(g);
    const v = g.reviewView();
    expect(v.open).toBe(true);
    const rep = g.businessView().reputation;
    const t = s.ch5.times!;
    const r = g.submitReview({
      causes: ["hijack", "leak"],
      timeline: Object.fromEntries(TIMELINE_ROWS.map((row) => [row, t[row]!])),
      actions: ["roa", "rov", "ticket", "limits", "compete", "withdraw"],
      improvements: ["keepRov", "roaOnProvision", "limitsEverywhere", "alerting", "upstreamFilters"],
      summary: "Hijack and leak through the same upstream.",
    });
    expect(r).toMatchObject({ score: 100, grade: "A" });
    expect(step(g)).toBe(8);
    expect(english(lastMail(g, "Re: Post-incident review — grade A").from)).toContain(CAST.cto.name);
    expect(english(lastMail(g, `The ${p.c.name} incident: cost`).from)).toContain(CAST.finance.name);
    expect(g.businessView().reputation).toBeGreaterThan(rep);
    expect(() => g.submitReview(r.input)).toThrow("no post-incident review is due");
    expect(decodeState(encodeState(state(g))).ch5.review?.grade).toBe("A");
  }, 90_000);

  test("a careless review loses points: wrong causes, times and claimed actions are listed back", () => {
    const { g } = ch4Done();
    until(g, 1, START_DELAY + 3);
    edit(g, (s) => {
      // Straight to the review: the upstream fixed both, the RFO went out.
      for (const f of s.faults.faults) if (f.id === s.ch5.hijack || f.id === s.ch5.leak) Object.assign(f, { state: "fixed", endDay: s.day });
      s.ch5.times!.hijackEnd = { day: s.day, minute: 480 };
      s.ch5.times!.leakEnd = { day: s.day, minute: 500 };
      s.ch5.rfo = true;
      s.ch5.step = 6;
    });
    edit(g, () => {});
    g.endDay();
    expect(step(g)).toBe(7);
    const t = state(g).ch5.times!;
    const r = g.submitReview({
      causes: ["fibre"],
      timeline: { hijackStart: t.hijackStart, leakStart: { day: t.leakStart.day, minute: (t.leakStart.minute + 120) % 1440 }, hijackEnd: { day: 1, minute: 0 }, leakEnd: t.leakEnd! },
      actions: ["rov", "ticket", "shutUpstream"],
      improvements: ["rpkiOff"],
      summary: "",
    });
    expect(r.grade).toBe("D");
    expect(r.wrong.causes).toEqual(["leak", "hijack", "fibre"]);
    expect(r.wrong.timeline).toEqual(["leakStart", "hijackEnd"]);
    expect(r.wrong.actions).toContain("rov");
    const body = english(lastMail(g, "Re: Post-incident review — grade D").body);
    expect(body).toContain("not a cause: A fibre fault");
    expect(body).toContain("we did not do this: We reject RPKI-invalid routes on every eBGP session");
    expect(body).toContain("this would make things worse: Turn RPKI off again");
  }, 90_000);

  test("a hijack fixed before any traceroute (an early ticket) still moves step 1 on", () => {
    const { g } = ch4Done();
    until(g, 1, START_DELAY + 3);
    const p = cast5(state(g))!;
    g.raiseSupplierTicket(p.u.id, null, `AS${p.hijacker.asn} announces ${halvesText(p.c.prefix4).join(", ")}`);
    for (let i = 0; i < 6 && state(g).faults.faults.find((f) => f.id === state(g).ch5.hijack)!.state === "active"; i++) g.endDay();
    expect(state(g).faults.faults.find((f) => f.id === state(g).ch5.hijack)!.state).not.toBe("active");
    expect(step(g)).toBe(2);
    expect(state(g).ch5.done.confirm).toBeDefined();
  }, 90_000);

  test("a save with malformed nested chapter 5 state is refused", () => {
    const { g } = ch4Done();
    until(g, 1, START_DELAY + 3);
    const bad = (f: (s: GameState) => void) => {
      const s = state(g);
      f(s);
      return () => decodeState(encodeState(s));
    };
    expect(bad((s) => Object.assign(s.ch5.times!, { hijackStart: { day: "x" } }))).toThrow();
    expect(bad((s) => Object.assign(s.ch5.done, { roa: "yes" }))).toThrow();
    expect(bad((s) => Object.assign(s.ch5, { review: { grade: "Z" } }))).toThrow();
    expect(bad((s) => Object.assign(s.ch5, { hijacker: { name: 1 } }))).toThrow();
  }, 90_000);
});

describe("chapter 5 references and checks", () => {
  const conf = `router id 10.0.0.1;
protocol static { ipv4; route 192.0.2.0/24 blackhole; }
filter ix_in4 { if net = 0.0.0.0/0 then reject; accept; }
protocol bgp up { local as 64500; neighbor 10.0.0.2 as 64501; ipv4 { import all; export none; }; }
protocol bgp up6 { local as 64500; neighbor fd00::2 as 64501; ipv6 { import filter { bgp_local_pref = 200; accept; }; export none; }; }
protocol bgp cust { local as 64500; neighbor 10.0.1.2 as 64502; ipv4 { import where net ~ [ 198.51.100.0/24 ]; export all; }; }
protocol bgp rs1 { local as 64500; neighbor 10.0.2.2 as 64503; ipv4 { import filter ix_in4; export none; }; }
protocol bgp ibgp { local as 64500; neighbor 10.0.0.9 as 64500; ipv4 { import all; export all; }; }
`;

  test("the ROV rewrite validates every eBGP channel and leaves iBGP alone", () => {
    const out = withRov(conf, [{ name: "rpki_a", addr: "192.0.2.10", port: 3323 }])!;
    expect(out.startsWith("roa4 table r4;\nroa6 table r6;")).toBe(true);
    expect(out).toContain("ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID; export none; }");
    expect(out).toContain("import filter { if roa_check(r6, net, bgp_path.last) = ROA_INVALID then reject; bgp_local_pref = 200;");
    expect(out).toContain("import where roa_check(r4, net, bgp_path.last) != ROA_INVALID && (net ~ [ 198.51.100.0/24 ]);");
    expect(out).toContain("filter ix_in4 {\n  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;");
    expect(out).toContain("protocol bgp ibgp { local as 64500; neighbor 10.0.0.9 as 64500; ipv4 { import all; export all; }; }");
    expect(withRov(out, [])).toBe(out);
  });

  test("the limits rewrite adds a limit to the chosen sessions only", () => {
    const out = withLimits(conf, (peerAs) => (peerAs === 64502 || peerAs === 64503 ? 12 : null))!;
    expect(out).toContain("ipv4 { import where net ~ [ 198.51.100.0/24 ]; export all; import limit 12 action block; }");
    expect(out).toContain("ipv4 { import filter ix_in4; export none; import limit 12 action block; }");
    expect(out).toContain("ipv4 { import all; export none; }");
  });

  test("limits are checked by the running config: below a full table, blocking, on every customer and peer family", () => {
    const { g } = ch4Done();
    const s = state(g);
    const net = netOf(g);
    const gap = limitGap(s, net);
    expect(gap?.why).toBe("none");
    // A save loads its BIRD routers from their /run snapshots, so the limits go into the config files.
    const rewrite = (x: GameState, f: (conf: string) => string) => {
      for (const d of x.world.devices) for (const p of ["/etc/bird/bird.conf", "/run/bird/bird.conf"]) if (d.fs[p] !== undefined) d.fs[p] = f(d.fs[p]);
    };
    edit(g, (x) => {
      const customers = new Set(x.business.customers.map((c) => c.asn));
      rewrite(x, (conf) => withLimits(conf, (peerAs) => (customers.has(peerAs) ? 10 : null)) ?? conf);
    });
    expect(limitGap(state(g), netOf(g))).toBeNull();
    edit(g, (x) => rewrite(x, (conf) => conf.replaceAll("import limit 10 action block;", "import limit 10 action warn;")));
    expect(limitGap(state(g), netOf(g))?.why).toBe("none");
  }, 90_000);
});
