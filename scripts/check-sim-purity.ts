import { Glob } from "bun";
import { parseSync } from "oxc-parser";

/** Files allowed to use `/` (integer helpers). */
const DIVISION_ALLOWED = new Set(["packages/sim/src/fixed.ts"]);
const MATH_ALLOWED = new Set(["trunc", "imul", "min", "max", "abs", "sign", "clz32"]);
const BANNED_GLOBALS = new Set(["Date", "performance", "crypto", "setTimeout", "setInterval", "queueMicrotask"]);

interface Node {
  type: string;
  start: number;
  [key: string]: unknown;
}

export function checkSource(file: string, source: string): string[] {
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) return errors.map((e) => `${file}: parse error: ${e.message}`);
  const problems: string[] = [];
  const at = (n: Node) => {
    const line = source.slice(0, n.start).split("\n").length;
    return `${file}:${line}`;
  };
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const c of n) visit(c);
      return;
    }
    if (n === null || typeof n !== "object") return;
    const node = n as Node;
    if (typeof node.type === "string") {
      if (node.type === "Literal" && typeof node.value === "number") {
        const raw = String(node.raw);
        if (!/^0[xob]/i.test(raw) && /[.eE]/.test(raw)) problems.push(`${at(node)}: float literal ${raw}`);
      }
      if ((node.type === "BinaryExpression" && node.operator === "/") || (node.type === "AssignmentExpression" && node.operator === "/=")) {
        if (!DIVISION_ALLOWED.has(file)) problems.push(`${at(node)}: use idiv() instead of /`);
      }
      if (node.type === "MemberExpression") {
        const obj = node.object as Node;
        const prop = node.property as Node;
        if (obj.type === "Identifier" && obj.name === "Math" && prop.type === "Identifier" && !MATH_ALLOWED.has(String(prop.name))) {
          problems.push(`${at(node)}: Math.${String(prop.name)} is not allowed`);
        }
      }
      if (node.type === "Identifier" && BANNED_GLOBALS.has(String(node.name))) {
        problems.push(`${at(node)}: ${String(node.name)} is not allowed`);
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key !== "type" && key !== "start" && key !== "end") visit(value);
    }
  };
  visit(program);
  return problems;
}

if (import.meta.main) {
  const problems: string[] = [];
  for await (const file of new Glob("packages/sim/src/**/*.ts").scan(".")) {
    if (file.endsWith(".test.ts")) continue;
    problems.push(...checkSource(file, await Bun.file(file).text()));
  }
  for (const p of problems) console.error(p);
  if (problems.length > 0) process.exit(1);
  console.log("sim purity: ok");
}
