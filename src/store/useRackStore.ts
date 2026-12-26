import { create } from 'zustand';
import {
  checkPortCompatibility,
  DEVICE_CATALOG_MAP,
  getCustomTemplates,
  getDefaultServerConfig,
  mergeCustomTemplates,
  registerCustomTemplate,
  resolveDeviceTemplate,
  unregisterCustomTemplate,
} from '../data/catalog';
import { FULL_47U_CABLES, FULL_47U_DEVICES, FULL_47U_RACK } from '../data/preset47u';
import { createDatacenter2x2Preset } from '../data/presetDatacenter';
import {
  AppMode,
  CableConnection,
  CableType,
  CameraPreset,
  CustomServerConfig,
  DatacenterConfig,
  DatacenterRackEntry,
  DatacenterRow,
  DatacenterSubMode,
  DevicePlacementSurface,
  DeviceTemplate,
  GostSettings,
  InterRackCable,
  PlacedDevice,
  RackConfig,
  RackProjectFile,
} from '../types/rack';

export interface PendingPort {
  deviceId: string;
  portId: string;
}

export interface DeviceContextMenuState {
  deviceId: string;
  x: number;
  y: number;
}

interface HistorySnapshot {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
}

const MAX_HISTORY = 50;

function cloneSnapshot(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[]
): HistorySnapshot {
  return {
    rack: { ...rack },
    devices: devices.map((d) => ({
      ...d,
      ...(d.serverConfig
        ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
        : {}),
    })),
    cables: cables.map((c) => ({ ...c })),
  };
}

function pushHistory(state: {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  historyPast: HistorySnapshot[];
}): { historyPast: HistorySnapshot[]; historyFuture: HistorySnapshot[] } {
  const nextPast = [
    ...state.historyPast,
    cloneSnapshot(state.rack, state.devices, state.cables),
  ];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.shift();
  }
  return { historyPast: nextPast, historyFuture: [] };
}

interface RackStoreState {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  customTemplates: DeviceTemplate[];

  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  mode: AppMode;
  activeLeftTab: 'catalog' | 'rack' | 'cables';
  selectedDeviceId: string | null;
  selectedCableId: string | null;
  placingTemplateId: string | null;
  movingDeviceId: string | null;
  pendingPort: PendingPort | null;
  batchPorts: PendingPort[];
  batchTargetPorts: PendingPort[];
  hoveredUnit: number | null;
  cameraPreset: CameraPreset;
  cameraTrigger: number;

  activeCableType: CableType;
  activeCableColor: string;
  activeCableSag: number;

  theme: 'dark' | 'light';
  canvasBgColor: string | null;
  thermalMode: boolean;
  ambientTempC: number;
  roofFansEnabled: boolean;
  readOnly: boolean;
  specsDeviceId: string | null;
  contextMenu: DeviceContextMenuState | null;
  gost: GostSettings;
  statusToast: string | null;

  // Datacenter / Multi-Rack Mode
  dcSubMode: DatacenterSubMode;
  dcEditViewMode: '2d' | 'build' | 'cable' | 'gost';
  dcConfig: DatacenterConfig;
  dcRacks: DatacenterRackEntry[];
  dcLinks: InterRackCable[];
  activeRackId: string | null;
  selectedDcLinkId: string | null;

  // Project Manager (DaVinci Resolve-style workspace library)
  currentProjectId: string | null;
  currentProjectName: string;
  projectManagerOpen: boolean;
  lastSavedAt: string | null;
  projectSaveStatus: 'saved' | 'saving' | 'unsaved';

  // Actions
  setProjectManagerOpen: (open: boolean) => void;
  setCurrentProjectMeta: (id: string | null, name: string) => void;
  setProjectSaveStatus: (status: 'saved' | 'saving' | 'unsaved', savedAt?: string) => void;
  openStoredProject: (id: string, name: string, data: RackProjectFile) => void;
  enterDatacenterMode: () => void;
  loadDatacenter2x2Preset: () => void;
  updateDcConfig: (patch: Partial<DatacenterConfig>) => void;
  selectDcRack: (rackId: string) => void;
  enterDcRackEdit: (rackId?: string, viewMode?: '2d' | 'build' | 'cable' | 'gost') => void;
  exitDcRackEdit: () => void;
  setDcEditViewMode: (viewMode: '2d' | 'build' | 'cable' | 'gost') => void;
  addDcRack: (row: DatacenterRow, duplicateFromId?: string) => void;
  addDcSpecialUnit: (row: DatacenterRow, unitKind: 'inrow-cooler' | 'rolling-ups') => void;
  removeDcRack: (rackId: string) => void;
  moveDcRackRow: (rackId: string, row: DatacenterRow) => void;
  addDcLink: (link: Omit<InterRackCable, 'id'>) => void;
  removeDcLink: (linkId: string) => void;
  selectDcLink: (linkId: string | null) => void;
  undo: () => void;
  redo: () => void;
  toggleTheme: () => void;
  setCanvasBgColor: (color: string | null) => void;
  toggleThermalMode: () => void;
  setThermalMode: (active: boolean) => void;
  setAmbientTempC: (tempC: number) => void;
  setRoofFansEnabled: (enabled: boolean) => void;
  setReadOnly: (readOnly: boolean) => void;
  openDeviceSpecs: (deviceId: string | null) => void;
  openDeviceContextMenu: (deviceId: string, x: number, y: number) => void;
  closeDeviceContextMenu: () => void;
  updateGost: (patch: Partial<GostSettings>) => void;
  setMode: (mode: AppMode) => void;
  setActiveLeftTab: (tab: 'catalog' | 'rack' | 'cables') => void;
  updateRack: (patch: Partial<RackConfig>) => void;
  triggerCamera: (preset: CameraPreset) => void;

  startPlacingDevice: (templateId: string | null) => void;
  startMovingDevice: (instanceId: string | null) => void;
  setHoveredUnit: (unit: number | null) => void;
  placeDeviceAtUnit: (
    templateId: string,
    startUnit: number,
    mountSideOverride?: 'front' | 'rear'
  ) => boolean;
  placeDeviceOnShelf: (
    templateId: string,
    shelfId: string,
    offsetX: number,
    offsetZ?: number
  ) => boolean;
  quickAddDevice: (templateId: string) => boolean;
  moveDevice: (
    instanceId: string,
    newStartUnit: number,
    newMountSide?: 'front' | 'rear'
  ) => boolean;
  duplicateDeviceToUnit: (
    sourceInstanceId: string,
    newStartUnit: number,
    newMountSide?: 'front' | 'rear'
  ) => boolean;
  moveDeviceOnShelf: (
    instanceId: string,
    newOffsetX: number,
    newOffsetZ?: number,
    newShelfId?: string
  ) => boolean;
  setDeviceSurface: (
    instanceId: string,
    surface: DevicePlacementSurface,
    opts?: {
      shelfId?: string;
      parentDeviceId?: string;
      offsetX?: number;
      offsetZ?: number;
    }
  ) => void;
  updateServerConfig: (instanceId: string, patch: Partial<CustomServerConfig>) => boolean;
  setServerDrive: (instanceId: string, bayIndex: number, gb: number) => void;
  setAllServerDrives: (instanceId: string, gb: number) => void;
  flipDeviceMountSide: (instanceId: string) => boolean;
  renameDevice: (instanceId: string, label: string) => void;
  updateDeviceMeta: (
    instanceId: string,
    patch: { mgmtIp?: string; notes?: string }
  ) => void;
  removeDevice: (instanceId: string) => void;
  selectDevice: (instanceId: string | null) => void;

  setCableSettings: (patch: { type?: CableType; color?: string; sag?: number }) => void;
  clickPort: (
    deviceId: string,
    portId: string,
    modifiers?: { shiftKey?: boolean; ctrlKey?: boolean }
  ) => void;
  commitBatchPorts: () => number;
  addCablesBatch: (
    pairs: {
      fromDeviceId: string;
      fromPortId: string;
      toDeviceId: string;
      toPortId: string;
      type: CableType;
      color: string;
      label: string;
    }[]
  ) => number;
  cancelPendingPort: () => void;
  selectCable: (cableId: string | null) => void;
  updateCable: (
    cableId: string,
    patch: Partial<
      Pick<
        CableConnection,
        'label' | 'color' | 'sag' | 'route' | 'entry' | 'vlan' | 'ipAddress' | 'endpoint'
      >
    >
  ) => void;
  removeCable: (cableId: string) => void;

  saveCustomTemplate: (tpl: DeviceTemplate) => void;
  removeCustomTemplate: (templateId: string) => void;
  importCustomTemplatesList: (list: DeviceTemplate[]) => number;

  clearRack: () => void;
  loadDemoRack: () => void;
  loadFull47URack: () => void;
  loadTowerUpsDemoRack: () => void;
  importProject: (data: RackProjectFile) => void;
  exportProject: () => RackProjectFile;
  setToast: (msg: string | null) => void;
}

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function canPlaceDevice(
  devices: PlacedDevice[],
  rackUnits: number,
  startUnit: number,
  uHeight: number,
  mountSide: 'front' | 'rear',
  depthMm: number,
  rackDepthMm: number,
  excludeInstanceId?: string
): boolean {
  if (startUnit < 1 || startUnit + uHeight - 1 > rackUnits) return false;
  const newEnd = startUnit + uHeight - 1;

  for (const dev of devices) {
    if (dev.shelfId || (dev.surface && dev.surface !== 'rack')) continue;
    if (dev.instanceId === excludeInstanceId) continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.formFactor === 'tower') continue;
    const devEnd = dev.startUnit + tpl.uHeight - 1;
    const overlapsUnit = !(newEnd < dev.startUnit || startUnit > devEnd);
    if (!overlapsUnit) continue;

    // Allow front + rear device on the same U ONLY if their combined depths fit inside the rack
    if (dev.mountSide !== mountSide) {
      const usableDepth = rackDepthMm - 150;
      if (tpl.depthMm + depthMm <= usableDepth) {
        continue;
      }
    }
    return false;
  }
  return true;
}

export const SHELF_HALF_USABLE_W = 0.212; // 424 mm clear interior width between shelf side flanges
export const SHELF_MIN_Z = 0.006; // 6 mm inset from front shelf lip
export const SHELF_REAR_MARGIN = 0.012; // 12 mm clearance before rear flange

/**
 * Full 2D area collision check (X left-right AND Z front-back) across a cantilever shelf.
 */
export function canPlaceOnShelf(
  devices: PlacedDevice[],
  shelfId: string,
  offsetX: number,
  offsetZ: number,
  widthMm: number,
  depthMm: number,
  shelfDepthMm = 350,
  excludeInstanceId?: string
): boolean {
  const halfW = widthMm / 2000;
  const depthM = depthMm / 1000;
  const maxZ = shelfDepthMm / 1000 - SHELF_REAR_MARGIN;

  if (offsetX - halfW < -SHELF_HALF_USABLE_W - 0.001 || offsetX + halfW > SHELF_HALF_USABLE_W + 0.001) {
    return false;
  }
  if (offsetZ < SHELF_MIN_Z - 0.001 || offsetZ + depthM > maxZ + 0.001) {
    return false;
  }

  const margin = 0.008;
  for (const dev of devices) {
    if (dev.shelfId !== shelfId || dev.instanceId === excludeInstanceId) continue;
    const tpl = resolveDeviceTemplate(dev);
    const otherHalfW = (tpl?.widthMm ?? 120) / 2000;
    const otherDepthM = (tpl?.depthMm ?? 100) / 1000;
    const otherX = dev.shelfOffsetX ?? 0;
    const otherZ = dev.shelfOffsetZ ?? 0.01;

    const overlapX = Math.abs(offsetX - otherX) < halfW + otherHalfW + margin;
    const overlapZ =
      !(offsetZ + depthM + margin <= otherZ || otherZ + otherDepthM + margin <= offsetZ);
    if (overlapX && overlapZ) {
      return false;
    }
  }
  return true;
}

