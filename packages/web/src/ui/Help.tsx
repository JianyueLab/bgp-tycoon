import { useState } from "preact/hooks";
import type { FunctionComponent } from "preact";
import {
  BANKRUPT_DAYS,
  CUSTOMER_CENTS_PER_MBPS,
  DIFFICULTY_FACTOR,
  EVENT_TABLE,
  IX_PORT_MONTHLY,
  LONGHAUL_MONTHLY_PER_KM_PER_10G,
  METRO_MONTHLY_PER_10G,
  METRO_SETUP,
  MONTH_DAYS,
  percentile95,
  RACK_MONTHLY,
  ROUTER_MODELS,
  routerPowerMonthly,
  RPKI_UNLOCK_DAY,
  SCORE_WEIGHTS,
  START_CASH,
  transitBill,
  transitRates,
  XCONNECT_MONTHLY,
  XCONNECT_SETUP,
  type EventKind,
} from "@bgp-tycoon/engine";
import { mbps, money, rate } from "../format.ts";
import { initialProgress, skipAll } from "../orientation.ts";
import { orientation, view } from "../store.ts";
import { Modal } from "./modals/Modal.tsx";
import { GLOSSARY, type TermId } from "./glossary.ts";
import { Term } from "./Term.tsx";
import { modal, openMenu } from "./uiState.ts";

/** Help in the top bar: the manual, and the orientation's reopen, skip and reset. */
export function HelpMenu() {
  const open = openMenu.value === "help";
  const p = orientation.value;
  const v = view.value;
  const item = (label: string, run: () => void) => (
    <li>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          openMenu.value = null;
          run();
        }}
      >
        {label}
      </button>
    </li>
  );
  return (
    <div class="build-menu help-menu">
      <button type="button" aria-expanded={open} onClick={() => (openMenu.value = open ? null : "help")}>
        Help ▾
      </button>
      {open && p && v ? (
        <ul role="menu">
          {item("Manual", () => (modal.value = "help"))}
          {p.hidden ? item("Show orientation", () => (orientation.value = { ...p, hidden: false })) : item("Hide orientation", () => (orientation.value = { ...p, hidden: true }))}
          {item("Skip orientation", () => (orientation.value = skipAll(p)))}
          {item("Reset orientation", () => (orientation.value = { ...initialProgress(v.difficulty), hidden: false }))}
        </ul>
      ) : null}
    </div>
  );
}

function Interface() {
  return (
    <>
      <p>
        <b>Top bar.</b> Your AS, the day, cash (hover for the monthly profit), the score, the speed (Space pauses, 1/2/3 run 1, 2 or 4 days a
        second), the map toggle (Tab), the Build menu, Save, Help and the latest alert.
      </p>
      <p>
        <b>Map.</b> World shows cities, datacenters, <Term id="ix">IXes</Term> and every network; My network shows only your routers and links,
        coloured by load (green below 70 %, amber below 90 %, red above; dashed red when down) and your BGP sessions as dotted lines. Drag to pan,
        wheel to zoom, click a router to select it.
      </p>
      <p>
        <b>Router panel.</b> The selected router's interfaces with addresses and load, its <Term id="transit" /> contracts with the{" "}
        <Term id="commit" /> and the running <Term id="p95" />, its circuits, and every BGP session with its state (<Term id="established" /> when
        up).
      </p>
      <p>
        <b>Bottom tabs.</b> Config edits the router's bird.conf (Check compiles, Apply runs it, History rolls back). Terminal is a read-only
        birdc. Log lists everything that happened; events have a Why? button. Bills itemises last month. Score shows the five components of
        today's score.
      </p>
      <p>
        <b>Build menu.</b> Rent rack, Buy router, Order circuit, Join IX, Order transit, Request <Term id="peering" /> (over an IX or a{" "}
        <Term id="pni" />) and Offers from customers. Every dialog shows the setup and monthly cost before you confirm.
      </p>
      <p>
        <b>Difficulty.</b> Easy writes and applies every config for you. Normal appends commented snippets to the draft; you uncomment and
        apply them. Hard writes nothing and events are {DIFFICULTY_FACTOR.hard} times as likely.
      </p>
    </>
  );
}

/** The worked transit example: tier-1 rates, a 1 Gbps commit and these 30 daily samples. */
const EXAMPLE_COMMIT = 1000;
const EXAMPLE_SAMPLES = [...Array<number>(25).fill(700), 1200, 1200, 1200, 1400, 2600];

