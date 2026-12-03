---
title: ウォークスルー - ハイジャックに対応する
section: Business
order: 6
topics: tutorial-incident, hijack-response, post-incident-review
---
いつかは誰かが、自社や顧客のアドレス空間を権限なしに広告します。このウォークスルーは第 5 章をたどります。顧客のプレフィックスのハイジャックと route leak（経路漏洩）が、同じ不注意な上流（upstream）から同時に届きます。何が起きているかを確認し、ROA（経路の発信元を認可する署名）を作成し、経路の発信元検証を有効にし、上流にフィルターを直してもらい、import limit を加え、最後にポストインシデントレビューを書きます。例では AS207257、上流 BIT（AS25834）、顧客 Brightlane Hosting（AS197678、`198.19.1.0/24`）を使います。実際には自社に届いたメールの名前、アドレス、時刻を使ってください。概念は [RPKI](rpki.md) と [route leak](leaks.md) を参照してください。

## 1. ハイジャックを確認する {#1-confirm-the-hijack}

推測せず、ルーターが実際にどうしているかを見ます。顧客のアドレスの 1 つへ traceroute し、BIRD にどの経路を使っているかを尋ねます。

```text
root@br1:~# traceroute 198.19.1.1
traceroute to 198.19.1.1 (198.19.1.1), 30 hops max, 60 byte packets
 1  212.103.28.48 (212.103.28.48)  0.969 ms  0.957 ms  0.985 ms
 2  212.103.254.1 (212.103.254.1)  5.993 ms  6.100 ms  6.237 ms
 3  212.103.254.5 (212.103.254.5)  11.246 ms  11.224 ms  11.279 ms
 4  * * *
root@br1:~# birdc show route for 198.19.1.1 all
BIRD 2.15 ready.
Table master4:
198.19.1.0/25        unicast [bit 00:00:00] * (100) [AS146614?]
	via 212.103.28.48 on eth1
	Type: BGP univ
	BGP.origin: Incomplete
	BGP.as_path: 25834 146614
	BGP.next_hop: 212.103.28.48
	BGP.local_pref: 100
```

顧客宛てのトラフィックが顧客ではなく BIT へ出ていき、そこで消えています。勝っている経路は顧客の `/24` より細かい `198.19.1.0/25` で、AS146614 が発信しています。ハイジャックです。最長一致はどの BGP の優先度よりも強いので、local-pref では解決できません。`birdc show protocols all bit` にはもう 1 つの症状が出ます。BIT から import した経路がいつもよりずっと多く、その AS パスは BIT ともう一方の上流との間にあるネットワークを通っています。これが leak です。

## 2. すべてのプレフィックスに ROA を作る {#2-roas-for-every-prefix}

ルーターがハイジャックを捨てられるのは、そのプレフィックスを誰が発信してよいかを ROA が示している場合だけです。RIR ポータル（[ブラウザ](app-browser.md)）の **ROA** タブで、広告しているすべてのプレフィックスに 1 つずつ作成します。

|プレフィックス|max length|発信元|
|---|---|---|
|`185.232.112.0/24`|24|AS207257|
|`2a0e:b7c0:100::/48`|48|AS207257|
|`198.19.1.0/24`|24|AS197678|
|`2a0e:46c0:c001::/48`|48|AS197678|

顧客のアドレス空間はプロバイダー独立ですが、自社はそのスポンサー LIR です。顧客の ROA は顧客の AS を発信元として自社が署名し、ポータルでは顧客がメンテナーとして表示されます。max length はプレフィックス長と同じにしてください。`198.19.1.0/24` の ROA を `/25` まで許すと、ハイジャッカーが顧客の AS を詐称した瞬間にその `/25` が valid になります。発信元を間違えるのはさらに悪く、上流はすぐにそのプレフィックスを捨てます。

RPKI キャッシュは翌朝に ROA を公開します。

## 3. RPKI と ROV {#3-rpki-and-rov}

