import { maxLen, parseIp, parsePrefix, prefixOf, type Af, type IpAddr, type Prefix } from "@bgp-tycoon/core";

export type Command =
  | { kind: "empty" }
  | { kind: "help" }
  | { kind: "protocols"; all: boolean; name: string | null }
  | { kind: "route"; all: boolean; count: boolean; for: IpAddr | Prefix | null; net: Prefix | null; protocol: string | null; table: Af | null }
  | { kind: "ospf"; what: "neighbors" | "state"; name: string | null }
  | { kind: "interfaces" };

export class CliSyntaxError extends Error {}

/** Token stream with BIRD's unique-prefix keyword matching (`sh ro` = `show route`). */
class Tokens {
  #toks: string[];
  #i = 0;
  constructor(line: string) {
    this.#toks = line.trim().split(/\s+/).filter(Boolean);
  }
  get done(): boolean {
    return this.#i >= this.#toks.length;
  }
  /** Consumes the next token if it abbreviates one of `words`; returns the full word. */
  keyword(...words: string[]): string | null {
    const t = this.#toks[this.#i];
    if (t === undefined) return null;
    const hits = words.filter((w) => w.startsWith(t.toLowerCase()));
    if (hits.length !== 1) return null;
    this.#i++;
    return hits[0]!;
  }
  expect(...words: string[]): string {
    const w = this.keyword(...words);
    if (w === null) this.fail();
    return w;
  }
  value(): string {
    const t = this.#toks[this.#i];
    if (t === undefined) this.fail();
    this.#i++;
    return t;
  }
  fail(): never {
    throw new CliSyntaxError(`syntax error, unexpected ${this.#toks[this.#i] ?? "end of line"}`);
  }
  /** Re-raises a value error at the previous token. */
  failPrev(): never {
    this.#i--;
    this.fail();
  }
  end(): void {
    if (!this.done) this.fail();
  }
}

function addrOrPrefix(t: Tokens): IpAddr | Prefix {
  const text = t.value();
  try {
    return text.includes("/") ? parsePrefix(text) : parseIp(text);
  } catch {
    t.failPrev();
  }
}

/** Parses one CLI line; throws `CliSyntaxError` with BIRD's message. */
export function parseCommand(line: string): Command {
  const t = new Tokens(line);
  if (t.done) return { kind: "empty" };
  if (t.expect("show", "help") === "help") {
    t.end();
    return { kind: "help" };
  }
  switch (t.expect("protocols", "route", "ospf", "interfaces")) {
    case "protocols": {
      const all = t.keyword("all") !== null;
      const name = t.done ? null : t.value();
      t.end();
      return { kind: "protocols", all, name };
    }
    case "route": {
      const cmd: Command = { kind: "route", all: false, count: false, for: null, net: null, protocol: null, table: null };
      while (!t.done) {
        const w = t.keyword("all", "count", "for", "protocol", "table");
        if (w === "all") cmd.all = true;
        else if (w === "count") cmd.count = true;
        else if (w === "for") cmd.for = addrOrPrefix(t);
        else if (w === "protocol") cmd.protocol = t.value();
        else if (w === "table") cmd.table = t.expect("master4", "master6") === "master4" ? 4 : 6;
        else if (cmd.net === null) {
          const v = addrOrPrefix(t);
          cmd.net = "len" in v ? v : prefixOf(v, maxLen(v.af));
        } else t.fail();
      }
      return cmd;
    }
    case "ospf": {
      const what = t.expect("neighbors", "state") === "state" ? "state" : "neighbors";
      const name = t.done ? null : t.value();
      t.end();
      return { kind: "ospf", what, name };
    }
    default:
      t.end();
      return { kind: "interfaces" };
  }
}
