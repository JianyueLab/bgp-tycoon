import type { World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";
import { CliSyntaxError, parseCommand } from "./parse.ts";
import { showInterfaces } from "./show-interfaces.ts";
import { showOspfNeighbors } from "./show-ospf.ts";
import { showProtocols } from "./show-protocols.ts";
import { showRoute } from "./show-route.ts";

export { diffLines, formatUnified, type DiffLine } from "./diff.ts";

/**
 * Runs one BIRD CLI line on `router` and returns its text output: `show protocols [all] [name]`,
 * `show route [all] [count] [for <ip|prefix>] [<prefix>] [protocol <name>]`, `show ospf neighbors [name]`,
 * `show interfaces`. Keywords may be abbreviated; anything else returns `syntax error, unexpected …`.
 */
export function runCommand(net: NetState, world: World, router: number, line: string): string {
  let cmd;
  try {
    cmd = parseCommand(line);
  } catch (err) {
    if (err instanceof CliSyntaxError) return err.message;
    throw err;
  }
  switch (cmd.kind) {
    case "empty":
      return "";
    case "protocols":
      return showProtocols(net, world, router, cmd.all, cmd.name);
    case "route":
      return showRoute(net, router, cmd);
    case "ospf":
      return showOspfNeighbors(net, world, router, cmd.name);
    case "interfaces":
      return showInterfaces(net, world, router);
  }
}
