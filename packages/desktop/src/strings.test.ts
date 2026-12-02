import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Hardcoded-string check (spec §10): player-facing text in components comes from the i18n catalogue. Flags JSX text
 * and literal `title`, `placeholder`, `aria-label`, `alt` and `label` attributes with words that are not on the
 * allowlist (networking terms, units, command names that stay English in every locale).
 */
const ALLOWED = new Set([
  "AS", "BGP", "IX", "ROA", "IRR", "LOA", "RPKI", "OSPF", "DCIM", "OKR", "P&L", "IPv4", "IPv6", "ASN", "MTU",
  "Mbps", "Gbps", "dBm", "W", "U", "px", "ms", "ssh", "vim", "Esc", "Ctrl", "Alt", "Tab", "OK", "BGP Tycoon",
  "A", "B", "Q", "x", "PSU", "PDU", "SFP", "LR", "SR", "TX", "RX", "Rx", "Tx", "UTC", "CPU", "LOS", "rx", "tx", "SLA",
]);

const ROOT = join(import.meta.dir);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" ? [] : sources(p);
    return e.name.endsWith(".tsx") && !e.name.endsWith(".test.tsx") ? [p] : [];
  });
}

/** Whether `text` holds a word outside the allowlist. */
function wordy(text: string): boolean {
  const words = text.match(/[A-Za-z][A-Za-z&]*(?:[A-Za-z0-9])*/g) ?? [];
  return words.some((w) => w.length > 1 && !ALLOWED.has(w));
}

function hardcoded(src: string): string[] {
  const hits: string[] = [];
  // Strip comments, then string-valued props of JS objects are not inspected: only JSX text and attributes.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  // `(?<!=)`: the `>` of an arrow (`=> Promise<…`) is not a closing tag.
  for (const m of code.matchAll(/(?<!=)>([^<>{}`;=()&|]*)</g)) {
    const text = m[1]!.trim();
    if (text && wordy(text)) hits.push(text);
  }
  for (const m of code.matchAll(/\b(?:title|placeholder|aria-label|alt|label|tagline)=(?:"([^"]*)"|'([^']*)'|\{"([^"]*)"\}|\{`([^`]*)`\})/g)) {
    const text = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/\$\{[^}]*\}/g, " ");
    if (wordy(text)) hits.push(text);
  }
  return hits;
}

test("the check flags JSX text and literal attributes, and lets catalogue calls and allowed terms through", () => {
  expect(hardcoded(`<p>Hello world</p>`)).toEqual(["Hello world"]);
  expect(hardcoded(`<button title="Close window">x</button>`)).toEqual(["Close window"]);
  expect(hardcoded(`<input placeholder={"Search"} aria-label={\`Close \${t}\`} />`)).toEqual(["Search", "Close  "]);
  expect(hardcoded(`<p>{t("mail.title")}</p><b>BGP</b><td>AS{asn}</td><i>10 Mbps</i>`)).toEqual([]);
  expect(hardcoded(`const f = (x: string) => Promise<void>; const g = (w: Win) => boolean, open: Extract<A>;`)).toEqual([]);
});

test("every component takes player-facing text from the catalogue", () => {
  const offenders: string[] = [];
  for (const file of sources(ROOT)) {
    const rel = relative(ROOT, file);
    for (const hit of hardcoded(readFileSync(file, "utf8"))) offenders.push(`${rel}: ${hit}`);
  }
  expect(offenders).toEqual([]);
});
