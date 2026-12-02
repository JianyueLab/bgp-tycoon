import type { Messages } from "../en.ts";

/** OKRs. */
export const okr: Partial<Messages> = {
  "okr.sign-customers.title": "簽下 {n, plural, other {# 位新客戶}}",
  "okr.live-customers.title": "讓 {n, plural, other {# 位客戶}}上線",
  "okr.both-upstreams.title": "兩個上游都承載流量",
  "okr.sla-breaches.title": "客戶 SLA 違約最多 {n, plural, other {# 次}}",
  "okr.gross-margin.title": "毛利率至少 {pct}%",
  "okr.routing-hygiene.title": "每個 prefix 都有 ROA 與 route object",
  "okr.no-security.title": "零資安事件",
  "okr.dual-fed.title": "新增 {n, plural, other {# 台雙路供電設備}}",
  "okr.ix-peering.title": "至少一個 IX peering 會話上線",
  "okr.reputation.title": "聲譽提升至 {pct}%",
  "okr.resolve-tickets.title": "在 SLA 內解決 {n, plural, other {# 張服務工單}}",
  "okr.cash-growth.title": "現金增加 {usd, money}",
  "okr.cash-floor.title": "季末現金至少 {usd, money}",
  "okr.more-routers.title": "運作 {n} 台路由器",
  "okr.no-outage.title": "沒有客戶中斷日",
  "okr.story-progress.title": "完成 {n, plural, other {# 個專案里程碑}}",
  "okr.progress.usd": "{value, money} / {goal, money}",
  "okr.progress.pct": "{value}% / {goal}%",
  "okr.progress.count": "{value} / {goal}",
  "mail.okr.grade.subject": "Q{quarter} OKR 評級：{grade}",
  "mail.okr.grade.result": "  [{mark}] {title}（{progress}）",
  "mail.okr.grade.body": `Q{quarter} 結束了。成績如下：

{results, lines}

評級 {grade}：{total} 項完成 {done} 項。{effect, select, capital {董事會將注資 {cash, money}} cut {董事會將從我們的現金中扣減 {cash, money}} other {預算不變}}{rep, select, rises {，聲譽提升 {points} 點。} falls {，聲譽下降 {points} 點。} other {。}}

Dana`,
  "mail.okr.issue.subject": "Q{quarter} 目標",
  "mail.okr.issue.objective": "  {n}. {title}",
  "mail.okr.issue.body": `我們 Q{quarter}（第 {start}–{end} 天）的目標：

{objectives, lines}

董事會在下一季第一天評級：三項全完成為 A（注資 +{a, money}），兩項為 B（+{b, money}），一項為 C，
全未完成為 D（−{d, money}）。進度請看 OKR app。

Dana`,
};
