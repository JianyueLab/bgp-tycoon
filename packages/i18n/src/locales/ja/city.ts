import type { city as en } from "../en/city.ts";

/** M6 Task 3（第二の都市）：遠隔地のデータセンター、現地の上流、長距離キャリア、キャリアポータル、バックボーン地図。 */
export const city: { readonly [K in keyof typeof en]: string } = {
  "mail.city.dc.subject": "{dc} へようこそ：スペースの準備ができました",
  "mail.city.dc.body": `お世話になっております。

{city} の {dc} へようこそ。{company} 様のラック {racks, list} は A・B 両系統の給電付きで設置済みで、
ラック内のパッチパネル {panels, list} もご利用いただけます。

当サイトにはお客様のスタッフが常駐しないため、物理作業はすべて弊社技術者がリモートハンズ（remote hands）の
チケットとして行います。機器のラック搭載、光モジュール（optic）、パッチ、給電、cross-connect（構内配線）です。
チケットは 1 件 {fee, money} で、1〜2 営業日で完了します。機器はデータセンター {site} 宛てに発送してください。
到着すると当サイトの在庫に入ります。`,
  "mail.city.upstream.body": `お世話になっております。

{dc} における {upstream} の transit（インターネット接続）ポートの準備ができました。cross-connect {xc} を
貴社のパネル {panel} ポート {port} に引き込み済みです。現地のルーターにパッチすればポートが上がります。BGP の情報は以下のとおりです。

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  弊社 AS：  AS{asn}
  貴社 AS：  AS{playerAsn}

BGP セッションはアドレスファミリーごとに 1 つずつ張ってください。弊社は貴社から {prefix4} と {prefix6} を受け入れ、
full table（全経路）をお送りします。課金はポートが上がった時点で始まります。`,

  "mail.circuit.order.subject": "ご注文確認：{circuit} {speed} {a} – {b}",
  "mail.circuit.order.body": `お世話になっております。

{carrier} へのご注文ありがとうございます。

  回線番号       {circuit}
  サービス       {speed} 波長
  A 端           {a}
  B 端           {b}
  ルート長       {km} km
  想定 RTD       {rtt} ms
  開通予定日     {due} 日目
  料金           初期費用 {setup, money}（本日請求）、月額 {monthly, money}、契約 {months} か月

両端のデータセンターには弊社の LOA-CFA（接続委任状と接続点の割り当て）をお送りしました。詳細は別便でお知らせします。
引き渡し時に試験結果をお送りします。`,
  "mail.circuit.loa.subject": "LOA-CFA {circuit} {end} 端：{dc}",
  "mail.circuit.loa.body": `お世話になっております。

{dc} は、回線 {circuit}（{end} 端）を {company} 様へ引き渡すことを {carrier} に許可しました。

  Cross-connect  {xc}
  責任分界点     パネル {panel} ポート {port}

cross-connect はすでに設置済みですが、{due} 日目の引き渡しまでは光が来ません。対応する光モジュールを挿したルーターの
ポートを {panel} ポート {port} にパッチしてください。`,
  "mail.circuit.live.subject": "{circuit} 引き渡し完了：運用開始",
  "mail.circuit.live.body": `お世話になっております。

{a} と {b} を結ぶ回線 {circuit}（{speed}）は本日から運用を開始し、課金も始まりました。

試験結果：RTD {rtt} ms、損失は規格内です。

  A 端  {xcA}、パネル {panelA} ポート {portA}
  B 端  {xcB}、パネル {panelB} ポート {portB}`,

  "ledger.circuitSetup": "回線初期費用 {circuit}、{carrier}",

  "error.carrier.noCity": "接続する 2 つ目のデータセンターはまだありません",
  "error.carrier.route": "そのデータセンターへのルートはまだご用意していません",
  "error.carrier.unknown": "{carrier} はキャリアではありません",
  "error.carrier.speed": "{speed} は回線速度ではありません",
  "error.carrier.noPort": "{dc} に cross-connect 用の空きパッチパネルポートがありません",

  "browser.carrierBookmark": "{name}：長距離回線",
  "carrier.tagline": "長距離波長サービス",
  "carrier.order": "注文",
  "carrier.circuits": "回線",
  "carrier.route": "ルート",
  "carrier.routeRow": "{a} – {b}、直線距離 {km} km",
  "carrier.quoteLabel": "{name} 料金表：{a} – {b}",
  "carrier.speed": "速度",
  "carrier.handoff": "引き渡しポート",
  "carrier.routeKm": "ルート長",
  "carrier.rtt": "往復遅延",
  "carrier.setup": "初期費用",
  "carrier.monthly": "月額",
  "carrier.lead": "納期",
  "carrier.term": "契約期間",
  "carrier.kmRow": "{km} km",
  "carrier.rttRow": "{ms} ms",
  "carrier.leadRow": "{days} 営業日",
  "carrier.termRow": "{months} か月",
  "carrier.orderButton": "{speed} を注文",
  "carrier.ordered": "{circuit} を注文しました：{day} 日目に開通予定です。",
  "carrier.orderNote": "ご注文はメールで確認し、両端それぞれの LOA をお送りします。回線は各データセンターのパッチパネル上の cross-connect として引き渡されます。",
  "carrier.circuitsLabel": "{name} の回線",
  "carrier.noCircuits": "回線はまだありません。",
  "carrier.circuit": "回線",
  "carrier.status": "状態",
  "carrier.ends": "Cross-connect",
  "carrier.status.ordered": "注文済み、{day} 日目に開通予定",
  "carrier.status.inService": "{day} 日目から運用中",
  "carrier.status.cut": "停止：ファイバー切断",
  "carrier.endRow": "{dc}：{xc}、パネル {panel} ポート {port}",

  "mapApp.backbone": "バックボーン",
  "mapApp.backboneMap": "バックボーン地図",
  "mapApp.cityPick": "都市",
  "mapApp.cityKm": "{name}、{km} km",
  "mapApp.longHaul": "{circuit}（{carrier}）：{km} km、RTT {rtt} ms",
  "mapApp.noLongHaul": "都市間の長距離回線はまだありません。ブラウザでキャリアに注文してください。",
};
