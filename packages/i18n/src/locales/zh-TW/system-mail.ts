import type { Messages } from "../en.ts";

/** RIR and vendor-x mail. */
export const systemMail: Partial<Messages> = {
  "mail.rir.approved.subject": "[{app}] IPv{af} 分配已核准：{prefix}",
  "mail.rir.approved.body": `您的申請 {app} 已核准。{prefix} 現已登記至 AS{asn}。

宣告之前，請在 RIR（區域網際網路註冊管理機構）入口網站建立 {route} 物件與 ROA（路由來源授權）：
上游與 route server 會依 IRR 資料建立 prefix 過濾器，並丟棄 RPKI-invalid 的路由。

RIR Hostmaster`,
  "mail.rir.info.subject": "[{app}] 需要補充資料",
  "mail.rir.info.body": `申請 {app}（一個 IPv{af} /{len}）依目前內容無法核准。

請在 RIR 入口網站回覆更完整的理由（說明位址用途，至少 40 個字元），或改申請較小的位址段：
我們最多分配您現有持有量的兩倍再加一個位址段（/{block}）。

RIR Hostmaster`,
  "mail.vxRollback.subject": "{dev}：commit confirmed 未確認，已回滾",
  "mail.vxRollback.body": `{host} 上最後一次 commit 是 'commit confirmed'，但沒有人及時確認。
先前的設定已重新生效（rollback 1 保存了未確認的那份）。

要保留 'commit confirmed' 之後的變更，請在期限前再執行一次 'commit'。`,
};
