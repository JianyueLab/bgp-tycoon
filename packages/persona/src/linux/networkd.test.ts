import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix } from "@bgp-tycoon/net";
import { describeInterfaces } from "../testing/describe.ts";
import { compileNetworkd, formatNetworkdDiag } from "./networkd.ts";

const IFACES = ["eth1", "eth2", "eth3"];
const file = (name: string, text: string) => ({ path: `/etc/systemd/network/${name}`, text });

const ok = (files: { path: string; text: string }[]) => {
  const res = compileNetworkd(files, IFACES);
  if (!res.ok) throw new Error(res.errors.map(formatNetworkdDiag).join("\n"));
  return res;
};
const errors = (files: { path: string; text: string }[]) => {
  const res = compileNetworkd(files, IFACES);
  if (res.ok) throw new Error("expected errors");
  return res.errors.map((e) => `${formatNetworkdDiag(e)} [${e.kind}]`);
};

describe("networkd → interfaces", () => {
  test("Match/Network/Link subset; lexical order, first match wins; unmatched interfaces are unmanaged", () => {
    const res = ok([
      file(
        "10-eth1.network",
        `# upstream A
[Match]
Name=eth1

[Network]
Description=Upstream A
Address=198.51.100.1/31
Address = 2001:db8:ffff::1/127

[Link]
MTUBytes=9000
RequiredForOnline=no
`,
      ),
      file("20-eth.network", "[Match]\nName=eth*\n[Network]\nAddress=192.0.2.1/24\n[Link]\nActivationPolicy=down\n"),
      file("05-lo.network", "[Match]\nName=lo\n[Network]\nAddress=203.0.113.1\nAddress=2001:db8:100::1/128\n"),
    ]);
    expect(describeInterfaces(res.interfaces)).toEqual([
      "lo up mtu 65536 203.0.113.1/32 2001:db8:100::1/128",
      "eth1 up mtu 9000 198.51.100.1/31 2001:db8:ffff::1/127",
      "eth2 down mtu 1500 192.0.2.1/24",
      "eth3 down mtu 1500 192.0.2.1/24",
    ]);
    expect(res.files).toEqual({
      lo: "/etc/systemd/network/05-lo.network",
      eth1: "/etc/systemd/network/10-eth1.network",
      eth2: "/etc/systemd/network/20-eth.network",
      eth3: "/etc/systemd/network/20-eth.network",
    });
  });

  test("Name= lists several interfaces; MTU= alias; empty Address= resets", () => {
    const res = ok([file("a.network", "[Match]\nName=eth2 eth3\n[Network]\nAddress=10.0.0.1/30\nAddress=\nAddress=10.0.0.5/30\n[Link]\nMTU=1400\n")]);
    expect(describeInterfaces(res.interfaces)).toEqual(["eth2 up mtu 1400 10.0.0.5/30", "eth3 up mtu 1400 10.0.0.5/30"]);
  });

  test("no files: nothing configured", () => {
    expect(ok([]).interfaces).toEqual([]);
  });

  test("diagnostics with file and line; unsupported keys and sections are reported distinctly", () => {
    expect(
      errors([
        file(
          "10-eth1.network",
          "[Match]\nName=eth1\n[Network]\nAddress=198.51.100.1/33\nGateway=198.51.100.0\nFoo=bar\nnonsense\n[Link]\nMTUBytes=12\nActivationPolicy=bound\n[Route]\nGateway=1.2.3.4\n[Wat]\n",
        ),
        file("20-x.network", "Address=1.2.3.4/24\n[Network]\nAddress=10.0.0.1/24\n"),
      ]),
    ).toEqual([
      "/etc/systemd/network/10-eth1.network:4: Invalid Address= '198.51.100.1/33'. [semantic]",
      "/etc/systemd/network/10-eth1.network:6: Unknown key name 'Foo' in section 'Network'. [syntax]",
      "/etc/systemd/network/10-eth1.network:7: Missing '=', ignoring line. [syntax]",
      "/etc/systemd/network/10-eth1.network:9: Invalid MTUBytes= '12', expected 68…65535. [semantic]",
      "/etc/systemd/network/10-eth1.network:10: ActivationPolicy=bound: not supported by the game [unsupported]",
      "/etc/systemd/network/10-eth1.network:13: Unknown section 'Wat'. [syntax]",
      "/etc/systemd/network/20-x.network:1: Assignment outside of section. [syntax]",
    ]);
  });

  test("a file without Name= is an error", () => {
    expect(errors([file("a.network", "[Network]\nAddress=10.0.0.1/24\n")])).toEqual([
      "/etc/systemd/network/a.network:1: No Name= in the [Match] section; the game needs every .network file to name its interfaces. [semantic]",
    ]);
  });

  test("Name= character classes are reported, never thrown", () => {
    expect(errors([file("a.network", "[Match]\nName=eth[\n"), file("b.network", "[Match]\nName=eth[12]\n")])).toEqual([
      "/etc/systemd/network/a.network:2: Name= patterns with [...] character classes: not supported by the game; list the interfaces or use * and ? [unsupported]",
      "/etc/systemd/network/b.network:2: Name= patterns with [...] character classes: not supported by the game; list the interfaces or use * and ? [unsupported]",
    ]);
  });
});

