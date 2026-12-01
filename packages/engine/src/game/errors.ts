import type { Diagnostic } from "@bgp-tycoon/core";

/** A rejected player action. `applyAction` leaves the state unchanged when one is thrown. */
export class ActionError extends Error {
  override name = "ActionError";
  /** Config diagnostics, for a rejected `applyConfig`. */
  readonly diagnostics: Diagnostic[];

  constructor(message: string, diagnostics: Diagnostic[] = []) {
    super(message);
    this.diagnostics = diagnostics;
  }
}

export function reject(message: string): never {
  throw new ActionError(message);
}
