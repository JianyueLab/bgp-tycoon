import { LOCALES } from "@bgp-tycoon/i18n";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `pages/<locale>/*.md` → `src/pages.gen.ts`, so every bundler and `bun test` see the same strings. Run `bun run gen`. */
export const PAGES_DIR = join(import.meta.dir, "../pages");
export const GEN_FILE = join(import.meta.dir, "pages.gen.ts");

export function generate(): string {
  const locales = LOCALES.map((locale) => {
    const dir = join(PAGES_DIR, locale);
    const entries = (existsSync(dir) ? readdirSync(dir) : [])
      .filter((f) => f.endsWith(".md"))
      .sort()
      .map((f) => `    ${JSON.stringify(f.slice(0, -3))}: ${JSON.stringify(readFileSync(join(dir, f), "utf8"))},`);
    return `  ${JSON.stringify(locale)}: {\n${entries.join("\n")}${entries.length ? "\n" : ""}  },`;
  });
  return `// Generated from pages/<locale>/*.md by \`bun run gen\`; do not edit.\nimport type { Locale } from "@bgp-tycoon/i18n";\n\nexport const SOURCES: Record<Locale, Record<string, string>> = {\n${locales.join("\n")}\n};\n`;
}

if (import.meta.main) writeFileSync(GEN_FILE, generate());
