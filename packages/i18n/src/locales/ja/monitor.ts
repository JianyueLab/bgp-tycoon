import type { monitor as en } from "../en/monitor.ts";

/** Alert details and link states (game `monitor/`, `dc/links.ts`). */
export const monitor: { readonly [K in keyof typeof en]: string } = {
  "alert.detail.utilisation": "{capacity} Mbps の {pct}%",
  "alert.detail.los": "LOS（{reason}）",
  "alert.detail.farEnd": "対向に何も接続されていない",
  "alert.detail.rx": "{rx} dBm",
  "alert.detail.tripped": "ブレーカー断",
  "alert.detail.power": "{max} W 中 {w} W",
  "alert.detail.singleFed": "全 PSU が同一給電系統",
  "link.reason.no cable": "ケーブルなし",
  "link.reason.no optic": "optic なし",
  "link.reason.optic mismatch": "optic の不一致",
  "link.reason.wrong fibre": "ファイバー種別の誤り",
  "link.reason.unpowered": "電源断",
  "link.reason.admin down": "管理上のダウン",
  "link.reason.low light": "受光レベル低下",
};
