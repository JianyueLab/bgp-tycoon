import type { faults as enFaults, tickets as enTickets } from "../en/faults.ts";

/** Real faults (game `faults/`): symptoms customers report, what the responsible party found, supplier tickets. */
export const faults: { readonly [K in keyof typeof enFaults]: string } = {
  "fault.linkDown.subject": "御社への回線が切れています",
  "fault.linkDown.body": "今朝から、回線 {xc} の御社向けポートで link がありません。こちらでは何も変更しておらず、ポートのランプは消えています。",
  "fault.linkErrors.subject": "御社へのリンクでエラーとパケットロスが出ています",
  "fault.linkErrors.body": "回線 {xc} のこちらのポートで受信エラーが日に日に増え、パケットロスも出ています。リンクはまだ上がっていますが、悪化し続けています。",
  "fault.remote.subject": "{target} に到達できません",
  "fault.remote.body": "今朝から {target}（および {specific} 内のほかのアドレス）に到達できません。インターネットのほかの場所は問題ありません。",
  "fault.inbound.subject": "インターネットの一部から当社に到達できません",
  "fault.inbound.body": "{target} に置いている監視プローブによると、{addr} の当社サーバーが今朝から応答しなくなりました。ほかの場所のプローブからは問題なく到達できます。",
  "fault.offline.subject": "当社がオフラインです",
  "fault.offline.body": "昨夜のメンテナンス以降、御社との BGP セッションが確立せず、誰も当社に到達できません。",
  "fault.offline.backbone.body": "今朝から外部から当社に到達できず、当社からもどこにも到達できません。当社のルーターと御社へのリンクは正常に見え、何も変更していません。",
  "fault.unreachable.subject": "{addr} に誰も到達できません",
  "fault.unreachable.body": "今朝から多くのユーザーが {addr} の当社サーバーに到達できません。当社のネットワークには問題が見当たりません。",
  "fault.slow.subject": "{probe} からのダウンロードが極端に遅い",
  "fault.slow.body": "今朝から {probe} からの転送が非常に遅く、ping の遅延もいつもよりずっと大きくなっています。ほかのサイトは問題ありません。",
  "fault.stall.subject": "大きな転送が止まる",
  "fault.stall.body": "Web ページは表示されますが、大きなダウンロードや VPN トンネルが数秒で止まってしまいます。当社のルーターを交換してから始まりました。",
  "fault.full.subject": "すべてが遅い",
  "fault.full.body": "ユーザーからすべてが遅いと苦情が来ており、当社のグラフでは御社向けのポートが一日中いっぱいです。",
  "fault.flood.subject": "攻撃を受けています：{addr}",
  "fault.flood.body": "当社サーバーの一台 {addr} に大量のトラフィックが押し寄せており、回線上のほかのすべてに影響が出ています。",
  "fault.fixed": "こちらでは再び正常に動いています。ありがとうございました。",

  "fault.cause.upstream-session-reset": "当社エッジルーターのリセットにより、{company} との BGP セッションが管理上ダウンしたままになっていました。復旧しました。",
  "fault.cause.upstream-filter": "当社側のプレフィックスフィルター更新により、御社のセッションから {prefix} が破棄されていました。フィルターを修正しました。",
  "fault.cause.upstream-congestion": "当社の内部バックボーンリンクの一本が飽和し、そこを通るトラフィックに遅延とロスが発生していました。容量を増設しました。",
  "fault.cause.customer-wrong-as": "当社の新しいルーターが自社の AS ではなく AS{asn} で設定されていました。入力ミスです。修正しました。",
  "fault.cause.customer-extra-prefix": "当社のルーターが誤って {halves} を広報していました。他社のアドレス空間です。削除しました。",
  "fault.cause.customer-mtu": "当社の新しいルーターの御社向けポートの MTU が {mtu} になっていました。御社と同じ値に戻しました。",
  "fault.cause.customer-saturation": "当社のバックアップジョブがポートの容量をはるかに超えるトラフィックを送っていました。時間帯を変更し、帯域を制限しました。",
  "fault.cause.remote-hijack": "{actor}（AS{actorAsn}）が自社のものではない {halves} を広報し、当社がそれを受け入れていました。現在はフィルターしています。",
  "fault.cause.route-leak": "{actor}（AS{actorAsn}）が {halves} を当社にリークし、当社がそれを伝搬していました。現在はリークをフィルターしています。",
  "fault.cause.ddos": "御社のアドレスへの大量トラフィックを確認し、御社のポートに届く前に当社のエッジでフィルターしています。",

  "error.side.none": "サイドストーリー {story} は存在しません",
  "error.side.closed": "サイドストーリー {story} は終了しています",
  "side.slow-internet.offer.subject": "加入者からインターネットが遅いと言われています",
  "side.slow-internet.offer.body": "先週新しい機器を導入して以来、加入者から Web ページは表示されるのに大きなダウンロードやビデオ通話が止まるという苦情が来ています。{addr} の当社サーバーは正常に見えます。御社側をご確認いただけますか。{day} 日目までに解決したいと考えています。",
  "side.slow-internet.done.subject": "ダウンロードが速くなりました",
  "side.slow-internet.done.body": "加入者の不満が解消しました。大きなダウンロードもビデオ通話も問題ありません。詳しく調べていただきありがとうございました。",
  "side.slow-internet.failed.subject": "まだ遅いままです。残念です",
  "side.slow-internet.failed.body": "{day} 日目を過ぎても加入者からの苦情が続いています。加入者にはプロバイダー側の問題だと説明せざるを得ません。",
  "side.slow-internet.declined.subject": "承知しました。当社で調べます",
  "side.slow-internet.declined.body": "承知しました。代わりに機器ベンダーに問い合わせます。",
  "side.intern-change.offer.subject": "昨日 {router} で何か変更されました",
  "side.intern-change.offer.body": "昨日の午後から {customer} が {target} に到達できません。昨日 Jun が {router} にログインしていて、何か試したのかもしれません。彼のシェル履歴と、取っていればバックアップがまだ残っています。何が変わったのかを見つけて、{day} 日目までに元に戻してください。やめておく場合は辞退してもらえれば、Jun に戻させます。",
  "side.intern-change.done.subject": "{router} の件、すみませんでした",
  "side.intern-change.done.body": "本当にすみません。チケットのためにブラックホールルートを試していて、消し忘れていました。後始末をしていただきありがとうございます。今後は本番のルーターに触る前に必ず相談します。",
  "side.intern-change.failed.subject": "{router} は私が元に戻しました",
  "side.intern-change.failed.body": "{day} 日目になっても {target} に到達できなかったので、私が Jun のテスト用ルートを削除しました。顧客をあんなに待たせるのはこれきりにしましょう。",
  "side.intern-change.declined.subject": "了解、Jun に戻させます",
  "side.intern-change.declined.body": "問題ありません。Jun が {router} から自分のテスト用ルートを削除しました。ほかの設定はそのままです。",
  "side.intern-change.stuck.subject": "{router} の Jun のルート：BIRD が設定ファイルを読み込みません",
  "side.intern-change.stuck.body": "{router} の /etc/bird/bird.conf から Jun のテスト用ルートを削除しましたが、birdc configure がファイルを受け付けません：\n\n  {error}\n\nこれは Jun の行ではないので、編集中の人に任せます。ファイルが読み込めるまで BIRD は古い設定のまま動き、Jun のブラックホールも残るので {target} には到達できません。エラーを直して birdc configure を実行してください。",
  "side.fibre-degrading.offer.subject": "保守観察：{port} の光レベル低下",
  "side.fibre-degrading.offer.body": "今週の定期点検で、貴社ポート {port} の受信光レベルを {rx} dBm と記録しました。毎日低下しています。パッチケーブルまたは光モジュール（optic）の汚れや損傷が考えられます。リンクが断になる前に交換してください。第 {day} 日までを推奨します。当社での対応をご希望の場合は辞退してください。リモートハンズが新しいパッチケーブルを取り付けます。",
  "side.fibre-degrading.done.subject": "観察終了：{port}",
  "side.fibre-degrading.done.body": "交換後、{port} の受信光レベルは正常に戻りました。観察を終了します。追加の対応は不要です。",
  "side.fibre-degrading.failed.subject": "障害：{port} LOS",
  "side.fibre-degrading.failed.body": "貴社ポート {port} は今朝、信号断となりました。受信光レベルが光モジュール（optic）の受信感度を下回っています。パッチケーブルを交換するまで回線は断のままです。本件は事前にご連絡済みです。",
  "side.fibre-degrading.declined.subject": "リモートハンズ：{port} のパッチケーブルを交換しました",
  "side.fibre-degrading.declined.body": "ご依頼どおり、当社のリモートハンズが {port} に新しいパッチケーブルを取り付けました。受信光レベルは正常に戻っています。",
};

