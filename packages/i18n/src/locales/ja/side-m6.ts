import type { sideM6 as en } from "../en/side-m6.ts";

/** M6 のサイドストーリー、ブラックホールとスクラビング（game `side/m6.ts`、`ddos/`）、デスクトップの操作。 */
export const sideM6: { readonly [K in keyof typeof en]: string } = {
  "error.side.choice": "サイドストーリー {story} に選択肢 {choice} はありません",
  "side.choice.match": "価格を合わせる",
  "side.choice.improve": "条件を改善する",
  "side.chose": "送信しました。先方からメールで返事が来ます。",
  "side.letGo": "見送る",

  "side.competitor-undercut.offer.subject": "{contract} の更新：{competitor} から提案がありました",
  "side.competitor-undercut.offer.body": `お世話になっております。

当社の契約 {contract} は {end} 日目に満了します。{competitor} から transit（インターネット接続の仕入れ）の提案を受けました。commit 1 Mbps あたり {theirRate, money}、burst {theirBurst, money}、期間 {months} か月です。現在御社には {rate, money} と {burst, money} をお支払いしています。

サービスには満足しており、できれば継続したいと考えています。{day} 日目までに先方と同じ価格、またはより良い条件をご提示いただければ御社と更新します。そうでなければ {competitor} と契約します。`,
  "side.competitor-undercut.sales.subject": "{name} が {competitor} に乗り換えるかもしれません",
  "side.competitor-undercut.sales.body": `{name} から {competitor} の提案が転送されてきました。1 Mbps あたり {theirRate, money}、うちは {rate, money} なので 20% 安いです。契約 {contract} は commit だけで月 {revenue, money} の売上です。

{day} 日目までの選択肢：

1. 価格を合わせる：commit {theirRate, money}、burst {theirBurst, money} でさらに {months} か月。月 {matchLoss, money} の減収です。
2. 条件を改善する：値引きは半分にして commit {improveRate, money}、burst {improveBurst, money}、期間 {improveMonths} か月。月 {improveLoss, money} の減収ですが、長く囲い込めます。
3. 見送る：{end} 日目に解約となり、{revenue, money} もなくなります。

返事をしなければ、どのみち {competitor} と契約されます。`,
  "side.competitor-undercut.match.subject": "継続します：{contract} を更新しました",
  "side.competitor-undercut.match.body": "価格を合わせていただきありがとうございます。{contract} は {end} 日目までとなり、次回の請求書から commit 1 Mbps あたり {rate, money}、burst {burst, money} となります。",
  "side.competitor-undercut.improve.subject": "継続します：{contract} を {months} か月更新しました",
  "side.competitor-undercut.improve.body": "ありがとうございます。長めの期間で問題ありません。{contract} は {months} か月、{end} 日目までとなり、次回の請求書から commit 1 Mbps あたり {rate, money}、burst {burst, money} となります。",
  "side.competitor-undercut.margin.subject": "{contract} の利益",
  "side.competitor-undercut.margin.body": "{contract} の commit 売上は月 {after, money} になりました。以前の {before, money} より {loss, money} 少なくなります。顧客と burst の売上は維持できます。",
  "side.competitor-undercut.declined.subject": "{competitor} に移ります",
  "side.competitor-undercut.declined.body": "承知しました。{competitor} と契約し、{contract} が満了する {end} 日目にトラフィックを移します。これまでのサービスに感謝いたします。",
  "side.competitor-undercut.failed.subject": "ご回答がなかったため {competitor} と契約しました",
  "side.competitor-undercut.failed.body": "{day} 日目までのご回答をお願いしていましたが、ご連絡がありませんでした。{competitor} と契約し、{contract} が満了する {end} 日目に移ります。",

  "side.ix-transit.offer.subject": "AS{asn} に一時的な transit をいただけませんか",
  "side.ix-transit.offer.body": `こんにちは。

当社の transit（インターネット接続の仕入れ）事業者がポートを移設中で、{until} 日目まで transit がありません。それまでの間、{ix} での既存のバイラテラルセッションで、{company} から一時的に transit をいただけないでしょうか。

- それらのセッションで full table（フルルート）を送ってください。
- 当社からは当社のプレフィックスだけを受けてください：{prefix4} と {prefix6}、origin AS{asn}。
- 当社のプレフィックスをほかへは広告しないでください。インバウンドは別のリンクで受けており、インターネット上で当社の前に AS{playerAsn} が付くのは困ります。

当社側は、送っていただいたものをすべて受ける設定にしてあります。期間中の費用として {fee, money} をお支払いします。`,
  "side.ix-transit.done.subject": "transit は不要になりました。ありがとうございました",
  "side.ix-transit.done.body": "新しい transit のポートが開通したので、アウトバウンドを戻しました。助けていただきありがとうございました。お約束の {fee, money} はお支払いしました。",
  "side.ix-transit.failed.subject": "別のところで transit を確保しました",
  "side.ix-transit.failed.body": "{day} 日目までに full table が必要でしたが届かなかったので、別のメンバーから transit を買いました。お気になさらず。",
  "side.ix-transit.broke.subject": "transit を終了します",
  "side.ix-transit.broke.body": "いただいた transit が {day} 日目より前に止まりました。セッションで full table が届かなくなったか、当社から {prefix4} と {prefix6} 以外も受け入れるようになりました。待てないので別のメンバーから transit を買いました。今回の分はお支払いしません。",
  "side.ix-transit.declined.subject": "承知しました",
  "side.ix-transit.declined.body": "承知しました。ご連絡ありがとうございます。ほかのメンバーに当たってみます。",
  "side.ix-transit.leak.subject": "当社のプレフィックスが漏れています",
  "side.ix-transit.leak.body": "{prefix4} と {prefix6} はほかへ広告しないようお願いしたのに、AS{asn} の前に AS{playerAsn} が付いて出ています。すぐに止めてください。この取り決めは終了し、費用もお支払いしません。",
  "side.ix-transit.leakNotice.subject": "AS{playerAsn} からのルートリーク：{prefix4}",
  "side.ix-transit.leakNotice.body": `AS{playerAsn} とのセッションのフィルターで、AS path {playerAsn} {asn} の {prefix4} と {prefix6} を破棄しました。

これらのプレフィックスは御社の登録ではありません。export ポリシーを修正してください。このリークは AS{playerAsn} の記録に残ります。`,

  "side.ddos-extortion.threat.subject": "払わなければ {name} は落ちる",
  "side.ddos-extortion.threat.body": `我々は {crew} だ。

{day} 日目に {gbps} Gbps で {name}（AS{asn}）を落とす。お前たちのネットワークでは止められない。

それまでに 2 BTC を {wallet} に送れば何も起きない。周りに聞いてみろ。我々は約束を守る。`,
  "side.ddos-extortion.offer.subject": "{name} に関する脅迫メール：払わないこと",
  "side.ddos-extortion.offer.body": `{name} を狙うという脅迫状が届きました。うちは絶対に払いません。払えば次の脅迫状を呼ぶだけです。ほとんどは口だけですが本物もあるので、{day} 日目に備えておきましょう。

本当に来たら、洪水のようなトラフィックは {name} に届く前に上流へのポートを埋めてしまうので、うちのルーターで捨てても効きません。対処は二つです。

1. 上流で攻撃先アドレスをブラックホールにする：その /32 に BLACKHOLE community 65535:666 を付けて上流に広告します。うちの上流は、うちと顧客のアドレス空間内のホストルートならこれに従います。そのアドレスは落ちますが、ほかはすべて動きます。
2. 上流のポータルで顧客のプレフィックスにスクラビング（scrubbing）を注文する。お金はかかりますが、何も落ちません。

対応したくなければ辞退してください。今すぐ {upstream} から緊急スクラビングを買います（{fee, money}）。`,
  "side.ddos-extortion.attack.subject": "回線が埋まり {addr} に到達できません",
  "side.ddos-extortion.attack.body": "今朝早くから御社への回線が完全に埋まっていて、サーバー {addr} が応答しません。ほかもすべて極端に遅くなっています。以前脅されていた攻撃のようです。どうか助けてください。{day} 日目までに止める必要があります。",
  "side.ddos-extortion.noc.subject": "{addr} 宛ての帯域攻撃",
  "side.ddos-extortion.noc.body": "{addr} 宛ての UDP トラフィックが約 {gbps} Gbps 当社ネットワークに入っており、すべて御社のポート {iface} 向けです。ポートは飽和しています。",
  "side.ddos-extortion.done.subject": "攻撃は収まりました",
  "side.ddos-extortion.done.blackhole": "回線に余裕が戻り、攻撃が続く間落ちている {addr} 以外はすべて動いています。ありがとうございました。アドレスを戻せるようになったらお知らせください。",
  "side.ddos-extortion.done.scrub": "回線に余裕が戻り、{addr} を含めすべて動いています。スクラビングが攻撃を取り除いてくれています。ありがとうございました。",
  "side.ddos-extortion.over.subject": "攻撃者はあきらめました",
  "side.ddos-extortion.over.body": "お見事です。洪水はもう届かず、{crew} はよそへ移りました。顧客が {addr} を戻したいと言ってきたら、ブラックホールルートを取り下げるのを忘れずに。",
  "side.ddos-extortion.failed.subject": "攻撃が三日続きました",
  "side.ddos-extortion.failed.body": "三日間、回線は埋まったまま {addr} は落ちたままで、御社側では何も変わりませんでした。当社の顧客も気づいています。今後の取引を見直しています。",
  "side.ddos-extortion.declined.subject": "{upstream} にスクラビングを注文しました",
  "side.ddos-extortion.declined.body": "{name} のために {upstream} へ緊急スクラビングを注文しました：{fee, money}。攻撃が来ても、うちに届く前に除去してもらえます。",
  "mail.supplierTicket.advisedSubject": "[{id}] 帯域攻撃が発生中です",
  "ticket.log.supplierAdvised": "{party}：攻撃を確認、対策を提案（チケット {id}）",
  "side.ddos-extortion.ticket.body": `チケット {id}：{addr} 宛ての UDP による約 {gbps} Gbps の帯域攻撃を確認しており、御社のポートは飽和しています。

transit ポートでは攻撃トラフィックのフィルタリングを行っていません。選択肢は二つです。

1. RTBH：{addr}/32 に BLACKHOLE community 65535:666 を付けて当社に広告してください。当社のエッジで破棄します。
2. スクラビング：当社カスタマーポータルで {prefix} の DDoS 対策を注文してください（7 日間 {fee, money}）。正常なトラフィックはそのまま届きます。

本チケットは無償です。`,

  "error.scrub.upstream": "接続済みの上流 {upstream} はありません",
  "error.scrub.prefix": "{prefix} は自社または稼働中の顧客の IPv4 アドレス空間ではありません",
  "error.scrub.running": "{prefix} のスクラビングは {until} 日目まで実施中です",
  "ledger.scrub": "スクラビング {id}：{name}、{prefix}",
  "ledger.scrubEmergency": "緊急スクラビング：{name}、{prefix}",
  "ledger.sideTransit": "一時 transit：{name}",
  "mail.scrub.subject": "{prefix} のスクラビング {id} を開始しました",
  "mail.scrub.body": `ご注文 {id}：{prefix} の DDoS スクラビング（scrubbing）を開始しました。{until} 日目の終わりまで有効です。

当社ネットワークに入る {prefix} 宛ての攻撃トラフィックは、御社のポートに届く前に除去されます。正常なトラフィックはそのまま届きます。請求額：{fee, money}。`,

  "supplier.ddos": "DDoS 対策",
  "supplier.ddosText": "オンデマンドのスクラビング：当社ネットワークに入るプレフィックス宛ての攻撃トラフィックを、御社のポートに届く前に除去します。御社の登録済みプレフィックス内のホストルートについては、BLACKHOLE community 65535:666 にも従います。",
  "supplier.ddosPrice": "1 プレフィックス {fee, money}、{days} 日間",
  "supplier.ddosPrefix": "プレフィックス",
  "supplier.ddosOrder": "スクラビングを注文",
  "supplier.ddosOrdered": "{prefix} のスクラビング {id} を注文しました。",
  "supplier.ddosOrders": "{name} のスクラビング注文",
  "supplier.ddosRow": "{id}：{prefix}、{day} 日目から {until} 日目",
  "supplier.ddosNone": "スクラビングの注文はありません。",
};
