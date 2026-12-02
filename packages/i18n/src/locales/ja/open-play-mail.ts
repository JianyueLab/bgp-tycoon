import type { openPlayMail as en } from "../en/open-play-mail.ts";

/** Open-play mail (game `business/generator.ts`, `leaks.ts`). */
export const openPlayMail: { readonly [K in keyof typeof en]: string } = {
  "mail.renewed.subject": "更新：{contract}（{end} 日目まで）",
  "mail.renewed.body": `ありがとうございます。引き続き {months} か月間お世話になります。

{name}`,
  "mail.supplierRenewed.subject": "契約 {contract} を {end} 日目まで更新しました",
  "mail.supplierRenewed.body": `transit 契約 {contract} は、同じ条件でさらに {months} か月間自動更新されます。

{name}`,
  "mail.renewal.subject": "{contract} の更新について",
  "mail.renewal.body": `弊社との契約 {contract} は {end} 日目で終了します。同じ条件でさらに {months} か月間更新したいと考えております。

{name}`,
  "mail.goodbye.subject": "お別れ：{contract} が終了しました",
  "mail.goodbye.body": `契約が更新されないまま終了したため、他社へ移行し、弊社側のリンクを停止しました。

{name}`,
  "mail.supplierMaintenance.subject": "transit ポートの計画メンテナンス（{day} 日目）",
  "mail.supplierMaintenance.body": `お世話になっております。

{day} 日目に、貴社 transit ポートの収容ラインカードを交換します。当日はポートが終日停止します。
トラフィックが別の上流へ切り替わるようにしておいてください。

Upstream {label} NOC`,
  "mail.peering.subject": "{name} からの peering 申し込み",
  "mail.peering.body": `お世話になっております。

{name} は City1 IX（インターネットエクスチェンジ）に参加しました。{company} 様と peering（相互接続）させていただきたく存じます。弊社は open peering ポリシーで、route server にも接続しています。詳細は IX ポータルをご覧ください。

{name} Peering`,
  "mail.pduMaintenance.subject": "計画メンテナンス：PDU 給電系統 {feed}（{day} 日目）",
  "mail.pduMaintenance.body": `お世話になっております。

{day} 日目に、{racks, list} の {feed} 系統 PDU を点検します。給電系統 {feed} は終日停止します。
{feed} 系統のみから給電されている機器は電源が落ちます。

City1 Datacenter NOC`,
  "mail.rirAnnual.subject": "年会費と登録情報の確認",
  "mail.rirAnnual.body": `年会費 {fee, money} を請求いたしました。

route object と ROA が広報内容と一致しているかご確認ください。{n, plural, =0 {すべての割り当てに ROA があります。} other {次の割り当てには ROA がありません：{without}。}}

RIR Hostmaster`,
  "mail.leak.subject": "AS{playerAsn} 経由での弊社 {prefix} のハイジャック",
  "mail.leak.body": `お世話になっております。

貴社ネットワークから {prefix} 宛てのトラフィックが弊社に届かないと、弊社の顧客から報告を受けています。貴社のルーターはそれを
AS{asn}（{name}）へ送っており、同社が弊社のプレフィックスを貴社に広報しています。顧客からの広報をフィルターし、
登録済みのプレフィックスだけを受け入れてください。

本件は AS{playerAsn} のセキュリティインシデントとして記録されました。

Upstream {label} NOC`,
  "mail.leakFixed.subject": "誤って {prefix} を広報していました",
  "mail.leakFixed.body": `申し訳ありません。ルーター設定の入力ミスにより、弊社のものではない {prefix} を広報していました。現在は修正済みです。

{name}`,
};
