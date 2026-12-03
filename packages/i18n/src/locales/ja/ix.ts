import type { ix as en } from "../en/ix.ts";

/** M5 Task 3 (IX)：ポートと peering のメール、ポータルの理由、エラー、初期費用。 */
export const ix: { readonly [K in keyof typeof en]: string } = {
  "mail.ixPort.subject": "{ix} ポート申し込み：{speed}",
  "mail.ixPort.body": `お世話になっております。

{ix}（インターネットエクスチェンジ）の {speed} ポートをお申し込みいただきありがとうございます。ポートは {dev} {iface} 用です。

peering（相互接続）LAN 上のアドレス：
  IPv4  {v4}
  IPv6  {v6}

{iface} に設定してください。お客様のラックへの cross-connect（構内配線）{xc} を手配しました。DCIM でパッチすると、翌朝ポートが開通し、課金が始まります。

route server（ルートサーバー）（AS{rsAsn}）には AS{asn} とのセッションを設定済みです：
  rs1  {rs1v4}  {rs1v6}
  rs2  {rs2v4}  {rs2v6}
お客様の AS または as-set の route object が IRR（ルーティング登録データベース）にあるプレフィックスのみ受け付けます。バイラテラルのセッションは、会員ポータルから peering を申し込んでください。`,
  "mail.ixLive.subject": "{ix} ポートが開通しました",
  "mail.ixLive.body": `お世話になっております。

{ix} のポートが開通し、課金が始まりました。会員、route server、peering の申し込みはポータル {site} でご確認いただけます。`,
  "mail.ixAccepted.subject": "{name} との peering：承諾",
  "mail.ixAccepted.body": `お世話になっております。

{name}（AS{asn}）は {company} 様との peering（相互接続）をお受けします。弊社側は設定済みです：
  IPv4  {v4} から {ours4} へ
  IPv6  {v6} から {ours6} へ

お客様側のセッションを設定してください。経路はお客様の IRR データでフィルタします。`,
  "mail.ixDeclined.subject": "{name} との peering：お断り",
  "mail.ixDeclined.small": `お世話になっております。

お申し込みありがとうございます。{name} は選択的な peering（相互接続）ポリシーで、インターネットとの通信量が {mbps} Mbps 以上のネットワークとのみ接続しています。{company} 様は現在この基準に達していないため、ネットワークが成長しましたら改めてお申し込みください。`,
  "mail.ixDeclined.restrictive": `お世話になっております。

お申し込みありがとうございます。{name} は制限的な peering（相互接続）ポリシーのため、現在は新しいネットワークとは接続しておりません。transit（インターネット接続の仕入れ）経由でご利用ください。`,
  "ix.decline.small": "通信量が先方の基準未満",
  "ix.decline.restrictive": "制限的ポリシー",
  "error.ix.hasPort": "{ix} のポートはすでにあります",
  "error.ix.speed": "{speed} は IX のポート速度ではありません",
  "error.ix.iface": "{dev} にポート {iface} はありません",
  "error.ix.portType": "{speed} ポートには {type} のルーターポートが必要ですが、{dev} {iface} は違います",
  "error.ix.noMember": "AS{asn} は {ix} の会員ではありません",
  "error.ix.noPort": "{ix} のポートはまだ開通していません",
  "error.ix.requested": "{name} にはすでに peering を申し込んでいます",
  "ledger.ixSetup": "{ix} {speed} ポート初期費用",
  "mapApp.role.member": "IX 会員",
  "mapApp.role.fabric": "IX スイッチファブリック",
};
