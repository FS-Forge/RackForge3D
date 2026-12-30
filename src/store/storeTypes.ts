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
  PatchPanelBundleSide,
  PlacedDevice,
  RackConfig,
  RackIncomingLine,
  RackProjectFile,
  StickyNoteColor,
  TrunkLineCategory,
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

export interface DcRackContextMenuState {
  rackId: string;
  x: number;
  y: number;
}

export type NoteModalTarget =
  | { kind: 'device'; deviceId: string }
  | { kind: 'dc-rack'; rackId: string };


export interface HistorySnapshot {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  incomingLines?: RackIncomingLine[];
}


export interface RackStoreState {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  incomingLines: RackIncomingLine[];
  customTemplates: DeviceTemplate[];

  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  mode: AppMode;
  activeLeftTab: 'catalog' | 'rack' | 'cables';
  selectedDeviceId: string | null;
  selectedCableId: string | null;
  selectedIncomingLineId: string | null;
  editingIncomingLineId: string | null;
  pendingIncomingLineId: string | null;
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
  showNotes: boolean;
  specsDeviceId: string | null;
  contextMenu: DeviceContextMenuState | null;
  dcContextMenu: DcRackContextMenuState | null;
  noteModalTarget: NoteModalTarget | null;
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
  updateDcRackNote: (rackId: string, notes: string, noteColor?: StickyNoteColor) => void;
  undo: () => void;
  redo: () => void;
  toggleTheme: () => void;
  setCanvasBgColor: (color: string | null) => void;
  toggleThermalMode: () => void;
  setThermalMode: (active: boolean) => void;
  setAmbientTempC: (tempC: number) => void;
  setRoofFansEnabled: (enabled: boolean) => void;
  setReadOnly: (readOnly: boolean) => void;
  toggleShowNotes: () => void;
  openDeviceSpecs: (deviceId: string | null) => void;
  openDeviceContextMenu: (deviceId: string, x: number, y: number) => void;
  closeDeviceContextMenu: () => void;
  openDcRackContextMenu: (rackId: string, x: number, y: number) => void;
  closeDcRackContextMenu: () => void;
  openNoteModal: (target: NoteModalTarget | null) => void;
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
  placeDeviceOnSurface: (
    templateId: string,
    surface: 'rack-roof' | 'rack-bottom' | 'on-device',
    offsetX: number,
    offsetZ: number,
    opts?: { parentDeviceId?: string; rotationYDeg?: number }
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
  duplicateDeviceSmart: (sourceInstanceId: string) => boolean;
  disconnectDeviceCables: (instanceId: string) => number;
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
      rotationYDeg?: number;
    }
  ) => void;
  updateServerConfig: (instanceId: string, patch: Partial<CustomServerConfig>) => boolean;
  setServerDrive: (instanceId: string, bayIndex: number, gb: number) => void;
  setAllServerDrives: (instanceId: string, gb: number) => void;
  flipDeviceMountSide: (instanceId: string) => boolean;
  renameDevice: (instanceId: string, label: string) => void;
  updateDeviceMeta: (
    instanceId: string,
    patch: { mgmtIp?: string; notes?: string; noteColor?: StickyNoteColor }
  ) => void;
  autoArrangeRack: () => void;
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

  setIncomingLines: (lines: RackIncomingLine[]) => void;
  addManualIncomingLine: (
    partial?: Partial<Omit<RackIncomingLine, 'id'>>
  ) => string;
  removeIncomingLine: (lineId: string) => void;
  selectIncomingLine: (lineId: string | null) => void;
  openIncomingLineDialog: (lineId: string | null) => void;
  startTerminatingIncomingLine: (lineId: string | null) => void;
  terminateIncomingLine: (
    lineId: string,
    patchPanelId: string,
    patchPortId: string
  ) => boolean;
  moveIncomingLineToPatchPort: (
    lineId: string,
    targetPanelId: string,
    targetPortId?: string
  ) => boolean;
  toggleIncomingLineSplit100M: (lineId: string) => void;
  unterminateIncomingLine: (lineId: string) => void;
  autoTerminateIncomingLines: (opts?: {
    category?: TrunkLineCategory;
    patchPanelId?: string;
    startPortIndex?: number;
  }) => number;
  autoBuildPatchPanelsFromIncoming: () => number;
  rebuildAllPatchPanels: () => number;
  setPatchPanelBundleSide: (
    deviceId: string,
    side: PatchPanelBundleSide
  ) => void;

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


export type StoreSet = (
  partial:
    | Partial<RackStoreState>
    | ((state: RackStoreState) => Partial<RackStoreState> | RackStoreState)
) => void;

export type StoreGet = () => RackStoreState;
