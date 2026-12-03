import type { ch5 as en } from "../en/ch5.ts";

/** Chapter 5, the big incident (game `ch5/`): story mail, the review form, its grading and guided-mode hints. */
export const ch5: { readonly [K in keyof typeof en]: string } = {
  "mail.ch5.time": "{day} 日目 {time}",
  "mail.ch5.start.subject": "インシデント：{name} に到達不能 — 全員対応",
  "mail.ch5.start.body": `問題が起きています。しかも当社だけの問題ではありません。

ここまでにわかっていること：

  {dropped}  監視：当社側で {name}（{prefix}）宛てのトラフィックが落ちました。
  {called}  {name} から電話：インターネットの大半から同社のサイトに届かないそうです。
  {jumped}  {upstream} とのセッションの経路数が {before} から {after} に増えました。

当社のルーターでは何も変えていません。誰かに説明する前に確認してください。当社のルーターから {name} のサーバーの
1 台である {addr} へ traceroute し、birdc でそのパケットが使う経路を見てください。パケットがどこへ行くのか、
{prefix} について当社がどんな経路を持っているのかを知りたいです。`,
  "mail.ch5.confirmed.subject": "Re: インシデント：{name} — ハイジャックを確認",
  "mail.ch5.confirmed.body": `これで決まりです。2 つのことが同時に起きていて、どちらも {upstream} 経由で届いています。

1. ハイジャック。{hijacker}（AS{hijackerAsn}）が {name} のプレフィックスの半分ずつである {halves, list} を広告しています。
   より細かい経路が勝つので、当社のルーター自身が {name} 宛てのトラフィックを {upstream} に送り、相手のネットワークで消えています。
2. route leak（経路漏洩）。{leaker}（AS{leakerAsn}）は {upstream} と {other} から transit を買っていて、{other} から
   受け取った経路を more-specific にして {upstream} に流しています。{upstream} とのセッションで経路数が跳ね上がったのはこれです。

どちらも、経路を ROA と照合していれば通りません。最初の一手は当社の仕事です。広告しているすべてのプレフィックスに
RIR ポータルで ROA が必要です。当社のアドレス空間（{own, list}）と顧客のアドレス空間（{customers, list}）です。顧客の
空間はプロバイダー独立ですが、当社がスポンサー LIR なので、その ROA は当社が署名します。ROA は、どの AS がどの長さまで
プレフィックスを発信してよいかを示します。max length はプレフィックス長と同じにしてください。

新しい ROA はキャッシュが翌朝に公開するので、今すぐやってください。`,
  "mail.ch5.compete.subject": "選択肢：{prefix} の more-specific を当社でも広告する",
  "mail.ch5.compete.body": `ROA が反映されるまでの 1 日の間に、今すぐできることが 1 つあります。{halves, list} を {name} に向けて当社でも
広告することです。そうすると当社のルーターはその半分ずつについて自社の経路を優先し、当社の広告を受け取ったネットワークは
ハイジャッカーの経路だけでなく、同じ細かさの 2 つの経路から選べるようになります。

これは緊急措置です。{upstream} がハイジャックを直したら、広告したものは必ず取り下げてください。{name} の余分な 2 経路を
いつまでも皆に持たせるべきではありませんし、当社の ROA もそれをカバーしていません。`,
  "mail.ch5.cache": "  {name}：{v4} と {v6}、ポート {port}",
  "hint.ch5-rov.cache": "{addr} ポート {port}",
  "mail.ch5.rov.subject": "Re: インシデント — RPKI と経路の発信元検証",
  "mail.ch5.rov.body": `ROA ができました。次はルーターにそれを使わせます。上流はそれぞれ公開の RPKI キャッシュを運用しています。

{caches, lines}

すべてのルーターで、ROA テーブル、キャッシュごとに 1 つの RPKI セッション（ポート {port}）、そして上流、顧客、ピアを
問わずすべての eBGP セッションに、RPKI invalid な経路を拒否する import を設定してください。経路が invalid になるのは、
ROA がその経路をカバーしているのに発信元 AS か長さが一致しない場合です。{name} の ROA がキャッシュに届けば、
ハイジャックはまさにそれに当たります。誰も署名していない経路は unknown のままで、通ります。`,
  "mail.ch5.ticket.subject": "Re: インシデント — {short} へのチケット",
  "mail.ch5.ticket.body": `当社のルーターはもう invalid な経路を捨てていますが、{upstream} は今も顧客からそれを受け入れて他の全員に渡しているので、
{upstream} がフィルターをかけるまで、{name} はインターネットの多くの場所から到達できないままです。

問題ごとに {short} の NOC へチケットを起票してください。まずハイジャック、次に leak です。先方は当社のチケットを一度に
1 件しか扱わないので、2 件目は 1 件目に回答が来てからしか出せません。具体的に書いてください。誰が何を、いつから広告して
いるか、そして先方に何をしてほしいかです。`,
  "mail.ch5.limits.subject": "Re: インシデント — import limit",
  "mail.ch5.limits.body": `{leaker} が {upstream} にしたことは、当社にも起こりえます。設定を誤った顧客やピアが 1 つあれば、full table が
送られてきます。すべての顧客とピアのセッションに、ファミリーごとに import limit を設定してください。今送られている
数には足りて、full table よりはるかに少なく、警告だけでなくセッションを止める動作にします。上流は full table を
送ってくるので、上流にはこの limit を付けません。`,
  "mail.ch5.withdraw.subject": "Re: インシデント — {prefix} の more-specific を取り下げる",
  "mail.ch5.withdraw.body": `{name} のハイジャックは直りましたが、当社はまだ {halves, list} を広告しています。取り下げてください。経路を削除して
設定を反映します。それがなくなれば、インシデントを閉じられます。`,
  "mail.ch5.review.subject": "ポストインシデントレビュー：{name}",
  "mail.ch5.review.body": `{upstream} の RFO が届き、すべて平常に戻りました。記憶が薄れる前に、ポストインシデントレビューを書いてください。
原因、いつ何が起きたか（時刻は RFO から）、当社が何をしたか、何を変えるべきかです。フォームは下にあります。
当日中に私が読み、財務も読みます。`,
  "mail.ch5.rfo.subject": "RFO：{short} 経由の route leak とハイジャック（{name} に影響）",
  "mail.ch5.rfo.body": `{company} NOC 御中

ご報告いただいたインシデントについて、障害理由報告（RFO）を以下にお送りします。

{prefix} のハイジャック
  開始：  {hijackStart}
  終了：  {hijackEnd}
  原因：  当社顧客 {hijacker}（AS{hijackerAsn}）が {halves, list} を広告しました。同顧客のセッションのプレフィックス
          フィルターが以前の変更以来更新されておらず、すべてのプレフィックスを受け入れていました。
  対処：  当該セッションに IRR と RPKI のデータから作成したプレフィックスフィルターを適用しました。顧客には連絡済みです。

route leak
  開始：  {leakStart}
  終了：  {leakEnd}
  原因：  当社と {other} にマルチホームしている当社顧客 {leaker}（AS{leakerAsn}）が、トラフィック制御ソフトウェアの生成した
          {other} 由来の経路の more-specific を漏洩させました。同顧客のセッションにはプレフィックス数の上限がありませんでした。
  対処：  当該セッションにプレフィックスフィルターと最大プレフィックス数の上限を設定しました。

今後の対応：今四半期中に、すべての顧客セッションで RPKI による発信元検証を導入します。

時刻は当社 NOC の現地時刻です。貴社のお客様への影響をお詫び申し上げます。

{upstream} ネットワークオペレーション`,

  "mail.ch5.graded.subject": "Re: ポストインシデントレビュー — 評価 {grade}",
  "mail.ch5.graded.body": `レビューをありがとうございます。評価は {grade}（100 点中 {score} 点）です。原因 30 点中 {cause} 点、タイムライン 30 点中
{timeline} 点、実施したこと 20 点中 {actions} 点、改善 20 点中 {improvements} 点。

{n, plural, =0 {付け加えることはありません。実際に起きたことと一致しているので、このまま取締役会に回します。} other {ずれている点：

{fixes, lines}

取締役会に回す前に、ここは私が直しておきます。}}

{name} も要約を確認しました。`,
  "mail.ch5.graded.missedCause": "  - 原因に抜けているもの：{what}",
  "mail.ch5.graded.wrongCause": "  - 原因ではないもの：{what}",
  "mail.ch5.graded.time": "  - {what}：RFO では {when}",
  "mail.ch5.graded.missedAction": "  - 実施したのに書かれていないこと：{what}",
  "mail.ch5.graded.claimedAction": "  - 実施していないこと：{what}",
  "mail.ch5.graded.harmful": "  - 状況を悪くする案：{what}",
  "mail.ch5.graded.missedImprovement": "  - 加える価値があるもの：{what}",
  "mail.ch5.finance.subject": "{name} のインシデント：費用",
  "mail.ch5.finance.body": `お疲れさまです。

レビューを読みました。今回のインシデントで、これまでに {credits, money} の SLA クレジットと、対応した全員の時間がかかりました。

{grade, select, A {明快なまとめです。何が起きて何を変えるのかを当社が理解していると知って、取締役会も安心するでしょう。顧客からの評判も上がります。} B {よいまとめです。取締役会から質問が 1 つ 2 つ出る程度でしょう。} C {取締役会は、安心する前にもっと詳しい説明を求めるでしょう。} other {取締役会は安心しませんでしたし、これを読んだ顧客は当社の評価を下げるでしょう。}}`,

  "ch5.review.row.hijackStart": "ハイジャックの開始",
  "ch5.review.row.leakStart": "leak の開始",
  "ch5.review.row.hijackEnd": "ハイジャックの終了",
  "ch5.review.row.leakEnd": "leak の終了",
  "ch5.review.cause.hijack": "{hijacker}（AS{hijackerAsn}）が {prefix} の more-specific を {upstream} 経由で広告し、{upstream} がフィルターしなかった",
  "ch5.review.cause.leak": "{upstream} と {other} にマルチホームしている {leaker}（AS{leakerAsn}）が {upstream} に more-specific を漏洩させた",
  "ch5.review.cause.otherLeak": "{other} が当社に full table を漏洩させた",
  "ch5.review.cause.customerMisannounce": "{name} が誤ったプレフィックスを広告した",
  "ch5.review.cause.fibre": "{upstream} へのリンクのファイバー障害",
  "ch5.review.cause.rpkiBroke": "当社の RPKI 設定が valid な経路を捨てた",
  "ch5.review.cause.ddos": "{name} への DDoS 攻撃",
  "ch5.review.action.roa": "当社と顧客のプレフィックスに ROA を作成した",
  "ch5.review.action.rov": "すべての eBGP セッションで RPKI invalid な経路を拒否している",
  "ch5.review.action.limits": "顧客とピアのセッションに import limit を設定した",
  "ch5.review.action.ticket": "{upstream} の NOC にチケットを起票した",
  "ch5.review.action.shutUpstream": "{upstream} とのセッションを停止した",
  "ch5.review.action.compete": "{prefix} の more-specific を当社でも広告した",
  "ch5.review.action.withdraw": "その後、当社の more-specific を取り下げた",
  "ch5.review.improvement.keepRov": "すべての eBGP セッションで ROV を続け、RPKI キャッシュを監視する",
  "ch5.review.improvement.roaOnProvision": "顧客を接続したその日に顧客の ROA を作成する",
  "ch5.review.improvement.limitsEverywhere": "新しい顧客とピアのセッションには必ず import limit を付ける",
  "ch5.review.improvement.alerting": "当社と顧客のプレフィックスの more-specific を検知したらアラートを出す",
  "ch5.review.improvement.upstreamFilters": "{upstream} に顧客を IRR と RPKI でフィルターするよう求め、追跡する",
  "ch5.review.improvement.rpkiOff": "RPKI は経路を捨てるので、また無効にする",
  "ch5.review.improvement.keepMoreSpecifics": "念のため、顧客プレフィックスの more-specific を広告し続ける",
  "ch5.review.improvement.maxLength32": "ROA の max length を /32 にして、more-specific が常に valid になるようにする",
  "error.ch5.reviewNotDue": "提出すべきポストインシデントレビューはありません",
  "error.ch5.reviewNoCause": "原因を 1 つ以上選んでください",
  "error.ch5.reviewTimeline": "タイムラインの各項目に日と時刻が必要です",

  "review.form": "ポストインシデントレビュー",
  "review.cause": "原因",
  "review.timeline": "タイムライン",
  "review.day": "日",
  "review.time": "時刻",
  "review.actions": "実施したこと",
  "review.improvements": "改善すること",
  "review.summary": "要約（評価対象外）",
  "review.send": "レビューを送る",
  "review.sent": "レビューを送りました：評価 {grade}、100 点中 {score} 点。",
  "review.notDue": "レビューはまだ提出時期ではありません。",

  "hint.ch5-confirm": `{dev} にログインして {addr} へ traceroute し、パケットがどの上流から出てどこで止まるかを見ます。
次に birdc show route for {addr} all を実行します。勝っている経路は顧客からの {prefix} ではなく、それより細かいものです。
BGP.as_path を見れば誰が発信しているかがわかります。birdc show protocols all {proto} で {upstream} からの経路数がわかります。`,
  "hint.snippet.ch5-confirm": `ssh {dev}
traceroute {addr}
birdc show route for {addr} all
birdc show protocols all {proto}`,
  "hint.ch5-roa": `RIR ポータル（ブラウザ、ROA タブ）で、当社のプレフィックスと、{name} をはじめとするすべての顧客のプレフィックスに
1 つずつ ROA を作成します。プレフィックス、プレフィックス長と同じ max length、そして発信する AS（当社の空間なら当社、
顧客の空間なら顧客の AS）です。発信元を間違えるとプレフィックスはすぐ invalid になるので、AS 番号はコピーしてください。`,
  "hint.snippet.ch5-roa": `ブラウザ：portal.rir.example → ROA → ROA を作成
{n, plural, =0 {すべてのプレフィックスに valid な ROA がすでにあります。} other {{rows, lines}}}`,
  "hint.ch5-roa.row": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch5-rov": `すべてのルーターで roa4 と roa6 のテーブルを宣言し、キャッシュごとに protocol rpki を追加し（{caches, list}）、
すべての eBGP の import で invalid な経路を拒否します。import all は import where roa_check(...) != ROA_INVALID になり、
フィルターには最初の文として "{line4}"（IPv6 は "{line6}"）を加えます。birdc show protocols（キャッシュが Established）と
birdc show route filtered で確認します。`,
  "hint.snippet.ch5-rov": `検証は、すべての eBGP チャンネルの import の最初の文です：
  IPv4: {line4}
  IPv6: {line6}
{nManual, plural, =0 {} other {{manual, list} は手で編集してください。その bird.conf は参照設定が書き換えられない形です。}}
{vx, lines}

{files}`,
  "hint.ch5-rov.vx": `{dev}（vendor-x）では：set routing-options validation group rpki session {cache} port {port}、validation-state invalid
で reject する term を持つ policy-statement rov、そして {groups, list} の import の先頭に rov を置きます。`,
  "hint.ch5-ticket": `{upstream} からの最新のメールか、チケットアプリから、先方にチケットを起票します。何が、誰によって、いつから
広告されているか（時刻は CTO のメールにあります）、そして何をしてほしいか（先方の顧客にフィルターをかける）を書きます。
回答が来たら 2 件目を起票します。`,
  "hint.snippet.ch5-ticket": `チケット → 仕入先チケット → {upstream}

1 件目：
  {hijacker}（AS{hijackerAsn}）が、当社顧客の {prefix} の more-specific である {halves, list} を貴社ネットワーク経由で
  広告しています。RPKI invalid です（{prefix} の ROA は別の発信元）。貴社顧客のセッションにフィルターをかけてください。

2 件目（1 件目に回答が来てから）：
  {leaker}（AS{leakerAsn}）が {other} から受け取った経路の more-specific を貴社に漏洩させています。セッションに
  フィルターとプレフィックス数の上限を設定してください。`,
  "hint.ch5-limits": `顧客とピアの各チャンネルに import limit N action block（または restart、disable）を加えます。N はそのセッションが
今送っている数より多く、ここでの full table（IPv4 {full4} 経路、IPv6 {full6} 経路）より少なくします。上流には付けません。`,
  "hint.snippet.ch5-limits": `{nManual, plural, =0 {顧客とピアの各チャンネルに上限を付けます：} other {{manual, list} は手で編集してください。それ以外では顧客とピアの各チャンネルに上限を付けます：}}

{files}`,
  "hint.ch5-compete": `任意：{halves, list} を {name} のルーター経由で持つ static protocol を追加し、announce フィルターで広告させます。
当社のルーターはハイジャックよりそれを優先します。ハイジャックが直ったら protocol を削除します（そして birdc configure）。`,
  "hint.snippet.ch5-compete": `# {dev}: add to /etc/bird/bird.conf
{bird}`,
  "hint.ch5-review": `答えはメールにあります。原因は CTO の最初のメールとハイジャックを確認した返信に、4 つの時刻は {upstream} の RFO に、
実施したことはあなた自身の作業にあります。実際に起きたことだけを選んでください。`,
  "hint.snippet.ch5-review": `原因：{hijacker} と {leaker} がしたこと（確認のメール）
タイムライン：{upstream} の RFO の開始と終了の行
実施したこと：当社が実際にしたことだけ
改善すること：防げたこと。検証を弱めるものは選ばない`,
};
