/** Business state stored in `GameState.business` (M3 plan decisions 1, 2, 4, 5, 8). Plain JSON. */
import type { Text } from "@bgp-tycoon/i18n";
import type { Quote } from "../finance/contracts.ts";

/** `enterprise-vx` (M4 plan decision 5): an enterprise whose router runs vendor-x; the first enterprise enquiry is one. */
export type CustomerKind = "hosting" | "eyeball" | "enterprise" | "enterprise-vx";
export type CustomerState = "prospect" | "quoted" | "signed" | "provisioning" | "live" | "churned";
/** Provisioning state machine (plan decision 4). */
export type Stage = "signed" | "loaSent" | "xcOrdered" | "cabled" | "configured" | "live";

export interface Customer {
  /** `c<n>`. */
  id: string;
  name: string;
  kind: CustomerKind;
  asn: number;
  prefix4: string;
  prefix6: string;
  /** Traffic the customer expects to send and receive at peak, Mbps. */
  demandMbps: number;
  /** The customer's AI router `cust-<id>`: named at signing, generated on the network with the LOA. */
  device: string | null;
  contract: string | null;
  state: CustomerState;
  stage: Stage | null;
  /** The player's address on the customer link with its length (`10.255.1.0/31`); the customer takes the next one. */
  link4: string | null;
  link6: string | null;
  /** The customer router's addresses on the link. */
  peer4: string | null;
  peer6: string | null;
  /** Whether the player's import filter rejected a foreign prefix from the customer at the last check; null before configured. */
  filtered: boolean | null;
  /** Foreign prefix the customer is announcing by mistake, while it lasts. */
  misannounce: string | null;
  /** Sum of the reputation changes this customer caused. */
  reputationEffect: number;
  /** The MTU the customer's router keeps on our link once the player matched ours to it (a customer-mtu fault); absent: 1500. */
  mtu?: number;
  /** M6: the datacenter the customer's circuit lands in, when it is the second city's; absent: the home datacenter. */
  site?: string;
  /**
   * M6 chapter 6: a customer dual-homed across both cities has a second circuit (cross-connect `customer:<id>:b` to
   * its router's eth2, link nets from `dualLink`) in this datacenter, the second city's.
   */
  dual?: string;
}

export type EnquiryState = "open" | "quoted" | "countered" | "accepted" | "declined" | "expired";

export interface Enquiry {
  /** `E-<n>`. */
  id: string;
  customer: string;
  day: number;
  demandMbps: number;
  /** Working days from signing the customer wants delivery in. */
  requestedDays: number;
  requestedTermMonths: number;
  state: EnquiryState;
  /** The player's latest quote. */
  quote: Quote | null;
  /** The customer's counter-offer (at most one per enquiry). */
  counter: Quote | null;
  /** Open or countered: last day to answer. Quoted: the day the customer answers. */
  dueDay: number;
}

export type TicketType = "provisioning" | "fault" | "security";
export type Priority = "low" | "normal" | "high";
export type TicketState = "open" | "waiting" | "resolved";

export interface ServiceTicket {
  /** `T-<n>`. */
  id: string;
  type: TicketType;
  priority: Priority;
  subject: Text;
  body: Text;
  customer: string | null;
  devices: string[];
  opened: number;
  /** SLA: last working day to resolve it. */
  dueDay: number;
  state: TicketState;
  breached: boolean;
  resolvedDay: number | null;
  /** The fault (`F-<n>`) whose symptom opened this ticket; null for provisioning and security tickets. */
  fault: string | null;
  /** Waiting on a supplier or customer ticket: the day they answer. */
  waitUntil: number | null;
  log: { day: number; text: Text }[];
}

/** One upstream's planned maintenance: its port is down for that day. */
export interface SupplierMaintenance {
  upstream: string;
  day: number;
}

/**
 * The M3 story (spec §8): 0 not started, 1 hosting enquiry sent, 2 signed, 3 live (billing started; open play
 * begins), 4 the customer's prefixes are visible through an upstream, 5 its first invoice is out (done).
 */
export type StoryStep = 0 | 1 | 2 | 3 | 4 | 5;

export interface BusinessState {
  /** Seeded streams: `business` (enquiries, notices, quote noise) and `faults` (fault tickets, mis-announcements). */
  rng: { business: { state: number }; faults: { state: number } };
  /** 0–1; starts at 0.5. */
  reputation: number;
  /** Times a customer's route leak got through because its import filter was missing. */
  securityMarks: number;
  customers: Customer[];
  enquiries: Enquiry[];
  tickets: ServiceTicket[];
  supplierMaintenance: SupplierMaintenance[];
  story: StoryStep;
  /** The M3 story's customer (the hosting company), once its enquiry was sent. */
  storyCustomer: string | null;
}
