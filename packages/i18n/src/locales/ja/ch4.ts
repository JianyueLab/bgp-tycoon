import type { ch4 as en } from "../en/ch4.ts";

/** 第 4 章「IX に参加する」：ストーリーメールとガイドモードのヒント（game `ix/story.ts`、`ix/hints.ts`）。 */
export const ch4: { readonly [K in keyof typeof en]: string } = {
  "mail.ch4.bills.subject": "transit の請求：先月は {total, money}",
  "mail.ch4.bills.body": `お疲れさまです。

先月の transit（インターネット接続の仕入れ）の支払請求です。

{rows, lines}

1 か月で {total, money}、しかも顧客が増えるたびに膨らんでいます。そのトラフィックのかなりの部分は、{members, list} など
{ix} にいるネットワークとのものです。上りも下りも、その 1 Mbps ごとに上流へ支払っています。

{cto} さんによると、エクスチェンジでそうしたネットワークと直接やり取りできるそうです。transit の費用が下がるのを見たいので、
進捗を共有してください。`,
  "mail.ch4.bills.row": "  {name}：{total, money}（95th（95 パーセンタイル課金）{p95} Mbps、commit（契約帯域）{commit} Mbps）",
  "mail.ch4.start.subject": "{short} で peering：IX に参加しましょう",
  "mail.ch4.start.body": `{finance} さんの言うとおりです。{short} にいるネットワーク宛てのトラフィックは上流を通っていて、1 Mbps ごとに費用がかかっています。
インターネットエクスチェンジ（IX）なら、1 つのポートで相手に直接渡せます。

計画は次のとおりです。

1. {short} の会員ポータル（ブラウザで {site}）で {speed} ポートを申し込みます。{free, select, none {空いている SFP+ ポートのあるルーターがありません。先にルーターをもう 1 台ラックに設置してください。} other {{dev} {iface} が空いています。}}初期費用は
   {setup, money}、ポートが開通した日から月額 {monthly, money} です。
2. {ix} が手配する cross-connect（構内配線）をパッチします。
3. 両方の route server（経路を集約して配布するサーバー）と IPv4・IPv6 で BGP を張り、きちんとしたインポートフィルターを付けます。
4. 会員にバイラテラルの peering（相互接続）を申し込みます。
5. peering が transit（インターネット接続の仕入れ）に勝つようにして、トラフィックが移るのを見守ります。

まずは 1 からお願いします。進むたびに連絡します。`,
  "mail.ch4.patch.subject": "Re: {short} で peering — {xc} をパッチ",
  "mail.ch4.patch.body": `{short} が当社のデータセンター宛てに cross-connect（構内配線）{xc} を手配しました。DCIM で {panel} の空きポートへ届けてもらい
（リモートハンズ）、{dev} {iface} に LR の光モジュール（optic）を挿して、cross-connect が実際に届いたパネルポートへ {iface} をパッチしてください。
リンクが上がった翌朝にポートが開通します。`,
  "mail.ch4.rs.subject": "Re: {short} で peering — route server",
  "mail.ch4.rs.body": `ポートが開通しました。{dev} {iface} に当社の LAN アドレスを設定してください。

  IPv4  {v4}
  IPv6  {v6}

次に、両方の route server（経路を集約して配布するサーバー）、rs1 と rs2（AS{rsAsn}）と、それぞれアドレスファミリーごとに 1 つずつ BGP セッションを張ります。
送るのは当社の経路だけ（広報フィルター）にして、受け取る側にはフィルターを付けてください。peer からデフォルトルートや当社自身の
プレフィックスを決して受け入れないこと。エクスチェンジでの誤った広報 1 つで、当社のトラフィックが持っていかれます。4 つのセッションが
すべて上がれば、route server にいる全会員の経路が届きます。`,
  "mail.ch4.unfiltered.subject": "Re: {short} で peering — route server にフィルターを",
  "mail.ch4.unfiltered.body": `route server とのセッションは上がりましたが、そこでのインポートがまだデフォルトルートや当社自身のプレフィックス
（{prefix4}、{prefix6}）を受け入れてしまいます。エクスチェンジに頼る前に、それらを拒否するインポートフィルターを付けてください。`,
  "mail.ch4.bilateral.subject": "Re: {short} で peering — バイラテラルセッション",
  "mail.ch4.bilateral.body": `route server は完了です。{rsCount} 社の会員がそこ経由で当社に届くようになりました。

route server を使わない会員もいれば、直接のセッションを好む会員もいます。ポータル（{site}）で少なくとも {target} 社に
バイラテラルの peering を申し込んでください。たとえば {suggest, list} です。{selective} は選択的に peering しているので、
とりあえず申し込んで返事を見てみましょう。

承諾した会員は自分の側を設定し、アドレスをメールで送ってきます。そうしたら {dev} に同じインポートフィルターでセッションを追加してください。`,
  "mail.ch4.localpref.subject": "Re: {short} で peering — transit より peering を優先",
  "mail.ch4.localpref.body": `{peers, list} とのバイラテラルセッションが上がりました。トラフィックを移す前にもう 1 つ。会員も transit（インターネット接続の仕入れ）を
買っているので、当社の上流も会員のプレフィックスを運んでいて、{upstream} からの経路には local-pref（ローカルプリファレンス）200 が付いています。
今のところ {example} はまだ transit から出ていきます。

エクスチェンジで受け取った経路には、どの transit の経路よりも高い local-pref（たとえば 300）を、IPv4 と IPv6 の両方で付けてください。`,
  "mail.ch4.share.subject": "Re: {short} で peering — 比率を見守る",
  "mail.ch4.share.body": `これで peering が勝つようになりました。このまま様子を見ます。エクスチェンジが当社の外部トラフィック（transit と peering の合計、
多い方向）の {target}% 以上を {days} 日連続で運ぶことが目標です。今日は {pct}% です。

モニターでは IX ポートが transit リンクの隣に表示されます。route server 経由でもバイラテラルでも、会員が増えれば比率は上がります。`,
  "mail.ch4.savings.subject": "{short} 後の transit：数字の報告",
  "mail.ch4.savings.body": `お疲れさまです。

上流ごとの transit（インターネット接続の仕入れ）トラフィックの 95th（95 パーセンタイル課金）です。IX ポート開通前の {days} 日間と、直近 {days} 日間を比べています。

{rows, lines}

契約単価で換算すると月 {saving, money} 相当になります。内訳は、今すぐ減る burst（超過分）料金が {burst, money}、更新時に commit（契約帯域）を
トラフィックに合わせて下げれば {commit, money} です。{speed} ポートは月額 {fee, money} なので、
{ahead, select, yes {差し引き月 {net, money} のプラスです} other {まだ差し引き月 {net, money} のマイナスですが、成長すれば取り戻せます}}。

ありがとうございます。transit の費用が良い方向に動いたのは初めてです。`,
  "mail.ch4.savings.row": "  {name}：{before} Mbps → {after} Mbps（commit {commit} Mbps）、月 {saving, money} 相当",
  "mail.ch4.done.subject": "Re: {short} で peering — 完了",
  "mail.ch4.done.body": `当社のトラフィックの {pct}% が {short} を通るようになり、{finance} さんが transit の数字を送ってくれました。会員宛てのトラフィックは近道を通り、
transit リンクには伸びしろができました。

断ってきた会員も、当社が大きくなれば応じてくれるかもしれません。まだ transit 経由の会員はポータルで確認できます。お見事です。`,
  "mail.ch4.retry.subject": "{name} にもう一度申し込みますか？",
  "mail.ch4.retry.body": `当社の外部トラフィックが {mbps} Mbps に達し、{name} が求めていた {min} Mbps を超えました。ポータル（{site}）から改めて
peering を申し込んでください。`,

  "hint.ix-apply": `ブラウザで {site} を開き、ポート ページで {speed} ポートを申し込みます。{dev} と、光モジュールもケーブルも挿さっていないポートを選びます（{iface} が空いています）。初期費用はその場で支払い、月額料金はポートの開通から始まります。エクスチェンジから LAN アドレスがメールで届き、cross-connect が手配されます。`,
  "hint.ix-patch": "DCIM で {panel} のあるラックを開き、空いているパネルポートをクリックして cross-connect {xc} をそこへ届けてもらいます（リモートハンズ、1〜2 営業日）。手元になければ、その間に LR の光モジュールとパッチケーブルを注文します。作業が終わったら実際に届いた場所を確認し、{dev} {iface} に光モジュールを挿してそのパネルポートへパッチします。翌朝ポートが開通します。",
  "hint.ix-rs": `{dev} では、.network ファイルで {iface} に {v4} と {v6} を設定します。bird.conf には、デフォルトルート、当社自身のプレフィックス（{prefix4}、{prefix6}）、/24 や /48 より長いものを拒否し、残りを受け入れるインポートフィルターを 2 つ（IPv4、IPv6）追加します。続いて BGP セッションを 4 つ：rs1 と rs2（AS{rsAsn}）に、それぞれアドレスファミリーごとに 1 つずつ、そのフィルターでインポートし、広報フィルターでエクスポートします。"birdc show protocols" で 4 つとも Established になるはずです。`,
  "hint.ix-bilateral": `{site} で メンバー を開き、少なくとも {target} 社に peering を申し込みます。オープンな会員は 2 営業日以内に承諾します。{selective} は選択的で、当社が大きくなるまでは断るかもしれません。承諾のメールには会員のアドレスが書かれているので、{dev} にアドレスファミリーごとに 1 つずつ、IX のインポートフィルター付きでセッションを追加します。`,
  "hint.ix-bilateral.selective": "{member}、選択的：断られるかもしれません",
  "hint.ix-localpref": `{dev} で "birdc show route for {prefix} all" を実行すると、会員のプレフィックスが 2 回表示されます。エクスチェンジからのものと、{upstream} の local-pref 200 が付いた transit からのものです。local preference が高い方が勝つので、両方の IX インポートフィルターで bgp_local_pref を 200 より上（たとえば 300）にして "birdc configure" を実行します。`,
  "hint.ix-share": `設定することはなく、見守るだけです。モニターでは {dev} {iface} が transit リンクの隣に表示され、比率は各リンクの多い方向で数えます。低いままなら、{site} でトラフィックがまだ transit 経由の会員を探して peering を申し込みます。`,
  "hint.ix-share.row": "  {member}：{status}",
  "hint.ix-share.rs": "route server 経由",
  "hint.ix-share.bilateral": "バイラテラルセッション",
  "hint.ix-share.pending": "申し込み中",
  "hint.ix-share.restrictive": "transit 経由：制限的ポリシーで peering しない",
  "hint.ix-share.declined": "transit 経由：お断り、{min} Mbps を求めている",
  "hint.ix-share.ask": "transit 経由：peering を申し込む",
  "hint.snippet.ix-apply": `ブラウザ：{site} → ポート
  ルーター  {dev}
  ポート    {iface}
  速度      {speed}
  → 申し込む`,
  "hint.snippet.ix-patch": `カタログ、{dc}：
  1 × SFP+-10G-LR
  1 × パッチケーブル SMF 3 m

DCIM：
  {panel} ポート {port}：{xc} をここへ
  光モジュール SFP+-10G-LR を {dev} {iface} へ
  ケーブル {dev} {iface} → {panel} ポート {port}（または {xc} が届いた場所）`,
  "hint.snippet.ix-rs": `# {dev}：/etc/systemd/network/50-{iface}.network
{network}

# {dev}：/etc/bird/bird.conf に追加
{bird}`,
  "hint.snippet.ix-bilateral": `ブラウザ：{site} → メンバー → 申し込む
{members, lines}

# {dev}：各会員が承諾したら /etc/bird/bird.conf に追加
{sessions}`,
  "hint.snippet.ix-localpref": `# {dev}：/etc/bird/bird.conf の IX フィルターを置き換え
{filters}

birdc show route for {prefix} all`,
  "hint.snippet.ix-share": `モニター：{dev} {iface}

{rows, lines}`,
  "cast.role.peeringCoordinator": "Peering コーディネーター",
};
