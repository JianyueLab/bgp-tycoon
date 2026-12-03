/** Alert details and link states (game `monitor/`, `dc/links.ts`). */
export const monitor = {
  "alert.detail.utilisation": "{pct}% of {capacity} Mbps",
  "alert.detail.los": "LOS ({reason})",
  "alert.detail.farEnd": "nothing at the far end",
  "alert.detail.rx": "{rx} dBm",
  "alert.detail.tripped": "tripped",
  "alert.detail.power": "{w} W of {max} W",
  "alert.detail.singleFed": "all PSUs on one feed",
  "link.reason.no cable": "no cable",
  "link.reason.no optic": "no optic",
  "link.reason.optic mismatch": "optic mismatch",
  "link.reason.wrong fibre": "wrong fibre",
  "link.reason.unpowered": "unpowered",
  "link.reason.admin down": "admin down",
  "link.reason.low light": "low light",
} as const;
