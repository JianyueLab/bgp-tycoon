import type { businessMail as en } from "../en/business-mail.ts";

/** Business mail (game `business/mails.ts`). */
export const businessMail: { readonly [K in keyof typeof en]: string } = {
  "mail.enquiry.what.hosting": "弊社は Web サーバーとアプリケーションサーバーのラックを数本運用しており、トラフィックの大半は訪問者への送信です。",
  "mail.enquiry.what.eyeball": "弊社は市内で家庭向けブロードバンドを販売しており、トラフィックの大半はインターネットから加入者への受信です。",
  "mail.enquiry.what.enterprise": "オフィスといくつかの公開サービスのために、信頼できるインターネット接続を必要としています。",
  "mail.enquiry.subject": "引き合い：{mbps} Mbps の IP transit（BGP 接続）",
  "mail.enquiry.body": `{company} 御中

{what}City1 Datacenter での IP transit（インターネット接続の仕入れ）を検討しております。

  想定トラフィック：  ピーク時 約 {mbps} Mbps
  BGP：               あり（自社 AS（AS{asn}）とプレフィックスを保有）
  納期：              契約締結から {days} 営業日以内
  契約期間：          {months} か月

見積もり（ポート速度、commit（最低契約帯域）、commit と burst（超過分）の Mbps 単価、契約期間、納期）をお送りいただけますでしょうか。
{due} 日目までにご回答いただけますと幸いです。

{name}`,
  "mail.counter.subject": "Re: 引き合い：{mbps} Mbps の IP transit — 対案",
  "mail.counter.body": `見積もりをありがとうございます。弊社の想定をやや上回っておりました。以下の条件であれば本日契約できます。

  Commit：  {commit} Mbps、1 Mbps あたり {commitRate, money}
  Burst：   commit 超過分 1 Mbps あたり {burstRate, money}（95th percentile 課金）
  ポート {port} Mbps、{months} か月、納期 {days} 営業日

こちらをお受けいただくか、{due} 日目までに新しい見積もりをお送りください。

{name}`,
  "mail.answer.subject": "Re: 引き合い：{mbps} Mbps の IP transit",
  "mail.answer.decline": `見積もりをありがとうございました。検討の結果、他社に依頼することにいたしました。

{name}`,
  "mail.answer.expired": `期限までにご回答をいただけなかったため、他社と契約いたしました。

{name}`,
  "mail.signed.subject": "契約締結：{port} Mbps transit（{contract}）",
  "mail.signed.body": `お見積もりをお受けいたします。契約 {contract} を締結しました。

  ポート {port} Mbps、commit {commit} Mbps（{commitRate, money}）、burst {burstRate, money}
  契約期間 {months} か月、納期 {due} 日目（遅延時は 1 営業日あたり {penalty, money} の違約金）

弊社への cross-connect（構内配線）を発注できるよう、Letter of Authorisation（LOA、接続委任状）をデータセンターへお送りください。
開通チケットは {ticket} です。

{name}`,
  "mail.loa.subject": "LOA 受領：{name}、cross-connect {xc}",
  "mail.loa.body": `お世話になっております。

{company} 様より {name} の Letter of Authorisation（LOA、接続委任状）を受領しました。先方の回線は meet-me room（相互接続室）に cross-connect {xc} として収容済みで、まだ貴社には引き込まれていません。

DCIM から、貴社ラック内の空きパッチパネルポートへの引き込みを発注してください（リモートハンズ作業）。その後、ルーターのポートに光モジュール（optic）を挿し、そのパネルポートへパッチしてください。

City1 Datacenter NOC`,
  "mail.cabled.subject": "弊社の BGP 情報（AS{asn}）",
  "mail.cabled.body": `お世話になっております。

cross-connect の弊社側が開通しました。BGP の情報は以下のとおりです。

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  弊社 AS：         AS{asn}
  貴社 AS：         AS{playerAsn}
  弊社プレフィックス：{prefix4}, {prefix6}

両プレフィックスの route object と ROA は IRR に登録済みです（origin AS{asn}）。full table（少なくとも default route）を送っていただき、弊社のプレフィックスを上流へ広報してください。
{vx}
{name}`,
  "mail.cabled.vx": `
弊社のルーターは vx-edge（vendor-x）です。参考までに、弊社側のセッション設定を記載します。

{snippet}

ポリシー名は弊社のものです。貴社側では異なります。
`,
  "mail.live.subject": "開通しました（{contract}）",
  "mail.live.body": `貴社とのセッションが確立し、経路も受信できています。ありがとうございます。

{live} 日目をもってサービス提供開始とし、同日から課金が始まります。{late, plural, =0 {} other {納期から # 営業日の遅延でした。}}

{name}`,
  "mail.cancel.subject": "解約：{contract}",
  "mail.cancel.body": `ポートの納期は {due} 日目でしたが、{late} 営業日が過ぎても開通していません。これ以上は待てませんので、
契約 {contract} を解約し、他社と契約いたしました。

{name}`,
};
