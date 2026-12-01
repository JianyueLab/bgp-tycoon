/** Per-session settings, keyed by the AS that applies them and the link. */
export interface SessionPolicy {
  /** Overrides the relation default (customer 200, peer 100, provider 50). */
  localPref?: number;
  /** Extra copies of the local ASN added on export. */
  prepend?: number;
  /** MED sent on export. Default 0. */
  med?: number;
  /** When set, only these prefix ids are accepted on import. */
  allowPrefixes?: number[];
}

export interface AsPolicy {
  /** Drop RPKI-invalid routes (a ROA exists and the origin differs). */
  rov?: boolean;
  /** Ignore Gao-Rexford export rules: export every best route to every neighbour. */
  leaks?: boolean;
}

export interface Policies {
  /** Key: `${asn}:${linkId}`. */
  sessions: Record<string, SessionPolicy>;
  /** Key: asn. */
  ases: Record<number, AsPolicy>;
}

export const LOCAL_PREF = { customer: 200, peer: 100, provider: 50 } as const;

export function sessionKey(asn: number, linkId: number): string {
  return `${asn}:${linkId}`;
}

export function emptyPolicies(): Policies {
  return { sessions: {}, ases: {} };
}
