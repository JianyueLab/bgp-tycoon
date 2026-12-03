/** Physical topology: devices with their interface names and point-to-point links. */
export interface Topology {
  devices: Device[];
  links: Link[];
}

export interface Device {
  id: string;
  asn: number;
  /** Physical interfaces. `lo` need not be listed. */
  ifaces: string[];
  /** An L2 switch (e.g. an IX peering fabric): its ports form one broadcast domain and it has no config. */
  bridge?: true;
}

export interface LinkEnd {
  dev: string;
  iface: string;
}

export interface Link {
  a: LinkEnd;
  b: LinkEnd;
  mbps: number;
  latencyUs: number;
  /** Physical state (cabled and lit). */
  up: boolean;
}

/** Index of each interface's link. Throws on unknown devices or interfaces and on interfaces used twice. */
export function linkIndex(topology: Topology): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const devices = new Map<string, Device>();
  for (const d of topology.devices) {
    if (devices.has(d.id)) throw new Error(`duplicate device ${d.id}`);
    devices.set(d.id, d);
    out.set(d.id, new Map());
  }
  topology.links.forEach((link, i) => {
    for (const end of [link.a, link.b]) {
      if (!devices.get(end.dev)?.ifaces.includes(end.iface)) throw new Error(`link ${i}: unknown interface ${end.dev}:${end.iface}`);
      const ifaces = out.get(end.dev)!;
      if (ifaces.has(end.iface)) throw new Error(`link ${i}: ${end.dev}:${end.iface} already cabled`);
      ifaces.set(end.iface, i);
    }
  });
  return out;
}
