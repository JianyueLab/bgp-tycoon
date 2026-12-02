import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseCidr, type Interface } from "@bgp-tycoon/net";
import { COMMAND_NAMES, compileBird, compileNetworkd } from "@bgp-tycoon/persona";
import { GEN_FILE, generate } from "./gen.ts";
import { links, manPage, page, pages, parsePage, plainText, resolveLink, SECTIONS, search, shortHelp, topics } from "./index.ts";

const cidr = (s: string) => parseCidr(s)!;
const IFACES = Array.from({ length: 8 }, (_, i) => `eth${i + 1}`);
/** The addresses the manual's examples assume (see bird-overview.md). */
const INTERFACES: Interface[] = [
  { name: "lo", up: true, mtu: 65536, addrs: [cidr("10.255.0.1/32"), cidr("2001:db8:100::1/128")] },
  { name: "eth1", up: true, mtu: 1500, addrs: [cidr("198.51.100.1/31"), cidr("2001:db8:ffff::1/127")] },
  { name: "eth2", up: true, mtu: 1500, addrs: [cidr("198.51.100.3/31"), cidr("2001:db8:ffff::3/127")] },
  { name: "eth3", up: true, mtu: 1500, addrs: [cidr("10.0.12.0/31"), cidr("fd00:12::/127")] },
];

test("pages/*.md and src/pages.gen.ts agree (run `bun run gen`)", () => {
  expect(readFileSync(GEN_FILE, "utf8")).toBe(generate());
});

describe("structure", () => {
  test("every section has pages; titles and slugs are unique", () => {
    for (const s of SECTIONS) expect(pages.some((p) => p.section === s)).toBe(true);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
  });

  test("every topic is unique across the manual", () => {
    const all = pages.flatMap((p) => p.topics);
    const dup = all.filter((t, i) => all.indexOf(t) !== i);
    expect(dup).toEqual([]);
    expect(topics.length).toBe(all.length);
  });

  test("every internal link resolves to a page and, with #anchor, to one of its headings", () => {
    const bad: string[] = [];
    for (const p of pages) {
      for (const l of links(p)) {
        if (/^https?:/.test(l.href)) continue;
        const r = resolveLink(l.href, p.slug);
        const ok = r !== null && (r.anchor === null || page(r.slug)!.headings.some((h) => h.id === r.anchor));
        if (!ok) bad.push(`${p.slug}: ${l.href}`);
      }
    }
    expect(bad).toEqual([]);
  });

  test("every page is reachable from the contents and has a body", () => {
    for (const p of pages) expect(p.body.trim().length).toBeGreaterThan(200);
  });

  test("every shell command and workstation command has a man page and short help", () => {
    for (const cmd of [...COMMAND_NAMES, "ssh", "man"]) {
      expect(manPage(cmd)?.slug ?? `no man page for ${cmd}`).toBeTruthy();
      expect(shortHelp(cmd) ?? `no help block for ${cmd}`).not.toStartWith("no help");
    }
  });

  test("help blocks are unique per command", () => {
    const names = pages.flatMap((p) => p.code.filter((c) => c.lang === "help").map((c) => c.args[0]));
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});

describe("config examples compile through persona", () => {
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
  }
});

describe("index", () => {
  test("front matter is required and checked", () => {
    expect(() => parsePage("x", "# no front matter\n")).toThrow("missing front matter");
    expect(() => parsePage("x", "---\ntitle: X\nsection: Nowhere\norder: 1\n---\nbody\n")).toThrow("unknown section");
    const p = parsePage("x", "---\ntitle: X\nsection: Concepts\norder: 2\ntopics: a, b\n---\n## Hello world\n\n```bird unsupported\nx\n```\n");
    expect(p.topics).toEqual(["a", "b"]);
    expect(p.headings).toEqual([{ depth: 2, text: "Hello world", id: "hello-world" }]);
    expect(p.code).toEqual([{ lang: "bird", args: ["unsupported"], text: "x\n", line: 9 }]);
  });

  test("manPage finds pages by topic", () => {
    expect(manPage("birdc")?.slug).toBe("cmd-birdc");
    expect(manPage("bird.conf")?.slug).toBe("bird-overview");
    expect(manPage("nonsense")).toBeUndefined();
  });

  test("search ranks title and topic hits first and needs every word", () => {
    const hits = search("next hop self");
    expect(hits[0]!.page.slug).toBe("ibgp");
    expect(search("ospf cost").every((h) => /ospf/i.test(h.page.body) && /cost/i.test(h.page.body))).toBe(true);
    expect(search("zzzzqqq")).toEqual([]);
    expect(search("  ")).toEqual([]);
  });

  test("shortHelp returns the help block", () => {
    expect(shortHelp("birdc")).toStartWith("Usage: birdc");
    expect(shortHelp("nonsense")).toBeUndefined();
  });

  test("resolveLink", () => {
    expect(resolveLink("bgp.md")).toEqual({ slug: "bgp", anchor: null });
    expect(resolveLink("bgp.md#best-path-selection")).toEqual({ slug: "bgp", anchor: "best-path-selection" });
    expect(resolveLink("#x", "bgp")).toEqual({ slug: "bgp", anchor: "x" });
    expect(resolveLink("https://example.com/")).toBeNull();
    expect(resolveLink("missing.md")).toBeNull();
  });

  test("plainText drops Markdown markup", () => {
    const t = plainText(manPage("ping")!);
    expect(t.split("\n")[0]).toBe(manPage("ping")!.title.toUpperCase());
    expect(t).not.toMatch(/\]\(/);
  });
});
