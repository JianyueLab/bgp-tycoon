/** The side stories of spec §11, in the order they may trigger. */
import { formatIp, forward, type NetState } from "@bgp-tycoon/net";
import { birdConfigure, RUN_BIRD_CONF } from "@bgp-tycoon/persona";
import { byCast } from "../cast.ts";
import type { PlayerDevice } from "../state.ts";
import { firstHost } from "../business/customers.ts";
import { customerFrom } from "../business/mails.ts";
import { adjustReputation } from "../business/tickets.ts";
import type { Customer } from "../business/types.ts";
import { tx } from "@bgp-tycoon/i18n";
import { feedKey, portLinkState, settlePower } from "../dc/index.ts";
import { addFault, injectFault } from "../faults/index.ts";
import { circuitState, liveCustomers, symptomPresent } from "../faults/kinds.ts";
import { activeFaults, customerById } from "../faults/overlay.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import type { SideStory, SideStoryDef } from "./types.ts";
import { M6_STORIES } from "./m6.ts";
import { enableProtocol } from "../limits.ts";

const thread = (st: SideStory) => `side-${st.id}`;
const action = (st: SideStory) => ({ kind: "sideStory" as const, story: st.id });

/** The recurring broadband customer if it is live and free of faults, else any such customer. */
function slowTarget(s: GameState): Customer | undefined {
  const taken = new Set(activeFaults(s).flatMap((f) => [f.customer, f.victim, f.reporter]));
  const free = liveCustomers(s).filter((c) => !taken.has(c.id));
  return free.find((c) => c.name === s.names.recurring.eyeball) ?? free[0];
}

const churned = (s: GameState, st: SideStory) => customerById(s, st.customer)?.state === "churned";

/** 1. "Slow internet": the customer's new equipment has a smaller MTU; diagnosed with large pings, fixed on either end. */
const slowInternet: SideStoryDef = {
  id: "slow-internet",
  after: 20,
  days: 8,
  trigger: (s) => slowTarget(s) !== undefined,
  start(s, st) {
    const c = slowTarget(s)!;
    const f = addFault(s, "customer-mtu", { customer: c.id, value: 1400 });
    st.customer = c.id;
    st.fault = f.id;
    const body = tx("side.slow-internet.offer.body", { addr: formatIp(firstHost(c.prefix4)), day: st.deadline });
    send(s, { thread: thread(st), from: customerFrom(s, c), subject: tx("side.slow-internet.offer.subject"), body: tx("mail.supplierTicket.customerSigned", { body, name: c.name }), action: action(st) });
    return true;
  },
  // Done once large frames cross the customer's link again: their MTU fixed, or ours matched to it.
  // A customer who left ends it quietly: their fault went with them, which is no fix.
  steps: [(s, net, st) => !churned(s, st) && !symptomPresent(s, net, s.faults.faults.find((f) => f.id === st.fault)!, { customer: customerById(s, st.customer)!, symptom: "stall", upstream: null })],
  fail: (s, _net, st) => churned(s, st),
  end(s, st, how) {
    if (churned(s, st)) return;
    const c = customerById(s, st.customer)!;
    adjustReputation(s, c, how === "done" ? 0.02 : how === "failed" ? -0.03 : -0.01);
    const f = s.faults.faults.find((x) => x.id === st.fault && x.state === "active");
    // Declined: their equipment vendor sets the MTU back, so the cause goes with the story.
    if (how === "declined" && f) Object.assign(f, { state: "expired", endDay: s.day });
    const body = tx(`side.slow-internet.${how}.body`, { day: st.deadline });
    send(s, { thread: thread(st), from: customerFrom(s, c), subject: tx(`side.slow-internet.${how}.subject`), body: tx("mail.supplierTicket.customerSigned", { body, name: c.name }) });
  },
};

const BIRD = "/etc/bird/bird.conf";
const BACKUP = "/etc/bird/bird.conf.bak";
const HISTORY = "/root/.bash_history";

