import type { ShellClock } from "../linux/clock.ts";
import { newSession, type LinuxHost, type ShellResult, type ShellSession } from "../linux/host.ts";
import type { NetView } from "../linux/netview.ts";
import { runShell } from "../linux/shell.ts";
import { fixtureHost, stubNet } from "./fixture.ts";

/** A fresh fixture host (`r1.city1`) with a new session; `run` returns the output of one line. */
export function sh(opts: { net?: NetView; clock?: ShellClock } = {}): { host: LinuxHost; s: ShellSession; res: (line: string) => ShellResult; run: (line: string) => string } {
  const host = fixtureHost();
  const s = newSession("en", "r1");
  const net = opts.net ?? stubNet();
  const res = (line: string): ShellResult => runShell(host, s, line, net, opts.clock);
  return { host, s, res, run: (line) => res(line).output };
}
