import { parseIp, parseCidr, prefixOf, type Interface, type IpAddr, type KernelStatic, type Prefix } from "@bgp-tycoon/net";

/** A systemd-networkd problem; any problem keeps the previous configuration. */
export interface NetworkdDiag {
  file: string;
  line: number;
  kind: "syntax" | "semantic" | "unsupported";
  message: string;
}

export type NetworkdResult =
  | { ok: true; interfaces: Interface[]; /** Interface → the .network file configuring it. */ files: Record<string, string>; routes: KernelStatic[] }
  | { ok: false; errors: NetworkdDiag[] };

interface NetworkFile {
  path: string;
  names: string[];
  addrs: Interface["addrs"];
  mtu: number | null;
  up: boolean;
  gateways: { addr: IpAddr; line: number }[];
  /** `[Route]` sections in order. */
  routes: { dest: Prefix | null; gw: IpAddr | null; metric: number | null; line: number }[];
  /** `VLAN=` lines: VLAN interfaces on this one. */
  vlans: { name: string; line: number }[];
  /** `Bond=`: the bond this interface is a member of. */
  bond: { name: string; line: number } | null;
}

/** Keys systemd knows that the game does not model, per section. */
const UNSUPPORTED_KEYS: Record<string, string[]> = {
  Match: ["MACAddress", "PermanentMACAddress", "Path", "Driver", "Type", "Kind", "Property", "Host", "Virtualization", "KernelCommandLine", "Architecture", "WLANInterfaceType", "SSID", "BSSID"],
  Network: ["DNS", "Domains", "DHCP", "DHCPServer", "IPv6AcceptRA", "LinkLocalAddressing", "IPForward", "IPMasquerade", "Bridge", "VRF", "Tunnel", "VXLAN", "LLDP", "EmitLLDP", "IPv6SendRA", "ConfigureWithoutCarrier", "KeepConfiguration", "NTP", "MulticastDNS", "LLMNR", "DNSSEC", "IPv6PrivacyExtensions"],
  Address: ["Peer", "Broadcast", "Label", "PreferredLifetime", "Scope", "RouteMetric", "HomeAddress", "DuplicateAddressDetection", "ManageTemporaryAddress", "AddPrefixRoute", "AutoJoin", "NetLabel", "NFTSet"],
  Route: ["Source", "PreferredSource", "Scope", "Table", "Protocol", "Type", "InitialCongestionWindow", "InitialAdvertisedReceiveWindow", "MTUBytes", "GatewayOnLink", "IPv6Preference", "QuickAck", "FastOpenNoCookie", "TTLPropagate", "MultiPathRoute", "NextHop", "TCPAdvertisedMaximumSegmentSize", "TCPCongestionControlAlgorithm", "TCPRetransmissionTimeoutSec", "HopLimit"],
  Link: ["MACAddress", "ARP", "Multicast", "AllMulticast", "Promiscuous", "Unmanaged", "Group", "RequiredFamilyForOnline"],
};
const IGNORED_KEYS: Record<string, string[]> = { Match: [], Network: ["Description"], Link: ["RequiredForOnline"], Address: [], Route: [] };
const UNSUPPORTED_SECTIONS = new Set(["RoutingPolicyRule", "DHCP", "DHCPv4", "DHCPv6", "DHCPServer", "IPv6AcceptRA", "IPv6SendRA", "Neighbor", "BridgeVLAN", "Bridge", "CAN", "QDisc", "NextHop", "SR-IOV", "LLDP"]);

/** The kernel's default route metric per family when none is given. */
export const DEFAULT_METRIC: Record<4 | 6, number> = { 4: 0, 6: 1024 };

/** `*` and `?` wildcards; `[...]` classes are refused when the file is parsed, so every other character is literal. */
function globMatch(pattern: string, name: string): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
  return re.test(name);
}