export const tickets: { readonly [K in keyof typeof enTickets]: string } = {
  "ticket.log.opened": "起票",
  "ticket.log.breached": "SLA 違反（期限 {due} 日目）",
  "ticket.log.loaSent": "LOA をデータセンターへ送付",
  "ticket.log.xcOrdered": "cross-connect を発注：データセンターの作業待ち",
  "ticket.log.xcOrderedRh": "cross-connect を発注（リモートハンズ {rh}）：データセンターの作業待ち",
  "ticket.log.lit": "顧客回線が開通",
  "ticket.log.xcDelivered": "cross-connect が {panel} のポート {port} に引き込まれました：ルーターのポートへパッチしてください",
  "ticket.log.live": "BGP 確立、プレフィックス受信{filtered, select, yes {、インポートフィルター設定済み} other {、顧客のプレフィックスを制限するインポートフィルターなし}}。本日から課金開始",
  "ticket.log.cancelled": "クローズ：{name} が {late} 営業日の遅延により解約",
  "ticket.log.left": "クローズ：顧客が離脱しました",
  "ticket.log.leakGone": "リークしたプレフィックスはルーティングテーブルに届かなくなりました",
  "ticket.log.symptomGone": "ネットワーク上で問題の解消を確認",
  "ticket.log.supplierRaised": "{party} にチケット {id} を起票。{day} 日目までに回答予定",
  "ticket.log.supplierFixed": "{party} が自社側の障害を発見して修正（チケット {id}）",
  "ticket.log.supplierNff": "{party}：障害は見つからず（チケット {id}）",
  "ticket.log.partyFixed": "{party} が自社側の問題を自ら発見して修正",
  "ticket.provision.subject": "{name} の開通（{port} Mbps、AS{asn}）",
  "ticket.provision.body": "{due} 日目までに {name} の {port} Mbps ポートを開通させてください。LOA を送付し、cross-connect を発注して配線し、顧客のプレフィックスに限定したインポートフィルター付きで BGP を確立します。",
  "ticket.fault.subject": "{name}：{subject}",
  "ticket.leak.subject": "route leak：AS{asn} が {prefix} を広報",
  "ticket.leak.body": "{name}（AS{asn}）が {upstream}（AS{upAsn}）の {prefix} を広報しており、自社のルーターがそれを受け入れています。顧客向けのインポートフィルターを顧客自身のプレフィックス（{prefix4}、{prefix6}）に限定してください。リークがルーティングテーブルに届かなくなれば解決です。",
  "credit.ticketBreach": "チケット {ticket} の SLA 超過",
  "mail.fault.subject": "[{ticket}] {subject}",
  "mail.fault.body": `{symptom}

ご確認をお願いいたします（チケット {ticket}）。

{name}`,
  "mail.fault.fixedSubject": "Re: [{ticket}] {subject} — 解決",
  "mail.fault.fixedBody": `{text}

{name}`,
  "mail.supplierTicket.ackSubject": "[{id}] チケットを受け付けました",
  "mail.supplierTicket.ackBody": `チケット {id} を受け付けました：

  {note}

現在調査中です。{day} 日目までにご回答いたします。`,
  "mail.supplierTicket.fixedSubject": "[{id}] 障害を発見し修正しました",
  "mail.supplierTicket.fixedBody": `チケット {id}：当社側で問題が見つかりました。

{cause}`,
  "mail.supplierTicket.nffSubject": "[{id}] 障害は見つかりませんでした",
  "mail.supplierTicket.nffBody": `チケット {id}：当社側を確認しましたが、障害は見つかりませんでした。当社ネットワーク内に問題があるとお考えの場合は、traceroute などの根拠をお送りください。

当社の規約により、障害が見つからなかった調査には {fee, money} を請求いたします。`,
  "mail.supplierTicket.nffCustomerBody": "チケット {id}：当社側をすべて確認しましたが、問題は見つかりませんでした。原因は本当に当社側でしょうか。",
  "mail.supplierTicket.customerSigned": `{body}

{name}`,
  "mail.partyFixed.subject": "障害報告：当社側の問題は解決しました",
  "mail.partyFixed.body": `当社の点検で、御社に影響した可能性のある問題が見つかりました。現在は解決しています。

{cause}`,
  "ledger.nffFee": "障害なし調査費：{party} チケット {id}",
};