function Economy() {
  const rates = transitRates("tier1");
  const tier2 = transitRates("tier2");
  const p95 = percentile95(EXAMPLE_SAMPLES);
  const bill = transitBill(EXAMPLE_COMMIT, rates, p95);
  const sorted = [...EXAMPLE_SAMPLES].sort((a, b) => b - a);
  return (
    <>
      <p>
        You start with {money(START_CASH)}. Everything bills monthly on day {MONTH_DAYS}, {MONTH_DAYS * 2}, …; customers pay per Mbps
        delivered. After {BANKRUPT_DAYS} days in a row with negative cash the game ends.
      </p>
      <table class="help-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Setup</th>
            <th>Monthly</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Rack (4 routers)</td>
            <td />
            <td>{money(RACK_MONTHLY)}</td>
          </tr>
          {Object.values(ROUTER_MODELS).map((m) => (
            <tr>
              <td>Router {m.id}</td>
              <td>{money(m.priceCents)}</td>
              <td>{money(routerPowerMonthly(m.id))} power</td>
            </tr>
          ))}
          <tr>
            <td>Cross-connect (same datacenter)</td>
            <td>{money(XCONNECT_SETUP)}</td>
            <td>{money(XCONNECT_MONTHLY)}</td>
          </tr>
          <tr>
            <td>Metro circuit (same city)</td>
            <td>{money(METRO_SETUP)}</td>
            <td>{money(METRO_MONTHLY_PER_10G)} per 10G</td>
          </tr>
          <tr>
            <td>Long haul</td>
            <td />
            <td>{money(LONGHAUL_MONTHLY_PER_KM_PER_10G)} per km per 10G</td>
          </tr>
          {Object.entries(IX_PORT_MONTHLY).map(([speed, cents]) => (
            <tr>
              <td>
                <Term id="ix" /> port {Number(speed) / 1000}G
              </td>
              <td />
              <td>{money(cents)}</td>
            </tr>
          ))}
          <tr>
            <td>
              <Term id="transit">Transit</Term> <Term id="commit" />
            </td>
            <td />
            <td>
              {rate(rates.commitRate)}/Mbps tier 1, {rate(tier2.commitRate)}/Mbps tier 2
            </td>
          </tr>
          <tr>
            <td>Customer income</td>
            <td />
            <td>
              {rate(CUSTOMER_CENTS_PER_MBPS.min)}–{rate(CUSTOMER_CENTS_PER_MBPS.max)} per Mbps delivered
            </td>
          </tr>
        </tbody>
      </table>
      <h3>Transit: commit and 95th percentile</h3>
      <p>
        A transit contract is a port with a <Term id="commit" />: you pay the commit every month, plus the <Term id="burst" /> — the{" "}
        <Term id="p95" /> of the month's daily loads above the commit — at {rate(rates.burstRate)}/Mbps (1.25 × the commit rate). The month's 30
        samples are sorted, the busiest day is dropped and the next one is billed.
      </p>
      <p>
        <b>Example.</b> Tier-1 transit with a {mbps(EXAMPLE_COMMIT)} commit at {rate(rates.commitRate)}/Mbps. Over 30 days the load is{" "}
        {mbps(700)} on 25 days, {mbps(1200)} on 3, {mbps(1400)} on one and {mbps(2600)} on one.
      </p>
      <ol class="help-example">
        <li>
          Sorted, busiest first: {sorted.slice(0, 4).map(mbps).join(", ")}, …; the busiest day ({mbps(sorted[0]!)}) is dropped.
        </li>
        <li>95th percentile: {mbps(p95)}.</li>
        <li>
          Commit: {EXAMPLE_COMMIT} Mbps × {rate(rates.commitRate)} = {money(bill.commitCents)}.
        </li>
        <li>
          Burst: ({p95} − {EXAMPLE_COMMIT}) Mbps × {rate(rates.burstRate)} = {money(bill.burstCents)}.
        </li>
        <li>
          Bill: <b>{money(bill.commitCents + bill.burstCents)}</b> plus the circuit.
        </li>
      </ol>
      <p>
        Resize a contract (router panel or Order transit) to change port and commit at once without a setup fee. A commit close to the usual
        load is cheapest: an unused commit is wasted, a burst costs 25 % more per Mbps.
      </p>
      <h3>Score</h3>
      <p>
        The score is the mean of the last 30 daily totals, weighted: availability ×{SCORE_WEIGHTS.availability}, latency ×{SCORE_WEIGHTS.latency},
        stability ×{SCORE_WEIGHTS.stability}, security ×{SCORE_WEIGHTS.security}, financial ×{SCORE_WEIGHTS.financial}.
      </p>
    </>
  );
}