function parseFile(path: string, text: string, errors: NetworkdDiag[]): NetworkFile {
  const file: NetworkFile = { path, names: [], addrs: [], mtu: null, up: true, gateways: [], routes: [], vlans: [], bond: null };
  let section: string | null = null;
  /** Keys of an unsupported or unknown section are not reported again. */
  let skip = false;
  const err = (line: number, message: string, kind: NetworkdDiag["kind"] = "semantic"): void => {
    errors.push({ file: path, line, kind, message });
  };
  const address = (n: number, key: string, value: string): void => {
    if (value === "") {
      file.addrs = [];
      return;
    }
    const c =
      parseCidr(value) ??
      (() => {
        const a = parseIp(value);
        return a === null ? null : { addr: a, len: typeof a === "number" ? 32 : 128 };
      })();
    if (c === null) return err(n, `Invalid ${key}= '${value}'.`);
    file.addrs.push(c);
  };
  text.split("\n").forEach((raw, idx) => {
    const n = idx + 1;
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) return;
    const sec = /^\[(.*)\]$/.exec(line);
    if (sec) {
      section = sec[1]!;
      skip = !["Match", "Network", "Link", "Address", "Route"].includes(section);
      if (section === "Route") file.routes.push({ dest: null, gw: null, metric: null, line: n });
      if (UNSUPPORTED_SECTIONS.has(section)) err(n, `[${section}] section: not supported by the game`, "unsupported");
      else if (skip) err(n, `Unknown section '${section}'.`, "syntax");
      return;
    }
    const eq = line.indexOf("=");
    if (eq === -1) return err(n, "Missing '=', ignoring line.", "syntax");
    if (section === null) return err(n, "Assignment outside of section.", "syntax");
    if (skip) return;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (UNSUPPORTED_KEYS[section]?.includes(key)) return err(n, `${key}= in [${section}]: not supported by the game`, "unsupported");
    if (IGNORED_KEYS[section]?.includes(key)) return;
    const unknown = (): void => err(n, `Unknown key name '${key}' in section '${section}'.`, "syntax");
    switch (section) {
      case "Match":
        if (key !== "Name") return unknown();
        if (value === "") file.names = [];
        for (const name of value.split(/\s+/).filter(Boolean)) {
          if (name.startsWith("!")) return err(n, "Negative Name= patterns: not supported by the game", "unsupported");
          if (/[[\]]/.test(name)) return err(n, "Name= patterns with [...] character classes: not supported by the game; list the interfaces or use * and ?", "unsupported");
          file.names.push(name);
        }
        return;
      case "Network": {
        if (key === "Address") return address(n, key, value);
        if (key === "Gateway") {
          if (value.startsWith("_")) return err(n, `Gateway=${value}: not supported by the game`, "unsupported");
          const a = parseIp(value);
          if (a === null) return err(n, `Invalid Gateway= '${value}'.`);
          file.gateways.push({ addr: a, line: n });
          return;
        }
        if (key === "VLAN") {
          if (value === "") file.vlans = [];
          else file.vlans.push({ name: value, line: n });
          return;
        }
        if (key === "Bond") {
          file.bond = value === "" ? null : { name: value, line: n };
          return;
        }
        return unknown();
      }
      case "Address":
        if (key !== "Address") return unknown();
        return address(n, key, value);
      case "Route": {
        const r = file.routes.at(-1)!;
        if (key === "Destination") {
          const c = parseCidr(value);
          if (c === null) return err(n, `Invalid Destination= '${value}'.`);
          r.dest = prefixOf(c.addr, c.len);
          return;
        }
        if (key === "Gateway") {
          if (value.startsWith("_")) return err(n, `Gateway=${value}: not supported by the game`, "unsupported");
          const a = parseIp(value);
          if (a === null) return err(n, `Invalid Gateway= '${value}'.`);
          r.gw = a;
          return;
        }
        if (key === "Metric") {
          const m = /^\d+$/.test(value) ? Number(value) : NaN;
          if (!(m >= 0 && m <= 0xffffffff)) return err(n, `Invalid Metric= '${value}'.`);
          r.metric = m;
          return;
        }
        return unknown();
      }
      case "Link":
        if (key === "MTUBytes" || key === "MTU") {
          const m = /^\d+$/.test(value) ? Number(value) : NaN;
          if (!(m >= 68 && m <= 65535)) return err(n, `Invalid ${key}= '${value}', expected 68…65535.`);
          file.mtu = m;
          return;
        }
        if (key === "ActivationPolicy") {
          if (value === "up" || value === "always-up") file.up = true;
          else if (value === "down" || value === "always-down") file.up = false;
          else if (value === "manual" || value === "bound") err(n, `ActivationPolicy=${value}: not supported by the game`, "unsupported");
          else err(n, `Invalid ActivationPolicy= '${value}'.`);
          return;
        }
        return unknown();
    }
  });
  for (const r of file.routes) {
    if (r.dest === null && r.gw === null) err(r.line, "[Route] section without Gateway= or Destination=.");
    else if (r.dest !== null && r.gw !== null && (typeof r.dest.addr === "number") !== (typeof r.gw === "number")) err(r.line, "Gateway= and Destination= are of different families.");
  }
  if (errors.every((e) => e.file !== path) && file.names.length === 0) {
    err(1, "No Name= in the [Match] section; the game needs every .network file to name its interfaces.");
  }
  return file;
}

