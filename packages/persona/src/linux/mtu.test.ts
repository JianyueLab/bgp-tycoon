import { describe, expect, test } from "bun:test";
import { computeNet } from "@bgp-tycoon/net";
import { Lab } from "@bgp-tycoon/net/lab";
import { birdConfigure, disableAfterErrors, networkdReload } from "./apply.ts";
import { birdEvents } from "./birdlog.ts";
import { newSession, type LinuxHost } from "./host.ts";
import { netView } from "./net-adapter.ts";
import { runShell } from "./shell.ts";

/** r1 (files, MTU 1500, `n` static /24s exported) peers with r2 (AS64600, MTU 1400) on eth1. */
function pair(n: number, extra = "") {
  const lab = new Lab();
  lab.device("r1", 64512, "10.255.0.1");
  lab.device("r2", 64600, "10.255.0.2");
  lab.link("r1:eth1", "r2:eth1");
  lab.iface("r2:eth1", "198.51.100.0/31").mtu = 1400;
  lab.session("r2", "r1", "198.51.100.1", 64512);
  const routes = Array.from({ length: n }, (_, i) => `route 10.${i >> 8}.${i & 255}.0/24 blackhole;`).join(" ");
  const host: LinuxHost = {
    ifaces: ["eth1"],
    fs: {
      "/etc/systemd/network/10-eth1.network": "[Match]\nName=eth1\n\n[Network]\nAddress=198.51.100.1/31\n",
      "/etc/bird/bird.conf": `router id 10.255.0.1;\nprotocol device {}\nprotocol kernel { ipv4 { export all; }; }\nprotocol static { ipv4; ${routes} }\nprotocol bgp up { local as 64512; neighbor 198.51.100.0 as 64600; ${extra} ipv4 { import all; export all; }; }\n`,
    },
    applied: null,
  };
  if (!networkdReload(host, []).ok || !birdConfigure(host, [], false).ok) throw new Error("config");
  lab.configs.r1 = host.applied!;
  const view = netView(computeNet(lab.topology, lab.configs), "r1");
  const session = newSession();
  return { host, view, run: (line: string) => runShell(host, session, line, view).output };
}

describe("a stalled UPDATE in birdc (spec §2 MTU)", () => {
  test("show protocols shows the NOTIFICATION; show protocols all the last error; the log has it", () => {
    const { run, host, view } = pair(400);
    expect(run("birdc show protocols up")).toMatch(/^up\s+BGP\s+---\s+start\s+\S+\s+Active\s+Received: Hold timer expired$/m);
    expect(run("birdc show protocols all up")).toContain("    Last error:       Received: Hold timer expired");
    expect(birdEvents(host.applied, view).state).toContain("<RMT> up: Received: Hold timer expired");
  });

  test("a small table is unaffected", () => {
    expect(pair(4).run("birdc show protocols up")).toMatch(/\sup\s+\S+\s+Established/);
  });

  test("disable after error: the hold timer error disables the protocol", () => {
    const { host, view } = pair(400, "disable after error;");
    expect(disableAfterErrors(host, view)).toBe(true);
    expect(host.fs["/run/bird/disabled"]).toBe("up\tReceived: Hold timer expired\n");
  });
});
