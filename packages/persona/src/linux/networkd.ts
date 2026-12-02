import { parseIp, parseCidr, type Interface } from "@bgp-tycoon/net";

/** A systemd-networkd problem; any problem keeps the previous configuration. */
export interface NetworkdDiag {
  file: string;
  line: number;
  kind: "syntax" | "semantic" | "unsupported";
  message: string;
}

export type NetworkdResult =
  | { ok: true; interfaces: Interface[]; /** Interface → the .network file configuring it. */ files: Record<string, string> }
  | { ok: false; errors: NetworkdDiag[] };

interface NetworkFile {
  path: string;
  names: string[];
  addrs: Interface["addrs"];
  mtu: number | null;
  up: boolean;
}

/** Keys systemd knows that the game does not model, per section. */
const UNSUPPORTED_KEYS: Record<string, string[]> = {
  Match: ["MACAddress", "PermanentMACAddress", "Path", "Driver", "Type", "Kind", "Property", "Host", "Virtualization", "KernelCommandLine", "Architecture", "WLANInterfaceType", "SSID", "BSSID"],
  Network: ["Gateway", "DNS", "Domains", "DHCP", "DHCPServer", "IPv6AcceptRA", "LinkLocalAddressing", "IPForward", "IPMasquerade", "VLAN", "Bridge", "Bond", "VRF", "Tunnel", "VXLAN", "LLDP", "EmitLLDP", "IPv6SendRA", "ConfigureWithoutCarrier", "KeepConfiguration", "NTP", "MulticastDNS", "LLMNR", "DNSSEC", "IPv6PrivacyExtensions"],
  Link: ["MACAddress", "ARP", "Multicast", "AllMulticast", "Promiscuous", "Unmanaged", "Group", "RequiredFamilyForOnline"],
};
const IGNORED_KEYS: Record<string, string[]> = { Match: [], Network: ["Description"], Link: ["RequiredForOnline"] };
const UNSUPPORTED_SECTIONS = new Set(["Address", "Route", "RoutingPolicyRule", "DHCP", "DHCPv4", "DHCPv6", "DHCPServer", "IPv6AcceptRA", "IPv6SendRA", "Neighbor", "BridgeVLAN", "Bridge", "CAN", "QDisc", "NextHop", "SR-IOV", "LLDP"]);

/** `*` and `?` wildcards; `[...]` classes are refused when the file is parsed, so every other character is literal. */
function globMatch(pattern: string, name: string): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
  return re.test(name);
}

function parseFile(path: string, text: string, errors: NetworkdDiag[]): NetworkFile {
  const file: NetworkFile = { path, names: [], addrs: [], mtu: null, up: true };
  let section: string | null = null;
  /** Keys of an unsupported or unknown section are not reported again. */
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
      skip = !["Match", "Network", "Link"].includes(section);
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
        if (key !== "Address") return unknown();
        if (value === "") {
          file.addrs = [];
          return;
        }
        const c = parseCidr(value) ?? (() => {
          const a = parseIp(value);
          return a === null ? null : { addr: a, len: typeof a === "number" ? 32 : 128 };
        })();
        if (c === null) return err(n, `Invalid Address= '${value}'.`);
        file.addrs.push(c);
        return;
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
  if (errors.every((e) => e.file !== path) && file.names.length === 0) {
    err(1, "No Name= in the [Match] section; the game needs every .network file to name its interfaces.");
  }
  return file;
}

/**
 * Compiles `.network` files (in lexical order: the first match wins, as in networkd) to interface configuration
 * for `lo` and the physical interfaces. Unmatched interfaces are omitted (unmanaged, down).
 */
export function compileNetworkd(files: { path: string; text: string }[], ifaces: string[]): NetworkdResult {
  const errors: NetworkdDiag[] = [];
  const parsed = files.map((f) => parseFile(f.path, f.text, errors));
  if (errors.length > 0) return { ok: false, errors };
  const interfaces: Interface[] = [];
  const owner: Record<string, string> = {};
  for (const name of ["lo", ...ifaces]) {
    const f = parsed.find((p) => p.names.some((pat) => globMatch(pat, name)));
    if (!f) continue;
    owner[name] = f.path;
    // 127.0.0.1/8 and ::1 are implicit on lo and never part of the running config.
    interfaces.push({ name, up: f.up, mtu: f.mtu ?? (name === "lo" ? 65536 : 1500), addrs: f.addrs.map((a) => ({ ...a })) });
  }
  return { ok: true, interfaces, files: owner };
}

export const formatNetworkdDiag = (d: NetworkdDiag): string => `${d.file}:${d.line}: ${d.message}`;
