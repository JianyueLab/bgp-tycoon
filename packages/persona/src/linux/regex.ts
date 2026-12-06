/** POSIX regular expressions, GNU flavour, translated to JavaScript (grep, sed, awk). */

export class RegexError extends Error {}

/** POSIX classes as JavaScript class contents. */
const CLASSES: Record<string, string> = {
  alpha: "a-zA-Z",
  digit: "0-9",
  alnum: "a-zA-Z0-9",
  upper: "A-Z",
  lower: "a-z",
  space: " \\t\\n\\r\\f\\v",
  blank: " \\t",
  punct: "!-/:-@\\[-`{-~",
  xdigit: "0-9A-Fa-f",
  cntrl: "\\x00-\\x1f\\x7f",
  print: " -~",
  graph: "!-~",
};

const escapeLit = (c: string): string => (/[.*+?^${}()|[\]\\/]/.test(c) ? `\\${c}` : c);
export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** The bracket expression opening at `src[i]`: its JavaScript class and the index of its `]`. */
function bracket(src: string, i: number): { re: string; end: number } {
  let j = i + 1;
  let re = "[";
  if (src[j] === "^") {
    re += "^";
    j++;
  }
  for (let first = true; j < src.length; j++, first = false) {
    const c = src[j]!;
    if (c === "]" && !first) return { re: `${re}]`, end: j };
    if (c === "[" && src[j + 1] === ":") {
      const close = src.indexOf(":]", j + 2);
      if (close === -1) throw new RegexError("Unmatched [, [^, [:, [., or [=");
      const name = src.slice(j + 2, close);
      if (!Object.hasOwn(CLASSES, name)) throw new RegexError("Invalid character class name");
      re += CLASSES[name]!;
      j = close + 1;
    } else if (c === "\\" || c === "]" || c === "[") re += `\\${c}`;
    else re += c;
  }
  throw new RegexError("Unmatched [, [^, [:, [., or [=");
}

/**
 * BRE (`extended` false): `\( \) \{ \} \| \+ \?` are operators, bare `( ) { } | + ?` literals; ERE the other way
 * round. Both: `\< \>` word boundaries, `\w \W \s \S \b \B`, back-references `\1`–`\9`, `\n` and `\t`, bracket
 * expressions with classes. `*` at the start of an expression is literal; in a BRE `^`/`$` anchor only at the ends.
 */
export function translate(src: string, extended: boolean): string {
  let out = "";
  let depth = 0;
  let atStart = true;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    const start = atStart;
    atStart = false;
    if (c === "\\") {
      const n = src[++i];
      if (n === undefined) throw new RegexError("Trailing backslash");
      if (!extended && "(){}|+?".includes(n)) {
        if (n === "(") {
          depth++;
          out += "(";
          atStart = true;
        } else if (n === ")") {
          if (depth === 0) throw new RegexError("Unmatched ) or \\)");
          depth--;
          out += ")";
        } else if (n === "|") {
          out += "|";
          atStart = true;
        } else if (n === "{") {
          const end = src.indexOf("\\}", i);
          if (end === -1) throw new RegexError("Unmatched \\{");
          out += `{${src.slice(i + 1, end)}}`;
          i = end + 1;
        } else out += n === "}" ? "\\}" : n;
      } else if (/[1-9]/.test(n)) out += `\\${n}`;
      else if (n === "<") out += "\\b(?=\\w)";
      else if (n === ">") out += "\\b(?<=\\w)";
      else if ("wWsSbB".includes(n)) out += `\\${n}`;
      else if (n === "n") out += "\\n";
      else if (n === "t") out += "\\t";
      else out += escapeLit(n);
      continue;
    }
    if (c === "[") {
      const b = bracket(src, i);
      out += b.re;
      i = b.end;
      continue;
    }
    if (c === "*") {
      out += start ? "\\*" : "*";
      continue;
    }
    if (c === "^") {
      if (extended || start) {
        out += "^";
        atStart = true;
      } else out += "\\^";
      continue;
    }
    if (c === "$") {
      const rest = src.slice(i + 1);
      const atEnd = rest === "" || (extended ? /^[)|]/.test(rest) : rest.startsWith("\\)") || rest.startsWith("\\|"));
      out += extended || atEnd ? "$" : "\\$";
      continue;
    }
    if (extended) {
      if (c === "(") {
        depth++;
        out += "(";
        atStart = true;
        continue;
      }
      if (c === ")") {
        if (depth === 0) out += "\\)";
        else {
          depth--;
          out += ")";
        }
        continue;
      }
      if (c === "|") {
        out += "|";
        atStart = true;
        continue;
      }
      if (c === "{") {
        const m = /^\{(\d*)(,\d*)?\}/.exec(src.slice(i));
        if (m && !start && (m[1] !== "" || (m[2] ?? "") !== "")) {
          out += m[0];
          i += m[0].length - 1;
        } else out += "\\{";
        continue;
      }
      if (c === "+" || c === "?") {
        out += start ? `\\${c}` : c;
        continue;
      }
    }
    out += c === "." ? "." : escapeLit(c);
  }
  if (depth > 0) throw new RegexError("Unmatched ( or \\(");
  return out;
}

export interface RegexOptions {
  extended?: boolean;
  icase?: boolean;
  global?: boolean;
}

/** Compiles a POSIX regex; throws `RegexError` with GNU's message. */
export function compileRegex(src: string, o: RegexOptions = {}): RegExp {
  const js = translate(src, o.extended ?? false);
  try {
    return new RegExp(js, `${o.global ? "g" : ""}${o.icase ? "i" : ""}`);
  } catch {
    throw new RegexError("Invalid regular expression");
  }
}
