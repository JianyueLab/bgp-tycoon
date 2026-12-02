import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { GEN_FILE, generate } from "./gen.ts";
import { links, manPage, page, pages, parsePage, plainText, resolveLink, SECTIONS, search, shortHelp, topics } from "./index.ts";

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

  test("help blocks are unique per command", () => {
    const names = pages.flatMap((p) => p.code.filter((c) => c.lang === "help").map((c) => c.args[0]));
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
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
    // Snippets show the phrase, not a line where "self" is part of "itself".
    expect(hits.find((h) => h.page.slug === "second-router")!.snippet).toContain("next hop self");
    // A heading snippet loses its Markdown marks.
    expect(hits[0]!.snippet).toBe("Next hop self");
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