describe("networkd routes and addresses (spec 3.3)", () => {
  test("Gateway=, [Address] and [Route]: default routes, extra addresses, routes with metric", () => {
    const res = ok([
      file(
        "10-eth1.network",
        "[Match]\nName=eth1\n\n[Network]\nAddress=198.51.100.1/31\nGateway=198.51.100.0\nGateway=2001:db8:ffff::\n\n[Address]\nAddress=2001:db8:ffff::1/127\n\n[Address]\nAddress=192.0.2.1/24\n\n[Route]\nDestination=10.0.0.0/8\nGateway=192.0.2.254\nMetric=100\n\n[Route]\nDestination=172.16.0.0/12\n",
      ),
    ]);
    expect(describeInterfaces(res.interfaces)).toEqual(["eth1 up mtu 1500 198.51.100.1/31 2001:db8:ffff::1/127 192.0.2.1/24"]);
    expect(res.routes.map((r) => `${formatPrefix(r.net)} ${r.via === null ? "-" : formatIp(r.via)} ${r.dev} ${r.metric}`)).toEqual([
      "0.0.0.0/0 198.51.100.0 eth1 0",
      "::/0 2001:db8:ffff:: eth1 1024",
      "10.0.0.0/8 192.0.2.254 eth1 100",
      "172.16.0.0/12 - eth1 0",
    ]);
  });

  test("bad values and keys the game does not model", () => {
    expect(errors([file("a.network", "[Match]\nName=eth1\n[Route]\nDestination=10.0.0.0/33\nMetric=x\n[Route]\nMetric=5\n[Address]\nPeer=10.0.0.1\n[Network]\nGateway=_dhcp4\n")])).toEqual([
      "/etc/systemd/network/a.network:4: Invalid Destination= '10.0.0.0/33'. [semantic]",
      "/etc/systemd/network/a.network:5: Invalid Metric= 'x'. [semantic]",
      "/etc/systemd/network/a.network:9: Peer= in [Address]: not supported by the game [unsupported]",
      "/etc/systemd/network/a.network:11: Gateway=_dhcp4: not supported by the game [unsupported]",
      "/etc/systemd/network/a.network:3: [Route] section without Gateway= or Destination=. [semantic]",
      "/etc/systemd/network/a.network:6: [Route] section without Gateway= or Destination=. [semantic]",
    ]);
  });

  test("[Route] Gateway=_dhcp4 / _ipv6ra are refused as in [Network]", () => {
    expect(errors([file("a.network", "[Match]\nName=eth1\n[Route]\nDestination=10.0.0.0/8\nGateway=_dhcp4\n[Route]\nDestination=2001:db8::/32\nGateway=_ipv6ra\n")])).toEqual([
      "/etc/systemd/network/a.network:5: Gateway=_dhcp4: not supported by the game [unsupported]",
      "/etc/systemd/network/a.network:8: Gateway=_ipv6ra: not supported by the game [unsupported]",
    ]);
  });
});

describe("netdevs: VLANs and bonds (spec 3.3)", () => {
  test("a VLAN exists once a .network names it; a bond and its members", () => {
    const res = ok([
      file("10-vlan100.netdev", "[NetDev]\nName=eth1.100\nKind=vlan\n\n[VLAN]\nId=100\n"),
      file("11-vlan200.netdev", "[NetDev]\nName=eth1.200\nKind=vlan\n\n[VLAN]\nId=200\n"),
      file("20-bond0.netdev", "[NetDev]\nName=bond0\nKind=bond\n\n[Bond]\nMode=active-backup\n"),
      file("10-eth1.network", "[Match]\nName=eth1\n\n[Network]\nVLAN=eth1.100\n"),
      file("20-eth2.network", "[Match]\nName=eth2\n\n[Network]\nBond=bond0\nAddress=192.0.2.9/24\n"),
      file("30-bond0.network", "[Match]\nName=bond0\n\n[Network]\nAddress=10.2.0.0/31\n"),
      file("40-vlan.network", "[Match]\nName=eth1.100\n\n[Network]\nAddress=10.1.0.0/31\n"),
    ]);
    expect(describeInterfaces(res.interfaces)).toEqual(["eth1 up mtu 1500", "eth2 up mtu 1500 master bond0", "bond0 up mtu 1500 10.2.0.0/31 bond active-backup", "eth1.100 up mtu 1500 10.1.0.0/31 vlan eth1:100"]);
    expect(res.files).toEqual({ eth1: "/etc/systemd/network/10-eth1.network", eth2: "/etc/systemd/network/20-eth2.network", bond0: "/etc/systemd/network/30-bond0.network", "eth1.100": "/etc/systemd/network/40-vlan.network" });
  });

  test("VLAN= and Bond= need their .netdev; netdev mistakes", () => {
    expect(errors([file("10-eth1.network", "[Match]\nName=eth1\n[Network]\nVLAN=eth1.100\nBond=bond0\n")])).toEqual([
      "/etc/systemd/network/10-eth1.network:5: Bond= 'bond0': no .netdev file defines it [semantic]",
      "/etc/systemd/network/10-eth1.network:4: VLAN= 'eth1.100': no .netdev file defines it [semantic]",
    ]);
    expect(
      errors([
        file("a.netdev", "[NetDev]\nName=br0\nKind=bridge\n"),
        file("b.netdev", "[NetDev]\nName=eth1.5\nKind=vlan\n[VLAN]\nId=5000\n"),
        file("c.netdev", "[NetDev]\nKind=vlan\n"),
        file("d.netdev", "[NetDev]\nName=bond1\nKind=bond\n[Bond]\nMode=fast\n"),
        file("e.netdev", "[NetDev]\nName=eth1.7\nKind=vlan\n"),
      ]),
    ).toEqual([
      "/etc/systemd/network/a.netdev:3: Kind=bridge: not supported by the game [unsupported]",
      "/etc/systemd/network/b.netdev:5: Invalid Id= '5000'. [semantic]",
      "/etc/systemd/network/c.netdev:1: [NetDev] section without Name=. [semantic]",
      "/etc/systemd/network/d.netdev:5: Invalid Mode= 'fast'. [semantic]",
      "/etc/systemd/network/e.netdev:1: VLAN without valid Id= (0-4094) configured. [semantic]",
    ]);
  });
});
