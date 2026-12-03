/**
 * The manual without its pages: parsing, links, `man` text and search over pages handed in. `index.ts` bundles
 * every locale's pages (game worker, tests); `lazy.ts` loads one locale's on demand (desktop).
 */
import type { Locale } from "@bgp-tycoon/i18n";
import { SLUGS } from "./pages/slugs.gen.ts";

export type { Locale };

/** The page the Manual app opens on. */
export const MANUAL_HOME = "getting-started";

/** Contents order of the manual's sections. */
export const SECTIONS = [
  "Getting started",
  "Apps",
  "BIRD reference",
  "networkd reference",
  "vendor-x reference",
  "Command reference",
  "Concepts",
  "Business",
  "Datacenter",
  "Datasheets",
] as const;

export type Section = (typeof SECTIONS)[number];

export interface Heading {
  depth: number;
  text: string;
  /** Anchor for links: `[text](page.md#id)`. */
  id: string;
}

export interface CodeBlock {
  /** First word of the fence info string, e.g. `bird`, `networkd`, `help`, `text`. */
  lang: string;
  /** Rest of the info string, e.g. the command name of a `help` block or `unsupported`. */
  args: string[];
  text: string;
  /** 1-based line of the opening fence in the page source (front matter included). */
  line: number;
}

export interface Page {
  /** File name without `.md`; internal links use `slug.md`. */
  slug: string;
  title: string;
  section: Section;
  /** Position within the section. */
  order: number;
  /** `man` names; unique across the manual. */
  topics: string[];
  /** Markdown without the front matter. */
  body: string;
  headings: Heading[];
  code: CodeBlock[];
  /** The language the page is written in. */
  locale: Locale;
  /** True when the page was asked for in another locale and has no translation, so this is the `en` page. */
  fallback: boolean;
}

/** Heading text → anchor id: lower case, words joined by `-`. */
export const headingId = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A Markdown heading line; `## Text {#id}` sets the anchor explicitly (translated pages keep the `en` anchors). */
export function parseHeading(line: string): Heading | null {
  const h = /^(#{1,6})\s+(.*?)(?:\s+\{#([a-z0-9-]+)\})?\s*$/.exec(line);
  if (!h) return null;
  return { depth: h[1]!.length, text: h[2]!.trim(), id: h[3] ?? headingId(h[2]!) };
}

/** Parses one page source (front matter between `---` lines, then Markdown); throws on malformed front matter. */
export function parsePage(slug: string, source: string, locale: Locale = "en"): Page {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!m) throw new Error(`${slug}: missing front matter`);
  const meta = new Map<string, string>();
  for (const line of m[1]!.split("\n")) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`${slug}: bad front matter line '${line}'`);
    meta.set(kv[1]!, kv[2]!.trim());
  }
  const title = meta.get("title");
  const section = meta.get("section");
  const order = Number(meta.get("order"));
  if (!title) throw new Error(`${slug}: no title`);
  if (!SECTIONS.includes(section as Section)) throw new Error(`${slug}: unknown section '${section}'`);
  if (!Number.isInteger(order)) throw new Error(`${slug}: order must be an integer`);
  const topics = (meta.get("topics") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const offset = m[0].split("\n").length - 1;
  const body = source.slice(m[0].length);
  const headings: Heading[] = [];
  const code: CodeBlock[] = [];
  let fence: { info: string[]; line: number; lines: string[] } | null = null;
  body.split("\n").forEach((line, i) => {
    if (fence) {
      if (line.startsWith("```")) {
        code.push({ lang: fence.info[0] ?? "", args: fence.info.slice(1), text: fence.lines.join("\n") + "\n", line: fence.line });
        fence = null;
      } else fence.lines.push(line);
      return;
    }
    if (line.startsWith("```")) {
      fence = { info: line.slice(3).trim().split(/\s+/).filter(Boolean), line: offset + i + 1, lines: [] };
      return;
    }
    const h = parseHeading(line);
    if (h) headings.push(h);
  });
  if (fence) throw new Error(`${slug}: unclosed code fence`);
  return { slug, title, section: section as Section, order, topics, body, headings, code, locale, fallback: false };
}

const contentsOrder = (a: Page, b: Page): number => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order || a.slug.localeCompare(b.slug);

/** Page sources (slug → Markdown with front matter) written in `locale`, parsed, in contents order. */
export const parsePages = (sources: Readonly<Record<string, string>>, locale: Locale): Page[] =>
  Object.entries(sources)
    .map(([slug, src]) => parsePage(slug, src, locale))
    .sort(contentsOrder);

/** The manual in one locale. */
export interface LocaleManual {
  locale: Locale;
  /** Every page in contents order; an untranslated page is the `en` one with `fallback` set. */
  pages: readonly Page[];
  /** Pages written in the locale (no fallbacks), for checks against the `en` tree. */
  translated: readonly Page[];
  page(slug: string): Page | undefined;
  /** The page for `man <topic>`. */
  manPage(topic: string): Page | undefined;
  /** Short help (`<cmd> --help`, `birdc help`): the page's ```` ```help <cmd> ```` block, without the trailing newline. */
  shortHelp(command: string): string | undefined;
  /** Pages containing every word of `query` (case-insensitive), best first: title, topic and heading hits weigh more. */
  search(query: string): SearchHit[];
}

