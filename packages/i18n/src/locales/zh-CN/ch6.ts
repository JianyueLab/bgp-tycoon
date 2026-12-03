import type { ch6 as en } from "../en/ch6.ts";

/** 第 6 章「第二座城市」：剧情邮件、引导模式提示与长途电路中断（game `city/story.ts`、`city/hints.ts`）。 */
export const ch6: { readonly [K in keyof typeof en]: string } = {
  "mail.ch6.budget.subject": "{city} 的预算",
  "mail.ch6.budget.body": `你好：

{cto} 希望我们进驻 {city}。在任何客户付钱之前，我们每月的成本是：

  {upstream} 的 transit（上游互联网接入，commit）：  {transit, money}
  10G 长途电路，最便宜：                            {cheap, money}
  10G 长途电路，最贵：                              {dear, money}

我按每月 {budget, money} 做了预算：transit commit，加上两家不同运营商的两条电路，以备需要。一条电路更便宜；够不够用，
由你和 {cto} 决定。初装费和远程协助工单另计，一次性支付。`,
  "mail.ch6.lead.subject": "两座城市的一单生意：{name}",
  "mail.ch6.lead.body": `你好！

大单来了：{name} 在本地和 {city} 都有办公室，希望两地都从我们这里接入互联网：{home} 一条电路，{dc} 一条，两条用同一个
AS。任何一座城市断了，另一座必须扛住。他们的 IT 在电话里说了四次「dual-homed（双归属）」。

大约 {mbps} Mbps。询价已经在你的收件箱里了。这单可别丢了！`,
  "mail.ch6.relead.subject": "{name} 仍然有兴趣",
  "mail.ch6.relead.body": `你好！

{name} 上次没有签约，但仍然想在两座城市都接入。他们重新发来了询价：这次请给一个合理的报价。`,
  "mail.ch6.start.subject": "我们的第二座城市：{city}",
  "mail.ch6.start.body": `我们要在 {city} 开设站点，离这里 {km} km。我们在 {dc} 有两个机柜（{racks, list}），但那里没有员工：
所有现场操作都要提远程协助工单。

计划如下：

1. 把一台路由器运到 {dc}，让远程协助上架并通电。就叫它 {router}。
2. 向运营商订购一条连接两个数据中心的长途电路。
3. 在电路上运行 OSPF 和 iBGP。
4. 开通 {city} 的 transit 上游。
5. 为 {name} 交付两条线路（详情请找 {sales}）。
6. 决定两座城市之间的流量从哪里进出我们的网络。

{finance} 已经发来预算。先从路由器开始，后续我会继续写信。`,
  "mail.ch6.circuit.subject": "Re: 我们的第二座城市：{city} — 长途电路",
  "mail.ch6.circuit.body": `{router} 已在 {dc} 上架。接下来是两座城市之间的电路。三家运营商有售，各走各的光纤路由：

{rows, lines}

直达路由贵而快，绕远的路由便宜而慢。交付周期很长，所以现在就下单。再向另一家运营商订一条走不同路由的电路，
一根光纤被挖断时骨干网仍然在线；起步一条电路就够了。`,
  "mail.ch6.circuit.row": "  {carrier}（{short}）：{km} km，{rtt} ms，10G 每月 {monthly, money}，{days} 个工作日",
  "mail.ch6.core.subject": "Re: 我们的第二座城市：{city} — 骨干网",
  "mail.ch6.core.body": `电路 {circuit} 已下单，运营商将在第 {due} 天交付。它的 cross-connect（交叉连接）已经在两边的 meet-me room 里：
本地是 {xcA}，第二座城市是 {xcB}。现在就用 LR 光模块（optic）把两端都接好，这样运营商交付当天链路就会起来。

然后在电路上为环回地址运行 OSPF，开销要高于城内链路；并在 {router} 与本地路由器之间建立 iBGP：每台有上游的路由器
都需要和它建一个会话。`,
  "mail.ch6.upstream.subject": "Re: 我们的第二座城市 — {upstream}",
  "mail.ch6.upstream.body": `骨干网已经起来了。接下来是 {upstream}：他们的端口是 {panel} 端口 1 上的 cross-connect {xc}。把它接到 {router}
（远程协助），配置他们邮件中的地址，并与 AS{asn} 建立 BGP，通告我们的前缀。端口起来后的第一个早上开始计费。`,
  "mail.ch6.dual.subject": "Re: 我们的第二座城市 — {name} 的两条线路",
  "mail.ch6.dual.body": `{dc} 已经有流量了。现在轮到 {name}（AS{asn}）：签约后发出两份 LOA。两条电路，每座城市一条：

  {home}：{xcA}，我方 {oursA}，对方 {peerA}
  {dc}：{xcB}，我方 {oursB}，对方 {peerB}

每条线路每个地址族一个 BGP 会话，两边都用常规的导入过滤器，并把 AS{asn} 加入我们的 as-set。两座城市各有一台路由器
收到他们的前缀，这一步就完成了。`,
  "mail.ch6.potato.subject": "Re: 我们的第二座城市 — hot potato 还是 cold potato",
  "mail.ch6.potato.body": `{name} 已在两座城市上线。最后一个设计问题：流量从哪里离开我们的网络？

- Hot potato（热土豆）：每座城市尽快把流量交给本地上游。骨干网负载很小；{upstream} 承载 {city} 的流量。
- Cold potato（冷土豆）：所有流量从一座城市的上游离开，其余流量经骨干网拉过去。用 MED 让 {name} 也这样走，
  把流量送进那座城市的线路。

local-pref 决定我们的路由器从哪里出；MED 告诉 {name} 该用哪条线路。选一种，我会检查路由器。`,
  "mail.ch6.drill.subject": "Re: 我们的第二座城市 — 准备好应对中断了吗？",
  "mail.ch6.drill.body": `检查过了：我们运行的是 {potato, select, hot {hot potato：每座城市从本地上游离开} other {cold potato：所有流量从一座城市离开，{name} 通过 MED 跟随}}。

我们有 {circuits, plural, one {一条长途电路} other {# 条长途电路}}。运营商提醒本月沿线有道路施工。如果光纤被挖断，在运营商熔接修复之前，
{name} 必须从任何地方都可达。请盯紧。`,
  "mail.ch6.cut.subject": "电路 {circuit} 中断",
  "mail.ch6.cut.body": `{circuit} 今早断了：两端都无光。{carrier} 还什么都没说。

向 {carrier}（{short}）提一张供应商工单：他们知道后会在 SLA 内熔接修复，没人告诉他们就要晚得多。同时检查 {name}
是否仍能从每个上游到达。`,
  "mail.ch6.failed.subject": "Re: 我们的第二座城市 — {name} 断了",
  "mail.ch6.failed.body": `电路恢复了，但中断期间 {name} 并非从任何地方都可达。而这正是他们付钱买的。找出缺了哪条路径（某条线路上的会话、
一条通告、一个过滤器），然后修好它。

运营商预计第 {day} 天前后还有施工。`,
  "mail.ch6.done.subject": "Re: 我们的第二座城市：{city} — 完成",
  "mail.ch6.done.body": `光纤已熔接，{name} 毫无察觉。{mode, select, backbone {第二条电路全程承载骨干网：流量一直留在我们的网络里。} other {骨干网断开后，每座城市的上游各自承载本地线路：互联网绕了远路，但一切正常。}}

我们现在是一张双城网络，运行 {potato, select, hot {hot} other {cold}} potato。{finance} 会想看数字。干得漂亮。`,
  "mail.ch6.finance.subject": "{city}：第一批数字",
  "mail.ch6.finance.body": `你好：

{name} 为两条电路付费，我们在一次光纤中断中保住了它们。我们现在租用 {circuits, plural, one {一条长途电路} other {# 条长途电路}}。
{mode, select, backbone {第二条电路这个月物有所值。} other {一条电路加上每座城市的 transit 就够用了；等我们负担得起，第二条电路仍在我的清单上。}}`,
  "mail.enquiry.dual": "{a} 和 {b}，每处一条电路（dual-homed）",
  "fault.cause.longhaul-cut": "电路 {circuit} 光纤中断：施工挖断了我们的光缆。我们已熔接光纤，电路测试正常。",

  "hint.city-gear": `在产品目录中选择 {dc} 作为目的地，订购一台 r-small、LR 光模块和跳线（3 个工作日）。然后在 DCIM 中选择 {dc}：先把 {router} 安装到 {rack}；那里的每个操作都是一张远程协助工单。收到完工邮件后，再订购两路电源，分别接 A、B 供电路。每十个工单就有一个出错：继续之前先在 DCIM 中检查。`,
  "hint.snippet.city-gear": `产品目录，{dc}：
  1 × r-small
  4 × SFP+-10G-LR
  4 × 跳线 SMF 3 m

DCIM，{dc}（远程协助，每项一张工单）：
  把 {router} 安装到 {rack}，U20
  然后：{router} PSU 1 → 供电路 A，PSU 2 → 供电路 B`,
  "hint.city-circuit": `每家运营商的门户都在浏览器书签里。订购一条连接 {home} 与 {dc} 的 10G 电路：初装费立即支付，交付后开始计费。运营商会发来订单邮件和每一端的 LOA，写明 cross-connect 和占用的配线架端口。要有冗余，就再向另一家运营商订一条。`,
  "hint.city-circuit.row": "  {site}：{carrier}，{km} km，{rtt} ms，每月 {monthly, money}，{days} 个工作日",
  "hint.snippet.city-circuit": `浏览器 → 运营商门户 → 下单 → 10G
{rows, lines}`,
  "hint.city-core": `用 LR 光模块把本地的 {home} {homePort} 和第二座城市的 {router} {cityPort}（远程协助）接到电路的配线架端口。两端各配一个 /31 地址，在 {router} 上配置环回地址，在电路上以开销 100 运行 OSPF，并在 {router} 与每台本地路由器的环回地址之间添加 iBGP 会话。运营商交付电路后，"birdc show ospf neighbors" 会显示 Full。`,
  "hint.snippet.city-core": `DCIM：
  光模块 SFP+-10G-LR 插入 {home} {homePort}，跳线 {home} {homePort} → {panelA}
  {dc}（远程协助）：光模块 SFP+-10G-LR 插入 {router} {cityPort}，跳线 {router} {cityPort} → {panelB}

{homeNet}

# {home}：在 /etc/bird/bird.conf 中 protocol ospf 的 area 0 里
{homeOspf}

{homeIbgp}

{cityFiles}`,
  "hint.city-upstream": `{upstream} 的端口在 {panel} 端口 1 上等着。让远程协助把 LR 光模块插入 {router} {iface} 并接到那个端口。然后用他们邮件中的地址写一个 .network 文件，再与 AS{asn} 建两个 BGP 会话（每个地址族一个），导出用我们的 announce 过滤器。{router} 上的 "birdc show protocols" 应显示两个都是 Established。`,
  "hint.snippet.city-upstream": `DCIM，{dc}（远程协助）：
  光模块 SFP+-10G-LR 插入 {router} {iface}，跳线 {router} {iface} → {panel} 端口 1

{network}

{sessions}`,
  "hint.city-dual": `给 {name} 的询价一个合理报价；签约后，邮件操作会发出两份 LOA。把每个 cross-connect 订到各自数据中心的空闲配线架端口并接好：本地接 {home}，第二座城市接 {router}（远程协助）。把 AS{asn} 加入我们的 as-set，在每条线路上为每个地址族配置一个会话，并把他们的前缀加入每台路由器的 announce 过滤器。`,
  "hint.snippet.city-dual": `邮件：给 {name} 报价，签约后发出 LOA
DCIM：把 {xcA}（本地）和 {xcB}（第二座城市）送到空闲配线架端口
  光模块 SFP+-10G-LR 插入 {home} {homePort} 和 {router} eth2，各自接到对应 cross-connect 实际落地的端口
RIR 门户：把 AS{asn} 加入 {asSet}

{homeFiles}

{cityFiles}

# 每台路由器：在 /etc/bird/bird.conf 中替换 filter announce
{announce}`,
  "hint.city-potato": `在 {router} 上运行 "birdc show route for {probe} all"，看看现在从哪里出去。Hot potato：给 {upstream} 的会话设置与本地首选上游相同的 local-pref，让每座城市从本地出去。Cold potato：{upstream} 保持 local-pref 100，让第二座城市经本地出去，并且导出给 {name} 的路由在本地线路上的 MED 低于第二座城市的线路。`,
  "hint.snippet.city-potato": `Hot potato
# {router}：在 /etc/bird/bird.conf 中替换 {upstream} 的会话
{hot}

Cold potato
# {home}：在 /etc/bird/bird.conf 中 protocol bgp {homeSession} 之前
{near}
# 然后在 protocol bgp {homeSession} 中：export filter med_near;
# {router}：在 /etc/bird/bird.conf 中 protocol bgp {citySession} 之前
{far}
# 然后在 protocol bgp {citySession} 中：export filter med_far;

birdc show route for {probe} all`,
  "hint.city-drill": `电路被挖断时，看看还剩下什么：哪些会话断了，哪些路由变了，{name} 的前缀是否仍在两座城市都有通告。立刻向 {carrier} 提供应商工单：熔接要等工单。下次有另一家运营商的第二条电路，骨干网就能保持在线。`,
  "hint.snippet.city-drill": `# 在 {home} 和 {router} 上
birdc show protocols
birdc show route for {probe} all
birdc show route for {prefix} all

工单 → 供应商工单 → {carrier}："Circuit {circuit} down, loss of light at both ends"
可选：浏览器 → {site} → 下单（第二条不同路由的电路）`,
};