/** The intern's router: the first linux-bird router running a BIRD configuration. */
const internRouter = (s: GameState): PlayerDevice | undefined => s.world.devices.find((d) => d.persona === "linux-bird" && d.applied !== null && d.fs[BIRD]?.includes("protocol bgp"));
/** The remote network the intern blackholed: the second upstream's. */
const internTarget = (s: GameState) => s.names.upstreams[1]!;

/** Applies the router's bird.conf as `birdc configure` would, which also enables protocols their limits disabled; null when it loaded, else BIRD's error line. */
function configure(s: GameState, d: PlayerDevice): string | null {
  const host = { ifaces: s.world.topology.devices.find((x) => x.id === d.id)?.ifaces ?? [], fs: d.fs, applied: d.applied };
  const disabled = s.bgpLimits.flatMap((h) => (h.dev === d.id && h.down?.action === "disable" ? [h.name] : []));
  const res = birdConfigure(host, [], false, disabled);
  d.applied = host.applied;
  if (res.ok) for (const name of disabled) enableProtocol(s, d.id, name);
  return res.ok ? null : res.out.at(-1)!;
}

const reachesTarget = (s: GameState, net: NetState, dev: string) => forward(net, dev, firstHost(internTarget(s).specific4)).outcome === "delivered";

/** The lines Jun appended to bird.conf for the blackhole towards `prefix`. */
const internLines = (prefix: string) => ["# jun: testing a blackhole for a ticket", "protocol static intern_test {", "  ipv4;", `  route ${prefix} blackhole;`, "}"];

/** Index of the first of Jun's lines in `lines`, or -1. */
const internAt = (lines: string[], prefix: string): number => {
  const want = internLines(prefix).map((l) => l.trim());
  return lines.findIndex((_, i) => want.every((w, k) => lines[i + k]?.trim() === w));
};

/**
 * Takes Jun's change out again (Dana does it when the player declines or runs out of time), as an engineer would: only
 * his lines go, with the blank line he put in front of them, and whatever else the file holds now stays. Then BIRD is
 * reconfigured so it runs the clean file. When the file no longer has his lines but BIRD still runs them (the player
 * edited the file and did not run `birdc configure`), only the reconfigure is needed; when neither has them, nothing is.
 * Returns BIRD's error when the file does not load: the error is in someone else's edit, which an engineer leaves to
 * its author, so BIRD keeps running the old configuration (blackhole included).
 */
function revertIntern(s: GameState, st: SideStory): string | null {
  const d = s.world.devices.find((x) => x.id === st.device);
  const conf = d?.fs[BIRD];
  if (!d || conf === undefined || !st.prefix) return null;
  const lines = conf.split("\n");
  const at = internAt(lines, st.prefix);
  if (at >= 0) {
    const from = at > 0 && lines[at - 1]!.trim() === "" ? at - 1 : at;
    lines.splice(from, at + internLines(st.prefix).length - from);
    d.fs[BIRD] = lines.join("\n");
  } else if (internAt((d.fs[RUN_BIRD_CONF] ?? "").split("\n"), st.prefix) < 0) return null;
  return configure(s, d);
}

/**
 * 2. The intern's change: yesterday Jun tested a blackhole route on a router and left it there. His shell history and
 * backup are on the box; the story is done once the router reaches the blackholed network again.
 */
