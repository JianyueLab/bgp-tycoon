/** Alert details and link states (game `monitor/`, `dc/links.ts`). */
export const monitor = {
  "alert.detail.utilisation": "{capacity} Mbps 的 {pct}%",
  "alert.detail.los": "LOS（{reason}）",
  "alert.detail.farEnd": "对端没有设备",
  "alert.detail.rx": "{rx} dBm",
  "alert.detail.tripped": "已跳闸",
  "alert.detail.power": "{w} W / {max} W",
  "alert.detail.singleFed": "所有 PSU 都在同一供电路上",
  "link.reason.no cable": "未接线",
  "link.reason.no optic": "未插 optic",
  "link.reason.optic mismatch": "optic 不匹配",
  "link.reason.wrong fibre": "光纤类型错误",
  "link.reason.unpowered": "未通电",
  "link.reason.admin down": "管理性关闭",
  "link.reason.low light": "光功率过低",
} as const;