interface NetdevFile {
  path: string;
  name: string | null;
  kind: "vlan" | "bond" | null;
  id: number | null;
  mode: string;
}

const BOND_MODES = ["balance-rr", "active-backup", "balance-xor", "broadcast", "802.3ad", "balance-tlb", "balance-alb"];
const NETDEV_UNSUPPORTED_KEYS: Record<string, string[]> = {
  NetDev: ["MACAddress", "MTUBytes"],
  VLAN: ["Protocol", "GVRP", "MVRP", "LooseBinding", "ReorderHeader", "EgressQOSMaps", "IngressQOSMaps"],
  Bond: ["TransmitHashPolicy", "LACPTransmitRate", "MIIMonitorSec", "UpDelaySec", "DownDelaySec", "LearnPacketIntervalSec", "AdSelect", "AdActorSystemPriority", "AdUserPortKey", "AdActorSystem", "FailOverMACPolicy", "ARPValidate", "ARPIntervalSec", "ARPIPTargets", "ARPAllTargets", "PrimaryReselectPolicy", "ResendIGMP", "PacketsPerSlave", "GratuitousARP", "AllSlavesActive", "DynamicTransmitLoadBalancing", "MinLinks"],
};

/** A `.netdev` file: `[NetDev]` `Name=` and `Kind=vlan|bond`, `[VLAN]` `Id=`, `[Bond]` `Mode=`. */
function parseNetdev(path: string, text: string, errors: NetworkdDiag[]): NetdevFile {
  const file: NetdevFile = { path, name: null, kind: null, id: null, mode: "balance-rr" };
  let section: string | null = null;
  let skip = false;
  const err = (line: number, message: string, kind: NetworkdDiag["kind"] = "semantic"): void => {
    errors.push({ file: path, line, kind, message });
  };
  text.split("\n").forEach((raw, idx) => {
    const n = idx + 1;
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) return;
    const sec = /^\[(.*)\]$/.exec(line);
    if (sec) {
      section = sec[1]!;
      skip = !["NetDev", "VLAN", "Bond"].includes(section);
      if (skip) err(n, `[${section}] section: not supported by the game`, "unsupported");
      return;
    }
    const eq = line.indexOf("=");
    if (eq === -1) return err(n, "Missing '=', ignoring line.", "syntax");
    if (section === null) return err(n, "Assignment outside of section.", "syntax");
    if (skip) return;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (NETDEV_UNSUPPORTED_KEYS[section]?.includes(key)) return err(n, `${key}= in [${section}]: not supported by the game`, "unsupported");
    if (section === "NetDev" && key === "Description") return;
    const unknown = (): void => err(n, `Unknown key name '${key}' in section '${section}'.`, "syntax");
    if (section === "NetDev") {
      if (key === "Name") {
        if (!/^[^\s/:]{1,15}$/.test(value)) return err(n, `Invalid Name= '${value}'.`);
        file.name = value;
        return;
      }
      if (key === "Kind") {
        if (value !== "vlan" && value !== "bond") return err(n, `Kind=${value}: not supported by the game`, "unsupported");
        file.kind = value;
        return;
      }
      return unknown();
    }
    if (section === "VLAN") {
      if (key !== "Id") return unknown();
      const id = /^\d+$/.test(value) ? Number(value) : NaN;
      if (!(id >= 0 && id <= 4094)) return err(n, `Invalid Id= '${value}'.`);
      file.id = id;
      return;
    }
    if (key !== "Mode") return unknown();
    if (!BOND_MODES.includes(value)) return err(n, `Invalid Mode= '${value}'.`);
    file.mode = value;
  });
  if (errors.every((e) => e.file !== path)) {
    if (file.name === null) err(1, "[NetDev] section without Name=.");
    else if (file.kind === null) err(1, "[NetDev] section without Kind=.");
    else if (file.kind === "vlan" && file.id === null) err(1, "VLAN without valid Id= (0-4094) configured.");
  }
  return file;
}

