/** Guided-mode hints, level 1 (game `hints.ts`); levels 2 and 3 are manual links and configuration. */
export const hints = {
  "hint.upstream-a": `{r1} 上分两步：先配地址，再配 BGP。把 {upstream} 邮件里的 "You" 地址写进 {iface} 的 .network 文件，然后运行 "networkctl reload"。接着在 bird.conf 中宣告我们的两个前缀（静态 blackhole 路由加一个 export 过滤器），并为每个地址族各建一个 BGP 会话，邻居是 "Us" 地址，AS{asn}。用 "birdc configure" 生效，再观察 "birdc show protocols"，直到两个会话都显示 Established。`,
  "hint.traceroute": `无需配置：登录 {r1}，对邮件里的地址运行 traceroute。如果停在第一跳，检查 "birdc show route for {target}" —— 这条路由应该来自 {proto}。`,
  "hint.prefer-b": `和 {first} 一样，在 {iface} 上：一个写有 {short} 地址的 .network 文件，再加两个 BGP 会话。要优选 {short}，就在它的 import 过滤器里把 bgp_local_pref 设得比默认的 100 高；local preference 最高者胜出。用 "birdc show route for {probe} all" 检查。`,
  "hint.r2-order": "先下单，再等到货邮件（3 个工作日；点“结束今天”）。在 DCIM 中把 {r2} 从库存拖进机柜 {rack2}，点击每个 PSU 分别选择供电路 A 和供电路 B，点击 {r1} eth3、{r2} eth3 和 {r2} eth2 插入 LR 光模块，然后拖线：{r1} eth3 → {p1}，{p1} → {p2}（相同端口号），{p2} → {r2} eth3。",
  "hint.r2-core": `{r2} 上：一个 loopback 的 .network 文件和 eth3 的地址；{r1} 上配置 eth3 的另一端。然后在两台路由器上都通过 eth3 运行 OSPF（loopback 作为 stub 接口），让彼此学到对方的 loopback，并在两个 loopback 之间建立 iBGP 会话，配置 "source address" 和 "next hop self"。{r2} 需要自己的 router id。在两台上分别检查 "birdc show ospf neighbors"（Full）和 "birdc show protocols"（ibgp Established）。`,
  "hint.move-b": "等远程协助的邮件到了，再在 DCIM 中用跳线把 {p2} 端口 1 接到 {r2} eth2。把 {iface} 的 .network 文件和 {proto} 会话从 {r1} 移到 {r2}（在 {r1} 上用 ActivationPolicy=down 关闭 eth2）。如果监控应用显示 {r2} eth2 上有 LOS，连接表会告诉你 cross-connect 实际接到了哪里：在 DCIM 中订购一次更正。",
  "hint.maintenance": "无需输入命令：在维护日之前，确保每台路由器一个 PSU 接供电路 A、另一个接供电路 B。DCIM 的机柜视图会显示每个 PSU 的供电路；监控应用会对只接一路供电的设备发出单路供电告警。",
  "hint.m3-quote": "在邮件应用中打开该询价的报价表单。从该规模的市场价附近起步，commit 单价要高于我们 transit 的成本；交付时间不超过客户要求会有帮助。如果对方还价，通常接受即可。",
  "hint.m3-deliver": "从合同邮件里发送 LOA，在 DCIM 中把 cross-connect 订到 {p1} 的一个空闲端口，然后在 {r1} eth4 插入 LR 光模块，并用跳线接到那个端口。客户发来参数后：在 RIR 门户中把 AS{asn} 加入我们的 as-set，为 {r1} eth4 配置我方的链路地址，并为每个地址族各建一个只导入客户前缀的 BGP 会话。把这些前缀加入 announce 过滤器，让上游也能收到。",
  "hint.m3-visible": `上游需要两件事：我们的 as-set 里有 AS{asn}（他们的过滤器据此生成），以及 {r1} 把 {prefix4} 和 {prefix6} 导出给他们。在 {r1} 上运行 "birdc show route export {proto}" 可以列出我们发出的路由。`,

  /** Level-3 snippets: the instructions around each reference configuration. Configuration comes in as params and stays as it is. */
  "hint.theCustomer": "该客户",
  "hint.snippet.prefer-b": `{network}

# 添加到 /etc/bird/bird.conf，保留 {proto} 和 {proto}6
{sessions}`,
  "hint.snippet.r2-order": `产品目录，{dc}：
  1 × r-small
  3 × SFP+-10G-LR
  4 × 跳线 SMF 3 m

DCIM：
  把 {r2}（r-small）装进 {rack2}，任意空闲 U
  {r2} PSU 1 → 供电路 A，PSU 2 → 供电路 B
  在 {r1} eth3、{r2} eth3、{r2} eth2 插入 SFP+-10G-LR
  接线 {r1} eth3 → {p1} 端口 12
  接线 {p1} 端口 12 → {p2} 端口 12
  接线 {p2} 端口 12 → {r2} eth3`,
  "hint.snippet.r2-core": `{r1net}

# {r1}：添加到 /etc/bird/bird.conf
{r1core}

{r2files}

# {r2}：/etc/bird/bird.conf
{r2bird}`,
  "hint.snippet.move-b": `DCIM：接线 {p2} 端口 1 → {r2} eth2

{r1net}

# {r1}：从 /etc/bird/bird.conf 中删除 {proto} 和 {proto}6

# {r2}：/etc/systemd/network/20-eth2.network
{r2net}

# {r2}：添加到 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.maintenance": `DCIM，机柜 {rack1} 和 {rack2}，{r1} 与 {r2}：
  PSU 1 → 供电路 A
  PSU 2 → 供电路 B`,
  "hint.snippet.m3-quote": `{name} 的报价表单：
  端口         1000 Mbps
  Commit       200 Mbps
  Commit 单价  每 Mbps $6.00
  Burst 单价   每 Mbps $7.50
  期限         12 个月
  交付         15 个工作日`,
  "hint.snippet.m3-deliver": `RIR 门户：as-set {asSet} members += AS{asn}

{net}

# {r1}：在 /etc/bird/bird.conf 中替换 announce 过滤器
{filter}

# {r1}：添加到 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.m3-visible": `RIR 门户：as-set {asSet} members += AS{asn}

# {r1}（{second} 则是 {r2}）：/etc/bird/bird.conf
{filter}`,
  "hint.no-free-port": `我们路由器上的每个 SFP+ 端口都已插了光模块或接了线，没有端口可用。在产品目录中再买一台路由器（r-medium 有
24 个 SFP+ 端口），上架，从两路供电接电，并接入网络，然后再回来：参考配置会选它上面的端口。`,
  "hint.snippet.no-free-port": `{routers} 上没有空闲的 SFP+ 端口。
产品目录：订购 1 台 r-medium（或 r-small）和 SFP+-10G-LR 光模块
DCIM，到货后：装入机柜，PSU 1 接 A 路供电，PSU 2 接 B 路供电
像第二台路由器那样把它连到我们的一台路由器，并配置环回地址、OSPF 和 iBGP`,
} as const;
