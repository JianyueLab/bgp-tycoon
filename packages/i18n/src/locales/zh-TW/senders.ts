import type { Messages } from "../en.ts";

/** Mail senders. Addresses stay as they are. */
export const senders: Partial<Messages> = {
  "sender.person": "{name}（{org}）<{address}>",
  "sender.team": "{org} {team} <{address}>",
  "sender.named": "{name} <{address}>",
  "sender.board": "董事會 <board@{domain}>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.net>",
};
