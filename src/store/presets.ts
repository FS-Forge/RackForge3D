import { FULL_47U_CABLES, FULL_47U_DEVICES, FULL_47U_RACK } from '../data/preset47u';
import { createDatacenter2x2Preset } from '../data/presetDatacenter';
import {
  createHouse3PhaseWizardInput,
  createOldFundWizardInput,
  DEFAULT_WIZARD_INPUT,
  generatePanelFromWizard,
} from '../modules/electrical/wizardGenerator';
import {
  createEmptyFloorplan,
  createSampleBuildingFloorplan,
} from '../modules/floorplan/presets';
import {
  CableConnection,
  GostSettings,
  PlacedDevice,
  RackConfig,
  RackProjectFile,
} from '../types/rack';

export const DEMO_RACK: RackConfig = {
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

export const DEMO_DEVICES: PlacedDevice[] = [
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

export const DEMO_CABLES: CableConnection[] = [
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

export const DEFAULT_GOST: GostSettings = {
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
  | 'floorplan-empty'
  | 'floorplan-building'
  | 'empty-42u'
  | 'wall-12u'
  | 'demo-24u'
  | 'tower-ups-32u'
  | 'full-47u'
  | 'datacenter-2x2'
  | 'elec-apt-230'
  | 'elec-old-fund-tnc'
  | 'elec-house-380';

export function buildTowerUpsData(): { rack: RackConfig; devices: PlacedDevice[]; cables: CableConnection[] } {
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

  if (template === 'floorplan-empty' || template === 'floorplan-building') {
    const fp =
      template === 'floorplan-building'
        ? createSampleBuildingFloorplan(title || 'Условное здание (Офис 78 м²)')
        : createEmptyFloorplan(title || 'Новый план помещения');
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: fp.name },
      devices: [],
      cables: [],
      floorplan: fp,
    };
  }

  if (
    template === 'elec-apt-230' ||
    template === 'elec-old-fund-tnc' ||
    template === 'elec-house-380'
  ) {
    const wiz =
      template === 'elec-old-fund-tnc'
        ? createOldFundWizardInput()
        : template === 'elec-house-380'
          ? createHouse3PhaseWizardInput()
          : DEFAULT_WIZARD_INPUT;
    const generated = generatePanelFromWizard(wiz);
    const panelName = title || generated.enclosure.name;
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: panelName },
      devices: [],
      cables: [],
      electrical: {
        version: 1,
        savedAt,
        enclosure: { ...generated.enclosure, name: panelName },
        modules: generated.modules,
        wizardInput: wiz,
      },
    };
  }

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

