import { describe, expect, test } from "bun:test";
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
      "/etc/systemd/network/10-eth1.network:5: Gateway= in [Network]: not supported by the game [unsupported]",
      "/etc/systemd/network/10-eth1.network:6: Unknown key name 'Foo' in section 'Network'. [syntax]",
      "/etc/systemd/network/10-eth1.network:7: Missing '=', ignoring line. [syntax]",
      "/etc/systemd/network/10-eth1.network:9: Invalid MTUBytes= '12', expected 68…65535. [semantic]",
      "/etc/systemd/network/10-eth1.network:10: ActivationPolicy=bound: not supported by the game [unsupported]",
      "/etc/systemd/network/10-eth1.network:11: [Route] section: not supported by the game [unsupported]",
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