function Bird() {
  return (
    <>
      <p>
        Configs are BIRD 2. Anything outside the supported subset is reported as "not supported by the game", never as a syntax error.
      </p>
      <table class="help-table">
        <tbody>
          <tr>
            <td>
              <code>router id</code>, <code>define</code>
            </td>
            <td>Router id (the IPv4 loopback); constants, including sets.</td>
          </tr>
          <tr>
            <td>
              <code>protocol device | direct | static | ospf [v2|v3] | bgp | rpki</code>
            </td>
            <td>
              Unnamed protocols get BIRD's names (<code>bgp1</code>, …). <code>template bgp</code> and <code>from</code> copy options.
            </td>
          </tr>
          <tr>
            <td>channels</td>
            <td>
              <code>ipv4</code>/<code>ipv6</code> with <code>import</code>/<code>export all | none | filter NAME | where EXPR</code>,{" "}
              <code>import limit</code>, <code>next hop self</code> (<Term id="next-hop-self" />, BGP only).
            </td>
          </tr>
          <tr>
            <td>
              <code>static</code>
            </td>
            <td>
              <code>route PREFIX via IP;</code> or <code>route PREFIX blackhole;</code>
            </td>
          </tr>
          <tr>
            <td>
              <Term id="ospf" />
            </td>
            <td>
              <code>area 0 {"{ interface \"eth0\" { cost N; type ptp; }; }"}</code>; interface <Term id="cost" /> defaults to 10.
            </td>
          </tr>
          <tr>
            <td>
              <code>bgp</code>
            </td>
            <td>
              <code>local as</code>, <code>neighbor IP as N</code>, <code>source address</code>, <code>multihop</code>, <code>rr client</code> (
              <Term id="rr" />
              ), <code>rr cluster id</code>, <code>default bgp_local_pref</code>, <code>password</code>.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        <b>Defaults.</b> Channels import all and export none. <Term id="ebgp" /> channels without import or export lines are none both ways (RFC
        8212, with a warning). <Term id="ibgp" /> keeps import all and export none, so it announces nothing without an export line, and is
        multihop between loopbacks.
      </p>
      <p>
        <b>Filters.</b> A <Term id="filter" /> runs on every route: <code>if … then …</code>, <code>case</code>, <code>accept</code>/
        <code>reject</code>, functions, local variables. Match a <Term id="prefix" /> with <code>net ~ [ 10.0.0.0/8{"{"}8,24{"}"} ]</code>, an{" "}
        <Term id="as-path" /> with <code>bgp_path ~ [= * 64600 =]</code>, a <Term id="community" /> with{" "}
        <code>(64512, 1) ~ bgp_community</code>.
      </p>
      <p>
        <b>Attributes.</b> <code>net</code>, <code>source</code>, <code>proto</code> (read-only); <code>bgp_path</code>,{" "}
        <code>bgp_local_pref</code> (<Term id="local-pref" />
        ), <code>bgp_med</code> (<Term id="med" />
        ), <code>bgp_next_hop</code>, <code>bgp_origin</code> (<Term id="origin" />
        ), <code>bgp_community</code>, <code>bgp_large_community</code>.
      </p>
      <p>
        <b>RPKI.</b> <Term id="rpki" /> unlocks on day {RPKI_UNLOCK_DAY} or at the first hijack: declare <code>roa4 table r4;</code> and reject{" "}
        <code>roa_check(r4, net, bgp_path.last) = ROA_INVALID</code>. The game publishes a <Term id="roa" /> for every network's blocks.
      </p>
      <p>
        <b>Not supported.</b> Other protocols (kernel, bfd, pipe, …), other tables, global options (log, include, …), BGP options such as hold
        time or add paths, <code>for</code> loops, extended communities and a few rarer types and functions.
      </p>
    </>
  );
}

const COMMANDS: readonly [string, string][] = [
  ["show protocols [all] [<name>]", "Every protocol with state and info; all adds neighbour, channels, filters and route counts."],
  ["show route [all] [count] [for <ip>|<prefix>] [<prefix>] [table master4|master6] [protocol <name>]", "The routing table; for does a longest-prefix match, all adds the BGP attributes."],
  ["show ospf neighbors [<name>]", "OSPF neighbours; a down neighbour carries the mismatch reason."],
  ["show ospf state [<name>]", "Routers of each OSPF area with distance and costs."],
  ["show interfaces", "Interfaces with state and addresses."],
  ["help", "The command list."],
  ["clear", "Clears the terminal (also Ctrl+L)."],
];