const internChange: SideStoryDef = {
  id: "intern-change",
  after: 40,
  days: 3,
  trigger(s, net) {
    const d = internRouter(s);
    return d !== undefined && liveCustomers(s).length > 0 && reachesTarget(s, net(), d.id);
  },
  start(s, st) {
    const d = internRouter(s)!;
    const u = internTarget(s);
    const before = d.fs[BIRD]!;
    d.fs[BACKUP] = before;
    d.fs[BIRD] = `${before}\n${internLines(u.specific4).join("\n")}\n`;
    if (configure(s, d) !== null) {
      d.fs[BIRD] = before;
      delete d.fs[BACKUP];
      configure(s, d);
      return false;
    }
    d.fs[HISTORY] = `${d.fs[HISTORY] ?? ""}cd /etc/bird\ncp bird.conf bird.conf.bak\nvi bird.conf\nbirdc configure\nbirdc show route for ${u.target4}\nexit\n`;
    st.device = d.id;
    st.prefix = u.specific4;
    const c = liveCustomers(s)[0]!;
    send(s, { thread: thread(st), subject: tx("side.intern-change.offer.subject", { router: d.id }), ...byCast(s, "cto", tx("side.intern-change.offer.body", { router: d.id, customer: c.name, target: u.target4, day: st.deadline })), action: action(st) });
    return true;
  },
  steps: [(s, net, st) => reachesTarget(s, net, st.device!)],
  fail: () => false,
  end(s, st, how) {
    const params = { router: st.device!, target: internTarget(s).target4, day: st.deadline };
    const error = how === "done" ? null : revertIntern(s, st);
    if (how === "failed") adjustReputation(s, null, -0.02);
    if (error !== null) {
      send(s, { thread: thread(st), subject: tx("side.intern-change.stuck.subject", params), ...byCast(s, "cto", tx("side.intern-change.stuck.body", { ...params, error })) });
      return;
    }
    const who = how === "done" ? "intern" : "cto";
    send(s, { thread: thread(st), subject: tx(`side.intern-change.${how}.subject`, params), ...byCast(s, who, tx(`side.intern-change.${how}.body`, params)) });
  },
};

/** Daily extra loss of the slowly degrading patch, in dB: slow enough that Monitor warns for days before LOS. */
export const FIBRE_STEP_DB = 0.8;

/** The degrading patch's port as the optics see it now (today's planned maintenance counts as unpowered). */
function fibrePort(s: GameState, st: SideStory) {
  const [dev, port] = st.device!.split(":") as [string, string];
  const down = new Set(s.maintenance.filter((m) => m.day === s.day).map((m) => feedKey(m.rack, m.feed)));
  return portLinkState(s.dc, dev, port, { powered: settlePower(s.dc, down).report.powered });
}

const fibreFault = (s: GameState, st: SideStory) => s.faults.faults.find((f) => f.id === st.fault)!;

/**
 * 3. Fibre slowly degrading: the datacenter's duty manager sees the light on one of the player's circuits falling a
 * little every day. Done once the dirty patch is replaced in DCIM; failed when the link reaches LOS first.
 */
const fibreDegrading: SideStoryDef = {
  id: "fibre-degrading",
  after: 60,
  days: 15,
  trigger: (s) => s.dc.devices.some((d) => d.ports.some((p) => p.optic && !p.failed)),
  start(s, st) {
    const f = injectFault(s, "optic-degrade");
    if (!f) return false;
    f.value = FIBRE_STEP_DB;
    st.fault = f.id;
    st.device = f.port;
    st.customer = f.customer;
    const params = { port: f.port!, rx: fibrePort(s, st).rxDbm, day: st.deadline };
    send(s, { thread: thread(st), subject: tx("side.fibre-degrading.offer.subject", params), ...byCast(s, "dcDuty", tx("side.fibre-degrading.offer.body", params)), action: action(st) });
    return true;
  },
  // The dirty patch gone and the circuit back up on a clean one (on its old port or another).
  steps: [(s, _net, st) => fibreFault(s, st).state === "fixed" && circuitState(s, fibreFault(s, st).circuit!).up],
  // LOS from the dirt itself: taking the patch or optic out to replace it is not a failure.
  fail: (s, _net, st) => fibreFault(s, st).state === "active" && fibrePort(s, st).reason === "low light",
  end(s, st, how) {
    const params = { port: st.device!, day: st.deadline };
    if (how === "declined") {
      // Remote hands fit a fresh patch on the same route; the fault engine sees it repaired at the next check.
      const cable = s.dc.cables.find((c) => c.id === fibreFault(s, st).cable);
      if (cable) delete cable.lossDb;
    }
    if (how === "failed") adjustReputation(s, customerById(s, st.customer) ?? null, -0.03);
    send(s, { thread: thread(st), subject: tx(`side.fibre-degrading.${how}.subject`, params), ...byCast(s, "dcDuty", tx(`side.fibre-degrading.${how}.body`, params)) });
  },
};

/** Spec §11's stories, then §12's (M6), in the order they may trigger. */
export const STORIES: readonly SideStoryDef[] = [slowInternet, internChange, fibreDegrading, ...M6_STORIES];
