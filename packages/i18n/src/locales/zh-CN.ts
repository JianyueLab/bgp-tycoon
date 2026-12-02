import type { Messages } from "./en.ts";
import { businessMail } from "./zh-CN/business-mail.ts";
import { errors } from "./zh-CN/errors.ts";
import { faults, tickets } from "./zh-CN/faults.ts";
import { hints } from "./zh-CN/hints.ts";
import { ledger } from "./zh-CN/ledger.ts";
import { m3Mail } from "./zh-CN/m3-mail.ts";
import { monitor } from "./zh-CN/monitor.ts";
import { okr } from "./zh-CN/okr.ts";
import { openPlayMail } from "./zh-CN/open-play-mail.ts";
import { senders } from "./zh-CN/senders.ts";
import { systemMail } from "./zh-CN/system-mail.ts";
import { uiApps } from "./zh-CN/ui-apps.ts";
import { uiShell } from "./zh-CN/ui-shell.ts";

const common = {
  "common.day": "第 {day} 天",
  "common.verbatim": "{text}",
} as const;

const settings = {
  "settings.display": "显示",
  "settings.scale": "缩放",
  "settings.fontSize": "字号",
  "settings.px": "px",
  "settings.language": "语言",
  "settings.languageLabel": "语言",
} as const;

const manual = {
  "manual.fallback": "本页尚未翻译，以下显示英文原文。",
} as const;

