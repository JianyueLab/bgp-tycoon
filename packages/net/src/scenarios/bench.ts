/** `bun packages/net/src/scenarios/bench.ts`: times computeNet and routeFlows on the 50-device synthetic network. */
import { computeNet } from "../compute.ts";
import { routeFlows } from "../traffic.ts";
import { ip } from "./lab.ts";
import { synthetic50 } from "./synthetic.ts";

function time(label: string, runs: number, fn: () => void): void {
  for (let i = 0; i < 3; i++) fn();
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / runs;
  console.log(`${label}: mean ${mean.toFixed(1)} ms, median ${samples[runs >> 1]!.toFixed(1)} ms, min ${samples[0]!.toFixed(1)} ms, max ${samples.at(-1)!.toFixed(1)} ms (${runs} runs)`);
}

if (import.meta.main) {
  const lab = synthetic50();
  const net = computeNet(lab.topology, lab.configs);
  const routes = [...net.rib.values()].reduce((n, r) => n + r.length, 0);
  const fibEntries = [...net.fib.values()].reduce((n, f) => n + f.size, 0);
  console.log(`devices ${lab.topology.devices.length}, links ${lab.topology.links.length}, sessions ${net.sessions.length}, RIB routes ${routes}, FIB entries ${fibEntries}, oscillating ${net.oscillating}`);
  time("computeNet", 30, () => computeNet(lab.topology, lab.configs));
  const flows = Array.from({ length: 200 }, (_, i) => ({ src: `c${i % 18}`, dst: ip(`${16 + (i % 6) * 16}.${i % 6}.0.1`), mbps: 5 }));
  time("routeFlows (200 flows)", 30, () => routeFlows(net, flows));
}
