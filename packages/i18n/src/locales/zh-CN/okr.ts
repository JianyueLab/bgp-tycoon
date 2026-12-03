/** OKRs (game `okr/`). */
export const okr = {
  "okr.sign-customers.title": "{n, plural, one {签下 # 个新客户} other {签下 # 个新客户}}",
  "okr.live-customers.title": "{n, plural, one {让 # 个客户上线} other {让 # 个客户上线}}",
  "okr.both-upstreams.title": "两个上游都承载流量",
  "okr.sla-breaches.title": "{n, plural, one {违反客户 SLA 最多 # 次} other {违反客户 SLA 最多 # 次}}",
  "okr.gross-margin.title": "毛利率至少 {pct}%",
  "okr.routing-hygiene.title": "每个前缀都有 ROA 和 route object",
  "okr.no-security.title": "零安全事件",
  "okr.dual-fed.title": "{n, plural, one {新增一台双路供电设备} other {新增 # 台双路供电设备}}",
  "okr.ix-peering.title": "至少建立一个 IX peering 会话",
  "okr.reputation.title": "把声誉提升到 {pct}%",
  "okr.resolve-tickets.title": "{n, plural, one {在 SLA 内解决 # 个服务工单} other {在 SLA 内解决 # 个服务工单}}",
  "okr.cash-growth.title": "现金增加 {usd, money}",
  "okr.cash-floor.title": "季度末现金至少 {usd, money}",
  "okr.more-routers.title": "运行 {n} 台路由器",
  "okr.no-outage.title": "客户中断天数为零",
  "okr.story-progress.title": "{n, plural, one {完成 # 个项目里程碑} other {完成 # 个项目里程碑}}",
  "okr.progress.usd": "{value, money} / {goal, money}",
  "okr.progress.pct": "{value}% / {goal}%",
  "okr.progress.count": "{value} / {goal}",
  "mail.okr.grade.subject": "Q{quarter} OKR 评级：{grade}",
  "mail.okr.grade.result": "  [{mark}] {title}（{progress}）",
  "mail.okr.grade.body": `Q{quarter} 结束了。我们的成绩：

{results, lines}

评级 {grade}：完成 {total} 项中的 {done} 项。{effect, select, capital {董事会将注资 {cash, money}} cut {董事会将从我们的现金中削减 {cash, money}} other {预算不变}}{rep, select, rises {，我们的声誉上升 {points} 点。} falls {，我们的声誉下降 {points} 点。} other {。}}

Dana`,
  "mail.okr.issue.subject": "Q{quarter} 目标",
  "mail.okr.issue.objective": "  {n}. {title}",
  "mail.okr.issue.body": `我们 Q{quarter}（第 {start}–{end} 天）的目标：

{objectives, lines}

董事会会在下季度第一天给我们评级：三项全部完成为 A（注资 +{a, money}），两项为 B
（+{b, money}），一项为 C，一项都没完成为 D（−{d, money}）。进度见 OKR 应用。

Dana`,
} as const;