経路の発信元検証（ROV）とは、eBGP で届くすべての経路を ROA と照合し、invalid な経路を拒否することです。上流はそれぞれ公開の RPKI キャッシュを運用しており、CTO のメールに一覧があります。各ルーターには自分の上流のキャッシュを設定します。別のルーターの奥にあるキャッシュからは送信元が社内リンクのアドレスに見え、応答できません。そのうえで、上流、顧客、ピアを問わず、すべての eBGP セッションで検証します。

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki_bit {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}

filter announce { if source = RTS_STATIC then accept; if net ~ [ 198.19.1.0/24 ] then accept; reject; }

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID; export filter announce; };
}

protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID && (net ~ [ 198.19.1.0/24 ]); export all; };
}
```

すでにある import フィルターには、最初の文として `if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;` を加えます（IPv6 チャンネルでは `r6`）。`birdc show protocols` でキャッシュが `up` かつ `Established` になり、顧客の ROA が公開されると、ハイジャックはテーブルではなく `birdc show route filtered` に現れます。誰も署名していない経路は unknown で、そのまま通ります。vendor-x ルーターは [vendor-x の経路検証](vx-rpki.md) を参照してください。詳細は [BIRD の RPKI](bird-rpki.md) にあります。

## 4. 上流へのチケット {#4-tickets-with-the-upstream}

これで自社のルーターは安全ですが、上流はまだ顧客からのハイジャックを受け入れ、インターネットの残りに渡しています。それを直せるのは上流だけです。[チケット](app-tickets.md) の **仕入先チケット** で、その NOC にチケットを起票します。誰が何を、いつから広告しているか、なぜ誤りか（RPKI invalid）、何をしてほしいか（その顧客のセッションにフィルターをかける）を書きます。上流は自社のチケットを一度に 1 件ずつ扱うので、leak は 1 件目に回答が来てから 2 件目として起票します。相手側の障害でなかったチケットには手数料がかかるので、まず確認してください。

両方が直ると、上流はそれぞれの問題の開始と終了を記した障害報告（RFO）を送ってきます。レビューのために取っておいてください。

## 5. import limit {#5-import-limits}

漏洩したネットワークが上流にしたことは、自社の顧客やピアの誰かが自社にすることもありえます。import limit は、急に本来よりはるかに多くの経路を送ってきたセッションを止めます。顧客とピアのすべてのチャンネルに設定します。今そのセッションが送っている数より多く、full table より少なくし、動作はセッションを block、restart、disable するものにします。上流には設定しません。上流は full table を送ってきます。

```bird unsupported
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; import limit 10 action block; };
}
```

ルーターが import limit に対応していない間は、第 5 章はこのステップを飛ばします。

## 任意: more-specific で対抗する {#optional-compete-with-the-more-specifics}

ROA がキャッシュに届くまでの間、同じ more-specific を顧客に向けて自社でも広告できます。自社のルーターは自社の経路を優先し、両方を受け取ったネットワークには選択肢ができます。

```bird
protocol static compete4 {
  ipv4;
  route 198.19.1.0/25 via 10.255.1.1;
  route 198.19.1.128/25 via 10.255.1.1;
}
```

これは緊急措置です。上流はこの広告を捨てるかもしれません（自社の IRR と ROA のデータはこれをカバーしていません）。ハイジャックが直ったら必ず取り下げてください。protocol を削除して `birdc configure` を実行します。広告が残っている間、CTO はインシデントを閉じません。

## 6. ポストインシデントレビュー {#6-the-post-incident-review}

RFO が届くと、CTO がレビューを依頼してきます。メールの下にある 4 つの部分からなるフォームです。

- **原因**：実際に原因だったものだけにチェックを入れます。
- **タイムライン**：ハイジャックと leak が始まり、終わった日と時刻を RFO から記入します。正しい日で 30 分以内なら満点です。
- **実施したこと**：実際に行ったことだけを選びます。飛ばしたステップを行ったと書くのは、行ったステップを書き忘れるのと同じだけ減点されます。
- **改善すること**：防げたこと、もっと早く気づけたこと。検証を弱める案は減点されます。

CTO はすぐに評価（A から D）を付け、財務責任者がインシデントの費用を伝えます。よいレビューは顧客からの評判を高め、まずいレビューは評判を下げます。
