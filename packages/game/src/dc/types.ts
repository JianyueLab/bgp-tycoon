/** DC state stored in `GameState.dc` (plan decision 1). Plain JSON, no classes. */
import type { Fibre, ModelId, OpticId } from "./catalogue.ts";

export type Feed = "A" | "B";

export interface Datacenter {
  id: string;
  name: string;
  /** Local DCs apply DCIM actions at once; remote ones go through remote hands. */
  remote: boolean;
}

export interface Pdu {
  maxW: number;
  /** A tripped feed stays down until reset from DCIM. */
  tripped: boolean;
}

export interface Rack {
  id: string;
  dc: string;
  name: string;
  units: number;
  pdus: Record<Feed, Pdu>;
}

export interface DcPort {
  name: string;
  optic: OpticId | null;
  /** M5 fault engine: the optic in this port has failed (no light either way); removing it throws it away. */
  failed?: true;
}

export interface DcDevice {
  /** Equals the net device id. */
  id: string;
  model: ModelId;
  rack: string | null;
  /** Lowest U occupied, 1-based. */
  u: number | null;
  /** Datacenter whose inventory holds the device while it is out of a rack (after `uninstall`). */
  site?: string;
  psus: (Feed | null)[];
  ports: DcPort[];
}

export type InventoryItem = { kind: "device"; model: ModelId } | { kind: "optic"; optic: OpticId } | { kind: "cable"; fibre: Fibre; lengthM: number };

export interface InventoryLine {
  dc: string;
  item: InventoryItem;
  qty: number;
}

export interface Panel {
  id: string;
  rack: string;
  ports: number;
}

export type End = { kind: "port"; dev: string; port: string } | { kind: "panel"; panel: string; port: number } | { kind: "xc"; xc: string };

export interface Cable {
  id: string;
  a: End;
  b: End;
  fibre: Fibre;
  lengthM: number;
  /** M5 fault engine: extra attenuation from a dirty or damaged patch, in dB; a fresh cable has none. */
  lossDb?: number;
}

export interface CrossConnect {
  id: string;
  dc: string;
  /** Far side, e.g. `upstream:A`; the provider's end is modelled as present and matching. */
  to: string;
  /** Panel port where the cross-connect is delivered, or null when cabled directly (End kind `xc`). */
  panelPort: { panel: string; port: number } | null;
}

export interface DcState {
  datacenters: Datacenter[];
  racks: Rack[];
  devices: DcDevice[];
  inventory: InventoryLine[];
  panels: Panel[];
  cables: Cable[];
  crossConnects: CrossConnect[];
}

export const emptyDc = (): DcState => ({ datacenters: [], racks: [], devices: [], inventory: [], panels: [], cables: [], crossConnects: [] });
