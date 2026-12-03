/** The side stories of spec §11, in the order they may trigger. */
import { formatIp } from "@bgp-tycoon/net";
import { firstHost } from "../business/customers.ts";
import { customerFrom } from "../business/mails.ts";
import { adjustReputation } from "../business/tickets.ts";
import type { Customer } from "../business/types.ts";
import { tx } from "@bgp-tycoon/i18n";
import { addFault } from "../faults/index.ts";
import { liveCustomers, symptomPresent } from "../faults/kinds.ts";
import { activeFaults, customerById } from "../faults/overlay.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import type { SideStory, SideStoryDef } from "./types.ts";

const thread = (st: SideStory) => `side-${st.id}`;
const action = (st: SideStory) => ({ kind: "sideStory" as const, story: st.id });

/** The recurring broadband customer if it is live and free of faults, else any such customer. */
function slowTarget(s: GameState): Customer | undefined {
  const taken = new Set(activeFaults(s).flatMap((f) => [f.customer, f.victim, f.reporter]));
  const free = liveCustomers(s).filter((c) => !taken.has(c.id));
  return free.find((c) => c.name === s.names.recurring.eyeball) ?? free[0];
}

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
  steps: [(s, net, st) => !symptomPresent(s, net, s.faults.faults.find((f) => f.id === st.fault)!, { customer: customerById(s, st.customer)!, symptom: "stall", upstream: null })],
  fail: () => false,
  end(s, st, how) {
    const c = customerById(s, st.customer)!;
    adjustReputation(s, c, how === "done" ? 0.02 : how === "failed" ? -0.03 : -0.01);
    const body = tx(`side.slow-internet.${how}.body`, { day: st.deadline });
    send(s, { thread: thread(st), from: customerFrom(s, c), subject: tx(`side.slow-internet.${how}.subject`), body: tx("mail.supplierTicket.customerSigned", { body, name: c.name }) });
  },
};

export const STORIES: readonly SideStoryDef[] = [slowInternet];
