import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `pages/*.md` → `src/pages.gen.ts`, so every bundler and `bun test` see the same strings. Run `bun run gen`. */
export const PAGES_DIR = join(import.meta.dir, "../pages");
export const GEN_FILE = join(import.meta.dir, "pages.gen.ts");

export function generate(): string {
  const entries = readdirSync(PAGES_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `  ${JSON.stringify(f.slice(0, -3))}: ${JSON.stringify(readFileSync(join(PAGES_DIR, f), "utf8"))},`);
  return `// Generated from pages/*.md by \`bun run gen\`; do not edit.\nexport const SOURCES: Record<string, string> = {\n${entries.join("\n")}\n};\n`;
}

if (import.meta.main) writeFileSync(GEN_FILE, generate());