/**
 * Scans the entire 2D shelf surface (front-to-back rows, left-to-right columns)
 * to find the cleanest free (X, Z) spot for a desktop device.
 */
export function findFreeShelfPosition(
  devices: PlacedDevice[],
  shelfId: string,
  widthMm: number,
  depthMm: number,
  shelfDepthMm = 350
): { x: number; z: number } | null {
  const halfW = widthMm / 2000;
  const depthM = depthMm / 1000;
  const minX = -SHELF_HALF_USABLE_W + halfW + 0.004;
  const maxX = SHELF_HALF_USABLE_W - halfW - 0.004;
  const minZ = SHELF_MIN_Z + 0.004;
  const maxZ = shelfDepthMm / 1000 - SHELF_REAR_MARGIN - depthM;
  if (minX > maxX || minZ > maxZ) return null;

  for (let z = minZ; z <= maxZ + 0.001; z += 0.025) {
    const cz = Math.min(maxZ, z);
    for (let x = minX; x <= maxX + 0.001; x += 0.015) {
      const cx = Math.min(maxX, x);
      if (canPlaceOnShelf(devices, shelfId, cx, cz, widthMm, depthMm, shelfDepthMm)) {
        return { x: Number(cx.toFixed(3)), z: Number(cz.toFixed(3)) };
      }
    }
  }
  return null;
}

function findFreeUnit(
  devices: PlacedDevice[],
  rackUnits: number,
  uHeight: number,
  mountSide: 'front' | 'rear',
  depthMm: number,
  rackDepthMm: number,
  preferTop: boolean
): number | null {
  const candidates: number[] = [];
  if (preferTop) {
    for (let u = rackUnits - uHeight + 1; u >= 1; u--) candidates.push(u);
  } else {
    for (let u = 1; u <= rackUnits - uHeight + 1; u++) candidates.push(u);
  }
  for (const u of candidates) {
    if (canPlaceDevice(devices, rackUnits, u, uHeight, mountSide, depthMm, rackDepthMm)) {
      return u;
    }
  }
  return null;
}

const DEMO_RACK: RackConfig = {
  name: 'Шкаф ТШ-1 (Серверная)',
  units: 24,
  widthMm: 600,
  depthMm: 800,
  color: '#cfd4d8',
  structure: 'cabinet',
  cableRoutingMode: 'tia-942',
  showVerticalManagers: true,
  frontDoorType: 'none',
  rearDoorType: 'none',
  showSidePanels: false,
  showUnitLabels: true,
  showCables: true,
};

const DEMO_DEVICES: PlacedDevice[] = [
  { instanceId: 'dev-odf', templateId: 'odf-1u', label: 'ODF-01 (Ввод оптики)', startUnit: 23, mountSide: 'front' },
  { instanceId: 'dev-pp1', templateId: 'patch-24', label: 'PP-01 (Порты 1-24)', startUnit: 22, mountSide: 'front' },
  { instanceId: 'dev-org1', templateId: 'organizer-1u', label: 'Органайзер 1U', startUnit: 21, mountSide: 'front' },
  { instanceId: 'dev-sw1', templateId: 'switch-24-poe', label: 'SW-POE-01 (Доступ)', startUnit: 20, mountSide: 'front' },
  { instanceId: 'dev-rtr', templateId: 'router-1u', label: 'RTR-01 (Шлюз VPN)', startUnit: 18, mountSide: 'front' },
  { instanceId: 'dev-srv1', templateId: 'server-1u', label: 'SRV-APP-01', startUnit: 13, mountSide: 'front' },
  { instanceId: 'dev-shelf', templateId: 'shelf-1u', label: 'Полка (MikroTik / БП)', startUnit: 10, mountSide: 'front' },
  {
    instanceId: 'dev-hex',
    templateId: 'mt-hex-s',
    label: 'MT hEX S (Резерв)',
    startUnit: 10,
    mountSide: 'front',
    shelfId: 'dev-shelf',
    shelfOffsetX: -0.125,
    shelfOffsetZ: 0.012,
  },
  {
    instanceId: 'dev-psu12',
    templateId: 'psu-12v-shelf',
    label: 'БП 12В / 5А',
    startUnit: 10,
    mountSide: 'front',
    shelfId: 'dev-shelf',
    shelfOffsetX: 0.11,
    shelfOffsetZ: 0.025,
  },
  { instanceId: 'dev-pdu', templateId: 'pdu-1u', label: 'PDU-01 (Тыл)', startUnit: 18, mountSide: 'rear' },
  { instanceId: 'dev-ups', templateId: 'ups-2u', label: 'UPS-3000VA', startUnit: 1, mountSide: 'front' },
];

const DEMO_CABLES: CableConnection[] = [
  {
    id: 'cab-1',
    fromDeviceId: 'dev-pp1',
    fromPortId: 'pp-1',
    toDeviceId: 'dev-sw1',
    toPortId: 'poe-1',
    type: 'utp',
    color: '#22c55e',
    label: 'Линия PoE 1',
    sag: 0.1,
  },
  {
    id: 'cab-2',
    fromDeviceId: 'dev-pp1',
    fromPortId: 'pp-2',
    toDeviceId: 'dev-sw1',
    toPortId: 'poe-2',
    type: 'utp',
    color: '#22c55e',
    label: 'Линия PoE 2',
    sag: 0.1,
  },
  {
    id: 'cab-3',
    fromDeviceId: 'dev-pp1',
    fromPortId: 'pp-3',
    toDeviceId: 'dev-sw1',
    toPortId: 'poe-3',
    type: 'utp',
    color: '#eab308',
    label: 'Камера 1',
    sag: 0.1,
  },
  {
    id: 'cab-4',
    fromDeviceId: 'dev-odf',
    fromPortId: 'lc-1',
    toDeviceId: 'dev-rtr',
    toPortId: 'sfp+-1',
    type: 'fiber',
    color: '#facc15',
    label: 'Провайдер OS2',
    sag: 0.12,
  },
  {
    id: 'cab-5',
    fromDeviceId: 'dev-rtr',
    fromPortId: 'sfp+-2',
    toDeviceId: 'dev-sw1',
    toPortId: 'sfp+-1',
    type: 'fiber',
    color: '#06b6d4',
    label: 'Uplink 10G',
    sag: 0.1,
  },
  {
    id: 'cab-6',
    fromDeviceId: 'dev-sw1',
    fromPortId: 'poe-24',
    toDeviceId: 'dev-srv1',
    toPortId: 'lan-1',
    type: 'utp',
    color: '#38bdf8',
    label: 'SRV-APP-01 LAN 1',
    sag: 0.1,
  },
  {
    id: 'cab-7',
    fromDeviceId: 'dev-sw1',
    fromPortId: 'poe-23',
    toDeviceId: 'dev-srv1',
    toPortId: 'lan-2',
    type: 'utp',
    color: '#38bdf8',
    label: 'SRV-APP-01 LAN 2',
    sag: 0.1,
  },
  {
    id: 'cab-8',
    fromDeviceId: 'dev-sw1',
    fromPortId: 'poe-22',
    toDeviceId: 'dev-srv1',
    toPortId: 'ipmi',
    type: 'utp',
    color: '#a855f7',
    label: 'Server IPMI Управление',
    sag: 0.1,
  },
  {
    id: 'cab-pwr-1',
    fromDeviceId: 'dev-ups',
    fromPortId: 'out-1',
    toDeviceId: 'dev-pdu',
    toPortId: 'pdu-in',
    type: 'power',
    color: '#f59e0b',
    label: 'Ввод ИБП -> PDU',
    sag: 0.1,
  },
  {
    id: 'cab-pwr-2',
    fromDeviceId: 'dev-pdu',
    fromPortId: 'c13-1',
    toDeviceId: 'dev-sw1',
    toPortId: 'pwr-in',
    type: 'power',
    color: '#1e293b',
    label: 'Питание SW-POE-01',
    sag: 0.08,
  },
  {
    id: 'cab-pwr-3',
    fromDeviceId: 'dev-pdu',
    fromPortId: 'c13-2',
    toDeviceId: 'dev-rtr',
    toPortId: 'pwr-in',
    type: 'power',
    color: '#1e293b',
    label: 'Питание RTR-01',
    sag: 0.08,
  },
  {
    id: 'cab-pwr-4',
    fromDeviceId: 'dev-pdu',
    fromPortId: 'c13-3',
    toDeviceId: 'dev-srv1',
    toPortId: 'pwr-1',
    type: 'power',
    color: '#dc2626',
    label: 'Питание SRV-APP-01 (PSU 1)',
    sag: 0.08,
  },
  {
    id: 'cab-pwr-5',
    fromDeviceId: 'dev-ups',
    fromPortId: 'out-2',
    toDeviceId: 'dev-srv1',
    toPortId: 'pwr-2',
    type: 'power',
    color: '#dc2626',
    label: 'Резерв SRV-APP-01 (PSU 2)',
    sag: 0.08,
  },
];

const DEFAULT_GOST: GostSettings = {
  format: 'A3-landscape',
  customScale: null,
  docCode: 'ТШ-1-СС.01',
  objectName: 'Серверная стойка ТШ-1',
  drawingTitle: 'Схема компоновки телекоммуникационного шкафа',
  organization: 'RackForge 3D',
  stage: 'Р',
  sheetNumber: '1',
  sheetCount: '1',
  designer: '',
  checker: '',
  normControl: '',
  approver: '',
  dateStr: new Date().toLocaleDateString('ru-RU', { month: '2-digit', year: '2-digit' }),
  showFrontView: true,
  showSideView: true,
  showRearView: false,
  showDimensions: true,
  showCallouts: true,
  showSpecTable: true,
  showCables: false,
  colorCables: false,
};

export const CANVAS_BG_PRESETS: { name: string; hex: string }[] = [
  { name: 'Тёмный графит', hex: '#14181f' },
  { name: 'Глубокий чёрный', hex: '#090b10' },
  { name: 'Инженерный серый', hex: '#28313e' },
  { name: 'Светлый студийный', hex: '#e8edf3' },
  { name: 'Чистый белый', hex: '#ffffff' },
  { name: 'Тёплый светлый', hex: '#ede9e2' },
];

export function resolveCanvasBgColor(
  theme: 'dark' | 'light',
  canvasBgColor: string | null
): string {
  if (canvasBgColor && /^#[0-9a-fA-F]{6}$/.test(canvasBgColor)) {
    return canvasBgColor;
  }
  return theme === 'light' ? '#e8edf3' : '#14181f';
}

export function isLightHexColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 148;
}

export type ProjectTemplateId =
  | 'empty-42u'
  | 'wall-12u'
  | 'demo-24u'
  | 'tower-ups-32u'
  | 'full-47u'
  | 'datacenter-2x2';

