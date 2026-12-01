import type { CompileOptions, CompileResult, Diagnostic, Dialect } from "@bgp-tycoon/core";
import { check } from "./check.ts";
import { compile } from "./compile.ts";
import { lex } from "./lexer.ts";
import { parse } from "./parser.ts";

export { check, compile, lex, parse };
export type { ResolvedProtocol, Symbols } from "./check.ts";

export const FILE = "bird.conf";

/** `bird.conf:14:5 syntax error, unexpected '}'`. */
export function formatDiagnostic(d: Diagnostic): string {
  return `${d.file}:${d.line}:${d.col} ${d.message}`;
}

/** Lex, parse, check and compile one `bird.conf`. Diagnostics are ordered by position; any error gives `config: null`. */
export function compileText(text: string, opts: CompileOptions): CompileResult {
  const l = lex(text, FILE);
  const p = parse(l.tokens, FILE);
  const c = check(p.ast, opts);
  const diagnostics = [...l.diagnostics, ...p.diagnostics, ...c.diagnostics].sort((a, b) => a.line - b.line || a.col - b.col);
  const config = diagnostics.some((d) => d.severity === "error") ? null : compile(c.symbols);
  return { config, diagnostics };
}

export const bird2: Dialect = {
  id: "bird2",
  files: [FILE],
  compile: (files, opts) => compileText(files[FILE] ?? "", opts),
};
