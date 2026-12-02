import type { World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";
import { CliSyntaxError, parseCommand } from "./parse.ts";
import { showInterfaces } from "./show-interfaces.ts";
import { showOspfNeighbors, showOspfState } from "./show-ospf.ts";
import { showProtocols } from "./show-protocols.ts";
import { showRoute } from "./show-route.ts";

export { diffLines, formatUnified, type DiffLine } from "./diff.ts";
export { parseCommand, type Command } from "./parse.ts";

/** `help` output: the commands, one per line, in BIRD's `?` style. */
export const HELP = [
  "show protocols [all] [<name>]                                        Show routing protocols",
  "show route [all] [count] [for <ip>|<prefix>] [<prefix>] [table master4|master6] [protocol <name>]",
  "                                                                     Show routing table",
  "show ospf neighbors [<name>]                                         Show OSPF neighbors",
  "show ospf state [<name>]                                             Show OSPF network state",
  "show interfaces                                                      Show network interfaces",
  "help                                                                 This list",
].join("\n");

/**
 * Runs one BIRD CLI line on `router` and returns its text output (commands: `HELP`). Keywords may be abbreviated;
 * anything else returns `syntax error, unexpected …`.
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
    case "help":
      return HELP;
    case "protocols":
      return showProtocols(net, world, router, cmd.all, cmd.name);
    case "route":
      return showRoute(net, router, cmd);
    case "ospf":
      return cmd.what === "state" ? showOspfState(net, router, cmd.name) : showOspfNeighbors(net, world, router, cmd.name);
    case "interfaces":
      return showInterfaces(net, world, router);
  }
}
