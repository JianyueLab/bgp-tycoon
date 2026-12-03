---
title: 顧客の開通
section: Business
order: 2
topics: provisioning, loa, customer
---
顧客が契約したら、納期までにポートを開通させます。[チケット](app-tickets.md) の開通チケットに、以下の手順のチェックリストが表示されます。

## 1. LOA を送る {#1-send-the-loa}

LOA（接続委任状）は、顧客の回線を受け入れることをデータセンターに伝える書面です。顧客の契約締結メールで **LOA をデータセンターへ送付** をクリックします。データセンターから、回線が cross-connect `xc-cust-<id>` として meet-me room（事業者間接続室）に届いており、まだあなたには引き込まれていないと返信が来ます。

## 2. cross-connect を発注する {#2-order-the-cross-connect}

[DCIM](app-dcim.md) でパッチパネルのあるラックを開き、空いているパネルポートをクリックして **xc-cust-… をここへ引き込む** をクリックします。これは [リモートハンズ](remote-hands.md) 作業で、$150、1〜2 営業日で完了します。その間、チケットはデータセンター待ちになります。技術者が cross-connect を 1 ポートずれた位置に引き込むことがあるため、作業完了後に実際の引き込み先を確認してください。接続テーブルの下の cross-connect 一覧に表示されます。

## 3. ケーブルをつなぐ {#3-cable-it}

空いているルーターのポートに光モジュール（optic）を挿し、そのポートを cross-connect が引き込まれたパネルポートにパッチします。光モジュールやパッチケーブルの残りがなければ、早めに [カタログ](app-catalogue.md) で発注してください。[ケーブル配線](dc-cabling.md) を参照してください。リンクがアップすると、顧客から BGP の詳細（リンクアドレス、AS 番号、プレフィックス）がメールで届きます。

## 4. IRR データを確認する {#4-check-its-irr-data}

RIR ポータル（[ブラウザ](app-browser.md)）では、顧客の route object が、その顧客をメンテナーとして表示されています。顧客のアドレス空間にはまだ ROA がありません。自社がその顧客のスポンサー LIR なので、顧客の AS を発信元として自社で作成します（[ウォークスルー - ハイジャックに対応する](incident-response.md#2-roas-for-every-prefix) を参照）。顧客の AS 番号を自社の as-set に追加してください。上流は、発信元が自社の as-set に含まれる場合にだけ顧客のプレフィックスを受け入れます。[RIR と IRR](registry.md#irr-objects) を参照してください。

## 5. セッションを設定する {#5-configure-the-sessions}

ルーターで、ポートに自社側のリンクアドレスを付けます。

```networkd 40-eth4.network
[Match]
Name=eth4

[Network]
Address=10.255.1.0/31
Address=fd00:c:1::/127
```

次に、アドレスファミリーごとに BGP セッションを 1 つずつ追加します。**インポートは顧客自身のプレフィックスに限定し**、自社の経路を送ります。

```bird
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; };
}

protocol bgp cust_brightlane6 {
  local as 207257;
  neighbor fd00:c:1::1 as 197678;
  ipv6 { import where net ~ [ 2a0e:46c0:c001::/48 ]; export all; };
}
```

最後に、顧客のプレフィックスを上流に広報します。上流へのエクスポートフィルターが自社の static 経路しか受け入れていない場合は、顧客のプレフィックスを追加します。

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 198.19.1.0/24 ] then accept;
  if net ~ [ 2a0e:46c0:c001::/48 ] then accept;
  reject;
}
```

`networkctl reload` と `birdc configure` を実行し、`birdc show protocols` と `birdc show route protocol cust_brightlane` で確認します。

## 稼働 {#live}

顧客とのセッションが Established になり、両方のプレフィックスを受信した時点で、サービスは開通したとみなされます。その日から課金が始まり、チケットは解決します。チケットにはインポートフィルターが設定されているかどうかが記録されます。翌朝、顧客からメールで確認が届きます。期日どおりに開通させれば評判が上がります。

ゲームは、顧客のものではないプレフィックスをインポートポリシーに提示してフィルターを確認します。それを受け入れるセッションには実質的なフィルターがなく、遅かれ早かれ顧客がそこから経路を漏らします。[route leak](leaks.md) を参照してください。

納期を過ぎると、営業日ごとに契約の遅延ペナルティがかかり、評判も下がります。20 営業日遅れると顧客は解約します。契約は終了し、チケットは閉じられ、評判がもう一度下がります。[見積もりと契約](sales.md#signing) を参照してください。
