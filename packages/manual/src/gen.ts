import { LOCALES } from "@bgp-tycoon/i18n";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * `pages/<locale>/*.md` → `src/pages/<locale>.gen.ts`, one module per locale so the desktop loads only the languages
 * it shows, and `src/pages/slugs.gen.ts`, the `en` slugs, so links resolve without loading a page. Every bundler and
 * `bun test` see the same strings. Run `bun run gen`.
 */
export const PAGES_DIR = join(import.meta.dir, "../pages");
export const GEN_DIR = join(import.meta.dir, "pages");

const HEADER = "// Generated from pages/<locale>/*.md by `bun run gen`; do not edit.\n";

/** Generated file name in `GEN_DIR` → content. */
export function generate(): Record<string, string> {
  const files: Record<string, string> = {};
  let slugs: string[] = [];
  for (const locale of LOCALES) {
    const dir = join(PAGES_DIR, locale);
    const names = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".md")).sort();
    if (locale === "en") slugs = names.map((f) => f.slice(0, -3));
    const entries = names.map((f) => `  ${JSON.stringify(f.slice(0, -3))}: ${JSON.stringify(readFileSync(join(dir, f), "utf8"))},\n`);
    files[`${locale}.gen.ts`] = `${HEADER}export const SOURCES: Readonly<Record<string, string>> = {\n${entries.join("")}};\n`;
  }
  files["slugs.gen.ts"] = `${HEADER}export const SLUGS: readonly string[] = [\n${slugs.map((s) => `  ${JSON.stringify(s)},\n`).join("")}];\n`;
  return files;
}

if (import.meta.main) {
  mkdirSync(GEN_DIR, { recursive: true });
  for (const [name, content] of Object.entries(generate())) writeFileSync(join(GEN_DIR, name), content);
}
