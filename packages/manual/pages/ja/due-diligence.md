---
title: デューデリジェンスとデータルーム
section: Business
order: 8
topics: due-diligence, data-room, acquisition
---
別のネットワークを買収する前に、何を買うのかを確かめます。売り手はブラウザーにデータルームを開設し、ルーターへの読み取り専用ログインを用意します。見つけた問題はどれも、支払うべき価格を下げる材料になります。例では買収対象を Kestrel Valley Internet（AS15623、`185.112.148.0/22` と `2a0b:7e40::/32`、ルーター `edge1.klm1` と `edge2.klm1`）とします。実際にはメールに書かれた名前を使ってください。

## データルーム {#the-data-room}

売り手のメールにデータルームのアドレス `dataroom.<相手のドメイン>` が書かれています。ブラウザーのブックマークにもあります。各セクションの内容は次のとおりです。

|セクション|内容|
|---|---|
|概要|会社、AS とアドレス空間、先月の売上・費用・利益|
|財務|12 か月分の売上と費用（transit、コロケーションと電力、人件費、その他）。古い月から順に表示|
|顧客|各顧客の ASN、プレフィックス、接続先のルーターとポート、契約番号、ポート、commit、単価、残り月数、未払い額|
|契約|上流 transit の契約：仕入先、契約番号、回線、commit、単価、期間、残り月数|
|ネットワーク|ネットワーク構成図とルーターのログイン|
|番号資源|会社が RIR に持つ ROA と route object|

## 相手のルーターにログインする {#logging-into-their-routers}

ルーターは vendor-x です。ターミナルからデューデリジェンス用のアカウントでログインします。

```text
$ ssh dd-audit@edge1.klm1
dd-audit@edge1> show bgp summary
```

このアカウントのログインクラスでは、show コマンド、`ping`、`traceroute` を実行できます。ルーターを変更する操作はすべて拒否されます。

```text
dd-audit@edge1> configure
error: permission denied
```

## 確認すべき点 {#what-to-look-for}

|問題|確認する場所|
|---|---|
|import フィルターのない顧客セッション|`show configuration protocols bgp group customers`：各 neighbor は、その顧客のプレフィックスだけを受け入れるポリシーを import しているはずです。`then accept` で終わるポリシーを import している neighbor は、顧客が送ってくる経路を何でも受け入れます|
|古い static 経路|`show configuration routing-options static`：解約した顧客向けの経路で、ネクストホップがどのインターフェースにもないもの。`show route 176.124.190.0/24 exact` を実行しても何も表示されません|
|ROA の欠落|番号資源：会社の各プレフィックスには、その AS の ROA があるべきです。ないと、RPKI unknown の経路を捨てるネットワークから到達できないことがあり、誰でもそのプレフィックスを起点にできてしまいます|
|上流が 1 社だけ|構成図と、両方のルーターの `show bgp summary`：transit セッションが 1 つなら、それが単一障害点です|
|期限切れ間近の契約|契約：上流契約の残り月数。期限が近ければ、価格の再交渉か transit がなくなるかのどちらかです|
|プレフィックス数の上限がない|`show configuration protocols bgp group customers`：`prefix-limit` がないと、顧客がフルテーブルを漏らしたときにルーターがあふれます|
|古い route object|番号資源：会社がもう使っていない、または広報していないプレフィックスの route object|
|未払いの請求書|顧客：請求したのに支払われていない売上|

すべての買収対象にすべての問題があるわけではありません。思い込まずに 1 つずつ確認してください。各所見をどこで見たかを書き留めておきましょう。デューデリジェンス報告で問われます。

## クロージングの後 {#after-closing}

取引が成立すると、ネットワークは自社のものになります。

- ルーターは自社の機器になります。自分のアカウントでログインでき（`ssh edge1.klm1`）、すべての権限があり、`configure` も使えます。
- 相手のサイトは [DCIM](app-dcim.md) にリモートのデータセンターとして現れます。2 台のルーターはそのラックにあり、各顧客と上流は cross-connect でつながっています。そこでの作業は[リモートハンズ](remote-hands.md)で行います。
- 会社のアドレス空間、ROA、route object は [RIR ポータル](registry.md)の自社アカウントに移り、AS は「AS 番号（ASN）」の欄に表示されます。

その後は移行です。[local-as](vx-local-as.md) で顧客のセッションを自社の AS に移し、相手のプレフィックスを自社の AS から広報し、ROA と route object を直します。

## 旧 AS を返却する {#returning-the-old-as}

RIR ポータルの「番号資源」セクションには、保有している ASN が一覧で表示されます。買収した AS には「レジストリに返却」ボタンがあります。AS がまだ使われている間は、レジストリは返却を断ります。

- まだ route object や ROA から参照されている：先に削除してください。
- その AS で動いているルーター（`routing-options autonomous-system` がその AS のもの、または protocol の大半がその AS を使う BIRD ルーター）に確立した BGP セッションがある。
- ネットワーク上のどこかのルーターが、その AS を起点とする経路を持っている。

顧客セッションに旧 AS で設定した `local-as` は数えません。返却した後も、顧客はその AS とセッションを張り続けられます。