/** The kernel routes a .network file installs on interface `name`: its `Gateway=` lines, then its `[Route]` sections. */
function routesOf(f: NetworkFile, name: string): KernelStatic[] {
  const af = (a: IpAddr): 4 | 6 => (typeof a === "number" ? 4 : 6);
  const deflt = (a: IpAddr): Prefix => (af(a) === 4 ? { addr: 0, len: 0 } : { addr: 0n, len: 0 });
  return [
    ...f.gateways.map((g) => ({ net: deflt(g.addr), via: g.addr, dev: name, metric: DEFAULT_METRIC[af(g.addr)] })),
    ...f.routes.map((r) => ({ net: r.dest ?? deflt(r.gw!), via: r.gw, dev: name, metric: r.metric ?? DEFAULT_METRIC[r.dest ? af(r.dest.addr) : af(r.gw!)] })),
  ];
}

/**
 * Compiles `.netdev` and `.network` files (each kind in lexical order: the first match wins, as in networkd) to
 * interface configuration: `lo` and the physical interfaces a file matches, every bond a `.netdev` defines, and every
 * VLAN a `.network` names in `VLAN=`. Unmatched physical interfaces are omitted (unmanaged, down); unmatched bonds and
 * VLANs exist, down.
 */
export function compileNetworkd(files: { path: string; text: string }[], ifaces: string[]): NetworkdResult {
  const errors: NetworkdDiag[] = [];
  const parsed = files.filter((f) => f.path.endsWith(".network")).map((f) => parseFile(f.path, f.text, errors));
  const netdevs = files.filter((f) => f.path.endsWith(".netdev")).map((f) => parseNetdev(f.path, f.text, errors));
  if (errors.length > 0) return { ok: false, errors };
  const defined = new Map<string, NetdevFile>();
  for (const d of netdevs) if (!defined.has(d.name!)) defined.set(d.name!, d);
  const match = (name: string): NetworkFile | undefined => parsed.find((p) => p.names.some((pat) => globMatch(pat, name)));
  const interfaces: Interface[] = [];
  const owner: Record<string, string> = {};
  const routes: KernelStatic[] = [];
  const vlans: { name: string; parent: string; id: number }[] = [];
  const entry = (name: string, f: NetworkFile | undefined, extra: Pick<Interface, "vlan" | "bond"> = {}): void => {
    if (f) {
      owner[name] = f.path;
      routes.push(...routesOf(f, name));
      if (f.bond && defined.get(f.bond.name)?.kind !== "bond") errors.push({ file: f.path, line: f.bond.line, kind: "semantic", message: `Bond= '${f.bond.name}': no .netdev file defines it` });
      for (const v of f.vlans) {
        const d = defined.get(v.name);
        if (d?.kind !== "vlan") errors.push({ file: f.path, line: v.line, kind: "semantic", message: `VLAN= '${v.name}': no .netdev file defines it` });
        else if (!vlans.some((x) => x.name === v.name)) vlans.push({ name: v.name, parent: name, id: d.id! });
      }
    }
    const master = f?.bond?.name;
    // 127.0.0.1/8 and ::1 are implicit on lo and never part of the running config; a bond member has no addresses.
    interfaces.push({ name, up: f?.up ?? false, mtu: f?.mtu ?? (name === "lo" ? 65536 : 1500), addrs: f && master === undefined ? f.addrs.map((a) => ({ ...a })) : [], ...extra, ...(master !== undefined && { master }) });
  };
  for (const name of ["lo", ...ifaces]) {
    const f = match(name);
    if (f) entry(name, f);
  }
  for (const d of defined.values()) if (d.kind === "bond") entry(d.name!, match(d.name!), { bond: { mode: d.mode } });
  for (const v of vlans) entry(v.name, match(v.name), { vlan: { parent: v.parent, id: v.id } });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, interfaces, files: owner, routes };
}

export const formatNetworkdDiag = (d: NetworkdDiag): string => `${d.file}:${d.line}: ${d.message}`;