function buildTowerUpsData(): { rack: RackConfig; devices: PlacedDevice[]; cables: CableConnection[] } {
  const rack: RackConfig = {
    name: 'Шкаф 32U + Башенный ИБП (на колёсах)',
    units: 32,
    widthMm: 600,
    depthMm: 800,
    color: '#cfd4d8',
    structure: 'cabinet',
    cableRoutingMode: 'tia-942',
    showVerticalManagers: true,
    frontDoorType: 'glass',
    rearDoorType: 'mesh',
    showSidePanels: false,
    showUnitLabels: true,
    showCables: true,
  };
  const devices: PlacedDevice[] = [
    { instanceId: 'tw-odf-1', templateId: 'odf-1u', label: 'ODF-01', startUnit: 32, mountSide: 'front' },
    { instanceId: 'tw-org-1', templateId: 'organizer-1u', label: 'Орг. 1U #1', startUnit: 31, mountSide: 'front' },
    { instanceId: 'tw-pp-1', templateId: 'patch-24', label: 'PP-01 (24p)', startUnit: 30, mountSide: 'front' },
    { instanceId: 'tw-org-2', templateId: 'organizer-1u', label: 'Орг. 1U #2', startUnit: 29, mountSide: 'front' },
    { instanceId: 'tw-sw-1', templateId: 'eltex-mes2324p', label: 'SW-POE-01', startUnit: 28, mountSide: 'front', mgmtIp: '192.168.10.2' },
    { instanceId: 'tw-sw-2', templateId: 'dlink-dgs-1210-28', label: 'SW-LAN-02', startUnit: 27, mountSide: 'front', mgmtIp: '192.168.10.3' },
    { instanceId: 'tw-rtr-1', templateId: 'mt-ccr2004-16g', label: 'GW-CCR-01', startUnit: 25, mountSide: 'front', mgmtIp: '192.168.10.1' },
    { instanceId: 'tw-nvr-1', templateId: 'hikvision-ds7732ni', label: 'NVR-32CH', startUnit: 12, mountSide: 'front', mgmtIp: '192.168.10.20' },
    { instanceId: 'tw-srv-1', templateId: 'dell-r650', label: 'SRV-MAIN-01', startUnit: 8, mountSide: 'front', mgmtIp: '192.168.10.10' },
    { instanceId: 'tw-srv-2', templateId: 'server-2u', label: 'SRV-ARCH-02', startUnit: 5, mountSide: 'front', mgmtIp: '192.168.10.11' },
    { instanceId: 'tw-pdu-a', templateId: 'pdu-1u', label: 'PDU-A (Тыл)', startUnit: 16, mountSide: 'rear' },
    { instanceId: 'tw-pdu-b', templateId: 'pdu-1u', label: 'PDU-B (Тыл)', startUnit: 14, mountSide: 'rear' },
    {
      instanceId: 'tw-ups-tower',
      templateId: 'apc-srt-6000-tower',
      label: 'APC SRT 6000 (Пол)',
      startUnit: 1,
      mountSide: 'front',
      surface: 'floor-side',
      shelfOffsetX: 1,
      shelfOffsetZ: 0.06,
      mgmtIp: '192.168.10.250',
    },
    {
      instanceId: 'tw-roof-rtr',
      templateId: 'mt-hex-s',
      label: 'MikroTik hEX (Крыша)',
      startUnit: 32,
      mountSide: 'front',
      surface: 'rack-roof',
      shelfOffsetX: -0.1,
      shelfOffsetZ: 0.04,
      mgmtIp: '192.168.10.254',
    },
    {
      instanceId: 'tw-stack-mc',
      templateId: 'media-conv-1g',
      label: 'Медиаконв. (На SRV)',
      startUnit: 5,
      mountSide: 'front',
      surface: 'on-device',
      parentDeviceId: 'tw-srv-2',
      shelfOffsetX: -0.12,
      shelfOffsetZ: 0.02,
    },
  ];
  const cables: CableConnection[] = [
    { id: 'tw-c1', fromDeviceId: 'tw-ups-tower', fromPortId: 'out-1', toDeviceId: 'tw-pdu-a', toPortId: 'pdu-in', type: 'power', color: '#1e293b', label: 'UPS-TO-PDU-A', sag: 0.08 },
    { id: 'tw-c2', fromDeviceId: 'tw-ups-tower', fromPortId: 'out-2', toDeviceId: 'tw-pdu-b', toPortId: 'pdu-in', type: 'power', color: '#dc2626', label: 'UPS-TO-PDU-B', sag: 0.08 },
    { id: 'tw-c3', fromDeviceId: 'tw-pdu-a', fromPortId: 'c13-1', toDeviceId: 'tw-srv-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-SRV1-A', sag: 0.08 },
    { id: 'tw-c4', fromDeviceId: 'tw-pdu-b', fromPortId: 'c13-1', toDeviceId: 'tw-srv-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-SRV1-B', sag: 0.08 },
    { id: 'tw-c5', fromDeviceId: 'tw-pdu-a', fromPortId: 'c13-2', toDeviceId: 'tw-sw-1', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR-SW1', sag: 0.08 },
    { id: 'tw-c6', fromDeviceId: 'tw-pdu-b', fromPortId: 'c13-2', toDeviceId: 'tw-nvr-1', toPortId: 'pwr-in', type: 'power', color: '#dc2626', label: 'PWR-NVR', sag: 0.08 },
    { id: 'tw-c7', fromDeviceId: 'tw-odf-1', fromPortId: 'lc-1', toDeviceId: 'tw-sw-1', toPortId: 'te1/0/-1', type: 'fiber', color: '#06b6d4', label: 'OPT-UPLINK', sag: 0.1 },
    { id: 'tw-c8', fromDeviceId: 'tw-pp-1', fromPortId: 'pp-1', toDeviceId: 'tw-sw-1', toPortId: 'gi1/0/-1', type: 'utp', color: '#38bdf8', label: 'LAN-01', sag: 0.1 },
    { id: 'tw-c9', fromDeviceId: 'tw-pp-1', fromPortId: 'pp-2', toDeviceId: 'tw-sw-1', toPortId: 'gi1/0/-2', type: 'utp', color: '#22c55e', label: 'CAM-01', sag: 0.1 },
    { id: 'tw-c10', fromDeviceId: 'tw-rtr-1', fromPortId: 'sfp+-1', toDeviceId: 'tw-sw-1', toPortId: 'te1/0/-2', type: 'fiber', color: '#facc15', label: 'GW-10G', sag: 0.1 },
  ];
  return { rack, devices, cables };
}

export function createTemplateProjectFile(
  template: ProjectTemplateId,
  customName?: string
): RackProjectFile {
  const savedAt = new Date().toISOString();
  const title = customName?.trim();

  if (template === 'datacenter-2x2') {
    const preset = createDatacenter2x2Preset();
    const first = preset.racks[0];
    const dcName = title || preset.config.name;
    return {
      version: 1,
      savedAt,
      rack: { ...first.rack },
      devices: first.devices.map((d) => ({ ...d })),
      cables: first.cables.map((c) => ({ ...c })),
      gost: { ...first.gost },
      datacenter: {
        config: { ...preset.config, name: dcName },
        racks: preset.racks,
        links: preset.links,
        activeRackId: first.id,
      },
    };
  }

  if (template === 'full-47u') {
    const rackName = title || FULL_47U_RACK.name;
    return {
      version: 1,
      savedAt,
      rack: { ...FULL_47U_RACK, name: rackName },
      devices: FULL_47U_DEVICES.map((d) => ({
        ...d,
        ...(d.serverConfig
          ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
          : {}),
      })),
      cables: FULL_47U_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  if (template === 'tower-ups-32u') {
    const tw = buildTowerUpsData();
    const rackName = title || tw.rack.name;
    return {
      version: 1,
      savedAt,
      rack: { ...tw.rack, name: rackName },
      devices: tw.devices,
      cables: tw.cables,
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  if (template === 'demo-24u') {
    const rackName = title || DEMO_RACK.name;
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: rackName },
      devices: DEMO_DEVICES.map((d) => ({ ...d })),
      cables: DEMO_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  if (template === 'wall-12u') {
    const rackName = title || 'Настенный шкаф ШТК-12U';
    return {
      version: 1,
      savedAt,
      rack: {
        ...DEMO_RACK,
        name: rackName,
        units: 12,
        widthMm: 600,
        depthMm: 450,
        structure: 'wall-cabinet',
        frontDoorType: 'glass',
        rearDoorType: 'solid',
        showSidePanels: false,
      },
      devices: [],
      cables: [],
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  // empty-42u
  const rackName = title || 'Серверный шкаф 42U';
  return {
    version: 1,
    savedAt,
    rack: {
      ...DEMO_RACK,
      name: rackName,
      units: 42,
      widthMm: 600,
      depthMm: 1000,
      structure: 'cabinet',
      frontDoorType: 'none',
      rearDoorType: 'none',
      showSidePanels: false,
    },
    devices: [],
    cables: [],
    gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
  };
}

export const useRackStore = create<RackStoreState>((set, get) => ({
  rack: { ...DEMO_RACK },
  devices: DEMO_DEVICES.map((d) => ({ ...d })),
  cables: DEMO_CABLES.map((c) => ({ ...c })),
  customTemplates: getCustomTemplates(),

  historyPast: [],
  historyFuture: [],

  mode: 'build',
  activeLeftTab: 'catalog',
  selectedDeviceId: null,
  selectedCableId: null,
  placingTemplateId: null,
  movingDeviceId: null,
  pendingPort: null,
  batchPorts: [],
  batchTargetPorts: [],
  hoveredUnit: null,
  cameraPreset: 'iso',
  cameraTrigger: 0,

  activeCableType: 'utp',
  activeCableColor: '#38bdf8',
  activeCableSag: 0.1,

  theme:
    (typeof window !== 'undefined' &&
      (window.localStorage.getItem('rackforge-theme') as 'dark' | 'light')) ||
    'dark',
  canvasBgColor:
    (typeof window !== 'undefined' &&
      window.localStorage.getItem('rackforge-bg-color')) ||
    null,
  thermalMode: false,
  ambientTempC: 22,
  roofFansEnabled: true,
  readOnly: false,
  specsDeviceId: null,
  contextMenu: null,
  gost: { ...DEFAULT_GOST },
  statusToast: null,

  dcSubMode: 'hall',
  dcEditViewMode: '2d',
  dcConfig: {
    name: 'Машинный зал ЦОД (2×2)',
    layout: 'cold-aisle',
    aisleWidthMm: 1200,
    rackGapMm: 40,
    showOverheadTrays: true,
    showRaisedFloor: true,
  },
  dcRacks: [],
  dcLinks: [],
  activeRackId: null,
  selectedDcLinkId: null,

  currentProjectId: null,
  currentProjectName: DEMO_RACK.name,
  projectManagerOpen: true,
  lastSavedAt: null,
  projectSaveStatus: 'saved',

  setProjectManagerOpen: (open) => set({ projectManagerOpen: open }),

  setCurrentProjectMeta: (id, name) =>
    set({
      currentProjectId: id,
      currentProjectName: name,
    }),

  setProjectSaveStatus: (status, savedAt) =>
    set((state) => ({
      projectSaveStatus: status,
      lastSavedAt: savedAt ?? state.lastSavedAt,
    })),

  openStoredProject: (id, name, data) => {
    get().importProject(data);
    const hasDc = Boolean(data.datacenter && Array.isArray(data.datacenter.racks) && data.datacenter.racks.length > 0);
    set({
      currentProjectId: id,
      currentProjectName: name,
      projectManagerOpen: false,
      mode: hasDc ? 'dc' : 'build',
      dcSubMode: 'hall',
      historyPast: [],
      historyFuture: [],
      projectSaveStatus: 'saved',
      lastSavedAt: data.savedAt || new Date().toISOString(),
      statusToast: `Открыт проект: ${name}`,
    });
  },

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const previous = state.historyPast[state.historyPast.length - 1];
      const nextPast = state.historyPast.slice(0, -1);
      const current = cloneSnapshot(state.rack, state.devices, state.cables);
      const nextFuture = [current, ...state.historyFuture].slice(0, MAX_HISTORY);

      const validIds = new Set(previous.devices.map((d) => d.instanceId));
      const validCables = new Set(previous.cables.map((c) => c.id));
      return {
        rack: previous.rack,
        devices: previous.devices,
        cables: previous.cables,
        historyPast: nextPast,
        historyFuture: nextFuture,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId)
            ? state.selectedDeviceId
            : null,
        selectedCableId:
          state.selectedCableId && validCables.has(state.selectedCableId)
            ? state.selectedCableId
            : null,
        pendingPort: null,
        placingTemplateId: null,
        statusToast: 'Отменено (Ctrl+Z)',
      };
    }),

  redo: () =>
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      const nextFuture = state.historyFuture.slice(1);
      const current = cloneSnapshot(state.rack, state.devices, state.cables);
      const nextPast = [...state.historyPast, current].slice(-MAX_HISTORY);

      const validIds = new Set(next.devices.map((d) => d.instanceId));
      const validCables = new Set(next.cables.map((c) => c.id));
      return {
        rack: next.rack,
        devices: next.devices,
        cables: next.cables,
        historyPast: nextPast,
        historyFuture: nextFuture,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId)
            ? state.selectedDeviceId
            : null,
        selectedCableId:
          state.selectedCableId && validCables.has(state.selectedCableId)
            ? state.selectedCableId
            : null,
        pendingPort: null,
        placingTemplateId: null,
        statusToast: 'Возвращено (Ctrl+Y)',
      };
    }),

  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('rackforge-theme', next);
      }
      return { theme: next };
    }),

  setCanvasBgColor: (color) =>
    set(() => {
      if (typeof window !== 'undefined') {
        if (color) {
          window.localStorage.setItem('rackforge-bg-color', color);
        } else {
          window.localStorage.removeItem('rackforge-bg-color');
        }
      }
      return { canvasBgColor: color };
    }),

  setReadOnly: (readOnly) => set({ readOnly }),

  toggleThermalMode: () =>
    set((state) => {
      const next = !state.thermalMode;
      const is3D = state.mode === 'build' || state.mode === 'cable' || state.mode === 'dc';
      const nextMode = next && !is3D ? 'build' : state.mode;
      return {
        thermalMode: next,
        mode: nextMode,
        statusToast: next
          ? state.mode === 'dc' && state.dcSubMode === 'hall'
            ? '3D-теплокарта зала ЦОД включена — показан нагрев стоек и коридоры'
            : '3D-теплокарта включена — показаны зоны нагрева и потоки воздуха'
          : '3D-теплокарта отключена',
      };
    }),

  setThermalMode: (active) => set({ thermalMode: active }),

  setAmbientTempC: (tempC) =>
    set({ ambientTempC: Math.max(15, Math.min(35, Math.round(tempC))) }),

  setRoofFansEnabled: (enabled) => set({ roofFansEnabled: enabled }),

  openDeviceSpecs: (deviceId) =>
    set({
      specsDeviceId: deviceId,
      contextMenu: null,
    }),

  openDeviceContextMenu: (deviceId, x, y) =>
    set({
      selectedDeviceId: deviceId,
      selectedCableId: null,
      contextMenu: { deviceId, x, y },
    }),

  closeDeviceContextMenu: () => set({ contextMenu: null }),

  updateGost: (patch) =>
    set((state) => ({
      gost: { ...state.gost, ...patch },
    })),

  setMode: (mode) => {
    if (mode === 'dc') {
      get().enterDatacenterMode();
      return;
    }
    set((state) => {
      // Sync active rack changes back into dcRacks when leaving dc edit mode
      const syncedDcRacks =
        state.activeRackId && state.dcRacks.length > 0
          ? state.dcRacks.map((r) =>
              r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
                ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
                : r
            )
          : state.dcRacks;
      // If user only previewed their single cabinet in DC hall without adding extra racks/links,
      // keep the project as a single cabinet when returning to 2D/3D/X-Ray/GOST
      const keepDc = syncedDcRacks.length > 1 || state.dcLinks.length > 0;
      return {
        mode,
        dcRacks: keepDc ? syncedDcRacks : [],
        activeRackId: keepDc ? state.activeRackId : null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        hoveredUnit: null,
        activeLeftTab: mode === 'cable' ? 'cables' : state.activeLeftTab,
      };
    });
  },

  enterDatacenterMode: () =>
    set((state) => {
      if (state.dcRacks.length === 0) {
        // NEVER discard the user's current cabinet! Place it as R1-A in the Datacenter Hall.
        const userRackId = 'dc-r1a';
        const userEntry: DatacenterRackEntry = {
          id: userRackId,
          code: 'R1-A',
          row: 'A',
          unitKind: 'rack',
          rack: { ...state.rack },
          devices: state.devices.map((d) => ({
            ...d,
            ...(d.serverConfig
              ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
              : {}),
          })),
          cables: state.cables.map((c) => ({ ...c })),
          gost: { ...state.gost },
        };
        return {
          mode: 'dc',
          dcSubMode: 'hall',
          dcConfig: {
            ...state.dcConfig,
            name: state.rack.name || 'Машинный зал ЦОД',
          },
          dcRacks: [userEntry],
          dcLinks: [],
          activeRackId: userRackId,
          selectedDeviceId: null,
          selectedCableId: null,
          selectedDcLinkId: null,
          placingTemplateId: null,
          movingDeviceId: null,
          pendingPort: null,
          statusToast: `Ваш шкаф «${state.rack.name}» открыт в Зале ЦОД как R1-A — добавляйте соседние стойки справа`,
        };
      }
      // Sync active rack back into dcRacks before showing hall
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      return {
        mode: 'dc',
        dcSubMode: 'hall',
        dcRacks: synced,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
      };
    }),

  loadDatacenter2x2Preset: () =>
    set((state) => {
      const preset = createDatacenter2x2Preset();
      const first = preset.racks[0];
      return {
        ...pushHistory(state),
        mode: 'dc',
        dcSubMode: 'hall',
        dcConfig: preset.config,
        dcRacks: preset.racks,
        dcLinks: preset.links,
        activeRackId: first.id,
        rack: { ...first.rack },
        devices: first.devices.map((d) => ({ ...d })),
        cables: first.cables.map((c) => ({ ...c })),
        gost: { ...first.gost },
        selectedDeviceId: null,
        selectedCableId: null,
        selectedDcLinkId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        statusToast: 'Загружен пресет ЦОД 2×2 (4 стойки, 2 ряда, 9 межшкафных магистралей)',
      };
    }),

  updateDcConfig: (patch) =>
    set((state) => ({
      dcConfig: { ...state.dcConfig, ...patch },
    })),

  selectDcRack: (rackId) =>
    set((state) => {
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      const target = synced.find((r) => r.id === rackId);
      if (!target) return state;
      if (target.unitKind && target.unitKind !== 'rack') {
        return {
          dcRacks: synced,
          activeRackId: target.id,
          selectedDcLinkId: null,
        };
      }
      return {
        dcRacks: synced,
        activeRackId: target.id,
        rack: { ...target.rack },
        devices: target.devices.map((d) => ({ ...d })),
        cables: target.cables.map((c) => ({ ...c })),
        gost: { ...target.gost },
        selectedDeviceId: null,
        selectedCableId: null,
        selectedDcLinkId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
      };
    }),

  enterDcRackEdit: (rackId, viewMode) => {
    const targetId = rackId ?? get().activeRackId ?? get().dcRacks[0]?.id;
    if (targetId && targetId !== get().activeRackId) {
      get().selectDcRack(targetId);
    }
    set((state) => {
      const activeEntry = state.dcRacks.find((r) => r.id === (targetId ?? state.activeRackId));
      return {
        mode: 'dc',
        dcSubMode: 'edit-rack',
        dcEditViewMode: viewMode ?? state.dcEditViewMode,
        selectedDcLinkId: null,
        statusToast: activeEntry
          ? `Редактирование шкафа ${activeEntry.code} (${activeEntry.rack.name})`
          : 'Режим редактирования шкафа',
      };
    });
  },

  exitDcRackEdit: () =>
    set((state) => {
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      return {
        mode: 'dc',
        dcSubMode: 'hall',
        dcRacks: synced,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        statusToast: 'Возврат в обзор зала ЦОД — изменения шкафа сохранены',
      };
    }),

  setDcEditViewMode: (viewMode) =>
    set({
      dcEditViewMode: viewMode,
      placingTemplateId: null,
      movingDeviceId: null,
      pendingPort: null,
    }),

  addDcRack: (row, duplicateFromId) =>
    set((state) => {
      if (state.dcRacks.length >= 10) {
        return { statusToast: 'Максимум 10 стоек в машинном зале' };
      }
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;

      const rowCount = synced.filter((r) => r.row === row).length + 1;
      const code = `R${rowCount}-${row}`;
      const newId = `dc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const source = duplicateFromId ? synced.find((r) => r.id === duplicateFromId) : null;
      let newEntry: DatacenterRackEntry;

      if (source) {
        const idMap = new Map<string, string>();
        const clonedDevices = source.devices.map((d, idx) => {
          const nid = `${newId}-d${idx}`;
          idMap.set(d.instanceId, nid);
          return {
            ...d,
            instanceId: nid,
            ...(d.serverConfig
              ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
              : {}),
          };
        });
        const remappedDevices = clonedDevices.map((d) =>
          d.shelfId && idMap.has(d.shelfId) ? { ...d, shelfId: idMap.get(d.shelfId) } : d
        );
        const clonedCables = source.cables.map((c, idx) => ({
          ...c,
          id: `${newId}-c${idx}`,
          fromDeviceId: idMap.get(c.fromDeviceId) ?? c.fromDeviceId,
          toDeviceId: idMap.get(c.toDeviceId) ?? c.toDeviceId,
        }));
        newEntry = {
          id: newId,
          code,
          row,
          rack: { ...source.rack, name: `${code} · Копия` },
          devices: remappedDevices,
          cables: clonedCables,
          gost: { ...source.gost, drawingTitle: `Компоновка шкафа ${code}` },
        };
      } else {
        newEntry = {
          id: newId,
          code,
          row,
          rack: {
            ...DEMO_RACK,
            name: `${code} · Новый шкаф`,
            units: 42,
            widthMm: 800,
            depthMm: 1000,
            color: '#262b33',
            frontDoorType: 'mesh',
            rearDoorType: 'mesh',
            showSidePanels: true,
          },
          devices: [],
          cables: [],
          gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${code}` },
        };
      }

      const nextRacks = [...synced, newEntry];
      return {
        dcRacks: nextRacks,
        activeRackId: newEntry.id,
        rack: { ...newEntry.rack },
        devices: newEntry.devices,
        cables: newEntry.cables,
        gost: { ...newEntry.gost },
        statusToast: `Добавлен шкаф ${code} в Ряд ${row}`,
      };
    }),

  addDcSpecialUnit: (row, unitKind) =>
    set((state) => {
      if (state.dcRacks.length >= 10) {
        return { statusToast: 'Максимум 10 объектов в машинном зале' };
      }
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      const isCooler = unitKind === 'inrow-cooler';
      const idx = synced.filter((r) => r.unitKind === unitKind).length + 1;
      const code = isCooler ? `AC-${idx}${row}` : `UPS-${idx}${row}`;
      const newId = `dc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const newEntry: DatacenterRackEntry = {
        id: newId,
        code,
        row,
        unitKind,
        coolingKw: isCooler ? 12 : undefined,
        upsRatedVa: isCooler ? undefined : 10000,
        rack: {
          ...DEMO_RACK,
          name: isCooler
            ? `Кондиционер InRow ${idx} (12 кВт холода)`
            : `Напольный ИБП на колёсах ${idx} (10 кВА)`,
          units: isCooler ? 42 : 28,
          widthMm: 600,
          depthMm: isCooler ? 1000 : 800,
          color: isCooler ? '#1e3a5f' : '#1b2028',
          frontDoorType: 'mesh',
          rearDoorType: 'mesh',
          showSidePanels: true,
        },
        devices: [],
        cables: [],
        gost: { ...DEFAULT_GOST, drawingTitle: code },
      };

      return {
        dcRacks: [...synced, newEntry],
        activeRackId: newEntry.id,
        statusToast: isCooler
          ? `Добавлен рядный кондиционер ${code} (12 кВт холода) в Ряд ${row}`
          : `Добавлен передвижной ИБП на колёсах ${code} (10 кВА) в Ряд ${row}`,
      };
    }),

  removeDcRack: (rackId) =>
    set((state) => {
      if (state.dcRacks.length <= 1) {
        return { statusToast: 'В зале должна оставаться хотя бы одна стойка' };
      }
      const nextRacks = state.dcRacks.filter((r) => r.id !== rackId);
      const nextLinks = state.dcLinks.filter(
        (l) => l.fromRackId !== rackId && l.toRackId !== rackId
      );
      const nextActive =
        state.activeRackId === rackId ? nextRacks[0] : nextRacks.find((r) => r.id === state.activeRackId) ?? nextRacks[0];
      return {
        dcRacks: nextRacks,
        dcLinks: nextLinks,
        activeRackId: nextActive.id,
        rack: { ...nextActive.rack },
        devices: nextActive.devices,
        cables: nextActive.cables,
        gost: { ...nextActive.gost },
        statusToast: 'Стойка удалена из зала ЦОД',
      };
    }),

  moveDcRackRow: (rackId, row) =>
    set((state) => ({
      dcRacks: state.dcRacks.map((r) => (r.id === rackId ? { ...r, row } : r)),
      statusToast: `Стойка перенесена в Ряд ${row}`,
    })),

  addDcLink: (link) =>
    set((state) => {
      const id = `dclnk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      return {
        dcLinks: [...state.dcLinks, { ...link, id }],
        selectedDcLinkId: id,
        statusToast: `Проложена межшкафная магистраль: ${link.label}`,
      };
    }),

  removeDcLink: (linkId) =>
    set((state) => ({
      dcLinks: state.dcLinks.filter((l) => l.id !== linkId),
      selectedDcLinkId: state.selectedDcLinkId === linkId ? null : state.selectedDcLinkId,
      statusToast: 'Межшкафная магистраль удалена',
    })),

  selectDcLink: (linkId) => set({ selectedDcLinkId: linkId }),

  setActiveLeftTab: (tab) => set({ activeLeftTab: tab }),

  updateRack: (patch) =>
    set((state) => {
      const nextUnits =
        patch.units !== undefined ? Math.max(6, Math.min(47, Math.round(patch.units))) : state.rack.units;
      const mergedRack: RackConfig = { ...state.rack, ...patch, units: nextUnits };
      const nextRack: RackConfig =
        mergedRack.structure === 'wall-cabinet' && mergedRack.rearDoorType === 'mesh'
          ? { ...mergedRack, rearDoorType: 'solid' }
          : mergedRack;

      // If rack height shrank below some installed devices, keep devices clamped only if valid or remove overflow
      const validDevices = state.devices.filter((dev) => {
        const tpl = resolveDeviceTemplate(dev);
        return tpl && dev.startUnit + tpl.uHeight - 1 <= nextUnits;
      });
      const validIds = new Set(validDevices.map((d) => d.instanceId));
      const validCables = state.cables.filter(
        (c) => validIds.has(c.fromDeviceId) && validIds.has(c.toDeviceId)
      );

      const removedCount = state.devices.length - validDevices.length;
      return {
        ...pushHistory(state),
        rack: nextRack,
        devices: validDevices,
        cables: validCables,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId) ? state.selectedDeviceId : null,
        statusToast:
          removedCount > 0
            ? `Высота уменьшена до ${nextUnits}U — снято устройств вне диапазона: ${removedCount}`
            : state.statusToast,
      };
    }),

  triggerCamera: (preset) =>
    set((state) => ({ cameraPreset: preset, cameraTrigger: state.cameraTrigger + 1 })),

  startPlacingDevice: (templateId) =>
    set((state) => ({
      placingTemplateId: templateId,
      movingDeviceId: null,
      mode: state.mode === '2d' ? '2d' : 'build',
      pendingPort: null,
      selectedCableId: null,
    })),

  startMovingDevice: (instanceId) =>
    set((state) => {
      if (state.readOnly) return state;
      if (!instanceId) {
        return { movingDeviceId: null, hoveredUnit: null };
      }
      const dev = state.devices.find((d) => d.instanceId === instanceId);
      if (!dev) return state;
      return {
        movingDeviceId: instanceId,
        selectedDeviceId: instanceId,
        placingTemplateId: null,
        pendingPort: null,
        selectedCableId: null,
        mode: state.mode === '2d' ? '2d' : 'build',
        statusToast: dev.shelfId
          ? `Перемещение «${dev.label}»: кликните в любое свободное место на полке`
          : `Перемещение «${dev.label}»: кликните по нужному юниту на стойке`,
      };
    }),

  setHoveredUnit: (unit) => set({ hoveredUnit: unit }),

  placeDeviceAtUnit: (templateId, startUnit, mountSideOverride) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    if (!tpl) return false;
    const mountSide = mountSideOverride ?? tpl.defaultMountSide ?? 'front';

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        startUnit,
        tpl.uHeight,
        mountSide,
        tpl.depthMm,
        state.rack.depthMm
      )
    ) {
      set({ statusToast: `Юнит ${startUnit}U занят или не хватает места` });
      return false;
    }

    const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
    const newDevice: PlacedDevice = {
      instanceId: makeId('dev'),
      templateId,
      label: `${tpl.shortName} #${sameCount}`,
      startUnit,
      mountSide,
      ...(tpl.visualStyle === 'custom-server' ? { serverConfig: getDefaultServerConfig() } : {}),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, newDevice],
      selectedDeviceId: newDevice.instanceId,
      selectedCableId: null,
      placingTemplateId: null,
      hoveredUnit: null,
      statusToast: `Установлено: ${newDevice.label} (${startUnit}U)`,
    });
    return true;
  },

  placeDeviceOnShelf: (templateId, shelfId, offsetX, offsetZ = 0.012) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    const shelf = state.devices.find((d) => d.instanceId === shelfId);
    const shelfTpl = shelf ? resolveDeviceTemplate(shelf) : null;
    if (!tpl || tpl.formFactor !== 'shelf' || !shelf) return false;

    const widthMm = tpl.widthMm ?? 120;
    const shelfDepthMm = shelfTpl?.depthMm ?? 350;
    const clampedZ = Math.max(
      SHELF_MIN_Z,
      Math.min(shelfDepthMm / 1000 - SHELF_REAR_MARGIN - tpl.depthMm / 1000, offsetZ)
    );
    const clampedX = Math.max(
      -SHELF_HALF_USABLE_W + widthMm / 2000,
      Math.min(SHELF_HALF_USABLE_W - widthMm / 2000, offsetX)
    );

    if (
      !canPlaceOnShelf(
        state.devices,
        shelfId,
        clampedX,
        clampedZ,
        widthMm,
        tpl.depthMm,
        shelfDepthMm
      )
    ) {
      set({ statusToast: 'На этой части полки недостаточно места' });
      return false;
    }

    const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
    const newDevice: PlacedDevice = {
      instanceId: makeId('dev'),
      templateId,
      label: `${tpl.shortName} #${sameCount}`,
      startUnit: shelf.startUnit,
      mountSide: shelf.mountSide,
      shelfId,
      shelfOffsetX: Number(clampedX.toFixed(3)),
      shelfOffsetZ: Number(clampedZ.toFixed(3)),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, newDevice],
      selectedDeviceId: newDevice.instanceId,
      selectedCableId: null,
      placingTemplateId: null,
      movingDeviceId: null,
      hoveredUnit: null,
      statusToast: `Установлено на полку (${shelf.startUnit}U): ${newDevice.label}`,
    });
    return true;
  },

  quickAddDevice: (templateId) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    if (!tpl) return false;

    // Floor-standing Tower / Rolling UPS -> place directly on the floor beside the rack
    if (tpl.formFactor === 'tower') {
      const existingTowers = state.devices.filter(
        (d) => d.surface === 'floor-side' || DEVICE_CATALOG_MAP[d.templateId]?.formFactor === 'tower'
      );
      const count = state.devices.filter((d) => d.templateId === templateId).length + 1;
      const sideX = existingTowers.length % 2 === 0 ? 1 : -1;
      const newTower: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId,
        label: `${tpl.shortName} #${count}`,
        startUnit: 1,
        mountSide: 'front',
        surface: 'floor-side',
        shelfOffsetX: sideX,
        shelfOffsetZ: 0.06,
      };
      set({
        ...pushHistory(state),
        devices: [...state.devices, newTower],
        selectedDeviceId: newTower.instanceId,
        selectedCableId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        statusToast: `Установлен на пол рядом со шкафом: ${newTower.label}`,
      });
      return true;
    }

    // Non-rackmount desktop device -> place onto any free 2D spot on an existing shelf (or auto-install a 1U shelf)
    if (tpl.formFactor === 'shelf') {
      const widthMm = tpl.widthMm ?? 120;
      const shelves = state.devices.filter(
        (d) => DEVICE_CATALOG_MAP[d.templateId]?.visualStyle === 'shelf'
      );

      for (const shelf of shelves) {
        const shelfDepthMm = resolveDeviceTemplate(shelf)?.depthMm ?? 350;
        const spot = findFreeShelfPosition(
          state.devices,
          shelf.instanceId,
          widthMm,
          tpl.depthMm,
          shelfDepthMm
        );
        if (spot) {
          return get().placeDeviceOnShelf(templateId, shelf.instanceId, spot.x, spot.z);
        }
      }

      // No shelf with free space found -> auto-install a 1U cantilever shelf first
      const shelfTpl = DEVICE_CATALOG_MAP['shelf-1u'];
      const freeUnit = findFreeUnit(
        state.devices,
        state.rack.units,
        shelfTpl.uHeight,
        'front',
        shelfTpl.depthMm,
        state.rack.depthMm,
        false
      );
      if (freeUnit === null) {
        set({ statusToast: 'Нет свободного места для консольной полки 1U' });
        return false;
      }

      const shelfCount = shelves.length + 1;
      const newShelf: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId: 'shelf-1u',
        label: `Полка 1U #${shelfCount}`,
        startUnit: freeUnit,
        mountSide: 'front',
      };
      const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
      const startX = -SHELF_HALF_USABLE_W + widthMm / 2000 + 0.012;
      const newDesktop: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId,
        label: `${tpl.shortName} #${sameCount}`,
        startUnit: freeUnit,
        mountSide: 'front',
        shelfId: newShelf.instanceId,
        shelfOffsetX: Number(startX.toFixed(3)),
        shelfOffsetZ: 0.012,
      };

      set({
        ...pushHistory(state),
        devices: [...state.devices, newShelf, newDesktop],
        selectedDeviceId: newDesktop.instanceId,
        selectedCableId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        statusToast: `Добавлена полка (${freeUnit}U) и установлено: ${newDesktop.label}`,
      });
      return true;
    }

    const mountSide = tpl.defaultMountSide ?? 'front';
    // Heavy gear (UPS, servers) defaults from bottom up; network gear from top down
    const preferTop =
      tpl.category === 'switches' ||
      tpl.category === 'routers' ||
      tpl.category === 'patching' ||
      tpl.category === 'accessory';
    const freeUnit = findFreeUnit(
      state.devices,
      state.rack.units,
      tpl.uHeight,
      mountSide,
      tpl.depthMm,
      state.rack.depthMm,
      preferTop
    );
    if (freeUnit === null) {
      set({ statusToast: `Нет свободных ${tpl.uHeight}U в стойке` });
      return false;
    }
    return get().placeDeviceAtUnit(templateId, freeUnit);
  },

  moveDevice: (instanceId, newStartUnit, newMountSide) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;
    const targetMountSide = newMountSide ?? target.mountSide;

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        newStartUnit,
        tpl.uHeight,
        targetMountSide,
        tpl.depthMm,
        state.rack.depthMm,
        instanceId
      )
    ) {
      set({ statusToast: `Невозможно перенести в ${newStartUnit}U — слот занят` });
      return false;
    }

    set({
      ...pushHistory(state),
      movingDeviceId: null,
      hoveredUnit: null,
      devices: state.devices.map((d) => {
        if (d.instanceId === instanceId) {
          return { ...d, startUnit: newStartUnit, mountSide: targetMountSide };
        }
        // Keep shelf children synced to parent shelf unit & mountSide
        if (d.shelfId === instanceId) {
          return { ...d, startUnit: newStartUnit, mountSide: targetMountSide };
        }
        return d;
      }),
    });
    return true;
  },

  duplicateDeviceToUnit: (sourceInstanceId, newStartUnit, newMountSide) => {
    const state = get();
    const source = state.devices.find((d) => d.instanceId === sourceInstanceId);
    if (!source || source.shelfId) return false;
    const tpl = resolveDeviceTemplate(source);
    if (!tpl) return false;
    const targetMountSide = newMountSide ?? source.mountSide;

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        newStartUnit,
        tpl.uHeight,
        targetMountSide,
        tpl.depthMm,
        state.rack.depthMm
      )
    ) {
      set({ statusToast: `Невозможно скопировать в ${newStartUnit}U — слот занят` });
      return false;
    }

    // Smart auto-increment label: "SW-01" -> "SW-02", "Patch #1" -> "Patch #2", else "<name> (2)"
    const existingLabels = new Set(state.devices.map((d) => d.label));
    const numMatch = source.label.match(/^(.*?)(\d+)([^0-9]*)$/);
    let nextLabel = `${source.label} (копия)`;
    if (numMatch) {
      const [, prefix, digits, suffix] = numMatch;
      const padLen = digits.length;
      let n = parseInt(digits, 10) + 1;
      while (n < 999) {
        const candidate = `${prefix}${String(n).padStart(padLen, '0')}${suffix}`;
        if (!existingLabels.has(candidate)) {
          nextLabel = candidate;
          break;
        }
        n++;
      }
    } else {
      let idx = 2;
      while (existingLabels.has(`${source.label} #${idx}`)) idx++;
      nextLabel = `${source.label} #${idx}`;
    }

    const copyDevice: PlacedDevice = {
      ...source,
      instanceId: makeId('dev'),
      label: nextLabel,
      startUnit: newStartUnit,
      mountSide: targetMountSide,
      mgmtIp: undefined,
      ...(source.serverConfig
        ? {
            serverConfig: {
              ...source.serverConfig,
              drivesGb: [...source.serverConfig.drivesGb],
            },
          }
        : {}),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, copyDevice],
      selectedDeviceId: copyDevice.instanceId,
      selectedCableId: null,
      movingDeviceId: null,
      hoveredUnit: null,
      statusToast: `Скопировано: ${copyDevice.label} → ${newStartUnit}U`,
    });
    return true;
  },

  moveDeviceOnShelf: (instanceId, newOffsetX, newOffsetZ, newShelfId) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || !target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;

    const shelfId = newShelfId ?? target.shelfId;
    const shelf = state.devices.find((d) => d.instanceId === shelfId);
    if (!shelf) return false;
    const shelfDepthMm = resolveDeviceTemplate(shelf)?.depthMm ?? 350;

    const widthMm = tpl.widthMm ?? 120;
    const halfW = widthMm / 2000;
    const clampedX = Math.max(
      -SHELF_HALF_USABLE_W + halfW,
      Math.min(SHELF_HALF_USABLE_W - halfW, newOffsetX)
    );
    const rawZ = newOffsetZ !== undefined ? newOffsetZ : target.shelfOffsetZ ?? 0.012;
    const clampedZ = Math.max(
      SHELF_MIN_Z,
      Math.min(shelfDepthMm / 1000 - SHELF_REAR_MARGIN - tpl.depthMm / 1000, rawZ)
    );

    if (
      !canPlaceOnShelf(
        state.devices,
        shelfId,
        clampedX,
        clampedZ,
        widthMm,
        tpl.depthMm,
        shelfDepthMm,
        instanceId
      )
    ) {
      set({ statusToast: 'Мешает соседнее устройство на полке' });
      return false;
    }

    set({
      ...pushHistory(state),
      movingDeviceId: null,
      devices: state.devices.map((d) =>
        d.instanceId === instanceId
          ? {
              ...d,
              shelfId,
              startUnit: shelf.startUnit,
              mountSide: shelf.mountSide,
              shelfOffsetX: Number(clampedX.toFixed(3)),
              shelfOffsetZ: Number(clampedZ.toFixed(3)),
            }
          : d
      ),
    });
    return true;
  },

  updateServerConfig: (instanceId, patch) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return false;
    const prevCfg = target.serverConfig ?? getDefaultServerConfig();

    const nextU = (
      patch.uHeight !== undefined ? Math.max(1, Math.min(6, Math.round(patch.uHeight))) : prevCfg.uHeight
    ) as CustomServerConfig['uHeight'];
    const maxBays = nextU * 4;
    const nextBayCount =
      patch.bayCount !== undefined
        ? Math.max(0, Math.min(maxBays, Math.round(patch.bayCount)))
        : patch.uHeight !== undefined && patch.uHeight !== prevCfg.uHeight
          ? maxBays
          : Math.min(maxBays, prevCfg.bayCount);

    const nextDrives = Array.from({ length: nextBayCount }, (_, idx) => {
      if (patch.drivesGb && patch.drivesGb[idx] !== undefined) return patch.drivesGb[idx];
      return prevCfg.drivesGb[idx] ?? 0;
    });

    const nextCfg: CustomServerConfig = {
      uHeight: nextU,
      depthMm: patch.depthMm !== undefined ? Math.max(400, Math.min(900, Math.round(patch.depthMm))) : prevCfg.depthMm,
      rj45Count: patch.rj45Count !== undefined ? Math.max(1, Math.min(10, Math.round(patch.rj45Count))) : prevCfg.rj45Count,
      psuCount: patch.psuCount === 1 ? 1 : patch.psuCount === 2 ? 2 : prevCfg.psuCount,
      bayCount: nextBayCount,
      drivesGb: nextDrives,
    };

    // Check rack unit collisions if uHeight changed (try current unit, then shift down if near top)
    let nextStartUnit = target.startUnit;
    if (nextU !== prevCfg.uHeight) {
      if (
        !canPlaceDevice(
          state.devices,
          state.rack.units,
          nextStartUnit,
          nextU,
          target.mountSide,
          nextCfg.depthMm,
          state.rack.depthMm,
          instanceId
        )
      ) {
        const shiftedDown = Math.max(1, state.rack.units - nextU + 1);
        if (
          canPlaceDevice(
            state.devices,
            state.rack.units,
            shiftedDown,
            nextU,
            target.mountSide,
            nextCfg.depthMm,
            state.rack.depthMm,
            instanceId
          )
        ) {
          nextStartUnit = shiftedDown;
        } else {
          set({ statusToast: `Недостаточно свободных юнитов для высоты ${nextU}U` });
          return false;
        }
      }
    }

    const updatedDevice: PlacedDevice = {
      ...target,
      startUnit: nextStartUnit,
      serverConfig: nextCfg,
    };
    const resolvedTpl = resolveDeviceTemplate(updatedDevice);
    const validPortIds = new Set(resolvedTpl?.ports.map((p) => p.id) ?? []);

    // Drop any cables attached to ports removed when decreasing RJ45 or PSU count
    const nextCables = state.cables.filter((c) => {
      if (c.fromDeviceId === instanceId && !validPortIds.has(c.fromPortId)) return false;
      if (c.toDeviceId === instanceId && !validPortIds.has(c.toPortId)) return false;
      return true;
    });

    set({
      ...pushHistory(state),
      devices: state.devices.map((d) => (d.instanceId === instanceId ? updatedDevice : d)),
      cables: nextCables,
    });
    return true;
  },

  setServerDrive: (instanceId, bayIndex, gb) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return;
    const cfg = target.serverConfig ?? getDefaultServerConfig();
    if (bayIndex < 0 || bayIndex >= cfg.bayCount) return;
    const drivesGb = [...cfg.drivesGb];
    while (drivesGb.length < cfg.bayCount) drivesGb.push(0);
    drivesGb[bayIndex] = gb;
    get().updateServerConfig(instanceId, { drivesGb });
  },

  setAllServerDrives: (instanceId, gb) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return;
    const cfg = target.serverConfig ?? getDefaultServerConfig();
    const drivesGb = Array.from({ length: cfg.bayCount }, () => gb);
    get().updateServerConfig(instanceId, { drivesGb });
  },

  flipDeviceMountSide: (instanceId) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;
    const nextSide = target.mountSide === 'front' ? 'rear' : 'front';

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        target.startUnit,
        tpl.uHeight,
        nextSide,
        tpl.depthMm,
        state.rack.depthMm,
        instanceId
      )
    ) {
      set({ statusToast: 'На противоположной стороне этот юнит занят' });
      return false;
    }

    set({
      ...pushHistory(state),
      devices: state.devices.map((d) => {
        if (d.instanceId === instanceId) return { ...d, mountSide: nextSide };
        if (d.shelfId === instanceId) return { ...d, mountSide: nextSide };
        return d;
      }),
      statusToast:
        nextSide === 'rear' ? 'Перенесено на задние направляющие' : 'Перенесено на передние направляющие',
    });
    return true;
  },

  renameDevice: (instanceId, label) =>
    set((state) => ({
      ...pushHistory(state),
      devices: state.devices.map((d) => (d.instanceId === instanceId ? { ...d, label } : d)),
    })),

  updateDeviceMeta: (instanceId, patch) =>
    set((state) => ({
      devices: state.devices.map((d) =>
        d.instanceId === instanceId ? { ...d, ...patch } : d
      ),
    })),

  removeDevice: (instanceId) =>
    set((state) => {
      // Removing a shelf also removes any desktop devices resting on it
      const removedIds = new Set<string>([instanceId]);
      for (const d of state.devices) {
        if (d.shelfId === instanceId) removedIds.add(d.instanceId);
      }
      return {
        ...pushHistory(state),
        devices: state.devices.filter((d) => !removedIds.has(d.instanceId)),
        cables: state.cables.filter(
          (c) => !removedIds.has(c.fromDeviceId) && !removedIds.has(c.toDeviceId)
        ),
        selectedDeviceId:
          state.selectedDeviceId && removedIds.has(state.selectedDeviceId)
            ? null
            : state.selectedDeviceId,
        pendingPort:
          state.pendingPort && removedIds.has(state.pendingPort.deviceId)
            ? null
            : state.pendingPort,
      };
    }),

  selectDevice: (instanceId) =>
    set({
      selectedDeviceId: instanceId,
      selectedCableId: null,
    }),

  setCableSettings: (patch) =>
    set((state) => ({
      activeCableType: patch.type ?? state.activeCableType,
      activeCableColor: patch.color ?? state.activeCableColor,
      activeCableSag: patch.sag ?? state.activeCableSag,
    })),

  clickPort: (deviceId, portId, modifiers) => {
    const state = get();
    const dev = state.devices.find((d) => d.instanceId === deviceId);
    const tpl = dev ? resolveDeviceTemplate(dev) : null;
    const port = tpl?.ports.find((p) => p.id === portId);
    if (!dev || !tpl || !port) return;

    const isPortOccupied = (dId: string, pId: string) =>
      state.cables.some(
        (c) =>
          (c.fromDeviceId === dId && c.fromPortId === pId) ||
          (c.toDeviceId === dId && c.toPortId === pId)
      );

    // Enforce physical 1-to-1 port occupancy: one cable per port (RJ45, SFP, LC, C13/C14, Console)
    const occupiedCable = state.cables.find(
      (c) =>
        (c.fromDeviceId === deviceId && c.fromPortId === portId) ||
        (c.toDeviceId === deviceId && c.toPortId === portId)
    );
    if (occupiedCable) {
      set({
        selectedCableId: occupiedCable.id,
        selectedDeviceId: null,
        statusToast: state.readOnly
          ? `Кабель: ${occupiedCable.label}`
          : `Порт ${dev.label} / ${port.label} уже занят («${occupiedCable.label}»). В один порт можно подключить только один кабель`,
      });
      return;
    }

    // In client read-only viewer mode, clicking a free port just selects the device
    if (state.readOnly) {
      set({
        selectedDeviceId: deviceId,
        selectedCableId: null,
        statusToast: `Порт ${dev.label} / ${port.label} свободен`,
      });
      return;
    }

    const resolveAutoCableStyle = (pKind: typeof port.kind) => {
      let autoType: CableType = state.activeCableType;
      let autoColor = state.activeCableColor;
      if (pKind === 'power-c13' || pKind === 'power-c14') {
        autoType = 'power';
        if (state.activeCableType !== 'power') autoColor = '#1e293b';
      } else if (pKind === 'sfp' || pKind === 'fiber-lc') {
        autoType = 'fiber';
        if (state.activeCableType !== 'fiber') autoColor = '#facc15';
      } else if (state.activeCableType === 'power') {
        autoType = 'utp';
        autoColor = '#38bdf8';
      }
      return { autoType, autoColor };
    };

    const isShift = Boolean(modifiers?.shiftKey);
    const isCtrl = Boolean(modifiers?.ctrlKey);

    // === FAST VISUAL BATCH PATCHING: Shift+Click (range) & Ctrl+Click (cherry-pick) ===
    if (isShift || isCtrl) {
      const srcDeviceId = state.batchPorts[0]?.deviceId ?? state.pendingPort?.deviceId ?? null;
      const srcDev = srcDeviceId ? state.devices.find((d) => d.instanceId === srcDeviceId) : null;
      const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
      const firstSrcPort =
        srcTpl && (state.batchPorts[0] || state.pendingPort)
          ? srcTpl.ports.find(
              (p) => p.id === (state.batchPorts[0]?.portId ?? state.pendingPort?.portId)
            )
          : null;

      // 1) Shift+Click on SAME device: select continuous range of free compatible ports [anchor .. port]
      if (isShift && srcDeviceId === deviceId && firstSrcPort) {
        const anchorId =
          state.batchPorts[state.batchPorts.length - 1]?.portId ?? state.pendingPort?.portId;
        const idxA = tpl.ports.findIndex((p) => p.id === anchorId);
        const idxB = tpl.ports.findIndex((p) => p.id === portId);
        if (idxA >= 0 && idxB >= 0) {
          const step = idxA <= idxB ? 1 : -1;
          const existingKeys = new Set(state.batchPorts.map((b) => `${b.deviceId}:${b.portId}`));
          const nextBatch: PendingPort[] =
            state.batchPorts.length > 0
              ? [...state.batchPorts]
              : [{ deviceId, portId: anchorId! }];
          if (state.batchPorts.length === 0 && anchorId) {
            existingKeys.add(`${deviceId}:${anchorId}`);
          }
          for (let i = idxA; step > 0 ? i <= idxB : i >= idxB; i += step) {
            const cand = tpl.ports[i];
            if (!cand || cand.kind !== firstSrcPort.kind) continue;
            if (isPortOccupied(deviceId, cand.id)) continue;
            const k = `${deviceId}:${cand.id}`;
            if (!existingKeys.has(k)) {
              existingKeys.add(k);
              nextBatch.push({ deviceId, portId: cand.id });
            }
          }
          const { autoType, autoColor } = resolveAutoCableStyle(firstSrcPort.kind);
          set({
            mode: state.mode === '2d' ? '2d' : 'cable',
            pendingPort: { deviceId, portId },
            batchPorts: nextBatch,
            batchTargetPorts: [],
            activeCableType: autoType,
            activeCableColor: autoColor,
            statusToast: `Выбрано портов: ${nextBatch.length} (${dev.label}) — кликните стартовый порт на 2-м устройстве (или Ctrl+клик для выбора конкретных портов)`,
          });
          return;
        }
      }

      // 2) Ctrl+Click on SECOND device when source batch exists: pick explicit target ports 1-to-1
      if (isCtrl && state.batchPorts.length > 0 && srcDeviceId && srcDeviceId !== deviceId && firstSrcPort) {
        const compat = checkPortCompatibility(firstSrcPort.kind, port.kind);
        if (!compat.ok) {
          set({ statusToast: compat.reason ?? 'Несовместимый тип порта для группы' });
          return;
        }
        const prevTargets =
          state.batchTargetPorts.length > 0 && state.batchTargetPorts[0].deviceId === deviceId
            ? state.batchTargetPorts
            : [];
        const existsIdx = prevTargets.findIndex((t) => t.portId === portId);
        const nextTargets =
          existsIdx >= 0
            ? prevTargets.filter((_, i) => i !== existsIdx)
            : [...prevTargets, { deviceId, portId }];

        set({ batchTargetPorts: nextTargets });
        if (nextTargets.length >= state.batchPorts.length) {
          get().commitBatchPorts();
        } else {
          set({
            statusToast: `Целевые порты (${dev.label}): ${nextTargets.length} из ${state.batchPorts.length} — выберите ещё с Ctrl или нажмите Enter`,
          });
        }
        return;
      }

      // 3) Ctrl+Click on SAME device (or starting a fresh batch selection)
      if (isCtrl || isShift) {
        if (state.batchPorts.length > 0 && srcDeviceId === deviceId) {
          const existsIdx = state.batchPorts.findIndex((b) => b.portId === portId);
          if (existsIdx >= 0) {
            const nextBatch = state.batchPorts.filter((_, i) => i !== existsIdx);
            set({
              batchPorts: nextBatch,
              pendingPort: nextBatch[nextBatch.length - 1] ?? null,
              batchTargetPorts: [],
              statusToast:
                nextBatch.length > 0
                  ? `Выбрано портов: ${nextBatch.length} (${dev.label})`
                  : 'Выбор портов очищен',
            });
            return;
          }
          if (firstSrcPort && port.kind !== firstSrcPort.kind) {
            set({ statusToast: 'В одной группе можно выбирать только порты одного типа' });
            return;
          }
          const nextBatch = [...state.batchPorts, { deviceId, portId }];
          set({
            batchPorts: nextBatch,
            pendingPort: { deviceId, portId },
            batchTargetPorts: [],
            statusToast: `Выбрано портов: ${nextBatch.length} (${dev.label}) — кликните стартовый порт на 2-м устройстве`,
          });
          return;
        }

        // Start a new batch from this port (or merge with existing pendingPort on same device)
        const baseBatch: PendingPort[] =
          state.pendingPort &&
          state.pendingPort.deviceId === deviceId &&
          state.pendingPort.portId !== portId &&
          firstSrcPort &&
          firstSrcPort.kind === port.kind
            ? [state.pendingPort, { deviceId, portId }]
            : [{ deviceId, portId }];
        const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
        set({
          mode: state.mode === '2d' ? '2d' : 'cable',
          pendingPort: { deviceId, portId },
          batchPorts: baseBatch,
          batchTargetPorts: [],
          activeCableType: autoType,
          activeCableColor: autoColor,
          statusToast: `Группа портов: ${baseBatch.length} (${dev.label}) — Shift+клик для диапазона, Ctrl+клик для добора, затем 1 клик по старту на 2-м устройстве`,
        });
        return;
      }
    }

    // === 1-CLICK AUTO-CONNECT FOR ACTIVE BATCH ON SECOND DEVICE ===
    if (state.batchPorts.length > 0 && state.batchPorts[0].deviceId !== deviceId) {
      const srcDev = state.devices.find((d) => d.instanceId === state.batchPorts[0].deviceId);
      const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
      const firstSrcPort = srcTpl?.ports.find((p) => p.id === state.batchPorts[0].portId);
      if (!srcDev || !srcTpl || !firstSrcPort) {
        set({ batchPorts: [], batchTargetPorts: [], pendingPort: null });
        return;
      }

      const compat = checkPortCompatibility(firstSrcPort.kind, port.kind);
      if (!compat.ok) {
        set({ statusToast: compat.reason ?? 'Несовместимые типы портов' });
        return;
      }

      const startIdx = tpl.ports.findIndex((p) => p.id === portId);
      const freeTargets: typeof tpl.ports = [];
      for (let i = Math.max(0, startIdx); i < tpl.ports.length && freeTargets.length < state.batchPorts.length; i++) {
        const cand = tpl.ports[i];
        if (!checkPortCompatibility(firstSrcPort.kind, cand.kind).ok) continue;
        if (isPortOccupied(deviceId, cand.id)) continue;
        freeTargets.push(cand);
      }

      if (freeTargets.length === 0) {
        set({ statusToast: 'Нет свободных совместимых портов начиная с выбранного' });
        return;
      }

      const resolvedCableType: CableType =
        firstSrcPort.kind === 'power-c13' || firstSrcPort.kind === 'power-c14'
          ? 'power'
          : firstSrcPort.kind === 'sfp' || firstSrcPort.kind === 'fiber-lc'
            ? 'fiber'
            : 'utp';

      const pairs = freeTargets.map((dstP, idx) => {
        const srcRef = state.batchPorts[idx];
        const srcP = srcTpl.ports.find((p) => p.id === srcRef.portId);
        return {
          fromDeviceId: srcDev.instanceId,
          fromPortId: srcRef.portId,
          toDeviceId: dev.instanceId,
          toPortId: dstP.id,
          type: resolvedCableType,
          color: state.activeCableColor,
          label: `${srcDev.label} (${srcP?.label ?? srcRef.portId}) -> ${dev.label} (${dstP.label})`,
        };
      });

      const created = get().addCablesBatch(pairs);
      set({
        batchPorts: [],
        batchTargetPorts: [],
        pendingPort: null,
        statusToast: `Проложено кабелей: ${created} (${srcDev.label} -> ${dev.label}) · Ctrl+Z для отката`,
      });
      return;
    }

    // Plain click on the same device while a batch was active -> reset batch and pick single pendingPort
    if (state.batchPorts.length > 0 && state.batchPorts[0].deviceId === deviceId) {
      const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
      set({
        batchPorts: [],
        batchTargetPorts: [],
        pendingPort: { deviceId, portId },
        activeCableType: autoType,
        activeCableColor: autoColor,
        statusToast: `Выбран порт ${dev.label} / ${port.label} — кликните по 2-му порту (Shift+клик для диапазона)`,
      });
      return;
    }

    // === STANDARD SINGLE-CABLE FLOW ===
    if (!state.pendingPort) {
      const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
      set({
        mode: state.mode === '2d' ? '2d' : 'cable',
        pendingPort: { deviceId, portId },
        activeCableType: autoType,
        activeCableColor: autoColor,
        statusToast: `Выбран порт ${dev.label} / ${port.label} — кликните по 2-му порту (или Shift+клик для группы)`,
      });
      return;
    }

    // Clicked the same port -> cancel
    if (state.pendingPort.deviceId === deviceId && state.pendingPort.portId === portId) {
      set({ pendingPort: null, batchPorts: [], batchTargetPorts: [], statusToast: 'Прокладка кабеля отменена' });
      return;
    }

    const fromDev = state.devices.find((d) => d.instanceId === state.pendingPort!.deviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === state.pendingPort!.portId);
    if (!fromDev || !fromPort) {
      set({ pendingPort: null });
      return;
    }

    // Strict physical port compatibility check (RJ45 vs SFP/LC vs Power C13/C14 vs Console)
    const compat = checkPortCompatibility(fromPort.kind, port.kind);
    if (!compat.ok) {
      set({ statusToast: compat.reason ?? 'Несовместимые типы портов' });
      return;
    }

    // Ensure cable physical type matches the connected ports
    const resolvedCableType: CableType =
      fromPort.kind === 'power-c13' || fromPort.kind === 'power-c14'
        ? 'power'
        : fromPort.kind === 'sfp' || fromPort.kind === 'fiber-lc'
          ? 'fiber'
          : 'utp';

    const newCable: CableConnection = {
      id: makeId('cab'),
      fromDeviceId: fromDev.instanceId,
      fromPortId: fromPort.id,
      toDeviceId: dev.instanceId,
      toPortId: port.id,
      type: resolvedCableType,
      color: state.activeCableColor,
      label: `${fromDev.label} (${fromPort.label}) -> ${dev.label} (${port.label})`,
      sag: state.activeCableSag,
    };

    set({
      ...pushHistory(state),
      cables: [...state.cables, newCable],
      pendingPort: null,
      batchPorts: [],
      batchTargetPorts: [],
      selectedCableId: newCable.id,
      selectedDeviceId: null,
      statusToast: `Кабель проложен: ${fromPort.label} -> ${port.label}`,
    });
  },

  commitBatchPorts: () => {
    const state = get();
    const count = Math.min(state.batchPorts.length, state.batchTargetPorts.length);
    if (count === 0) return 0;

    const srcDev = state.devices.find((d) => d.instanceId === state.batchPorts[0].deviceId);
    const dstDev = state.devices.find((d) => d.instanceId === state.batchTargetPorts[0].deviceId);
    const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
    const dstTpl = dstDev ? resolveDeviceTemplate(dstDev) : null;
    if (!srcDev || !dstDev || !srcTpl || !dstTpl) return 0;

    const firstSrcPort = srcTpl.ports.find((p) => p.id === state.batchPorts[0].portId);
    const resolvedCableType: CableType =
      firstSrcPort?.kind === 'power-c13' || firstSrcPort?.kind === 'power-c14'
        ? 'power'
        : firstSrcPort?.kind === 'sfp' || firstSrcPort?.kind === 'fiber-lc'
          ? 'fiber'
          : 'utp';

    const pairs = [];
    for (let i = 0; i < count; i++) {
      const sRef = state.batchPorts[i];
      const dRef = state.batchTargetPorts[i];
      const sPort = srcTpl.ports.find((p) => p.id === sRef.portId);
      const dPort = dstTpl.ports.find((p) => p.id === dRef.portId);
      if (!sPort || !dPort) continue;
      pairs.push({
        fromDeviceId: srcDev.instanceId,
        fromPortId: sPort.id,
        toDeviceId: dstDev.instanceId,
        toPortId: dPort.id,
        type: resolvedCableType,
        color: state.activeCableColor,
        label: `${srcDev.label} (${sPort.label}) -> ${dstDev.label} (${dPort.label})`,
      });
    }

    const created = get().addCablesBatch(pairs);
    set({
      batchPorts: [],
      batchTargetPorts: [],
      pendingPort: null,
      statusToast: `Проложено кабелей: ${created} (${srcDev.label} -> ${dstDev.label}) · Ctrl+Z для отката`,
    });
    return created;
  },

  cancelPendingPort: () => set({ pendingPort: null, batchPorts: [], batchTargetPorts: [] }),

  addCablesBatch: (pairs) => {
    const state = get();
    if (state.readOnly || pairs.length === 0) return 0;

    const occupied = new Set<string>();
    for (const c of state.cables) {
      occupied.add(`${c.fromDeviceId}:${c.fromPortId}`);
      occupied.add(`${c.toDeviceId}:${c.toPortId}`);
    }

    const created: CableConnection[] = [];
    for (const p of pairs) {
      const k1 = `${p.fromDeviceId}:${p.fromPortId}`;
      const k2 = `${p.toDeviceId}:${p.toPortId}`;
      if (k1 === k2 || occupied.has(k1) || occupied.has(k2)) continue;
      occupied.add(k1);
      occupied.add(k2);
      created.push({
        id: makeId('cab'),
        fromDeviceId: p.fromDeviceId,
        fromPortId: p.fromPortId,
        toDeviceId: p.toDeviceId,
        toPortId: p.toPortId,
        type: p.type,
        color: p.color,
        label: p.label,
        sag: state.activeCableSag,
      });
    }

    if (created.length === 0) {
      set({ statusToast: 'Нет свободных совместимых портов для массовой коммутации' });
      return 0;
    }

    set({
      ...pushHistory(state),
      cables: [...state.cables, ...created],
      pendingPort: null,
      statusToast: `Проложено кабелей диапазоном: ${created.length} шт.`,
    });
    return created.length;
  },

  saveCustomTemplate: (tpl) => {
    const updated = registerCustomTemplate(tpl);
    set({
      customTemplates: updated,
      statusToast: `Пользовательская модель сохранена: ${tpl.name}`,
    });
  },

  removeCustomTemplate: (templateId) => {
    const updated = unregisterCustomTemplate(templateId);
    set((state) => ({
      customTemplates: updated,
      placingTemplateId: state.placingTemplateId === templateId ? null : state.placingTemplateId,
      statusToast: 'Пользовательская модель удалена из библиотеки',
    }));
  },

  importCustomTemplatesList: (list) => {
    const before = getCustomTemplates().length;
    const updated = mergeCustomTemplates(list);
    const added = Math.max(0, updated.length - before);
    set({
      customTemplates: updated,
      statusToast: `Импортировано пользовательских моделей: ${list.length} (новых: ${added})`,
    });
    return list.length;
  },

  selectCable: (cableId) =>
    set({
      selectedCableId: cableId,
      selectedDeviceId: null,
    }),

  updateCable: (cableId, patch) =>
    set((state) => ({
      ...pushHistory(state),
      cables: state.cables.map((c) => (c.id === cableId ? { ...c, ...patch } : c)),
    })),

  removeCable: (cableId) =>
    set((state) => ({
      ...pushHistory(state),
      cables: state.cables.filter((c) => c.id !== cableId),
      selectedCableId: state.selectedCableId === cableId ? null : state.selectedCableId,
    })),

  clearRack: () =>
    set((state) => ({
      ...pushHistory(state),
      devices: [],
      cables: [],
      selectedDeviceId: null,
      selectedCableId: null,
      pendingPort: null,
      placingTemplateId: null,
      statusToast: 'Стойка очищена',
    })),

  loadDemoRack: () =>
    set((state) => ({
      ...pushHistory(state),
      rack: { ...DEMO_RACK },
      devices: DEMO_DEVICES.map((d) => ({ ...d })),
      cables: DEMO_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${DEMO_RACK.name}` },
      dcRacks: [],
      dcLinks: [],
      activeRackId: null,
      selectedDeviceId: null,
      selectedCableId: null,
      pendingPort: null,
      placingTemplateId: null,
      statusToast: 'Загружен демо-проект (24U)',
    })),

  setDeviceSurface: (instanceId, surface, opts) =>
    set((state) => {
      const target = state.devices.find((d) => d.instanceId === instanceId);
      if (!target) return state;
      const updated = state.devices.map((d) => {
        if (d.instanceId !== instanceId) return d;
        if (surface === 'shelf') {
          const shelves = state.devices.filter(
            (s) => resolveDeviceTemplate(s)?.visualStyle === 'shelf'
          );
          const shId = opts?.shelfId ?? d.shelfId ?? shelves[0]?.instanceId;
          const sh = shelves.find((s) => s.instanceId === shId);
          return {
            ...d,
            surface: 'shelf' as const,
            shelfId: shId,
            parentDeviceId: undefined,
            startUnit: sh ? sh.startUnit : d.startUnit,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.012,
          };
        }
        if (surface === 'on-device') {
          const hostId = opts?.parentDeviceId ?? d.parentDeviceId;
          const host = state.devices.find((h) => h.instanceId === hostId);
          return {
            ...d,
            surface: 'on-device' as const,
            shelfId: undefined,
            parentDeviceId: hostId,
            startUnit: host ? host.startUnit : d.startUnit,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.02,
          };
        }
        if (surface === 'floor-side') {
          return {
            ...d,
            surface: 'floor-side' as const,
            shelfId: undefined,
            parentDeviceId: undefined,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 1,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.06,
          };
        }
        return {
          ...d,
          surface,
          shelfId: undefined,
          parentDeviceId: undefined,
          shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
          shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.03,
        };
      });
      const surfLabel: Record<DevicePlacementSurface, string> = {
        rack: 'в направляющие 19"',
        shelf: 'на консольную полку',
        'floor-side': 'на пол рядом со шкафом',
        'rack-bottom': 'на дно шкафа',
        'rack-roof': 'на крышу шкафа',
        'on-device': 'сверху на устройство',
      };
      return {
        ...pushHistory(state),
        devices: updated,
        statusToast: `Перемещено ${surfLabel[surface]}: ${target.label}`,
      };
    }),

  loadFull47URack: () =>
    set((state) => ({
      ...pushHistory(state),
      rack: { ...FULL_47U_RACK },
      devices: FULL_47U_DEVICES.map((d) => ({
        ...d,
        ...(d.serverConfig
          ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
          : {}),
      })),
      cables: FULL_47U_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${FULL_47U_RACK.name}` },
      dcRacks: [],
      dcLinks: [],
      activeRackId: null,
      selectedDeviceId: null,
      selectedCableId: null,
      pendingPort: null,
      placingTemplateId: null,
      statusToast: `Загружена полная стойка 47U ЦОД (${FULL_47U_DEVICES.length} устр., ${FULL_47U_CABLES.length} кабелей)`,
    })),

  loadTowerUpsDemoRack: () =>
    set((state) => {
      const tw = buildTowerUpsData();
      return {
        ...pushHistory(state),
        mode: 'build',
        rack: tw.rack,
        devices: tw.devices,
        cables: tw.cables,
        gost: { ...DEFAULT_GOST, drawingTitle: 'Шкаф 32U + Башенный ИБП' },
        dcRacks: [],
        dcLinks: [],
        activeRackId: null,
        selectedDeviceId: 'tw-ups-tower',
        selectedCableId: null,
        pendingPort: null,
        placingTemplateId: null,
        statusToast: 'Загружен шаблон: Шкаф 32U + Башенный ИБП на колёсах + устройство на крыше и на сервере',
      };
    }),

  importProject: (data) =>
    set((state) => {
      const mergedCustom =
        Array.isArray(data.customTemplates) && data.customTemplates.length > 0
          ? mergeCustomTemplates(data.customTemplates)
          : state.customTemplates;
      const legacy = data.rack as Partial<RackConfig> & {
        showFrontDoor?: boolean;
        showRearDoor?: boolean;
      };
      const migratedFront =
        legacy?.frontDoorType ?? (legacy?.showFrontDoor ? 'glass' : 'none');
      const migratedRear =
        legacy?.rearDoorType ?? (legacy?.showRearDoor ? 'mesh' : 'none');
      const hasDc = Boolean(
        data.datacenter && Array.isArray(data.datacenter.racks) && data.datacenter.racks.length > 0
      );
      return {
        rack: {
          ...DEMO_RACK,
          ...data.rack,
          frontDoorType: migratedFront,
          rearDoorType: migratedRear,
        },
        gost: data.gost ? { ...DEFAULT_GOST, ...data.gost } : DEFAULT_GOST,
        devices: Array.isArray(data.devices) ? data.devices : [],
        cables: Array.isArray(data.cables) ? data.cables : [],
        customTemplates: mergedCustom,
        ...(hasDc && data.datacenter
          ? {
              dcConfig: data.datacenter.config,
              dcRacks: data.datacenter.racks,
              dcLinks: Array.isArray(data.datacenter.links) ? data.datacenter.links : [],
              activeRackId: data.datacenter.activeRackId ?? data.datacenter.racks[0].id,
              dcSubMode: 'hall' as const,
            }
          : {
              dcRacks: [],
              dcLinks: [],
              activeRackId: null,
              dcSubMode: 'hall' as const,
              mode: state.mode === 'dc' ? ('build' as const) : state.mode,
            }),
        selectedDeviceId: null,
        selectedCableId: null,
        pendingPort: null,
        placingTemplateId: null,
        statusToast: `Проект загружен: ${data.rack?.name ?? 'Без названия'}`,
      };
    }),

  exportProject: () => {
    const state = get();
    const syncedDcRacks =
      state.activeRackId && state.dcRacks.length > 0
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;

    const usedIds = new Set<string>(state.devices.map((d) => d.templateId));
    for (const entry of syncedDcRacks) {
      for (const d of entry.devices) usedIds.add(d.templateId);
    }
    const usedCustom = state.customTemplates.filter((t) => usedIds.has(t.id));
    const isMultiRackHall =
      syncedDcRacks.length > 1 ||
      state.dcLinks.length > 0 ||
      (syncedDcRacks.length === 1 && state.mode === 'dc');

    return {
      version: 1,
      savedAt: new Date().toISOString(),
      rack: state.rack,
      devices: state.devices,
      cables: state.cables,
      gost: state.gost,
      ...(usedCustom.length > 0 ? { customTemplates: usedCustom } : {}),
      ...(isMultiRackHall
        ? {
            datacenter: {
              config: state.dcConfig,
              racks: syncedDcRacks,
              links: state.dcLinks,
              activeRackId: state.activeRackId ?? syncedDcRacks[0].id,
            },
          }
        : {}),
    };
  },

  setToast: (msg) => set({ statusToast: msg }),
}));
