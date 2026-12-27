export type SupplyType = '1p-230' | '3p-400';

export type EarthingSystem = 'tn-c-s' | 'tn-c' | 'tt';

/**
 * Cable wiring mode for outgoing lines:
 * - '3-wire': standard L + N + PE (TN-C-S / TT)
 * - '2-wire': legacy 2-wire L + N without PE (TN-C old apartments)
 * - '3-wire-future-pe': 3-core cable laid for future riser upgrade, PE conductor insulated & disconnected
 */
export type CableCoresMode = '3-wire' | '2-wire' | '3-wire-future-pe';

export type EnclosureKind = 'residential' | 'industrial-nku';

export type DinVendor = 'IEK' | 'EKF' | 'DEKraft' | 'CHINT' | 'Systeme Electric';

export type DinModuleKind =
  | 'mcb'
  | 'rcd'
  | 'rcbo'
  | 'voltage-relay'
  | 'load-switch'
  | 'contactor'
  | 'cross-module'
  | 'meter'
  | 'spd'
  | 'din-psu'
  | 'busbar-n'
  | 'busbar-pe';

export type BreakerCurve = 'B' | 'C' | 'D';

export type PhaseId = 'L1' | 'L2' | 'L3' | '3P';

export interface EnclosurePreset {
  id: string;
  name: string;
  kind: EnclosureKind;
  railsCount: number;
  modulesPerRail: number;
  totalModules: number;
  ipRating: 'IP40' | 'IP54' | 'IP65';
  mountType: 'recessed' | 'surface';
}

export interface EnclosureConfig {
  name: string;
  kind: EnclosureKind;
  mountType: 'recessed' | 'surface';
  ipRating: 'IP40' | 'IP54' | 'IP65';
  doorType: 'transparent' | 'solid' | 'none';
  railsCount: number;
  modulesPerRail: number;
  totalModules: number;
  supplyType: SupplyType;
  earthing: EarthingSystem;
  cableCoresMode: CableCoresMode;
  incomingBreakerA: number;
  incomingCableMm2: number;
  internalWireMm2: number;
  /** Anti-avos safety flags (triggered manually or by unsafe config) */
  hasPeJumperViolation?: boolean;
  groundedToPipesViolation?: boolean;
}

export interface DinModuleTemplate {
  id: string;
  name: string;
  shortName: string;
  vendor: DinVendor;
  kind: DinModuleKind;
  poles: 1 | 2 | 3 | 4;
  /** Width in standard DIN modules (1M = 17.5 mm) */
  widthM: number;
  ratedA?: number;
  curve?: BreakerCurve;
  diffMa?: 10 | 30 | 100 | 300;
  diffType?: 'AC' | 'A';
  bodyColor: string;
  accentColor: string;
  toggleColor: string;
  description: string;
  humanExplain: string;
}

export interface PlacedDinModule {
  id: string;
  templateId: string;
  /** 0-indexed DIN rail from top to bottom */
  railIndex: number;
  /** 0-indexed left slot position in 1M (17.5 mm) increments */
  slotM: number;
  label: string;
  zone?: string;
  phase: PhaseId;
  /** Outgoing copper cable cross-section (mm²), e.g. 1.5, 2.5, 4, 6 */
  cableMm2?: number;
  /** Connected nominal load in Watts for line / phase balancing */
  loadW?: number;
  /** Optional ID of upstream RCD protecting this breaker */
  rcdGroupId?: string;
  /** Neutral bus identifier (e.g. 'N-ввод', 'N1', 'N2') to catch merged RCD neutrals */
  neutralBusId?: string;
  /** Marks wet-zone lines (bathroom, washing machine, boiler, dishwasher) */
  isWetZone?: boolean;
  /** Non-disconnectable line (fridge, router, boiler, alarm) bypassed from Master Switch */
  isNonDisconnectable?: boolean;
  /** Violation flag if PE was routed through breaker/RCD (ПУЭ 1.7.145) */
  peBrokenViolation?: boolean;
  /** Live toggle state (ON / OFF) for interactive circuit inspection */
  isOn: boolean;
  /** Human-readable explanation shown in Wizard / Hints mode */
  humanNote?: string;
}

export type WizardObjectType = 'apt-1' | 'apt-2' | 'apt-3' | 'house' | 'garage';

export interface WizardConsumers {
  lighting: boolean;
  roomsSockets: boolean;
  kitchenSockets: boolean;
  cooktop: boolean;
  oven: boolean;
  washer: boolean;
  dishwasher: boolean;
  boiler: boolean;
  warmFloor: boolean;
  ac: boolean;
  fridgeRouterNonDisc: boolean;
  masterSwitch: boolean;
  garagePower: boolean;
  outdoorSocket: boolean;
}

export interface WizardInput {
  objectType: WizardObjectType;
  supplyType: SupplyType;
  earthing: EarthingSystem;
  cableCoresMode: CableCoresMode;
  incomingBreakerA: number;
  vendor: DinVendor;
  consumers: WizardConsumers;
}

export interface ElectricalProjectData {
  version: 1;
  savedAt?: string;
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wizardInput?: WizardInput;
  disclaimerAccepted?: boolean;
}

export type PueSeverity = 'error' | 'warning' | 'info';

export interface PueIssue {
  id: string;
  severity: PueSeverity;
  ruleRef: string;
  title: string;
  detail: string;
  fixHint: string;
  moduleId?: string;
}

export interface PueAuditReport {
  score: number;
  status: 'ok' | 'warning' | 'error';
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: PueIssue[];
  totalModulesUsed: number;
  totalModulesCapacity: number;
  reservePct: number;
  phaseLoadW: { L1: number; L2: number; L3: number };
  phaseCurrentA: { L1: number; L2: number; L3: number };
  phaseImbalancePct: number;
  totalLoadW: number;
  demandLoadW: number;
  totalCurrentA: number;
  minInternalWireMm2: number;
}
