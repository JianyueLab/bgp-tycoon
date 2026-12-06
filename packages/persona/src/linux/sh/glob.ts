import { isDir, isFile, listDir, resolvePath, type Files } from "../fs.ts";

/** Pathname expansion on the virtual filesystem. In patterns a backslash makes the next character literal. */

/** The pattern has an unescaped `*`, `?` or `[`. */
export function hasGlob(pattern: string): boolean {
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "\\") i++;
    else if (c === "*" || c === "?" || c === "[") return true;
  }
  return false;
}

const escapeRe = (c: string): string => c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Index of the `]` closing the bracket expression at `i` (a `]` first in it is literal), or -1. */
function classEnd(p: string, i: number): number {
  let j = i + 1;
  if (p[j] === "!" || p[j] === "^") j++;
  if (p[j] === "]") j++;
  return p.indexOf("]", j);
}

/** An anchored RegExp for one glob; `*` and `?` never match `/`. A range out of order (`[z-a]`) matches nothing. */
export function globRegExp(pattern: string, icase = false): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    const end = c === "[" ? classEnd(pattern, i) : -1;
    if (c === "\\" && i + 1 < pattern.length) re += escapeRe(pattern[++i]!);
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (end !== -1) {
      let body = pattern.slice(i + 1, end);
      const neg = body[0] === "!" || body[0] === "^";
      if (neg) body = body.slice(1);
      re += `[${neg ? "^" : ""}${body.replace(/[\\[]/g, "\\$&").replace(/^\]/, "\\]")}]`;
      i = end;
    } else re += escapeRe(c);
  }
  try {
    return new RegExp(`^${re}$`, icase ? "i" : "");
  } catch {
    // bash then keeps the word as typed and GNU find matches no name.
    return /(?!)/;
  }
}

/** Matches of `pattern` relative to `cwd`, as the pattern names them, sorted; [] when nothing matches. */
export function expandGlob(fs: Files, cwd: string, pattern: string): string[] {
  const abs = pattern.startsWith("/");
  const segs = pattern.split("/");
  let found: { shown: string; path: string }[] = [{ shown: abs ? "/" : "", path: abs ? "/" : cwd }];
  const join = (shown: string, name: string): string => (shown === "" || shown.endsWith("/") ? shown + name : `${shown}/${name}`);
  for (let k = abs ? 1 : 0; k < segs.length; k++) {
    const seg = segs[k]!;
    const last = k === segs.length - 1;
    if (seg === "") {
      // A repeated or trailing slash: directories only, shown with the slash.
      found = found.filter((f) => isDir(fs, f.path)).map((f) => ({ shown: f.shown.endsWith("/") ? f.shown : `${f.shown}/`, path: f.path }));
      continue;
    }
    if (!hasGlob(seg)) {
      const name = seg.replace(/\\(.)/g, "$1");
      found = found
        .map((f) => ({ shown: join(f.shown, name), path: resolvePath(f.path, name) }))
        .filter((f) => isDir(fs, f.path) || (last && isFile(fs, f.path)));
      continue;
    }
    const re = globRegExp(seg);
    const dot = seg.startsWith(".") || seg.startsWith("\\.");
    found = found.flatMap((f) =>
      isDir(fs, f.path)
        ? listDir(fs, f.path)
            .filter((e) => (dot || !e.name.startsWith(".")) && re.test(e.name) && (last || e.dir))
            .map((e) => ({ shown: join(f.shown, e.name), path: resolvePath(f.path, e.name) }))
        : [],
    );
  }
  return found.map((f) => f.shown).sort();
}