/** M1–M2 story mail (game `mail.ts`). */
const storyMail = {
  "mail.welcome.subject": "欢迎加入 {company}",
  "mail.welcome.body": `欢迎加入！

你负责运营我们的第一台路由器 {host}，它位于 city1 数据中心。我们的资源：

  AS 号：        AS{asn}
  IPv4 前缀：    {prefix4}
  IPv6 前缀：    {prefix6}

上游 A（AS{upAsn}）已经接到 {host} 的 {iface} 上；他们的开通邮件里有链路地址，
应该已经在你的收件箱里了。

第一项任务：与上游 A 建立 IPv4 和 IPv6 的 BGP（边界网关协议）会话，并向他们宣告我们的两个前缀。
打开终端，运行 "ssh {host}"。接口配置在 /etc/systemd/network/*.network
（用 "networkctl reload" 生效）；BGP 配置在 /etc/bird/bird.conf（用 "birdc configure" 生效）。
"birdc show protocols" 和 "birdc show route" 可以告诉你进展如何。

每天都在花钱（机柜、transit），所以别拖太久。

Dana`,
  "mail.provisioning.subject": "您的 transit 端口已就绪（AS{asn}）",
  "mail.provisioning.body": `您好：

您在上游 {label} 的 transit（上游互联网接入）端口已在您的 {iface} 上开通。BGP 参数如下：

            IPv4               IPv6
  互联网段  {link4} {link6}
  您方      {you4} {you6}
  我方      {us4} {us6}

  我方 AS：  AS{asn}
  您方 AS：  AS{playerAsn}

请为每个地址族各建立一个 BGP 会话。我们接受您发来的 {prefix4} 和 {prefix6}，并向您发送
full table（完整路由表）。

上游 {label} 开通部`,
  "mail.tracerouteAsk.subject": "回复：欢迎 — 会话已建立",
  "mail.tracerouteAsk.body": `干得好：上游 A 那边显示两个会话都是 Established，也收到了我们的前缀。

现在证明我们能经由他们访问互联网：在 {host} 上运行

  traceroute {target}

确认它能一路到达目的地。

Dana`,
  "mail.tracerouteDone.subject": "回复：欢迎 — 我们上网了",
  "mail.tracerouteDone.body": `traceroute 通了。我们接入互联网了！

只有一个上游的话，一处故障就会导致中断，所以我又订了第二个。上游 B 明天会把它接到
{iface} 上，并把参数发邮件给你。

Dana`,
  "mail.secondUpstream.subject": "第二个上游：优选 B",
  "mail.secondUpstream.body": `上游 B（AS{asn}）已经接到 {iface} 上了；他们的开通邮件里有地址。

和 B 建立 IPv4 和 IPv6 两个会话，A 保持运行。B 每兆比特更便宜，所以只要 B 正常，
我希望出站流量都从 B 走：让来自 B 的路由的 local preference 高于来自 A 的路由
（在 import 过滤器中设置 bgp_local_pref）。例如，{probe} 应该经由 B 出去。

Dana`,
  "mail.finished.subject": "回复：第二个上游：优选 B",
  "mail.finished.body": `两个上游都已建立，出站流量优选 B。如果 B 故障，我们会自动回落到 A。

我们的网络算是站稳了。明天：第二台路由器，这样就不会一台设备挂掉全网瘫痪。

谢谢！
Dana`,
  "mail.secondRouter.subject": "第二台路由器：r2",
  "mail.secondRouter.body": `现在所有流量还都经过一台设备。我们在同一数据中心的另一个机柜里加一台路由器 r2。

1. 在产品目录中订购：一台 r-small，若干 SFP+-10G-LR optic（光模块；r1–r2 链路两端各一个，
   再给 r2 的 eth2 一个，上游 B 之后会迁到那里），以及几根单模跳线。
2. 到货后（3 个工作日），打开 DCIM：把它以 "r2" 的名字装进 Rack 2，一个 PSU 接 PDU A，
   另一个接 PDU B，插好 optic，再经由配线架把 r1 eth3 接到 r2 eth3
   （Rack 1 的 p1，Rack 2 的 p2）。

需要的话，手册里有关于 optic、配线架和供电的页面。

Dana`,
  "mail.r2Racked.subject": "回复：第二台路由器：r2",
  "mail.r2Racked.body": `r2 已上架、双路供电，到 r1 的链路也亮了。现在把两台路由器组成一张网络：

- 给 r2 配一个 loopback（203.0.113.2/32, 2001:db8:100::2/128），并给 r1–r2 链路配地址（例如 10.0.12.0/31）。
- 在 r1 和 r2 之间通过 eth3 运行 OSPF，loopback 作为 stub 接口。
- 在两个 loopback 之间运行 iBGP（AS{asn}）："source address" 设为本地 loopback，并配置
  "next hop self"，让每台路由器都能到达对方的上游。

在终端里可以用 "ssh r2.city1"；"birdc show ospf neighbors" 和 "birdc show protocols" 会告诉你结果。

Dana`,
  "mail.moveB.subject": "回复：第二台路由器：r2 — 迁移上游 B",
  "mail.moveB.body": `OSPF 和 iBGP 都已建立。最后一步：上游 B 应该接到 r2 上，这样 r1 挂了也不会同时失去两个上游。

我已经请数据中心把 B 的 cross-connect 迁到 Rack 2 配线架 p2 的端口 1（远程协助，预计第
{due} 天完成）。用跳线把 p2 端口 1 接到 r2 eth2，把 eth2 的地址和 B 的会话从 r1 移到 r2，并继续
优选 B（local-pref），对 r1 配置 next hop self。当从 r1 发往 {probe} 的流量经由 r2 和 B 出去时，就大功告成了。

Dana`,
  "mail.maintenanceNotice.subject": "计划维护：PDU 供电路 A，第 {day} 天",
  "mail.maintenanceNotice.body": `您好：

第 {day} 天我们将检修 Rack 1 和 Rack 2 中供电路 A 的 PDU。供电路 A 将全天断电。
有电源接在供电路 B 上的设备会继续运行；只接供电路 A 的设备将会断电。

City1 数据中心 NOC`,
  "mail.maintenanceDone.subject": "回复：计划维护：PDU 供电路 A — 已完成",
  "mail.maintenanceDone.body": `您好：

供电路 A 的维护已完成，现已恢复供电。

City1 数据中心 NOC`,
  "mail.m2Finished.hitSubject": "PDU 维护导致路由器宕机",
  "mail.m2Finished.hitBody": `供电路 A 的维护让 {hit, list} 离线了一整天：{n, plural, one {它只接了供电路 A} other {它们只接了供电路 A}}。
到 DCIM 里检查一下 PSU，确保两路供电都用上 —— 下次维护就应该毫无影响了。

Dana`,
  "mail.m2Finished.subject": "两台路由器、两路供电、两个上游",
  "mail.m2Finished.body": `供电路 A 的维护顺利结束，没有一点波动：每台路由器都靠供电路 B 保持在线。

两台路由器分处两个机柜，都是双路供电，各自连着一个上游。干得漂亮。

Dana`,
} as const;

/** zh-CN catalogue; a missing key falls back to `en`. */
export const messages: Partial<Messages> = {
  ...common,
  ...settings,
  ...manual,
  ...storyMail,
  ...businessMail,
  ...m3Mail,
  ...openPlayMail,
  ...systemMail,
  ...faults,
  ...tickets,
  ...ledger,
  ...okr,
  ...monitor,
  ...hints,
  ...uiShell,
  ...uiApps,
  ...senders,
  ...errors,
};
