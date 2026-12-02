import { expect, test } from "bun:test";
import { computeNet } from "../compute.ts";
import { forward } from "../forward.ts";
import { routeFlows } from "../traffic.ts";
import { ip } from "./lab.ts";
import { synthetic50 } from "./synthetic.ts";

test("50-device network converges with every session up and full reachability", () => {
  const lab = synthetic50();
  expect(lab.topology.devices).toHaveLength(50);
  const net = computeNet(lab.topology, lab.configs);
  expect(net.oscillating).toBe(false);
  expect(net.sessions.filter((s) => s.state !== "Established").map((s) => `${s.dev}/${s.name}: ${s.info.code}`)).toEqual([]);
  // customers reach every remote Internet device, in both families
  for (let j = 0; j < 18; j++) {
    for (let k = 0; k < 6; k++) expect(forward(net, `c${j}`, ip(`${16 + k * 16}.${k}.0.1`))).toMatchObject({ outcome: "delivered", hops: expect.arrayContaining([expect.objectContaining({ dev: `rem${k}` })]) });
    expect(forward(net, `c${j}`, ip("2f00::1")).hops.at(-1)!.dev).toMatch(/^rem/);
  }
  // remote devices reach customers through the backbone
  expect(forward(net, "rem5", ip("203.0.7.1")).outcome).toBe("blackhole");
  expect(forward(net, "rem5", ip("203.0.7.1")).hops.at(-1)!.dev).toBe("c7");
  // upstreams only hear customer routes and the backbone's own statics
  const fromBackbone = (net.rib.get("u0") ?? []).filter((r) => r.source === "bgp" && r.proto === "r0");
  expect(fromBackbone.every((r) => r.bgp!.asPath.at(-1)! >= 65000)).toBe(true);
  expect(fromBackbone).toHaveLength(36);
  // traffic sanity
  const t = routeFlows(net, Array.from({ length: 18 }, (_, j) => ({ src: `c${j}`, dst: ip("16.0.0.1"), mbps: 10 })));
  expect(t.flows.every((f) => f.outcome === "delivered" && f.delivered === 10)).toBe(true);
});
