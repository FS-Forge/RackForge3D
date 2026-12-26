export type DeviceCategory =
  | 'switches'
  | 'routers'
  | 'patching'
  | 'server'
  | 'power'
  | 'accessory';

export type DeviceVendor =
  | 'D-Link'
  | 'MikroTik'
  | 'Eltex'
  | 'Cisco'
  | 'Huawei'
  | 'TP-Link'
  | 'Hikvision'
  | 'Dahua'
  | 'Dell'
  | 'HPE'
  | 'Generic'
  | 'ЦМО'
  | 'Своя';

export type NetworkLayer = 'L1' | 'L2' | 'L2+' | 'L3';

export type PortKind =
  | 'rj45'
  | 'sfp'
  | 'fiber-lc'
  | 'power-c14'
  | 'power-c13'
  | 'console';

export type PortFace = 'front' | 'rear';

export type CableType = 'utp' | 'fiber' | 'power';

export type CableRouteOverride = 'auto' | 'left' | 'right' | 'direct';

export type RackCableRoutingMode = 'tia-942' | 'nearest' | 'direct';

export type RackStructure = 'cabinet' | 'wall-cabinet' | 'open-frame';

export type FrontDoorType = 'none' | 'glass' | 'mesh' | 'solid';

export type RearDoorType = 'none' | 'mesh' | 'solid';

export type CameraPreset = 'iso' | 'front' | 'rear' | 'side';

export type AppMode = 'build' | '2d' | 'cable' | 'gost';

export type GostSheetFormat = 'A3-landscape' | 'A4-portrait' | 'A4-landscape';

export interface GostSettings {
  format: GostSheetFormat;
  /** null = auto-fit maximum readable GOST scale; number = manual denominator (e.g. 5, 7.5, 10) */
  customScale?: number | null;
  docCode: string;
  objectName: string;
  drawingTitle: string;
  organization: string;
  stage: string;
  sheetNumber: string;
  sheetCount: string;
  designer: string;
  checker: string;
  normControl: string;
  approver: string;
  dateStr: string;
  showFrontView: boolean;
  showSideView: boolean;
  showRearView: boolean;
  showDimensions: boolean;
  showCallouts: boolean;
  showSpecTable: boolean;
  showCables: boolean;
  colorCables: boolean;
}

export type DeviceFormFactor = 'rack' | 'shelf';

export type DeviceVisualStyle =
  | 'switch-8'
  | 'switch-16'
  | 'switch-24'
  | 'switch-48'
  | 'dlink-switch'
  | 'router'
  | 'patch-panel'
  | 'odf'
  | 'mikrotik-switch'
  | 'mikrotik-sfp'
  | 'mikrotik-router'
  | 'desktop-rb5009'
  | 'desktop-hex'
  | 'desktop-switch'
  | 'desktop-media'
  | 'desktop-psu12v'
  | 'server-1u'
  | 'server-2u'
  | 'custom-server'
  | 'ups-2u'
  | 'pdu'
  | 'organizer'
  | 'shelf'
  | 'blank';

export interface DeviceTechSpecs {
  manufacturer: string;
  modelCode: string;
  formFactorText: string;
  layer?: string;
  portsSummary: string;
  switchingCapacity?: string;
  forwardingRate?: string;
  poeStandard?: string;
  poeBudget?: string;
  cpuRam?: string;
  powerSupply: string;
  maxPowerW: string;
  dimensionsMm: string;
  weightText: string;
  cooling: string;
  operatingTemp: string;
  features?: string[];
}

export interface CustomServerConfig {
  uHeight: 1 | 2 | 3 | 4 | 5 | 6;
  depthMm: number;
  /** Number of rear RJ45 interfaces (1..10) */
  rj45Count: number;
  /** Number of rear IEC C14 power supplies (1..2) */
  psuCount: 1 | 2;
  /** Number of front hot-swap drive bays (0 .. uHeight * 4) */
  bayCount: number;
  /** Drive capacity per bay in GB (0 = empty bay, 250..40000) */
  drivesGb: number[];
}

export interface PortSpec {
  id: string;
  label: string;
  kind: PortKind;
  face: PortFace;
  /** Offset in meters relative to device center (X: left-to-right, Y: bottom-to-top) */
  x: number;
  y: number;
}

export interface DeviceTemplate {
  id: string;
  name: string;
  shortName: string;
  vendor: DeviceVendor;
  category: DeviceCategory;
  networkLayer?: NetworkLayer;
  hasPoe?: boolean;
  poeBudgetW?: number;
  visualStyle: DeviceVisualStyle;
  /** 'rack' = 19" rail-mounted (default), 'shelf' = desktop device placed onto a cantilever shelf */
  formFactor?: DeviceFormFactor;
  uHeight: number;
  /** Physical width in mm (used for shelf-mounted devices) */
  widthMm?: number;
  /** Physical height in mm (used for shelf-mounted devices) */
  heightMm?: number;
  depthMm: number;
  powerW: number;
  weightKg: number;
  chassisColor: string;
  faceplateColor: string;
  accentColor: string;
  defaultMountSide?: 'front' | 'rear';
  isCustom?: boolean;
  description: string;
  specs?: DeviceTechSpecs;
  ports: PortSpec[];
}

export interface PlacedDevice {
  instanceId: string;
  templateId: string;
  label: string;
  /** 1-indexed bottom unit occupied by this device (or parent shelf's unit) */
  startUnit: number;
  /** Which rail set the faceplate faces */
  mountSide: 'front' | 'rear';
  /** Parent shelf instanceId for non-rackmount ('shelf') devices */
  shelfId?: string;
  /** Horizontal X offset in meters along the shelf surface (-0.18 .. +0.18) */
  shelfOffsetX?: number;
  /** Depth offset in meters from the front edge of the shelf inward (0.005 .. 0.30) */
  shelfOffsetZ?: number;
  /** Per-instance configuration for configurable 1U-6U servers */
  serverConfig?: CustomServerConfig;
  /** Optional management IP address (NetBox-style device passport) */
  mgmtIp?: string;
  /** Optional device engineering notes */
  notes?: string;
  /** Optional per-port passport metadata keyed by portId */
  portMeta?: Record<string, { ip?: string; vlan?: string; endpoint?: string }>;
}

export interface CableConnection {
  id: string;
  fromDeviceId: string;
  fromPortId: string;
  toDeviceId: string;
  toPortId: string;
  type: CableType;
  color: string;
  label: string;
  /** Additional sag multiplier (0.04 - 0.25) */
  sag: number;
  /** Optional manual routing side override */
  route?: CableRouteOverride;
  /** Optional VLAN tag / ID (e.g. VLAN 10, Trunk 10,20) */
  vlan?: string;
  /** Optional IP / subnet associated with this link */
  ipAddress?: string;
  /** Optional remote endpoint / room / camera / workstation note */
  endpoint?: string;
}

export interface RackConfig {
  name: string;
  units: number;
  widthMm: 600 | 800;
  depthMm: number;
  color: string;
  structure: RackStructure;
  cableRoutingMode: RackCableRoutingMode;
  showVerticalManagers: boolean;
  frontDoorType: FrontDoorType;
  rearDoorType: RearDoorType;
  showSidePanels: boolean;
  showUnitLabels: boolean;
  showCables: boolean;
}

export interface RackProjectFile {
  version: 1;
  savedAt: string;
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  gost?: GostSettings;
  customTemplates?: DeviceTemplate[];
}
