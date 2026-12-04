import { describe, expect, test } from "bun:test";
import { manPage, pages, shortHelp } from "@bgp-tycoon/manual";
import { parseCidr, type Interface } from "@bgp-tycoon/net";
import { compileBird } from "./linux/bird/compile.ts";
import { compileNetworkd } from "./linux/networkd.ts";
import { COMMAND_NAMES } from "./linux/shell.ts";
import { compileSet } from "./vendorx/compile.ts";

const cidr = (s: string) => parseCidr(s)!;
const IFACES = Array.from({ length: 8 }, (_, i) => `eth${i + 1}`);
/** The addresses the manual's examples assume (see the manual's bird-overview.md). */
const INTERFACES: Interface[] = [
  { name: "lo", up: true, mtu: 65536, addrs: [cidr("185.232.112.1/32"), cidr("2a0e:b7c0:100::1/128")] },
  { name: "eth1", up: true, mtu: 1500, addrs: [cidr("212.103.28.49/31"), cidr("2a00:9e8:11c::31/127")] },
  { name: "eth2", up: true, mtu: 1500, addrs: [cidr("213.187.63.49/31"), cidr("2a03:6f0:13f::31/127")] },
  { name: "eth3", up: true, mtu: 1500, addrs: [cidr("10.0.12.0/31"), cidr("fd00:12::/127")] },
];

describe("manual covers the shell", () => {
  test("every shell command and workstation command has a man page and short help", () => {
    for (const cmd of [...COMMAND_NAMES, "ssh", "man"]) {
      expect(manPage(cmd)?.slug ?? `no man page for ${cmd}`).toBeTruthy();
      expect(shortHelp(cmd) ?? `no help block for ${cmd}`).not.toStartWith("no help");
    }
  });

});

describe("manual config examples compile", () => {
  test("the vendor-x reference has its pages, with vendorx examples on the configuration pages", () => {
    const vx = pages.filter((p) => p.section === "vendor-x reference").map((p) => p.slug);
    expect(vx).toEqual(["vx-cli", "vx-hierarchy", "vx-policy", "vx-show", "vx-differences", "vx-rpki", "vx-local-as"]);
    for (const slug of ["vx-hierarchy", "vx-policy", "vx-differences", "vx-rpki", "vx-local-as"]) expect(pages.find((p) => p.slug === slug)!.code.some((c) => c.lang === "vendorx")).toBe(true);
  });
  for (const p of pages) {
    for (const block of p.code.filter((c) => c.lang === "bird")) {
      test(`${p.slug}.md:${block.line} bird${block.args.length ? ` ${block.args.join(" ")}` : ""}`, () => {
        const res = compileBird(block.text, { ifaces: IFACES, interfaces: INTERFACES });
        if (block.args.includes("unsupported")) {
          expect(res.ok ? "compiled" : res.error.kind).toBe("unsupported");
        } else if (block.args.includes("error")) {
          expect(res.ok).toBe(false);
        } else if (!res.ok) throw new Error(`${res.error.line}:${res.error.col} ${res.error.message}`);
      });
    }
    for (const block of p.code.filter((c) => c.lang === "networkd")) {
      test(`${p.slug}.md:${block.line} networkd ${block.args.join(" ")}`, () => {
        const name = block.args.find((a) => a.endsWith(".network"));
        expect(name).toBeDefined();
        const res = compileNetworkd([{ path: `/etc/systemd/network/${name}`, text: block.text }], IFACES);
        if (block.args.includes("unsupported")) expect(res.ok ? "compiled" : res.errors[0]!.kind).toBe("unsupported");
        else if (block.args.includes("error")) expect(res.ok).toBe(false);
        else if (!res.ok) throw new Error(res.errors.map((e) => `${e.line}: ${e.message}`).join("\n"));
      });
    }
    for (const block of p.code.filter((c) => c.lang === "vendorx")) {
      test(`${p.slug}.md:${block.line} vendorx${block.args.length ? ` ${block.args.join(" ")}` : ""}`, () => {
        const res = compileSet(block.text, { hostname: "cr1.ald1" });
        if (block.args.includes("error")) expect(res.ok).toBe(false);
        else if (!res.ok) throw new Error(res.errors.join("\n"));
      });
    }
  }
});

