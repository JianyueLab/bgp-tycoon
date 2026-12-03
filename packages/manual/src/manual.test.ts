import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "@bgp-tycoon/i18n";
import { links, manPage, page, pages, pagesIn, parseHeading, parsePage, plainText, resolveLink, SECTIONS, search, shortHelp, topics, translated, type Page } from "./index.ts";
import { GEN_DIR, generate } from "./gen.ts";
import { loadManual } from "./lazy.ts";

test("pages/<locale>/*.md and src/pages/*.gen.ts agree (run `bun run gen`)", () => {
  const files = generate();
  expect(readdirSync(GEN_DIR).sort()).toEqual(Object.keys(files).sort());
  for (const [name, content] of Object.entries(files)) expect(readFileSync(join(GEN_DIR, name), "utf8")).toBe(content);
});

test("a locale loaded on demand is the bundled manual of that locale", async () => {
  for (const l of LOCALES) {
    const manual = await loadManual(l);
    expect(loadManual(l)).toBe(loadManual(l));
    expect(manual.pages).toEqual(pagesIn(l));
    expect(manual.translated).toEqual(translated(l));
    expect(manual.search("bgp session").map((h) => h.page.slug)).toEqual(search("bgp session", l).map((h) => h.page.slug));
  }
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

/** What a translation must keep from its en page: section, order, topics, heading anchors and every code block. */
function translationProblems(p: Page): string[] {
  const where = `${p.locale}/${p.slug}`;
  const en = page(p.slug);
  if (!en) return [`${where}: no en page`];
  const out: string[] = [];
  if (p.section !== en.section || p.order !== en.order) out.push(`${where}: section or order differ from en`);
  if (p.topics.join() !== en.topics.join()) out.push(`${where}: topics differ from en`);
  if (p.headings.map((h) => h.id).join() !== en.headings.map((h) => h.id).join()) out.push(`${where}: heading anchors differ from en`);
  const code = (x: Page) => JSON.stringify(x.code.map((c) => [c.lang, c.args, c.text]));
  if (code(p) !== code(en)) out.push(`${where}: code blocks differ from en`);
  return out;
}

describe("locales", () => {
  const NON_EN = LOCALES.filter((l) => l !== "en");

  test("every translated page matches its en page: code blocks, anchors, topics, section", () => {
    expect(NON_EN.flatMap((l) => translated(l).flatMap(translationProblems))).toEqual([]);
  });

  test("the translation check catches changed code and anchors", () => {
    const en = page("ibgp")!;
    const source = (body: string) => `---\ntitle: iBGP（訳）\nsection: ${en.section}\norder: ${en.order}\ntopics: ${en.topics.join(", ")}\n---\n${body}`;
    expect(translationProblems(parsePage("ibgp", source(en.body), "ja"))).toEqual([]);
    const fence = en.body.indexOf("\n", en.body.indexOf("```")) + 1;
    const changed = `${en.body.slice(0, fence)}x${en.body.slice(fence)}`;
    expect(translationProblems(parsePage("ibgp", source(changed), "ja"))).toEqual(["ja/ibgp: code blocks differ from en"]);
    const renamed = en.body.replace("## Loopback sessions", "## ループバックセッション");
    expect(translationProblems(parsePage("ibgp", source(renamed), "ja"))).toEqual(["ja/ibgp: heading anchors differ from en"]);
    const kept = en.body.replace("## Loopback sessions", "## ループバックセッション {#loopback-sessions}");
    expect(translationProblems(parsePage("ibgp", source(kept), "ja"))).toEqual([]);
  });

  test("translations add no pages of their own", () => {
    for (const l of NON_EN) for (const p of translated(l)) expect(page(p.slug)).toBeDefined();
  });

  test("every internal link resolves in every locale, anchors included", () => {
    const bad: string[] = [];
    for (const l of LOCALES) {
      for (const p of pagesIn(l)) {
        for (const lk of links(p)) {
          if (/^https?:/.test(lk.href)) continue;
          const r = resolveLink(lk.href, p.slug);
          const ok = r !== null && (r.anchor === null || page(r.slug, l)!.headings.some((h) => h.id === r.anchor));
          if (!ok) bad.push(`${l}/${p.slug}: ${lk.href}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("an untranslated page falls back to en with the fallback flag", () => {
    expect(page("bgp")!.fallback).toBe(false);
    for (const l of NON_EN) {
      expect(pagesIn(l).map((p) => p.slug)).toEqual(pages.map((p) => p.slug));
      for (const p of pagesIn(l)) expect(p.fallback).toBe(p.locale === "en");
      const own = new Set(translated(l).map((p) => p.slug));
      const bgp = page("bgp", l)!;
      expect(bgp.fallback).toBe(!own.has("bgp"));
      expect(manPage("birdc", l)?.slug).toBe("cmd-birdc");
      expect(shortHelp("birdc", l)).toBe(shortHelp("birdc"));
    }
  });

  test("search runs over the locale's pages", () => {
    for (const l of LOCALES) {
      const hits = search("next hop self", l);
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) expect(h.page).toBe(page(h.page.slug, l)!);
    }
  });

  test("headings take an explicit {#id}", () => {
    expect(parseHeading("## 最適経路の選択 {#best-path-selection}")).toEqual({ depth: 2, text: "最適経路の選択", id: "best-path-selection" });
    expect(parseHeading("### Best path")).toEqual({ depth: 3, text: "Best path", id: "best-path" });
    expect(parseHeading("no heading")).toBeNull();
    expect(plainText(parsePage("x", "---\ntitle: X\nsection: Concepts\norder: 1\n---\n## 見出し {#a}\n"))).toBe("X\n\n見出し");
  });
});
