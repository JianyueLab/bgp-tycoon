/** Mail senders: display name and address (game `cast.ts`, `business/`, `physical.ts`, `vendorx.ts`). Addresses stay as they are. */
export const senders = {
  /** A cast member: person, organisation, address. */
  "sender.person": "{name}, {org} <{address}>",
  /** A team mailbox: organisation, team, address. */
  "sender.team": "{org} {team} <{address}>",
  "sender.named": "{name} <{address}>",
  "sender.board": "Board of Directors <board@{domain}>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.net>",
} as const;
