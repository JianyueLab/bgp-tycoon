import type { acq as en } from "../en/acq.ts";

/** M7 Task 1（買収対象）：データルームのメールとサイト、RIR ポータルの ASN。 */
export const acq: { readonly [K in keyof typeof en]: string } = {
  "mail.acq.dataRoom.subject": "{target}：データルームとルーターへのアクセス",
  "mail.acq.dataRoom.body": `お世話になっております。

{company} 様には {target} にご関心をお寄せいただき、ありがとうございます。データルームを開設いたしました。

  データルーム：  {site}（ブラウザーで開いてください）
  ルーター：      {routers, list}
  ログイン：      {user}（読み取り専用：ターミナルで "ssh {user}@<router>"）

データルームには 12 か月分の財務情報、契約付きの顧客一覧、上流との契約、ネットワーク構成図、AS{asn} の
レジストリ登録情報がございます。このルーターのログインでは show コマンド、ping、traceroute を実行できますが、
設定は一切変更できません。

ごゆっくりご検討ください。ご提案をお待ちしております。`,
  "mail.acq.asnReturned.subject": "AS{asn} をレジストリに返却しました",
  "mail.acq.asnReturned.body": `会員各位

ご依頼により、{holder} に登録され貴社に移転された AS{asn} を未割り当てプールに戻し、aut-num オブジェクトを
削除いたしました。貴社のルーターでこの AS がもう使われていないことをご確認ください。`,

  "error.rir.asnNotHeld": "AS{asn} は貴社に登録されていません",
  "error.rir.asnObjects": "AS{asn} はまだ {n} 件の route object または ROA から参照されています。先に削除してください",
  "error.rir.asnSessions": "AS{asn} はまだ使われています：{host} が AS{asn} として BGP を動かしています",
  "error.rir.asnAnnounced": "AS{asn} はまだ広報されています：{prefix} の起点 AS が AS{asn} です",

  "rir.asnsTitle": "AS 番号（ASN）",
  "rir.asnHolder": "登録者",
  "rir.asnPrimary": "主 ASN",
  "rir.returnAsn": "レジストリに返却",
  "rir.asnReturnedStatus": "AS{asn} をレジストリに返却しました。",

  "dataroom.bookmark": "{name} データルーム",
  "dataroom.tagline": "機密：デューデリジェンス専用",
  "dataroom.overview": "概要",
  "dataroom.financials": "財務",
  "dataroom.customers": "顧客",
  "dataroom.contracts": "契約",
  "dataroom.network": "ネットワーク",
  "dataroom.resources": "番号資源",
  "dataroom.intro": "{name} は {city} の地域 ISP です：AS{asn}、{prefix4} と {prefix6}、{dc} の 2 台のルーターに法人顧客 {customers} 社、上流は 1 社。",
  "dataroom.opened": "データルームは {day} 日目に開設されました。",
  "dataroom.owned": "所有権は {day} 日目に貴社へ移転しました。",
  "dataroom.lastMonth": "先月：売上 {revenue, money}、費用 {costs, money}、利益 {margin, money}。",
  "dataroom.month": "月",
  "dataroom.monthsAgo": "{n, plural, one {先月} other {# か月前}}",
  "dataroom.revenue": "売上",
  "dataroom.transit": "Transit",
  "dataroom.colocation": "コロケーションと電力",
  "dataroom.staff": "人件費",
  "dataroom.other": "その他",
  "dataroom.costs": "費用",
  "dataroom.margin": "利益",
  "dataroom.financialsNote": "月次、ドル建て、古い月から順に表示。",
  "dataroom.customer": "顧客",
  "dataroom.prefixes": "プレフィックス",
  "dataroom.router": "ルーター",
  "dataroom.contract": "契約",
  "dataroom.portSpeed": "ポート",
  "dataroom.commit": "Commit",
  "dataroom.rates": "Commit / burst 単価",
  "dataroom.ratePair": "1 Mbps あたり {commit, money} / {burst, money}",
  "dataroom.monthsLeft": "残り月数",
  "dataroom.overdue": "未払い",
  "dataroom.none": "なし",
  "dataroom.upstreamTitle": "上流 transit",
  "dataroom.supplier": "仕入先",
  "dataroom.circuit": "回線",
  "dataroom.term": "期間",
  "dataroom.termMonths": "{n} か月",
  "dataroom.diagram": "ネットワーク構成図",
  "dataroom.routersTitle": "ルーターへのアクセス",
  "dataroom.login": "ログイン",
  "dataroom.loginNote": "ターミナルで \"ssh <login>@<router>\" としてログインします。クロージングまでは読み取り専用です。",
  "dataroom.roasTitle": "ROA",
  "dataroom.routesTitle": "Route object",
  "dataroom.noRoas": "ROA はありません。",
};
