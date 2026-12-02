import type { Messages } from "../en.ts";

/** Alert details and link states. */
export const monitor: Partial<Messages> = {
  "alert.detail.utilisation": "{capacity} Mbps 的 {pct}%",
  "alert.detail.los": "LOS（{reason}）",
  "alert.detail.farEnd": "對端沒有設備",
  "alert.detail.rx": "{rx} dBm",
  "alert.detail.tripped": "已跳脫",
  "alert.detail.power": "{w} W / {max} W",
  "alert.detail.singleFed": "所有 PSU 都在同一供電路",
  "link.reason.no cable": "未接線",
  "link.reason.no optic": "未插 optic",
  "link.reason.optic mismatch": "optic 不匹配",
  "link.reason.wrong fibre": "光纖類型錯誤",
  "link.reason.unpowered": "未通電",
  "link.reason.admin down": "管理性關閉",
  "link.reason.low light": "光功率過低",
};
