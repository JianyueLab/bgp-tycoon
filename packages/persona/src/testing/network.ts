import { computeNet, type Policy } from "@bgp-tycoon/net";
import { ip, Lab, pfx } from "@bgp-tycoon/net/lab";
import { birdConfigure, networkdReload } from "../linux/apply.ts";
import type { LinuxHost } from "../linux/host.ts";
import { netView, type SyntheticHop } from "../linux/net-adapter.ts";
import type { NetView } from "../linux/netview.ts";

export const NET_FILES: Record<string, string> = {
  "/etc/hostname": "r1.city1\n",
  "/etc/systemd/network/05-lo.network": "[Match]\nName=lo\n\n[Network]\nAddress=203.0.113.1/32\nAddress=2001:db8:100::1/128\n",
  "/etc/systemd/network/10-eth1.network": "[Match]\nName=eth1\n\n[Network]\nAddress=198.51.100.1/31\nAddress=2001:db8:ffff::1/127\n",
  "/etc/systemd/network/20-eth2.network": "[Match]\nName=eth2\n\n[Network]\nAddress=10.0.0.0/31\nAddress=fd00::/127\n",
  "/etc/systemd/network/30-eth3.network": "[Match]\nName=eth3\n\n[Network]\nAddress=198.51.100.3/31\n",
  "/etc/bird/bird.conf": `router id 203.0.113.1;

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 203.0.113.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }

protocol ospf v2 core { area 0 { interface "eth2"; interface "lo" { stub; }; }; }
protocol ospf v3 core6 { ipv6; area 0 { interface "eth2"; }; }

filter to_upstream { if source = RTS_STATIC then accept; reject; }

protocol bgp upstream_a { local as 64512; neighbor 198.51.100.0 as 64600; ipv4 { import all; export filter to_upstream; }; }
protocol bgp upstream_a6 { local as 64512; neighbor 2001:db8:ffff:: as 64600; ipv6 { import all; export filter to_upstream; }; }
protocol bgp upstream_b { local as 64512; neighbor 198.51.100.2 as 64700; ipv4 { import all; export none; }; }
`,
};

/** Routers between upstream a and its remote Internet device. */
export const SYNTHETIC: Record<string, SyntheticHop[]> = {
  rema: [
    { v4: ip("100.64.1.1") as number, v6: ip("2001:db8:ffff:100::1") as bigint, latencyUs: 2000 },
    { v4: ip("100.64.2.1") as number, v6: ip("2001:db8:ffff:200::1") as bigint, latencyUs: 3000 },
  ],
};

/**
 * r1.city1 (AS64512, configured through its files) with upstream a (AS64600) on eth1 backed by remote device rema,
 * OSPF neighbour r2 on eth2, and upstream b (AS64700) on eth3, which expects AS64513 from us.
 */
export function labNetwork(): { lab: Lab; host: LinuxHost; view(): NetView } {
  const lab = new Lab();
  lab.device("r1", 64512, "203.0.113.1");
  lab.device("a", 64600, "198.51.100.64");
  lab.device("rema", 64600, "192.0.2.1");
  lab.device("r2", 64512, "10.255.0.2");
  lab.device("b", 64700, "198.51.100.66");
  lab.link("r1:eth1", "a:eth1", { latencyUs: 500 });
  lab.link("r1:eth2", "r2:eth1", { latencyUs: 50 });
  lab.link("r1:eth3", "b:eth1", { latencyUs: 700 });

  const customer: Policy = {
    kind: "rules",
    rules: [{ match: [{ kind: "prefix", set: [{ prefix: pfx("203.0.113.0/24"), ge: 24, le: 24 }, { prefix: pfx("2001:db8:100::/48"), ge: 48, le: 48 }], negate: false }], actions: [], terminal: "accept" }],
    default: "reject",
  };
  const all: Policy = { kind: "all" };
  lab.iface("a:eth1", "198.51.100.0/31", "2001:db8:ffff::/127");
  lab.session("a", "r1", "198.51.100.1", 64512, { families: [{ af: 4, import: customer, export: all, nextHopSelf: false }] });
  lab.session("a", "r1v6", "2001:db8:ffff::1", 64512, { families: [{ af: 6, import: customer, export: all, nextHopSelf: false }] });
  lab.originate("a", "198.51.100.0/31", "2001:db8:ffff::/127");
  const [toRem, toUp] = lab.peer("a:eth2", "rema:eth1", "198.51.100.64/31", "2001:db8:ffff:40::/127");
  for (const s of [toRem, toUp]) s.families.push({ af: 6, import: all, export: all, nextHopSelf: false });
  Lab.nextHopSelf(true, toRem);
  lab.topology.links.at(-1)!.latencyUs = 1000;
  lab.iface("rema:lo", "192.0.2.1/32", "2001:db8:aaaa::1/128");
  lab.announce("rema", "192.0.2.0/24", "2001:db8:aaaa::/48", "0.0.0.0/2", "64.0.0.0/2", "2000::/4");

  lab.iface("r2:eth1", "10.0.0.1/31", "fd00::1/127");
  lab.iface("r2:lo", "10.255.0.2/32");
  lab.ospf("r2:eth1", 2);
  lab.ospf("r2:lo", 2, 0, { passive: true });
  lab.ospf("r2:eth1", 3);

  lab.iface("b:eth1", "198.51.100.2/31");
  lab.session("b", "r1", "198.51.100.3", 64513);

  const host: LinuxHost = { ifaces: ["eth1", "eth2", "eth3"], fs: { ...NET_FILES }, applied: null };
  if (!networkdReload(host, []).ok || !birdConfigure(host, [], false).ok) throw new Error("r1 config does not apply");
  return {
    lab,
    host,
    view: () => {
      lab.configs.r1 = host.applied!;
      return netView(computeNet(lab.topology, lab.configs), "r1", { synthetic: SYNTHETIC });
    },
  };
}
