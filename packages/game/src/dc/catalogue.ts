/** Supplier catalogue: device models, optics and patch cables (plan decision 2). */

export type PortType = "SFP+" | "QSFP28";
export type Fibre = "SMF" | "MMF";
export type ModelId = "r-small" | "r-medium" | "vx-edge";
/** Device personality (M4 plan decision 4): the model decides it. */
export type Persona = "linux-bird" | "vendor-x";
export type OpticId = "SFP+-10G-SR" | "SFP+-10G-LR" | "QSFP28-100G-SR4" | "QSFP28-100G-LR4";

export interface PortSpec {
  name: string;
  type: PortType;
}

export interface DeviceModel {
  id: ModelId;
  name: string;
  heightU: number;
  psus: number;
  drawW: number;
  priceUsd: number;
  ports: PortSpec[];
  persona: Persona;
}

export interface OpticSpec {
  id: OpticId;
  port: PortType;
  /** Optics only light up against the same family (SR with SR, LR with LR). */
  family: "SR" | "LR";
  gbps: number;
  fibre: Fibre;
  reachM: number;
  txDbm: number;
  /** Fibre attenuation in dB per km. */
  lossDbPerKm: number;
  /** Receiver sensitivity; below it the far end reads LOS. */
  minRxDbm: number;
  priceUsd: number;
}

export interface CableSpec {
  fibre: Fibre;
  lengthM: number;
  priceUsd: number;
}

const ports = (from: number, to: number, type: PortType): PortSpec[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ name: `eth${from + i}`, type }));
/** vendor-x names: `xe-0/0/N` for SFP+, `et-0/0/N` for QSFP28, numbered on from 0 across the front panel. */
const vxPorts = (from: number, to: number, type: PortType): PortSpec[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ name: `${type === "SFP+" ? "xe" : "et"}-0/0/${from + i}`, type }));

export const DEVICE_MODELS: Readonly<Record<ModelId, DeviceModel>> = {
  "r-small": { id: "r-small", name: "r-small router (1U, 8×SFP+)", heightU: 1, psus: 2, drawW: 180, priceUsd: 6000, ports: ports(1, 8, "SFP+"), persona: "linux-bird" },
  "r-medium": {
    id: "r-medium",
    name: "r-medium router (1U, 24×SFP+, 4×QSFP28)",
    heightU: 1,
    psus: 2,
    drawW: 350,
    priceUsd: 22000,
    ports: [...ports(1, 24, "SFP+"), ...ports(25, 28, "QSFP28")],
    persona: "linux-bird",
  },
  "vx-edge": {
    id: "vx-edge",
    name: "vx-edge router (1U, 48×SFP+, 6×QSFP28, vendor-x)",
    heightU: 1,
    psus: 2,
    drawW: 420,
    priceUsd: 28000,
    ports: [...vxPorts(0, 47, "SFP+"), ...vxPorts(48, 53, "QSFP28")],
    persona: "vendor-x",
  },
};

export const OPTICS: Readonly<Record<OpticId, OpticSpec>> = {
  "SFP+-10G-SR": { id: "SFP+-10G-SR", port: "SFP+", family: "SR", gbps: 10, fibre: "MMF", reachM: 300, txDbm: -2.5, lossDbPerKm: 3.5, minRxDbm: -9.9, priceUsd: 30 },
  "SFP+-10G-LR": { id: "SFP+-10G-LR", port: "SFP+", family: "LR", gbps: 10, fibre: "SMF", reachM: 10_000, txDbm: -1, lossDbPerKm: 0.4, minRxDbm: -14.4, priceUsd: 60 },
  "QSFP28-100G-SR4": { id: "QSFP28-100G-SR4", port: "QSFP28", family: "SR", gbps: 100, fibre: "MMF", reachM: 100, txDbm: -1, lossDbPerKm: 3.5, minRxDbm: -10.3, priceUsd: 120 },
  "QSFP28-100G-LR4": { id: "QSFP28-100G-LR4", port: "QSFP28", family: "LR", gbps: 100, fibre: "SMF", reachM: 10_000, txDbm: 1, lossDbPerKm: 0.4, minRxDbm: -10.6, priceUsd: 350 },
};

export const CABLES: readonly CableSpec[] = (["MMF", "SMF"] as const).flatMap((fibre) =>
  ([[1, 15], [3, 20], [10, 30]] as const).map(([lengthM, priceUsd]) => ({ fibre, lengthM, priceUsd })),
);

/** Received power reported when nothing usable arrives. */
/** Default PDU feed limit: 16 A at 230 V. */
export const PDU_MAX_W = 3680;

export const LOS_DBM = -40;
/** Insertion loss per patch-panel or cross-connect hop. */
export const CONNECTOR_LOSS_DB = 0.5;

export function portSpec(model: ModelId, port: string): PortSpec | undefined {
  return DEVICE_MODELS[model].ports.find((p) => p.name === port);
}
