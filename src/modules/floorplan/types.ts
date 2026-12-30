import type { ElectricalProjectData } from '../electrical/types';
import type {
  CableConnection,
  GostSettings,
  PlacedDevice,
  RackConfig,
  RackIncomingLine,
} from '../../types/rack';

export type FloorplanDisplayMode = 'ugo' | '2d';

export type WifiBand = '5ghz' | '2.4ghz';

export interface FloorplanLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  /** Built-in auto-layer key (e.g. 'walls' | 'light' | 'power' | 'sks' | 'wifi' | 'cctv' | 'skud' | 'panels') */
  autoKey?: string;
}

export type FloorplanTool =
  | 'select'
  | 'wall'
  | 'arc-wall'
  | 'column'
  | 'door'
  | 'glass-door'
  | 'window'
  | 'arch'
  | 'room'
  | 'place'
  | 'route';

export type WallMaterial = 'concrete' | 'brick' | 'drywall' | 'glass';

export type ColumnShape = 'rect' | 'round';
export type ColumnMaterial = 'concrete' | 'brick';

export interface FloorplanColumn {
  id: string;
  shape: ColumnShape;
  x: number; // center X in mm
  y: number; // center Y in mm
  widthMm: number; // width along local X (or diameter when shape === 'round')
  depthMm: number; // depth along local Y (matches widthMm when shape === 'round')
  rotationDeg: number;
  material: ColumnMaterial;
  /** Metal rebar mesh shielding (defaults to true for concrete, false for brick) */
  reinforced?: boolean;
}

export interface FloorplanWall {
  id: string;
  x1: number; // mm
  y1: number; // mm
  x2: number; // mm
  y2: number; // mm
  thicknessMm: number;
  material: WallMaterial;
  /** Metal rebar mesh shielding (defaults to true for concrete, false for brick) */
  reinforced?: boolean;
  /** Optional perpendicular bulge offset (mm) at midpoint for curved/radial walls */
  curveOffsetMm?: number;
}

export type DoorMaterial = 'wood' | 'metal' | 'fire-steel' | 'glass' | 'pvc';
export type DoorHingeSide = 'left' | 'right';

export interface FloorplanOpening {
  id: string;
  wallId: string;
  kind: 'door' | 'glass-door' | 'window' | 'arch';
  /** Distance from wall start (x1,y1) to opening center along the wall, in mm */
  offsetMm: number;
  widthMm: number;
  /** Opening height in mm (defaults: 2100 for doors, 1500 for windows) */
  heightMm?: number;
  /** Door swing side relative to wall normal: 1 or -1 */
  swingSide: 1 | -1;
  /** Hinge side along wall tangent: 'left' (default) or 'right' */
  hingeSide?: DoorHingeSide;
  /** Double-leaf (two opposing leaves) door */
  doubleLeaf?: boolean;
  /** Door material for visual coding, Wi-Fi RF attenuation and camera visibility */
  doorMaterial?: DoorMaterial;
}

export interface FloorplanRoomLabel {
  id: string;
  name: string;
  x: number; // mm
  y: number; // mm
  areaM2?: number;
  /** Editable room boundary polygon in world mm (auto-detected from surrounding walls) */
  polygon?: FloorplanPoint[];
}

export type FloorplanItemCategory = 'containers' | 'network' | 'electrical';

export type FloorplanItemKind =
  | 'rack-floor'
  | 'rack-wall'
  | 'elec-panel'
  | 'socket-220'
  | 'socket-220-double'
  | 'socket-ip44'
  | 'socket-380'
  | 'switch-1g'
  | 'switch-2g'
  | 'light-ceiling'
  | 'appliance-feed'
  | 'rj45-1'
  | 'rj45-2'
  | 'wifi-ceiling'
  | 'wifi-wall'
  | 'cam-dome'
  | 'cam-bullet'
  | 'skud-panel'
  | 'intercom-panel'
  | 'intercom-monitor'
  | 'custom-device';

export type FloorplanCableType = 'power-vvg' | 'utp-cat6' | 'fiber';

export type WifiVisualForm =
  | 'unifi-disc'
  | 'unifi-wall'
  | 'mt-cap-ax'
  | 'mt-cap-ac'
  | 'mt-wap'
  | 'mt-hap-ax3';

export interface WifiRadioSpec {
  vendor: 'Ubiquiti' | 'MikroTik';
  model: string;
  tx24Dbm: number;
  gain24Dbi: number;
  tx5Dbm: number;
  gain5Dbi: number;
  form: WifiVisualForm;
}

export interface NestedRackPayload {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  incomingLines?: RackIncomingLine[];
  gost?: GostSettings;
}

