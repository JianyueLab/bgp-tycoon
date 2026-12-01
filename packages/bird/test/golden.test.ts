import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompileOptions, CompileResult } from "@bgp-tycoon/core";
import { formatIp, formatPrefix } from "@bgp-tycoon/core";
import { compileText, formatDiagnostic } from "../src/index.ts";

/**
 * Each `golden/<name>.conf` compiles to `golden/<name>.out`: the diagnostics, then the config as JSON
 * (filters as `{"filter": NAME}`) or `config: null`. A first line `# locked: rpki, communities` locks
 * features. `UPDATE_GOLDEN=1 bun test` rewrites the `.out` files.
 */
const DIR = join(import.meta.dir, "golden");
const UPDATE = process.env.UPDATE_GOLDEN === "1";

function options(src: string): CompileOptions {
  const m = /^# locked: (.*)$/m.exec(src.split("\n", 1)[0] ?? "");
  const locked = new Set((m?.[1] ?? "").split(",").map((s) => s.trim()));
  return { locked: { rpki: locked.has("rpki"), communities: locked.has("communities") } };
}

function json(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(json);
  if (v === null || typeof v !== "object") return v;
  if ("af" in v && "v" in v) {
    const addr = v as Parameters<typeof formatIp>[0];
    return "len" in v ? formatPrefix(addr as Parameters<typeof formatPrefix>[0]) : formatIp(addr);
  }
  if ("kind" in v && v.kind === "filter" && "filter" in v && typeof v.filter === "object" && v.filter !== null && "name" in v.filter) {
    return { filter: v.filter.name };
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, json(x)]));
}

function render(r: CompileResult): string {
  const lines = ["diagnostics:", ...r.diagnostics.map((d) => `${formatDiagnostic(d)} [${d.severity} ${d.kind}]`)];
  lines.push(r.config === null ? "config: null" : `config:\n${JSON.stringify(json(r.config), null, 2)}`);
  return `${lines.join("\n")}\n`;
}

const cases = readdirSync(DIR).filter((f) => f.endsWith(".conf")).sort();

for (const file of cases) {
  test(`golden ${file}`, () => {
    const src = readFileSync(join(DIR, file), "utf8");
    const out = render(compileText(src, options(src)));
    const outPath = join(DIR, file.replace(/\.conf$/, ".out"));
    if (UPDATE) writeFileSync(outPath, out);
    else {
      if (!existsSync(outPath)) throw new Error(`missing ${outPath}; run UPDATE_GOLDEN=1 bun test`);
      expect(out).toBe(readFileSync(outPath, "utf8"));
    }
  });
}

test("golden coverage: at least 10 valid configs and 15 error cases", () => {
  const outs = cases.map((f) => readFileSync(join(DIR, f.replace(/\.conf$/, ".out")), "utf8"));
  expect(outs.filter((o) => !o.includes("config: null")).length).toBeGreaterThanOrEqual(10);
  expect(outs.filter((o) => o.includes("config: null")).length).toBeGreaterThanOrEqual(15);
  for (const kind of ["syntax", "semantic", "unsupported", "locked"]) {
    expect(outs.some((o) => o.includes(`[error ${kind}]`))).toBe(true);
  }
});
