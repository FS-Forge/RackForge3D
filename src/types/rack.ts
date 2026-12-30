import type { ElectricalProjectData } from '../modules/electrical/types';
import type { FloorplanProjectData } from '../modules/floorplan/types';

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
  | 'APC'
  | 'Ippon'
  | 'Бастион'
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

export type CableEntryMode = 'auto' | 'top' | 'bottom';

export type TrunkLineCategory =
  | 'lan'
  | 'wifi'
  | 'cctv'
  | 'skud'
  | 'intercom'
  | 'custom'
  | 'fiber';

export type PatchPanelBundleSide = 'split' | 'left' | 'right';

export interface RackIncomingLine {
  id: string;
  /** Linked FloorplanRoute.id when synced from 2D floorplan */
  floorplanRouteId?: string;
  /** Linked FloorplanItem.id (endpoint socket / camera / Wi-Fi AP / SKUD) */
  floorplanItemId?: string;
  /** Short tag shown on cable bundle & patch panel strip (e.g. 'CAM-03', 'AP-01', 'RJ-12') */
  label: string;
  /** Room name from 2D plan or manual entry */
  room?: string;
  category: TrunkLineCategory;
  /** Physical medium: copper UTP/FTP terminates into RJ-45 IDC; fiber terminates into ODF / LC */
  medium: 'utp' | 'fiber';
  cableSpec: string;
  color: string;
  /** Horizontal + vertical drop length from 2D plan (meters) */
  lengthM: number;
  /** PoE power draw required by remote endpoint (Watts, 0 if passive/non-PoE) */
  poeW?: number;
  /** Cabinet entry grommet for this incoming trunk line */
  entrySide?: 'top' | 'bottom';
  /** Terminated patch panel / ODF instanceId (undefined = hanging in unpatched bundle) */
  patchPanelId?: string;
  /** Terminated portId on patch panel / ODF (e.g. 'pp-1' or 'lc-1') */
  patchPortId?: string;
  /** Economy 100Mbps split channel on a shared 8-core UTP cable: 'split-A' (Or+Gr) or 'split-B' (Bl+Br) */
  splitMode?: 'none' | 'split-A' | 'split-B';
  /** Shared physical UTP jacket group ID linking split-A and split-B into one physical trunk cable */
  splitPairGroupId?: string;
  /** Max physical channel speed (100 when 4-wire split, 1000 for full 8-wire Cat5e/6) */
  maxSpeedMbps?: 100 | 1000;
  /** Custom user-defined device metadata (from Cable Palette settings) */
  customTypeId?: string;
  customTypeName?: string;
  customTypePrefix?: string;
}

export type RackCableRoutingMode = 'tia-942' | 'nearest' | 'direct';

export type RackStructure = 'cabinet' | 'wall-cabinet' | 'open-frame';

export type FrontDoorType = 'none' | 'glass' | 'mesh' | 'solid';

export type RearDoorType = 'none' | 'mesh' | 'solid';

export type CameraPreset = 'iso' | 'front' | 'rear' | 'side';

export type AppMode = 'build' | '2d' | 'cable' | 'gost' | 'dc' | 'electrical' | 'floorplan';

export type DatacenterLayout = 'cold-aisle' | 'single-row';
export type DatacenterRow = 'A' | 'B';
export type DatacenterSubMode = 'hall' | 'edit-rack';

export type DatacenterUnitKind = 'rack' | 'inrow-cooler' | 'rolling-ups';

export type StickyNoteColor = 'amber' | 'sky' | 'emerald' | 'rose' | 'violet';

export interface DatacenterRackEntry {
  id: string;
  code: string;
  row: DatacenterRow;
  /** 'rack' = standard 19" cabinet (default), 'inrow-cooler' = InRow precision AC, 'rolling-ups' = heavy wheeled UPS cabinet */
  unitKind?: DatacenterUnitKind;
  /** Cooling capacity in kW for inrow-cooler (default 12 kW) */
  coolingKw?: number;
  /** Rated VA for rolling-ups cabinet (default 10000 VA) */
  upsRatedVa?: number;
  /** Optional sticky note attached to this cabinet / unit in Datacenter Hall */
  notes?: string;
  /** Optional sticky note color */
  noteColor?: StickyNoteColor;
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  gost: GostSettings;
}

export interface InterRackCable {
  id: string;
  fromRackId: string;
  fromDeviceId: string;
  fromPortId: string;
  toRackId: string;
  toDeviceId: string;
  toPortId: string;
  type: CableType;
  color: string;
  label: string;
  vlan?: string;
  ipAddress?: string;
}

export interface DatacenterConfig {
  name: string;
  layout: DatacenterLayout;
  /** Cold aisle corridor width between Row A and Row B faceplates (mm, 900..2000) */
  aisleWidthMm: number;
  /** Horizontal gap between neighboring cabinets in the same row (mm, 0..300) */
  rackGapMm: number;
  showOverheadTrays: boolean;
  showRaisedFloor: boolean;
}

export interface DatacenterProjectData {
  config: DatacenterConfig;
  racks: DatacenterRackEntry[];
  links: InterRackCable[];
  activeRackId: string;
}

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

export type DeviceFormFactor = 'rack' | 'shelf' | 'tower';

export type DevicePlacementSurface =
  | 'rack'
  | 'shelf'
  | 'floor-side'
  | 'rack-bottom'
  | 'rack-roof'
  | 'on-device';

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
  | 'ups-tower'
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
  /** Optional custom wheels flag for floor-standing rolling UPS */
  hasWheels?: boolean;
  /** Physical width in mm (used for shelf-mounted and tower devices) */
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
  /** Free surface placement mode (floor-side for tower UPS, rack-bottom, rack-roof, or stacked on-device) */
  surface?: DevicePlacementSurface;
  /** Host device instanceId when surface === 'on-device' */
  parentDeviceId?: string;
  /** Horizontal X offset in meters along shelf / bottom / roof / host top (-0.22 .. +0.22, or side slot for floor-side) */
  shelfOffsetX?: number;
  /** Depth offset in meters from the front edge inward */
  shelfOffsetZ?: number;
  /** Horizontal yaw rotation in degrees around vertical Y axis for free-surface devices */
  rotationYDeg?: number;
  /** Per-instance configuration for configurable 1U-6U servers */
  serverConfig?: CustomServerConfig;
  /** Optional management IP address (NetBox-style device passport) */
  mgmtIp?: string;
  /** Optional device engineering notes / sticky note text */
  notes?: string;
  /** Optional sticky note color */
  noteColor?: StickyNoteColor;
  /** Optional per-port passport metadata keyed by portId */
  portMeta?: Record<string, { ip?: string; vlan?: string; endpoint?: string }>;
  /** Rear bundle dressing orientation for patch panels ('split' = 1-12 left + 13-24 right) */
  patchBundleSide?: PatchPanelBundleSide;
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
  /** Optional cable entry grommet for external devices (floor UPS / roof) */
  entry?: CableEntryMode;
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
  /** Default entry side for incoming trunk bundle from 2D plan ('top' roof brush | 'bottom' plinth) */
  trunkEntrySide?: 'top' | 'bottom';
}

export interface RackProjectFile {
  version: 1;
  savedAt: string;
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  incomingLines?: RackIncomingLine[];
  gost?: GostSettings;
  customTemplates?: DeviceTemplate[];
  datacenter?: DatacenterProjectData;
  electrical?: ElectricalProjectData;
  floorplan?: FloorplanProjectData;
}