export interface FloorplanItemTemplate {
  id: string;
  kind: FloorplanItemKind;
  category: FloorplanItemCategory;
  /** Subcategory group inside the catalog accordion (e.g. 'WIFI', 'Сетевые розетки RJ-45', etc.) */
  subCategory: string;
  name: string;
  shortName: string;
  codePrefix: string;
  widthMm: number;
  depthMm: number;
  /** Distance from UGO anchor (0,0) to its back edge resting flush against wall face (mm) */
  ugoBackMm: number;
  defaultHeightMm: number;
  defaultPowerW: number;
  defaultPoeW: number;
  cableType: FloorplanCableType;
  cableSpec: string;
  wallAttached?: boolean;
  /** Can magnetically snap side-by-side into a multi-gang outlet frame block */
  isSocketBlockable?: boolean;
  isContainer?: 'rack' | 'electrical';
  defaultWifiRadiusM?: number;
  wifiSpec?: WifiRadioSpec;
  defaultCamRangeM?: number;
  defaultCamFovDeg?: number;
  accentColor: string;
  description: string;
}

export interface FloorplanItem {
  id: string;
  templateId: string;
  kind: FloorplanItemKind;
  label: string;
  /** Anchor coordinates in mm (exact UGO connection point!) */
  x: number;
  y: number;
  rotationDeg: number;
  /** Installation elevation from floor in mm (e.g. 300, 900, 1500, 1800, 2800) */
  heightMm: number;
  widthMm: number;
  depthMm: number;
  powerW: number;
  poeW: number;
  cableType: FloorplanCableType;
  cableSpec: string;
  wifiRadiusM?: number;
  camRangeM?: number;
  camFovDeg?: number;
  notes?: string;
  /** Assigned CAD layer ID (auto-assigned when autoLayersEnabled is ON) */
  layerId?: string;
  /** Wall ID if magnetically snapped to a wall */
  snappedWallId?: string;
  /** Shared socket block group ID when snapped side-by-side into a multi-gang block */
  blockGroupId?: string;
  /** Economy 100Mbps split mode (1 physical 8-core UTP feeds both ports of a 2×RJ-45 outlet: 4+4 wires) */
  splitPairs100M?: boolean;
  /** Reference to CustomFloorplanDeviceSpec.id when kind === 'custom-device' */
  customDeviceId?: string;
  /** Persisted fallback color for custom device */
  customColor?: string;
  /** Nested full 2D/3D rack state opened via 2xLMB on rack-floor / rack-wall */
  nestedRack?: NestedRackPayload;
  /** Nested full 2D/3D electrical panel state opened via 2xLMB on elec-panel */
  nestedElectrical?: ElectricalProjectData;
}

export interface FloorplanPoint {
  x: number; // mm
  y: number; // mm
}

export interface FloorplanRoute {
  id: string;
  fromItemId: string;
  toItemId: string;
  cableType: FloorplanCableType;
  cableSpec: string;
  label: string;
  /** Intermediate bend vertices in mm (start & end snap directly to UGO centers of from/to items) */
  waypoints: FloorplanPoint[];
  autoGenerated?: boolean;
  /** Inherits layer of destination system so toggling layer visibility hides its cables too */
  layerId?: string;
  /** Direct point-to-point line (only when allowDirectRoutes is enabled) */
  isDirect?: boolean;
  /** Economy 100Mbps split mode on this UTP run (2×100M over 1 physical cable: 4+4 wires) */
  splitPairs100M?: boolean;
  /** Variant B: shared physical UTP cable group ID linking 2 separate endpoints (Channel A + Channel B) */
  sharedCableGroupId?: string;
  /** Channel inside a shared 8-core UTP cable: A = Or+Gr (1-2, 3-6), B = Bl+Br (1-2, 3-6) */
  sharedCableChannel?: 'A' | 'B';
}

export interface FloorplanUnderlay {
  dataUrl: string;
  fileName: string;
  widthMm: number;
  heightMm: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
  visible: boolean;
}

export interface FloorplanProjectData {
  version: 1;
  name: string;
  ceilingHeightMm: number;
  gridMm: number;
  displayMode: FloorplanDisplayMode;
  allowDirectRoutes?: boolean;
  /** Global economy toggle: split 2×RJ-45 outlets over 1 physical 8-core UTP (2×100 Mbps) */
  economySplit100M?: boolean;
  /** Visual cable route stroke weight in plan mm (default 14 — thin CAD weight) */
  routeStrokeMm?: number;
  autoLayersEnabled?: boolean;
  layers?: FloorplanLayer[];
  activeLayerId?: string;
  showWifiCoverage: boolean;
  showWifiHeatmap?: boolean;
  wifiBand?: WifiBand;
  showCamFov: boolean;
  showDimensions: boolean;
  walls: FloorplanWall[];
  columns?: FloorplanColumn[];
  openings: FloorplanOpening[];
  rooms: FloorplanRoomLabel[];
  items: FloorplanItem[];
  routes: FloorplanRoute[];
  underlay?: FloorplanUnderlay | null;
}
