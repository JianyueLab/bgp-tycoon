import type { okr as en } from "../en/okr.ts";

/** OKRs (game `okr/`). */
export const okr: { readonly [K in keyof typeof en]: string } = {
  "okr.sign-customers.title": "{n, plural, other {新規顧客と # 件契約する}}",
  "okr.live-customers.title": "{n, plural, other {顧客 # 件を開通させる}}",
  "okr.both-upstreams.title": "両方の上流にトラフィックを流す",
  "okr.sla-breaches.title": "{n, plural, other {顧客 SLA 違反を # 件以内に抑える}}",
  "okr.gross-margin.title": "粗利率 {pct}% 以上",
  "okr.routing-hygiene.title": "すべてのプレフィックスに ROA と route object を用意する",
  "okr.no-security.title": "セキュリティインシデント 0 件",
  "okr.dual-fed.title": "{n, plural, other {二重給電の機器を # 台追加する}}",
  "okr.ix-peering.title": "IX で peering セッションを 1 つ以上確立する",
  "okr.reputation.title": "評判を {pct}% に上げる",
  "okr.resolve-tickets.title": "{n, plural, other {サービスチケット # 件を SLA 内に解決する}}",
  "okr.cash-growth.title": "現金を {usd, money} 増やす",
  "okr.cash-floor.title": "四半期末の現金を {usd, money} 以上にする",
  "okr.more-routers.title": "ルーターを {n} 台運用する",
  "okr.no-outage.title": "顧客の障害日 0 日",
  "okr.story-progress.title": "{n, plural, other {プロジェクトのマイルストーンを # 個達成する}}",
  "okr.progress.usd": "{value, money} / {goal, money}",
  "okr.progress.pct": "{value}% / {goal}%",
  "okr.progress.count": "{value} / {goal}",
  "mail.okr.grade.subject": "Q{quarter} OKR 評価：{grade}",
  "mail.okr.grade.result": "  [{mark}] {title}（{progress}）",
  "mail.okr.grade.body": `Q{quarter} が終わりました。結果は以下のとおりです。

{results, lines}

評価は {grade}、{total} 件中 {done} 件達成です。{effect, select, capital {取締役会から {cash, money} の資本注入があります} cut {取締役会により現金が {cash, money} 削減されます} other {予算に変更はありません}}{rep, select, rises {。評判は {points} ポイント上がります。} falls {。評判は {points} ポイント下がります。} other {。}}

Dana`,
  "mail.okr.issue.subject": "Q{quarter} の目標",
  "mail.okr.issue.objective": "  {n}. {title}",
  "mail.okr.issue.body": `Q{quarter}（{start}〜{end} 日目）の目標です。

{objectives, lines}

取締役会は次の四半期の初日に評価します。3 つすべて達成で A（資本注入 +{a, money}）、2 つで B
（+{b, money}）、1 つで C、0 で D（−{d, money}）です。進捗は OKR アプリで確認できます。

Dana`,
};
