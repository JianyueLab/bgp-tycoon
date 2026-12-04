/** Guided-mode hints, level 1 (game `hints.ts`); levels 2 and 3 are manual links and configuration. */
export const hints = {
  "hint.upstream-a": `Two parts on {r1}: addresses, then BGP. Put the "You" addresses from {upstream}'s mail on {iface} in a .network file and run "networkctl reload". Then in bird.conf announce our two prefixes (static blackhole routes plus an export filter) and add one BGP session per family to the "Us" addresses, AS{asn}. Apply with "birdc configure" and watch "birdc show protocols" until both say Established.`,
  "hint.traceroute": `Nothing to configure: log in to {r1} and run traceroute to the address in the mail. If it stops at the first hop, check "birdc show route for {target}" — the route should come from {proto}.`,
  "hint.prefer-b": `Same as {first}, on {iface}: a .network file with {short}'s addresses and two more BGP sessions. To prefer {short}, give its routes a higher bgp_local_pref than the default 100 in their import filter; the highest local preference wins. Check with "birdc show route for {probe} all".`,
  "hint.r2-order": "Order first, then wait for the delivery mail (3 working days; End day). In DCIM drag {r2} from the inventory into rack {rack2}, click each PSU to pick feed A and feed B, click {r1} eth3, {r2} eth3 and {r2} eth2 to insert the LR optics, then drag cables {r1} eth3 → {p1}, {p1} → {p2} (same port number) and {p2} → {r2} eth3.",
  "hint.r2-core": `On {r2}: a loopback .network file and an eth3 address; on {r1} the other end of eth3. Then on both routers add OSPF over eth3 (loopbacks as stub interfaces) so each learns the other's loopback, and an iBGP session between the loopbacks with "source address" and "next hop self". {r2} needs its own router id. Check "birdc show ospf neighbors" (Full) and "birdc show protocols" (ibgp Established) on both.`,
  "hint.move-b": "Wait for the remote hands mail, then patch {p2} port 1 to {r2} eth2 in DCIM. Move {iface}'s .network file and the {proto} sessions from {r1} to {r2} (shut eth2 on {r1} with ActivationPolicy=down). If Monitor shows LOS on {r2} eth2, the connection table tells you where the cross-connect really landed: order a correction from DCIM.",
  "hint.maintenance": "Nothing to type: make sure every router has one PSU on feed A and the other on feed B before the maintenance day. DCIM's rack view shows each PSU's feed; Monitor raises a single-fed alert for devices on one feed.",
  "hint.m3-quote": "Open the enquiry's quote form in Mail. Start near the market price for its size and keep the commit price above what transit costs us; a delivery time at or under what the customer asked helps. If they counter, accepting is usually fine.",
  "hint.m3-deliver": "Send the LOA from the contract mail, order the cross-connect onto a free {p1} port in DCIM, then insert an LR optic in {r1} eth4 and patch it to that port. When the customer mails its details: add AS{asn} to our as-set in the RIR portal, give {r1} eth4 our side of the link, and add one BGP session per family that imports only the customer's prefixes. Add those prefixes to the announce filter so the upstreams hear them.",
  "hint.m3-visible": `The upstreams need two things: AS{asn} in our as-set (their filters are built from it), and {r1} exporting {prefix4} and {prefix6} to them. "birdc show route export {proto}" on {r1} lists what we send.`,

  /** Level-3 snippets: the instructions around each reference configuration. Configuration comes in as params and stays as it is. */
  "hint.theCustomer": "the customer",
  "hint.snippet.prefer-b": `{network}

# add to /etc/bird/bird.conf, keeping {proto} and {proto}6
{sessions}`,
  "hint.snippet.r2-order": `Catalogue, {dc}:
  1 × r-small
  3 × SFP+-10G-LR
  4 × patch cable SMF 3 m

DCIM:
  install {r2} (r-small) in {rack2}, any free U
  {r2} PSU 1 → feed A, PSU 2 → feed B
  optics SFP+-10G-LR in {r1} eth3, {r2} eth3, {r2} eth2
  cable {r1} eth3 → {p1} port 12
  cable {p1} port 12 → {p2} port 12
  cable {p2} port 12 → {r2} eth3`,
  "hint.snippet.r2-core": `{r1net}

# {r1}: add to /etc/bird/bird.conf
{r1core}

{r2files}

# {r2}: /etc/bird/bird.conf
{r2bird}`,
  "hint.snippet.move-b": `DCIM: cable {p2} port 1 → {r2} eth2

{r1net}

# {r1}: remove {proto} and {proto}6 from /etc/bird/bird.conf

# {r2}: /etc/systemd/network/20-eth2.network
{r2net}

# {r2}: add to /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.maintenance": `DCIM, racks {rack1} and {rack2}, for {r1} and {r2}:
  PSU 1 → feed A
  PSU 2 → feed B`,
  "hint.snippet.m3-quote": `Quote form for {name}:
  Port        1000 Mbps
  Commit      200 Mbps
  Commit rate $6.00 per Mbps
  Burst rate  $7.50 per Mbps
  Term        12 months
  Delivery    15 working days`,
  "hint.snippet.m3-deliver": `RIR portal: as-set {asSet} members += AS{asn}

{net}

# {r1}: in /etc/bird/bird.conf, replace the announce filter
{filter}

# {r1}: add to /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.m3-visible": `RIR portal: as-set {asSet} members += AS{asn}

# {r1} (and {r2} for {second}): /etc/bird/bird.conf
{filter}`,
  "hint.no-free-port": `Every SFP+ port on our routers already holds an optic or a cable, so there is no port for this. Buy another
router in the Catalogue (an r-medium has 24 SFP+ ports), rack it, power it from both feeds and link it to the network, then
come back: the reference picks a port on it.`,
  "hint.snippet.no-free-port": `No free SFP+ port on {routers}.
Catalogue: order 1 × r-medium (or r-small) and SFP+-10G-LR optics
DCIM, once delivered: install it in a rack, power PSU 1 from feed A and PSU 2 from feed B
Link it to one of our routers and give it a loopback, OSPF and iBGP, as for the second router`,
} as const;
