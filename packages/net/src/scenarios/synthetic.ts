import type { Policy } from "../config.ts";
import { Lab } from "./lab.ts";

const all: Policy = { kind: "all" };

/** Import from customers: local-pref 200 and tag (64512,1) so only customer routes go to upstreams. */
const fromCustomer: Policy = {
  kind: "rules",
  rules: [{ match: [], actions: [{ kind: "localPref", value: 200 }, { kind: "communityAdd", value: [64512, 1] }], terminal: "accept" }],
  default: "reject",
};

const toUpstream: Policy = {
  kind: "rules",
  rules: [
    { match: [{ kind: "community", values: [[64512, 1]], negate: false }], actions: [], terminal: "accept" },
    { match: [{ kind: "source", source: "static" }], actions: [], terminal: "accept" },
  ],
  default: "reject",
};

/**
 * A 50-device dual-stack network: a 20-router backbone (AS64512: OSPF v2/v3 ring with chords, two route
 * reflectors), 6 upstreams each backed by a remote Internet device (16+16 aggregates and 16 more-specifics),
 * and 18 customers (every third one dual-homed).
 */
export function synthetic50(): Lab {
  const lab = new Lab();
  const B = 20;
  for (let i = 0; i < B; i++) {
    lab.device(`r${i}`, 64512, `10.255.0.${i + 1}`);
    lab.iface(`r${i}:lo`, `10.255.0.${i + 1}/32`, `2001:db8:ff::${i + 1}/128`);
    lab.ospf(`r${i}:lo`, 2, 0, { passive: true });
    lab.ospf(`r${i}:lo`, 3, 0, { passive: true });
  }
  let n = 0;
  const core = (x: number, y: number, cost: number) => {
    lab.p2p(`r${x}:c${y}`, `r${y}:c${x}`, `10.0.${n}.0/31`, `2001:db8:0:${n.toString(16)}::/127`);
    n++;
    for (const [d, f] of [[x, y], [y, x]]) {
      lab.ospf(`r${d}:c${f}`, 2, cost);
      lab.ospf(`r${d}:c${f}`, 3, cost);
    }
  };
  for (let i = 0; i < B; i++) core(i, (i + 1) % B, 10 + (i % 3) * 5);
  for (let i = 0; i < B; i += 5) core(i, (i + 7) % B, 25);

  // iBGP: r0 and r10 reflect to everyone, and peer with each other.
  const rrs = [0, 10];
  for (const rr of rrs) {
    for (let i = 0; i < B; i++) {
      if (i === rr) continue;
      const client = !rrs.includes(i);
      for (const [af, a, b] of [[4, `10.255.0.${rr + 1}`, `10.255.0.${i + 1}`], [6, `2001:db8:ff::${rr + 1}`, `2001:db8:ff::${i + 1}`]] as const) {
        lab.session(`r${rr}`, `ib${af}_r${i}`, b, 64512, { source: a, rrClient: client });
        if (client) lab.session(`r${i}`, `ib${af}_r${rr}`, a, 64512, { source: b, nextHopSelf: true });
      }
    }
  }

  const aggregates = [...Array.from({ length: 16 }, (_, i) => `${i * 16}.0.0.0/4`), ...Array.from({ length: 16 }, (_, i) => `2${i.toString(16)}00::/8`)];
  for (let k = 0; k < 6; k++) {
    const up = `u${k}`;
    const rem = `rem${k}`;
    lab.device(up, 64600 + k);
    lab.device(rem, 64600 + k);
    const border = k * 3;
    const sessions = lab.peer(`${up}:e0`, `r${border}:u${k}`, `198.51.100.${k * 2}/31`, `2001:db8:ffff::${(k * 2).toString(16)}/127`);
    for (const s of sessions) s.families.push({ af: 6, import: all, export: all, nextHopSelf: false });
    // upstream link nets are passive in OSPF so reflected routes resolve their next hop
    lab.ospf(`r${border}:u${k}`, 2, 1, { passive: true });
    lab.ospf(`r${border}:u${k}`, 3, 1, { passive: true });
    for (const f of sessions[1].families) f.export = toUpstream;
    // prefer lower-numbered upstreams a little
    for (const f of sessions[1].families) f.import = { kind: "rules", rules: [{ match: [], actions: [{ kind: "localPref", value: 150 - k }], terminal: "accept" }], default: "reject" };
    const [toRem, toUp] = lab.peer(`${up}:e1`, `${rem}:e0`, `10.${100 + k}.0.0/31`, `2001:db8:e${k}::/127`);
    for (const s of [toRem, toUp]) s.families.push({ af: 6, import: all, export: all, nextHopSelf: false });
    Lab.nextHopSelf(true, toRem);
    lab.originate(up, `198.51.100.${k * 2}/31`);
    // the loopback sits in a more-specific only this remote announces
    lab.iface(`${rem}:lo`, `${16 + k * 16}.${k}.0.1/32`);
    lab.announce(rem, ...aggregates, ...Array.from({ length: 16 }, (_, j) => `${16 + k * 16 + j}.${k}.0.0/16`));
  }

  for (let j = 0; j < 18; j++) {
    const c = `c${j}`;
    lab.device(c, 65000 + j);
    const homes = j % 3 === 0 ? [j % B, (j + 1) % B] : [j % B];
    homes.forEach((h, idx) => {
      const sessions = lab.peer(`${c}:e${idx}`, `r${h}:k${j}`, `100.64.${j}.${idx * 2}/31`, `2001:db8:c${j.toString(16)}::${(idx * 2).toString(16)}/127`);
      for (const s of sessions) s.families.push({ af: 6, import: all, export: all, nextHopSelf: false });
      for (const f of sessions[1].families) f.import = fromCustomer;
      lab.ospf(`r${h}:k${j}`, 2, 1, { passive: true });
      lab.ospf(`r${h}:k${j}`, 3, 1, { passive: true });
    });
    lab.announce(c, `203.0.${j}.0/24`, `2001:db8:1${j.toString(16).padStart(2, "0")}::/48`);
  }
  return lab;
}