/** The manual in `locale` from the parsed `en` pages and the pages written in `locale` (`en` itself for `en`). */
export function localeManual(en: readonly Page[], locale: Locale, translated: readonly Page[]): LocaleManual {
  const own = new Map(translated.map((p) => [p.slug, p]));
  const list = locale === "en" ? en : en.map((p) => own.get(p.slug) ?? { ...p, fallback: true });
  const bySlug = new Map(list.map((p) => [p.slug, p]));
  const byTopic = new Map(list.flatMap((p) => p.topics.map((t) => [t, p] as const)));
  return {
    locale,
    pages: list,
    translated,
    page: (slug) => bySlug.get(slug),
    manPage: (topic) => byTopic.get(topic),
    shortHelp(command) {
      for (const p of list) {
        const block = p.code.find((c) => c.lang === "help" && c.args[0] === command);
        if (block) return block.text.replace(/\n$/, "");
      }
      return undefined;
    },
    search: (query) => search(query, list),
  };
}

const EN_SLUGS: ReadonlySet<string> = new Set(SLUGS);

/**
 * An internal link target: `slug.md` or `slug.md#anchor` (also `#anchor` within `from`). External links
 * (with a scheme) and unknown pages give null.
 */
export function resolveLink(href: string, from?: string): { slug: string; anchor: string | null } | null {
  const m = /^([a-z0-9-]*?)(?:\.md)?(?:#([a-z0-9-]+))?$/.exec(href);
  if (!m || /^[a-z]+:/.test(href)) return null;
  const slug = m[1] === "" ? from : m[1];
  if (slug === undefined || !EN_SLUGS.has(slug)) return null;
  if (m[1] !== "" && !href.includes(".md")) return null;
  return { slug, anchor: m[2] ?? null };
}

/** Every Markdown link `[text](href)` in a page body, with its line (code blocks excluded). */
export function links(p: Page): { text: string; href: string }[] {
  const out: { text: string; href: string }[] = [];
  let inFence = false;
  for (const line of p.body.split("\n")) {
    if (line.startsWith("```")) inFence = !inFence;
    if (inFence) continue;
    for (const m of line.replace(/`[^`]*`/g, "").matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) out.push({ text: m[1]!, href: m[2]! });
  }
  return out;
}

/** Markdown as terminal text for `man`: links become their text, emphasis and code markers are dropped. */
export function plainText(p: Page): string {
  const out: string[] = [p.title.toUpperCase(), ""];
  let inFence = false;
  for (const line of p.body.split("\n")) {
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(`    ${line}`);
      continue;
    }
    const h = parseHeading(line);
    const text = (h ? h.text : line)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/(^|\W)\*([^*\s][^*]*)\*(?=\W|$)/g, "$1$2");
    out.push(h ? (h.depth <= 2 ? text.toUpperCase() : text) : text === "" ? "" : `  ${text}`.replace(/^ {2}([-|])/, "  $1"));
  }
  while (out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

export interface SearchHit {
  page: Page;
  score: number;
  /** The first body line containing a query word, trimmed. */
  snippet: string;
}

/** Pages of `list` containing every word of `query`; see `LocaleManual.search`. */
function search(query: string, list: readonly Page[]): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const p of list) {
    const title = p.title.toLowerCase();
    const body = p.body.toLowerCase();
    const heads = p.headings.map((h) => h.text.toLowerCase());
    let score = 0;
    let all = true;
    for (const w of words) {
      const inTitle = title.includes(w);
      const inTopic = p.topics.some((t) => t.toLowerCase() === w);
      const inHeads = heads.filter((h) => h.includes(w)).length;
      const inBody = body.split(w).length - 1;
      if (!inTitle && !inTopic && inBody === 0) all = false;
      score += (inTitle ? 10 : 0) + (inTopic ? 8 : 0) + inHeads * 3 + Math.min(inBody, 10);
    }
    if (!all) continue;
    // The snippet is the first line with the whole phrase, else the first with the most words.
    const phrase = words.join(" ");
    const rank = (l: string) => (l.toLowerCase().includes(phrase) ? words.length + 1 : 0) + words.filter((w) => l.toLowerCase().includes(w)).length;
    let line = "";
    for (const l of p.body.split("\n")) if (!l.startsWith("```") && rank(l) > rank(line)) line = l;
    if (words.length > 1 && body.includes(phrase)) score += 20;
    hits.push({ page: p, score, snippet: line.replace(/^#+\s+/, "").trim() });
  }
  return hits.sort((a, b) => b.score - a.score || list.indexOf(a.page) - list.indexOf(b.page));
}
