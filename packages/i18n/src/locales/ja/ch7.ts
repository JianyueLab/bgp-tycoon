import type { ch7 as en } from "../en/ch7.ts";

/** 第 7 章、買収（game `ch7/`）：ストーリーのメール、ガイドモードのヒント、「財務」での契約の解約通知。 */
export const ch7: { readonly [K in keyof typeof en]: string } = {
  "mail.ch7.start.subject": "ご提案：{target} の買収",
  "mail.ch7.start.body": `お疲れさまです。

{target} を買収したいと考えています。{city} の地域 ISP で、自前の AS{asn} とアドレス空間、ルーター 2 台、法人顧客
{customers} 社を持ち、月の売上は約 {revenue, money} です。オーナーは手放したがっており、取締役会も本格的に検討することに
同意しました。

価格が妥当でネットワークがひどい状態でなければ、3 つ目の都市と顧客基盤を一度に手に入れられます。お願いしたいのは次のとおりです。

1. 先方のデータルームとルーターを確認してください。先方の取締役会が今日アクセス権を送ります。
2. {finance} さんのメールの下からデューデリジェンスのレポートを提出してください。見つかった問題はすべて価格から差し引かれます。
3. そのうえで価格を提示します。

買収後の移行は {cto} さんが一緒に計画します。要約ではなく、推奨をください。`,
  "mail.ch7.offer.subject": "Re: ご提案：{target} の買収 — 価格の提示",
  "mail.ch7.offer.body": `レポートをありがとうございます。次は価格の提示です。{finance} さんのメールの下の同じフォームから行います。

先方の希望価格より低く始めてください。先方もそれは想定しています。先方は受け入れるか、対案を出すか、交渉を打ち切ります。
打ち切った場合も数週間後には戻ってきますが、少し高くなります。銀行は価格の {share}% まで年利 {rate}% で融資します。
残りは当日に現金で用意する必要があります。{limit, select, none {} other {

もう一点。前回の会議以降、{amount, money} を超える支出は取締役会が自ら承認します。先に価格の承認を取締役会に申請し
（価格の提示フォームにボタンがあります）、回答までの 3 営業日を見込んでください。}}`,
  "mail.ch7.plan.subject": "{target} の移行",
  "mail.ch7.plan.body": `買収が完了しました。{dc} の {edge1} と {edge2} はフルアクセスのある当社のルーターになり、
{customers} 社の顧客は当社の顧客になりました。移行中も全社をつないだままにしなければなりません。

計画です。

1. 相互接続：{home}（または {city}）から {dc} への回線と、その上での AS{asn} と AS{old} の BGP。
2. 先方のルーターを当社の AS に変え、先方の顧客には local-as で AS{old} を見せる。顧客は何も変更しない。
3. 先方のルーターを当社の OSPF と iBGP のバックボーンに参加させる。
4. 先方のプレフィックスと先方の顧客のプレフィックスを当社の AS から広報する。ROA と route object もそれに合わせ、AS{old} には何も残さない。
5. AS{old} をレジストリに返却し、先方の上流の契約に解約通知を出す。

キャリアのポータルで {dc} への回線を注文できるようになりました。当社の回線は {edge1} の {port}、先方の transit の隣に
収容してください。顧客は毎朝確認します。どの 1 社がつながらなくても当社の失点です。`,
  "mail.ch7.localAs.subject": "Re: {target} の移行 — local-as",
  "mail.ch7.localAs.body": `2 つのネットワークがつながりました。いよいよ本番です。{routers, list} は今日から AS{asn} で動かし、
先方の {customers} 社の顧客に対しては local-as で AS{old} を見せ続けます。顧客のルーターは AS{old} を期待したままで、
何も気づいてはいけません。セッションが落ちても、AS が一致すればすぐに戻ります。

先方の transit も当面は AS{old} のままです。当社のバックボーンが引き継ぐまで、先方のトラフィックを運び続けます。`,
  "mail.ch7.backbone.subject": "Re: {target} の移行 — バックボーン",
  "mail.ch7.backbone.body": `顧客のセッションはすべて AS{asn} と local-as で確立しました。次は {routers, list} をバックボーンに参加させます。
相互接続の上で OSPF をコストを高めにして動かし、先方と当社のループバックの間で iBGP を張ります。これで先方は当社の経路を、
当社は先方の経路を学習します。`,
  "mail.ch7.prefixes.subject": "Re: {target} の移行 — プレフィックスと旧 AS",
  "mail.ch7.prefixes.body": `バックボーンに参加しました。次は先方のアドレス空間です。{prefix4} と {prefix6} は AS{asn} から広報し、
先方の {customers} 社の顧客のプレフィックスも当社経由で広報します。

1. RIR ポータル：両方のプレフィックスに origin AS{asn} の ROA と route object を追加し、先方の顧客の ASN を当社の as-set に
   加える。そのあと AS{old} を指す ROA と route object をすべて削除する。
2. 当社のルーターから広報する。
3. AS{old} からはすべて取り下げる：{upstream} との transit セッションを外す。先方のトラフィックは以後当社の上流を通ります。

古い ROA を消す前に、新しい ROA が RPKI キャッシュに届くまで 1 日待ってください。さもないと、その間上流がプレフィックスを破棄します。`,
  "mail.ch7.retire.subject": "Re: {target} の移行 — AS{old} の廃止",
  "mail.ch7.retire.body": `AS{old} を起点とする経路はもうありません。残りは 2 つです。

1. RIR ポータル（リソース）で AS{old} を返却する。
2. 「財務」（契約）で {upstream} の契約 {contract} に解約通知を出す。{end} 日目まで続き、その後先方が cross-connect を撤去します。`,
  "mail.ch7.done.subject": "Re: {target} の移行 — 完了",
  "mail.ch7.done.body": `これで完了です。{target} は当社のネットワークの一部になり、AS{old} はなくなり、先方の顧客は当社とピアしています。

移行には {days} 日かかりました。{outages, plural, =0 {どの朝もつながらなかった顧客はいません。評価は {grade} です。} other {顧客の不通は延べ {outages} 社・朝、{customers} 社中 {hit} 社でした。評価は {grade} です。}}

お見事でした。取締役会も話を聞きたがるでしょう。`,
  "mail.ch7.ceoDone.subject": "{target} は当社のものになりました",
  "mail.ch7.ceoDone.body": `お疲れさまです。

{target} は完全に当社に統合され、移行の評価は {grade} でした。取締役会は {day} 日目に最終レビューを行います。
資料は {finance} さんが準備しています。どんな判断が出るにせよ、これは当社がやってきた中で最大の仕事です。

ありがとうございました。`,
  "mail.ch7.down.subject": "{target}：{n, plural, one {顧客 1 社が不通} other {顧客 # 社が不通}}",
  "mail.ch7.down.body": `今朝、次の顧客 {n} 社は Internet との往復の経路がありません。

{names, lines}

不通の顧客・朝はすべて移行の評価に響きます（これまでに {total}）。何が壊れたかを探してください。当社ルーター上の先方の
セッションと、先方のプレフィックスがまだ広報されているかどうかです。`,

  "mail.deal.notice.subject": "契約 {contract} の解約通知",
  "mail.deal.notice.body": `お客様各位

{name} との契約 {contract} について、解約通知を承りました。この契約は更新されません。サービスは {end} 日目に終了し、
翌日に cross-connect を撤去します。最後の請求はその日までのサービス分です。`,
  "mail.deal.ceased.subject": "契約 {contract}：サービス終了",
  "mail.deal.ceased.body": `お客様各位

{name} との契約 {contract} は終了しました。本日 cross-connect {xcs, list} を撤去しました。ポートには光が来ていません。`,
  "error.deal.notice": "{contract} は買収で引き継いだ仕入先の契約ではないか、すでに解約通知が出ています",

  "finance.notice": "解約通知",
  "finance.giveNotice": "解約通知を出す",
  "finance.noticeGiven": "{day} 日目に解約通知済み",

  "hint.ch7-diligence": `ブラウザーで {site} を開き、すべてのセクションを読んでください。財務、各顧客と契約、上流の契約、構成図、
レジストリのオブジェクトです。そのあと {edge1} と {edge2} に {user} でログインし、BGP グループ、スタティックルート、
ポリシーを確認します。自分で確かめた問題だけにチェックを入れてください。売り手が反証できる指摘は不利に働きます。`,
  "hint.snippet.ch7-diligence": `ブラウザー：{site}（財務、顧客、契約、ネットワーク、番号資源）

ターミナル、まず {edge1}、次に {edge2} で：
  ssh {user}@{edge1}
  show bgp summary
  show configuration protocols bgp
  show configuration routing-options static
  show configuration policy-options
  show route protocol static

番号資源：{prefix4} と {prefix6} にそれぞれ ROA はあるか。誰も広報していないプレフィックスの route object はないか。`,
  "hint.ch7-offer": `レポートが示した適正価格の近く、先方の希望価格より下で提示してください。対案はたいてい両者の間に来ます。
現金と最大 {share}% の融資で支払い、この先数か月分の現金は残しておきます。価格が取締役会の設備投資の上限を超えるなら、
先に取締役会の承認を申請してください。`,
  "hint.snippet.ch7-offer": `メール、経理責任者の {target} のフォーム：
  価格：適正価格を千単位で切り捨て
  融資：価格の {share}% まで。本日の現金 {cash, money}
{limit, select, none {} other {  {amount, money} を超える場合：「取締役会に承認を申請」を押し、回答を待ってから提示
}}  提示を送る。対案が来たら、自分の価格と先方の価格の間で再提示するか、先方の価格を受け入れる`,
  "hint.ch7-interconnect": `キャリアのポータルで {home} から {dc} への 10G 回線を注文します。当社側は {router}、先方側は {edge1} {port} に
収容します（先方側はリモートハンズ。先に LR の光モジュールを {dc} へ送ります）。両端に /31 と /127 のアドレスを付け、
AS{asn} と AS{old} の間で各側 2 本の eBGP セッションを張ります。{edge1} には当社向けのグループを作り、先方自身と先方の顧客の
プレフィックスだけをエクスポートします。`,
  "hint.snippet.ch7-interconnect": `{portal}：{dc} へのルートで 10G を注文（{carrier}、約 {days} 営業日）
カタログ：SFP+-10G-LR の光モジュールと SMF ケーブルを {dc} と自社へ
DCIM：
  {home} {homePort} に SFP+-10G-LR、ケーブル {home} {homePort} → {panelA}
  {dc}（リモートハンズ）：{edge1} {port} に SFP+-10G-LR、ケーブル {edge1} {port} → {panelB}

{homeNet}

{homeBgp}

{vx}`,
  "hint.ch7-local-as": `{edge1} と {edge2} でルーターの AS を当社の AS{asn} にし、顧客グループに private と no-prepend-global-as 付きの
local-as {old} を設定します。顧客には AS{old} が見え続け、当社の AS は見えません。transit も当面は local-as で AS{old} の
ままにします。{router} とのセッションは iBGP になるので、両側でピア AS を変えます。{edge2} の経路は {edge1} に当社へ
リフレクトさせます。`,
  "hint.snippet.ch7-local-as": `{vx1}

{vx2}

# {home}：/etc/bird/bird.conf の protocol bgp {proto} と {proto}_6 を置き換える
{homeBgp}`,
  "hint.ch7-backbone": `相互接続の両端で OSPF を動かし、当社の長距離リンクと同じくコストを 100 にして、ループバックに届くようにします。
次にループバック間の iBGP です。{edge1} と {edge2} がそれぞれ {router} と、next hop self で。{edge1} の
"show ospf neighbor" で {router} が Full、{edge2} の "show bgp summary" で {router} とのセッションが Established になります。`,
  "hint.snippet.ch7-backbone": `# {home}：/etc/bird/bird.conf の protocol ospf の area 0 の中に
{homeOspf}

{homeIbgp}

{vx1}

{vx2}`,
  "hint.ch7-prefixes": `RIR ポータルで両方のプレフィックスに origin AS{asn} の ROA と route object を追加し、顧客の ASN を {asSet} に
加えます。AS{old} を指すものは削除します。プレフィックスを {router} の announce フィルターに加えます。新しい ROA が
キャッシュに届いたら（翌朝）、{edge1} の transit グループを削除します。AS{old} を経由して上流に届く経路を残してはいけません。`,
  "hint.ch7-prefixes.roa": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch7-prefixes.route": "  {prefix}  AS{asn}",
  "hint.snippet.ch7-prefixes": `RIR ポータル、ROA：追加
  {prefix4}  max length 22  AS{asn}
  {prefix6}  max length 32  AS{asn}
RIR ポータル、route object：追加
  {prefix4}  AS{asn}
  {prefix6}  AS{asn}
RIR ポータル、as-set {asSet}：{asns} を追加
RIR ポータル、翌朝：次の ROA を削除
{oldRoas, lines}
次の route object も削除
{oldRoutes, lines}

# {home}：/etc/bird/bird.conf の filter announce を置き換える
{announce}

翌朝：
{vx}`,
  "hint.ch7-retire": `RIR ポータル（リソース）で AS{old} を返却します。まだ使われているうちは拒否されます。そのあと「財務」（契約）で
{upstream} の契約に解約通知を出します。`,
  "hint.snippet.ch7-retire": `RIR ポータル、リソース：AS{old} の横の「レジストリに返却」
財務、契約：{contract}（{upstream}）で「解約通知を出す」`,
};
