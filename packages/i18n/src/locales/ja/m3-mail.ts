import type { m3Mail as en } from "../en/m3-mail.ts";

/** M3 story mail (game `business/story.ts`). */
export const m3Mail: { readonly [K in keyof typeof en]: string } = {
  "mail.m3.start.subject": "販売開始：最初の顧客",
  "mail.m3.start.body": `ルーター 2 台、上流 2 社、給電系統も二重化済み。transit（インターネット接続）を販売する準備が整いました。

地元のホスティング会社が、もうすぐ引き合いを送ってきます。Mail アプリから見積もりを出してください。項目はポート速度、commit（最低保証帯域）、commit と burst（超過分）の Mbps 単価、契約期間、納期です。相場は 100 Mbps 未満で 1 Mbps あたり約 {m100, money}、500 Mbps までで {m500, money}、1 Gbps までで {m1000, money} です。高すぎれば他社に流れ、安すぎれば transit の仕入れで赤字になります。
仕入れ値は Upstream A が {aCommit} Mbps の commit で 1 Mbps あたり {aRate, money}（超過分 {aBurst, money}）、Upstream B が {bRate, money}（超過分 {bBurst, money}）です。

Dana`,
  "mail.m3.lost.subject": "Re: 販売開始：{name} は他社へ",
  "mail.m3.lost.body": `{name} を逃しました。別のホスティング会社から見積もり依頼が来ています。今度こそ取りましょう。

Dana`,
  "mail.m3.signed.subject": "Re: 販売開始 — {name} と契約",
  "mail.m3.signed.body": `{name} と契約しました。納期までに開通させてください。遅れると 1 営業日ごとに違約金が発生します。

1. LOA（接続委任状）を送ります（先方のメールにあるボタン）。するとデータセンターに先方の回線が cross-connect
   {xc} として登録されます。
2. DCIM で、その cross-connect をパッチパネル p1 の空きポートへ引き込むよう発注します（リモートハンズ）。LR optic と
   パッチケーブルが残っていなければ、あわせて注文してください。
3. 引き込まれたら、r1 の空きポート（eth4 が空いています）に optic を挿し、そのパネルポートへパッチします。
4. 先方から ASN、プレフィックス、リンクアドレスがメールで届きます。RIR ポータルで先方の route object を確認し、
   上流が先方のプレフィックスを受け入れるよう、先方の ASN を自社の as-set {asSet} に追加します。その後 r1 に
   先方のプレフィックスだけを受け入れる import フィルター付きでセッションを設定します。自社の経路を先方へ送り、
   先方のプレフィックスを上流へ広報してください。

Dana`,
  "mail.m3.live.subject": "Re: 販売開始 — {name} が開通",
  "mail.m3.live.body": `{name} のセッションが確立し、課金が始まりました。最初の請求書は来月 1 日に発行されます。{shown, select, yes {先方のプレフィックスは上流経由でも見えています。} other {ただ、上流にはまだ先方のプレフィックスが届いていません。自社の as-set に AS{asn} が含まれているか、r1 が {prefix4} と {prefix6} を上流へ広報しているかを確認してください。}}

これからは引き合い、契約更新、障害、各種通知が次々と届きます。Mail と Tickets に注意しておいてください。

Dana`,
  "mail.m3.visible.subject": "世界中から見えるようになりました",
  "mail.m3.visible.body": `世界中の looking glass で、{prefix4} が貴社経由で見えるようになりました。素晴らしいお仕事です。

{name}`,
  "mail.m3.invoice.subject": "最初の請求書：{bill}",
  "mail.m3.invoice.body": `{name} に {month} か月目の請求書 {bill} を送りました。金額は {total, money} です（{commit} Mbps の commit に対し 95th percentile は {p95} Mbps）。詳細、P&L、現金の見通しは Finance で確認できます。

販売 → 開通 → 請求のサイクルが回り始めました。この調子でいきましょう。

Dana`,
};
