import type { systemMail as en } from "../en/system-mail.ts";

/** RIR and vendor-x mail (game `registry/index.ts`, `vendorx.ts`). */
export const systemMail: { readonly [K in keyof typeof en]: string } = {
  "mail.rir.approved.subject": "[{app}] IPv{af} 割り当て承認：{prefix}",
  "mail.rir.approved.body": `申請 {app} は承認されました。{prefix} は AS{asn} に登録されました。

広報する前に、RIR ポータルで {route} object と ROA を作成してください。
上流や route server は IRR のデータからプレフィックスフィルターを生成し、RPKI invalid の経路を破棄します。

RIR Hostmaster`,
  "mail.rir.info.subject": "[{app}] 追加情報のお願い",
  "mail.rir.info.body": `申請 {app}（IPv{af} /{len}）は、このままでは承認できません。

RIR ポータルから、より詳しい利用目的（アドレスの用途、40 文字以上）を添えて返信するか、
より小さいブロックを申請してください。割り当ては最大で、保有済みの 2 倍に 1 ブロック（/{block}）を加えた量までです。

RIR Hostmaster`,
  "mail.vxRollback.subject": "{dev}：commit confirmed が確定されずロールバックしました",
  "mail.vxRollback.body": `{host} での直近の commit は 'commit confirmed' でしたが、期限内に確定されませんでした。
以前の設定が再び有効になっています（未確定の設定は rollback 1 に残っています）。

'commit confirmed' の変更を残すには、期限までにもう一度 'commit' を実行してください。`,
};