function Commands() {
  return (
    <>
      <p>
        The Terminal tab is a read-only birdc on the selected router. Keywords may be abbreviated (<code>sh ro for 10.0.0.1</code>); ↑ and ↓
        browse the history. What <code>show route</code> lists is the routing table; the best route of each prefix goes to the{" "}
        <Term id="fib" />.
      </p>
      <table class="help-table">
        <tbody>
          {COMMANDS.map(([cmd, what]) => (
            <tr>
              <td>
                <code>{cmd}</code>
              </td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const EVENTS: readonly { kind: EventKind; name: string; what: string; respond: string }[] = [
  {
    kind: "fibreCut",
    name: "Fibre cut",
    what: "A link goes down; every session and adjacency over it drops.",
    respond: "Keep a second path: another circuit, a second transit provider or a peering, and iBGP over loopbacks so OSPF reroutes.",
  },
  {
    kind: "ixOutage",
    name: "IX outage",
    what: "An IX LAN fails; bilateral and route server sessions there drop.",
    respond: "Transit or a PNI as backup with a lower local-pref takes over until the LAN returns.",
  },
  {
    kind: "routeLeak",
    name: "Route leak",
    what: "A network exports every route to its providers and peers; traffic may detour through it.",
    respond: "Prefix filters on customer sessions, an import limit, and never export all on provider or peer sessions yourself.",
  },
  {
    kind: "hijack",
    name: "Hijack",
    what: "A network announces someone else's prefix, often a more specific one that wins.",
    respond: "Reject ROA-invalid routes on provider and peer imports, keep customer prefix filters, reject your own space from outside.",
  },
  {
    kind: "ddos",
    name: "DDoS",
    what: "A customer receives several times its normal traffic, filling the links toward it.",
    respond: "Blackhole the target upstream with community (65535, 666) on a /32, add capacity, or spread over more upstreams.",
  },
];

function Events() {
  return (
    <>
      <p>
        Events start at random and last a few days; the Log explains each one (Why?). Chances are per month on Easy and Normal; Hard multiplies
        them by {DIFFICULTY_FACTOR.hard}.
      </p>
      <table class="help-table">
        <thead>
          <tr>
            <th>Event</th>
            <th>Chance</th>
            <th>Days</th>
            <th>What happens</th>
            <th>How to respond</th>
          </tr>
        </thead>
        <tbody>
          {EVENTS.map((e) => (
            <tr>
              <td>{e.name}</td>
              <td>{Math.round(EVENT_TABLE[e.kind].chance * 100)} %</td>
              <td>
                {EVENT_TABLE[e.kind].minDays}–{EVENT_TABLE[e.kind].maxDays}
              </td>
              <td>{e.what}</td>
              <td>{e.respond}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Glossary() {
  return (
    <dl class="help-glossary">
      {(Object.keys(GLOSSARY) as TermId[]).map((id) => (
        <>
          <dt>{GLOSSARY[id].label}</dt>
          <dd>{GLOSSARY[id].text}</dd>
        </>
      ))}
    </dl>
  );
}

export const HELP_SECTIONS: readonly { id: string; title: string; body: FunctionComponent }[] = [
  { id: "interface", title: "Interface", body: Interface },
  { id: "economy", title: "Economy and billing", body: Economy },
  { id: "bird", title: "BIRD syntax", body: Bird },
  { id: "terminal", title: "Terminal commands", body: Commands },
  { id: "events", title: "Events", body: Events },
  { id: "glossary", title: "Glossary", body: Glossary },
];

/** The manual: one section at a time, picked on the left. */
export function Help() {
  const [id, setId] = useState(HELP_SECTIONS[0]!.id);
  const section = HELP_SECTIONS.find((s) => s.id === id) ?? HELP_SECTIONS[0]!;
  const Body = section.body;
  return (
    <Modal title="Help">
      <div class="help">
        <nav class="help-nav" aria-label="Help sections">
          {HELP_SECTIONS.map((s) => (
            <button type="button" class={s.id === section.id ? "active" : ""} aria-current={s.id === section.id} onClick={() => setId(s.id)}>
              {s.title}
            </button>
          ))}
        </nav>
        <article class="help-body" data-section={section.id}>
          <h3>{section.title}</h3>
          <Body />
        </article>
      </div>
    </Modal>
  );
}
