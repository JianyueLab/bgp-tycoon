import type { ledger as en } from "../en/ledger.ts";

/** Ledger and bill labels, the bankruptcy, orders and remote hands. */
export const ledger: { readonly [K in keyof typeof en]: string } = {
  "ledger.opening": "創業資金",
  "ledger.rackRent": "ラック賃料、{rack}",
  "ledger.order": "注文 {order}",
  "ledger.remoteHands": "リモートハンズ {ticket}、{dc}",
  "ledger.rirFee": "RIR 年会費",
  "ledger.invoice": "請求書 {bill}：{name}、{month} か月目",
  "ledger.bill": "支払請求 {bill}：{name}、{month} か月目",
  "ledger.latePenalty": "納期遅延の違約金：{name}",
  "ledger.capital": "資本注入：Q{quarter} OKR 評価 {grade}",
  "ledger.budgetCut": "予算削減：Q{quarter} OKR 評価 {grade}",
  "bill.line.commit": "Commit {mbps} Mbps × {rate, money}{partial, select, yes {（{month} 日中 {days} 日分）} other {}}",
  "bill.line.burst": "Burst：commit 超過 {over} Mbps（95th {p95} Mbps）× {rate, money}{partial, select, yes {（{month} 日中 {days} 日分）} other {}}",
  "bill.line.credit": "SLA 返金：{reason}",
  "credit.outage": "{n, plural, other {障害 # 日}}",
  "gameOver.cash": "現金が {days} 日連続でマイナス",
  "mail.bankrupt.subject": "当社は倒産しました",
  "mail.bankrupt.body": `当社の現金が {days} 日連続でマイナスとなり、銀行が融資を引き揚げました。
会社は清算されます。ネットワークのために尽くしていただき、ありがとうございました。

取締役会`,
  "item.cable": "{fibre} パッチケーブル、{m} m",
  "mail.order.line": "  {qty} × {item}",
  "mail.order.subject": "注文 {order} の納品",
  "mail.order.body": `お世話になっております。

ご注文 {order} は本日、{dc} データセンターの在庫に納品されました。

{lines, lines}

ご利用ありがとうございます。
`,
  "mail.rh.doneSubject": "リモートハンズ {ticket}：完了",
  "mail.rh.failedSubject": "リモートハンズ {ticket}：失敗",
  "mail.rh.doneBody": `お世話になっております。

リモートハンズのチケット {ticket}（{action}）はご依頼どおり完了しました。

City1 Datacenter NOC
`,
  "mail.rh.failedBody": `お世話になっております。

リモートハンズのチケット {ticket}（{action}）は完了できませんでした：{error}。

City1 Datacenter NOC
`,
  "dc.action.install": "{model} を {dev} として {rack} の U{u} に設置",
  "dc.action.insertOptic": "{optic} を {dev} {port} に挿入",
  "dc.action.removeOptic": "{dev} {port} から optic を取り外し",
  "dc.action.cable": "{a} と {b} を配線",
  "dc.action.uncable": "ケーブル {cable} を撤去",
  "dc.action.power": "{dev} の PSU {psu} を給電系統 {feed} に接続",
  "dc.action.unpower": "{dev} の PSU {psu} の給電を外す",
  "dc.action.crossConnect": "cross-connect {xc} を {panel} のポート {port} へ移設",
  "dc.action.resetFeed": "{rack} の給電系統 {feed} をリセット",
  "dc.end.port": "{dev} {port}",
  "dc.end.panel": "{panel} ポート {port}",
  "dc.end.xc": "cross-connect {xc}",
};
