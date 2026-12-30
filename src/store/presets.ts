import { FULL_47U_CABLES, FULL_47U_DEVICES, FULL_47U_RACK } from '../data/preset47u';
import { createDatacenter2x2Preset } from '../data/presetDatacenter';
import {
  autoGeneratePanelWires,
  buildDefaultOutgoingCables,
} from '../modules/electrical/wireRouting';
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
  | 'rack-42u-full-stack'
  | 'rack-12u-wall-full'
  | 'datacenter-empty'
  | 'datacenter-2x2'
  | 'elec-empty'
  | 'elec-apt-2k'
  | 'elec-house-avr'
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
        ? createSampleBuildingFloorplan(title || 'Большой офис БЦ (1 800 м²)')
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

  if (template === 'elec-apt-2k') {
    const generated = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
    const panelName = title || 'Квартирный щит (2-комн. кв., 230В)';
    const enclosure = {
      ...generated.enclosure,
      name: panelName,
      incomingCableMaterial: 'cu' as const,
      incomingCableType: 'VVGng-LS' as const,
    };
    const outgoing = buildDefaultOutgoingCables(generated.modules);
    const wires = autoGeneratePanelWires(enclosure, generated.modules, outgoing);
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: panelName },
      devices: [],
      cables: [],
      electrical: {
        version: 1,
        savedAt,
        enclosure,
        modules: generated.modules,
        wires,
        outgoingCables: outgoing,
        wizardInput: DEFAULT_WIZARD_INPUT,
      },
    };
  }

  if (template === 'elec-house-avr') {
    const wiz = createHouse3PhaseWizardInput();
    const panelName = title || 'Щит частного дома с АВР (380В)';
    const enclosure = {
      name: panelName,
      kind: 'residential' as const,
      mountType: 'surface' as const,
      ipRating: 'IP54' as const,
      doorType: 'transparent' as const,
      railsCount: 3,
      modulesPerRail: 18,
      totalModules: 54,
      supplyType: '3p-400' as const,
      earthing: 'tn-c-s' as const,
      cableCoresMode: '3-wire' as const,
      incomingBreakerA: 25,
      incomingCableMm2: 16,
      incomingCableMaterial: 'al' as const,
      incomingCableType: 'SIP-4' as const,
      incomingHasCuAlAdapter: true,
      reserveCableMm2: 10,
      reserveCableMaterial: 'cu' as const,
      reserveCableType: 'VVGng-LS' as const,
      atsReserveKind: 'generator' as const,
      atsPriority: 'input1' as const,
      atsMode: 'auto' as const,
      atsTransferDelaySec: 1.5,
      atsReturnDelaySec: 4.0,
      atsGenWarmupSec: 3.5,
      internalWireMm2: 6,
    };
    const modules = [
      // Rail 0: Input 3P + ABB ATS 4P 63A (8M) + RKN-3 + Cross-module
      {
        id: 'avr-in',
        templateId: 'abb-mcb-3p-c25',
        railIndex: 0,
        slotM: 0,
        label: 'Ввод 1 (Сеть 380В)',
        zone: 'Ввод',
        phase: '3P' as const,
        cableMm2: 16,
        cableMaterial: 'al' as const,
        cableType: 'SIP-4' as const,
        hasCuAlAdapter: true,
        sysCode: 'QF1',
        isOn: true,
      },
      {
        id: 'avr-ats',
        templateId: 'ats-abb-otm63-4p',
        railIndex: 0,
        slotM: 3,
        label: 'АВР 4P (Сеть / Ген.)',
        zone: 'АВР',
        phase: '3P' as const,
        sysCode: 'ATS1',
        atsManualPosition: 1 as const,
        isOn: true,
      },
      {
        id: 'avr-rkn',
        templateId: 'rkn-3p-63',
        railIndex: 0,
        slotM: 11,
        label: 'РКН-3 63А',
        zone: 'Защита 380В',
        phase: '3P' as const,
        sysCode: 'KV1',
        isOn: true,
      },
      {
        id: 'avr-cross',
        templateId: 'cross-4x7',
        railIndex: 0,
        slotM: 14,
        label: 'Кросс L1-L3/N',
        zone: 'Распределение',
        phase: '3P' as const,
        sysCode: 'XT1',
        isOn: true,
      },
      // Rail 1: Non-disconnectable (Boiler, Pump, Fridge/Router) + Master Switch + Group L1 & L2
      {
        id: 'avr-nd-boiler',
        templateId: 'rcbo-1pn-c16-30a',
        railIndex: 1,
        slotM: 0,
        label: 'Котёл отопления',
        zone: 'Неотключаемые',
        phase: 'L1' as const,
        cableMm2: 2.5,
        loadW: 1200,
        isNonDisconnectable: true,
        sysCode: 'QD1',
        isOn: true,
      },
      {
        id: 'avr-nd-pump',
        templateId: 'rcbo-1pn-c16-30a',
        railIndex: 1,
        slotM: 2,
        label: 'Скважинный насос',
        zone: 'Неотключаемые',
        phase: 'L2' as const,
        cableMm2: 2.5,
        loadW: 1500,
        isWetZone: true,
        isNonDisconnectable: true,
        sysCode: 'QD2',
        isOn: true,
      },
      {
        id: 'avr-nd-fridge',
        templateId: 'rcbo-1pn-c16-30a',
        railIndex: 1,
        slotM: 4,
        label: 'Холодильник + Роутер',
        zone: 'Неотключаемые',
        phase: 'L3' as const,
        cableMm2: 2.5,
        loadW: 450,
        isNonDisconnectable: true,
        sysCode: 'QD3',
        isOn: true,
      },
      {
        id: 'avr-master',
        templateId: 'vn-3p-63',
        railIndex: 1,
        slotM: 6,
        label: 'Мастер-выкл.',
        zone: 'Управление',
        phase: '3P' as const,
        sysCode: 'QS1',
        isOn: true,
      },
      {
        id: 'avr-rcd1',
        templateId: 'abb-rcd-2p-40-30a',
        railIndex: 1,
        slotM: 10,
        label: 'УЗО L1 (1 этаж)',
        zone: 'Группа L1',
        phase: 'L1' as const,
        neutralBusId: 'N1',
        sysCode: 'QFD1',
        isOn: true,
      },
      {
        id: 'avr-l1-light',
        templateId: 'abb-mcb-1p-b10',
        railIndex: 1,
        slotM: 12,
        label: 'Свет 1 этаж',
        phase: 'L1' as const,
        cableMm2: 1.5,
        loadW: 450,
        rcdGroupId: 'avr-rcd1',
        neutralBusId: 'N1',
        sysCode: 'QF2',
        isOn: true,
      },
      {
        id: 'avr-l1-sock',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 1,
        slotM: 13,
        label: 'Розетки гостиная',
        phase: 'L1' as const,
        cableMm2: 2.5,
        loadW: 2000,
        rcdGroupId: 'avr-rcd1',
        neutralBusId: 'N1',
        sysCode: 'QF3',
        isOn: true,
      },
      {
        id: 'avr-l1-kitch',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 1,
        slotM: 14,
        label: 'Розетки кухня',
        phase: 'L1' as const,
        cableMm2: 2.5,
        loadW: 2400,
        rcdGroupId: 'avr-rcd1',
        neutralBusId: 'N1',
        sysCode: 'QF4',
        isOn: true,
      },
      // Rail 2: Group L2 (2nd floor + Wet) & Group L3 (Kitchen power + Garage)
      {
        id: 'avr-rcd2',
        templateId: 'abb-rcd-2p-40-30a',
        railIndex: 2,
        slotM: 0,
        label: 'УЗО L2 (2 этаж/Ванная)',
        zone: 'Группа L2',
        phase: 'L2' as const,
        neutralBusId: 'N2',
        sysCode: 'QFD2',
        isOn: true,
      },
      {
        id: 'avr-l2-light',
        templateId: 'abb-mcb-1p-b10',
        railIndex: 2,
        slotM: 2,
        label: 'Свет 2 этаж',
        phase: 'L2' as const,
        cableMm2: 1.5,
        loadW: 400,
        rcdGroupId: 'avr-rcd2',
        neutralBusId: 'N2',
        sysCode: 'QF5',
        isOn: true,
      },
      {
        id: 'avr-l2-sock',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 2,
        slotM: 3,
        label: 'Розетки спальни',
        phase: 'L2' as const,
        cableMm2: 2.5,
        loadW: 1800,
        rcdGroupId: 'avr-rcd2',
        neutralBusId: 'N2',
        sysCode: 'QF6',
        isOn: true,
      },
      {
        id: 'avr-l2-wash',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 2,
        slotM: 4,
        label: 'Стиральная машина',
        phase: 'L2' as const,
        cableMm2: 2.5,
        loadW: 2100,
        isWetZone: true,
        rcdGroupId: 'avr-rcd2',
        neutralBusId: 'N2',
        sysCode: 'QF7',
        isOn: true,
      },
      {
        id: 'avr-rcd3',
        templateId: 'abb-rcd-2p-40-30a',
        railIndex: 2,
        slotM: 6,
        label: 'УЗО L3 (Техника/Гараж)',
        zone: 'Группа L3',
        phase: 'L3' as const,
        neutralBusId: 'N3',
        sysCode: 'QFD3',
        isOn: true,
      },
      {
        id: 'avr-l3-oven',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 2,
        slotM: 8,
        label: 'Духовой шкаф',
        phase: 'L3' as const,
        cableMm2: 2.5,
        loadW: 3200,
        rcdGroupId: 'avr-rcd3',
        neutralBusId: 'N3',
        sysCode: 'QF8',
        isOn: true,
      },
      {
        id: 'avr-l3-boiler',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 2,
        slotM: 9,
        label: 'Бойлер ГВС',
        phase: 'L3' as const,
        cableMm2: 2.5,
        loadW: 2000,
        isWetZone: true,
        rcdGroupId: 'avr-rcd3',
        neutralBusId: 'N3',
        sysCode: 'QF9',
        isOn: true,
      },
      {
        id: 'avr-l3-garage',
        templateId: 'abb-mcb-1p-c16',
        railIndex: 2,
        slotM: 10,
        label: 'Гараж и ворота',
        phase: 'L3' as const,
        cableMm2: 2.5,
        loadW: 1600,
        rcdGroupId: 'avr-rcd3',
        neutralBusId: 'N3',
        sysCode: 'QF10',
        isOn: true,
      },
      {
        id: 'avr-term-alcu',
        templateId: 'din-term-alcu-35',
        railIndex: 2,
        slotM: 15,
        label: 'Переходник Al-Cu',
        zone: 'Ввод',
        phase: '3P' as const,
        sysCode: 'XT2',
        isOn: true,
      },
    ];
    const outgoing = buildDefaultOutgoingCables(modules);
    const wires = autoGeneratePanelWires(enclosure, modules, outgoing);
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: panelName },
      devices: [],
      cables: [],
      electrical: {
        version: 1,
        savedAt,
        enclosure,
        modules,
        wires,
        outgoingCables: outgoing,
        wizardInput: wiz,
      },
    };
  }

  if (template === 'rack-42u-full-stack') {
    const rackName = title || 'Серверная стойка 42U (полная)';
    const rack: RackConfig = {
      name: rackName,
      units: 42,
      widthMm: 600,
      depthMm: 1000,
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
      { instanceId: 'r42-odf', templateId: 'odf-1u', label: 'ODF-01 (Оптика)', startUnit: 42, mountSide: 'front' },
      { instanceId: 'r42-org1', templateId: 'organizer-1u', label: 'Орг. 1U #1', startUnit: 41, mountSide: 'front' },
      { instanceId: 'r42-pp1', templateId: 'patch-24', label: 'PP-01 (Порты 1–24)', startUnit: 40, mountSide: 'front' },
      { instanceId: 'r42-org2', templateId: 'organizer-1u', label: 'Орг. 1U #2', startUnit: 39, mountSide: 'front' },
      { instanceId: 'r42-sw1', templateId: 'switch-24-poe', label: 'SW-POE-01 (Доступ)', startUnit: 38, mountSide: 'front', mgmtIp: '192.168.10.11' },
      { instanceId: 'r42-pp2', templateId: 'patch-24', label: 'PP-02 (Порты 25–48)', startUnit: 37, mountSide: 'front' },
      { instanceId: 'r42-org3', templateId: 'organizer-1u', label: 'Орг. 1U #3', startUnit: 36, mountSide: 'front' },
      { instanceId: 'r42-sw2', templateId: 'switch-24-poe', label: 'SW-POE-02 (Камеры)', startUnit: 35, mountSide: 'front', mgmtIp: '192.168.10.12' },
      { instanceId: 'r42-org4', templateId: 'organizer-1u', label: 'Орг. 1U #4', startUnit: 34, mountSide: 'front' },
      { instanceId: 'r42-core', templateId: 'eltex-mes2324p', label: 'SW-CORE-01 (Ядро)', startUnit: 33, mountSide: 'front', mgmtIp: '192.168.10.2' },
      { instanceId: 'r42-gw', templateId: 'mt-ccr2004-16g', label: 'GW-CCR-01 (Шлюз)', startUnit: 31, mountSide: 'front', mgmtIp: '192.168.10.1' },
      { instanceId: 'r42-fw', templateId: 'router-1u', label: 'FW-VPN-01', startUnit: 29, mountSide: 'front', mgmtIp: '192.168.10.3' },
      { instanceId: 'r42-shelf', templateId: 'shelf-1u', label: 'Консольная полка 1U', startUnit: 26, mountSide: 'front' },
      {
        instanceId: 'r42-shelf-hex',
        templateId: 'mt-hex-s',
        label: 'MT hEX S (Полка)',
        startUnit: 26,
        mountSide: 'front',
        shelfId: 'r42-shelf',
        shelfOffsetX: -0.12,
        shelfOffsetZ: 0.015,
      },
      {
        instanceId: 'r42-shelf-psu',
        templateId: 'psu-12v-shelf',
        label: 'БП 12В/5А (Полка)',
        startUnit: 26,
        mountSide: 'front',
        shelfId: 'r42-shelf',
        shelfOffsetX: 0.11,
        shelfOffsetZ: 0.02,
      },
      // NVR 2U + Media converter stacked directly ON TOP of NVR chassis (blocks 24U!)
      { instanceId: 'r42-nvr', templateId: 'hikvision-ds7732ni', label: 'NVR-32CH', startUnit: 22, mountSide: 'front', mgmtIp: '192.168.10.20' },
      {
        instanceId: 'r42-on-nvr',
        templateId: 'media-conv-1g',
        label: 'Медиаконв. (На NVR)',
        startUnit: 22,
        mountSide: 'front',
        surface: 'on-device',
        parentDeviceId: 'r42-nvr',
        shelfOffsetX: -0.11,
        shelfOffsetZ: 0.02,
      },
      // Server 1U + MikroTik hEX S stacked ON TOP of Server chassis (blocks 20U!)
      { instanceId: 'r42-srv1', templateId: 'dell-r650', label: 'SRV-APP-01', startUnit: 19, mountSide: 'front', mgmtIp: '192.168.10.31' },
      {
        instanceId: 'r42-on-srv1',
        templateId: 'mt-hex-s',
        label: 'MT hEX S (На SRV-01)',
        startUnit: 19,
        mountSide: 'front',
        surface: 'on-device',
        parentDeviceId: 'r42-srv1',
        shelfOffsetX: 0.09,
        shelfOffsetZ: 0.02,
      },
      { instanceId: 'r42-srv2', templateId: 'server-2u', label: 'SRV-DB-02', startUnit: 16, mountSide: 'front', mgmtIp: '192.168.10.32' },
      { instanceId: 'r42-srv3', templateId: 'server-2u', label: 'SRV-ARCH-03', startUnit: 13, mountSide: 'front', mgmtIp: '192.168.10.33' },
      { instanceId: 'r42-srv4', templateId: 'server-2u', label: 'SRV-BACKUP-04', startUnit: 10, mountSide: 'front', mgmtIp: '192.168.10.34' },
      { instanceId: 'r42-srv5', templateId: 'server-2u', label: 'SRV-VDI-05', startUnit: 7, mountSide: 'front', mgmtIp: '192.168.10.35' },
      { instanceId: 'r42-ups2', templateId: 'ups-2u', label: 'UPS-B (3000VA)', startUnit: 3, mountSide: 'front' },
      { instanceId: 'r42-ups1', templateId: 'ups-2u', label: 'UPS-A (3000VA)', startUnit: 1, mountSide: 'front' },
      { instanceId: 'r42-pdu-a', templateId: 'pdu-1u', label: 'PDU-A (Тыл)', startUnit: 20, mountSide: 'rear' },
      { instanceId: 'r42-pdu-b', templateId: 'pdu-1u', label: 'PDU-B (Тыл)', startUnit: 18, mountSide: 'rear' },
      // Examples on cabinet roof & bottom
      {
        instanceId: 'r42-roof-hex',
        templateId: 'mt-hex-s',
        label: 'MT hEX (На крыше)',
        startUnit: 42,
        mountSide: 'front',
        surface: 'rack-roof',
        shelfOffsetX: -0.11,
        shelfOffsetZ: 0.04,
      },
      {
        instanceId: 'r42-roof-mc',
        templateId: 'media-conv-1g',
        label: 'Медиаконв. (Крыша)',
        startUnit: 42,
        mountSide: 'front',
        surface: 'rack-roof',
        shelfOffsetX: 0.12,
        shelfOffsetZ: 0.04,
      },
      {
        instanceId: 'r42-bot-psu',
        templateId: 'psu-12v-shelf',
        label: 'БП СКУД (На дне)',
        startUnit: 1,
        mountSide: 'front',
        surface: 'rack-bottom',
        shelfOffsetX: 0.12,
        shelfOffsetZ: 0.05,
      },
    ];
    const cables: CableConnection[] = [
      // Optics backbone
      { id: 'r42-c-o1', fromDeviceId: 'r42-odf', fromPortId: 'lc-1', toDeviceId: 'r42-gw', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'ISP-1 OS2', sag: 0.1 },
      { id: 'r42-c-o2', fromDeviceId: 'r42-gw', fromPortId: 'sfp+-2', toDeviceId: 'r42-core', toPortId: 'te1/0/-1', type: 'fiber', color: '#06b6d4', label: 'GW-CORE 10G', sag: 0.1 },
      { id: 'r42-c-o3', fromDeviceId: 'r42-core', fromPortId: 'te1/0/-2', toDeviceId: 'r42-sw1', toPortId: 'sfp+-1', type: 'fiber', color: '#06b6d4', label: 'UPLINK SW1', sag: 0.1 },
      { id: 'r42-c-o4', fromDeviceId: 'r42-sw1', fromPortId: 'sfp+-2', toDeviceId: 'r42-sw2', toPortId: 'sfp+-1', type: 'fiber', color: '#06b6d4', label: 'UPLINK SW2', sag: 0.1 },
      { id: 'r42-c-o5', fromDeviceId: 'r42-odf', fromPortId: 'lc-2', toDeviceId: 'r42-fw', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'ISP-2 Резерв', sag: 0.1 },
      // Patch panel 1 -> SW-POE-01 (1..8)
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `r42-pp1-${i + 1}`,
        fromDeviceId: 'r42-pp1',
        fromPortId: `pp-${i + 1}`,
        toDeviceId: 'r42-sw1',
        toPortId: `poe-${i + 1}`,
        type: 'utp' as const,
        color: i < 4 ? '#38bdf8' : '#22c55e',
        label: i < 4 ? `LAN-${i + 1}` : `AP-WiFi-${i - 3}`,
        sag: 0.08,
      })),
      // Patch panel 2 -> SW-POE-02 (1..8 Cameras)
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `r42-pp2-${i + 1}`,
        fromDeviceId: 'r42-pp2',
        fromPortId: `pp-${i + 1}`,
        toDeviceId: 'r42-sw2',
        toPortId: `poe-${i + 1}`,
        type: 'utp' as const,
        color: '#eab308',
        label: `CAM-${i + 1}`,
        sag: 0.08,
      })),
      // Servers LAN to Core
      { id: 'r42-s1', fromDeviceId: 'r42-core', fromPortId: 'gi1/0/-1', toDeviceId: 'r42-srv2', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'SRV-DB LAN1', sag: 0.1 },
      { id: 'r42-s2', fromDeviceId: 'r42-core', fromPortId: 'gi1/0/-2', toDeviceId: 'r42-srv3', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'SRV-ARCH LAN1', sag: 0.1 },
      { id: 'r42-s3', fromDeviceId: 'r42-core', fromPortId: 'gi1/0/-3', toDeviceId: 'r42-srv4', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'SRV-BKP LAN1', sag: 0.1 },
      { id: 'r42-s4', fromDeviceId: 'r42-core', fromPortId: 'gi1/0/-4', toDeviceId: 'r42-srv5', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'SRV-VDI LAN1', sag: 0.1 },
      // Power A+B redundancy
      { id: 'r42-p-ua', fromDeviceId: 'r42-ups1', fromPortId: 'out-1', toDeviceId: 'r42-pdu-a', toPortId: 'pdu-in', type: 'power', color: '#1e293b', label: 'UPS-A → PDU-A', sag: 0.08 },
      { id: 'r42-p-ub', fromDeviceId: 'r42-ups2', fromPortId: 'out-1', toDeviceId: 'r42-pdu-b', toPortId: 'pdu-in', type: 'power', color: '#dc2626', label: 'UPS-B → PDU-B', sag: 0.08 },
      { id: 'r42-p-1a', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-1', toDeviceId: 'r42-srv1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV1 PSU-A', sag: 0.08 },
      { id: 'r42-p-1b', fromDeviceId: 'r42-pdu-b', fromPortId: 'c13-1', toDeviceId: 'r42-srv1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV1 PSU-B', sag: 0.08 },
      { id: 'r42-p-2a', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-2', toDeviceId: 'r42-srv2', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV2 PSU-A', sag: 0.08 },
      { id: 'r42-p-2b', fromDeviceId: 'r42-pdu-b', fromPortId: 'c13-2', toDeviceId: 'r42-srv2', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV2 PSU-B', sag: 0.08 },
      { id: 'r42-p-3a', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-3', toDeviceId: 'r42-srv3', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV3 PSU-A', sag: 0.08 },
      { id: 'r42-p-3b', fromDeviceId: 'r42-pdu-b', fromPortId: 'c13-3', toDeviceId: 'r42-srv3', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV3 PSU-B', sag: 0.08 },
      { id: 'r42-p-sw1', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-4', toDeviceId: 'r42-sw1', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR SW1', sag: 0.08 },
      { id: 'r42-p-sw2', fromDeviceId: 'r42-pdu-b', fromPortId: 'c13-4', toDeviceId: 'r42-sw2', toPortId: 'pwr-in', type: 'power', color: '#dc2626', label: 'PWR SW2', sag: 0.08 },
      { id: 'r42-p-core', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-5', toDeviceId: 'r42-core', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR CORE', sag: 0.08 },
      { id: 'r42-p-nvr', fromDeviceId: 'r42-pdu-b', fromPortId: 'c13-5', toDeviceId: 'r42-nvr', toPortId: 'pwr-in', type: 'power', color: '#dc2626', label: 'PWR NVR', sag: 0.08 },
      { id: 'r42-p-fw', fromDeviceId: 'r42-pdu-a', fromPortId: 'c13-6', toDeviceId: 'r42-fw', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR FW', sag: 0.08 },
    ];
    return {
      version: 1,
      savedAt,
      rack,
      devices,
      cables,
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  if (template === 'rack-12u-wall-full') {
    const rackName = title || 'Настенный шкаф ШТК-12U (полный)';
    const rack: RackConfig = {
      name: rackName,
      units: 12,
      widthMm: 600,
      depthMm: 450,
      color: '#cfd4d8',
      structure: 'wall-cabinet',
      cableRoutingMode: 'tia-942',
      showVerticalManagers: true,
      frontDoorType: 'glass',
      rearDoorType: 'solid',
      showSidePanels: false,
      showUnitLabels: true,
      showCables: true,
    };
    const devices: PlacedDevice[] = [
      { instanceId: 'w12-odf', templateId: 'odf-1u', label: 'ODF-ЭТАЖ', startUnit: 12, mountSide: 'front' },
      { instanceId: 'w12-pp', templateId: 'patch-24', label: 'PP-01 (24p)', startUnit: 11, mountSide: 'front' },
      { instanceId: 'w12-org', templateId: 'organizer-1u', label: 'Органайзер 1U', startUnit: 10, mountSide: 'front' },
      { instanceId: 'w12-sw', templateId: 'switch-24-poe', label: 'SW-POE-12U', startUnit: 9, mountSide: 'front', mgmtIp: '192.168.20.2' },
      // Router 1U at 7U + Media converter placed ON TOP of Router chassis (blocks 8U!)
      { instanceId: 'w12-rtr', templateId: 'router-1u', label: 'GW-OFFICE', startUnit: 7, mountSide: 'front', mgmtIp: '192.168.20.1' },
      {
        instanceId: 'w12-on-rtr',
        templateId: 'media-conv-1g',
        label: 'Медиаконв. (На GW)',
        startUnit: 7,
        mountSide: 'front',
        surface: 'on-device',
        parentDeviceId: 'w12-rtr',
        shelfOffsetX: -0.1,
        shelfOffsetZ: 0.02,
      },
      { instanceId: 'w12-shelf', templateId: 'shelf-1u', label: 'Полка 1U', startUnit: 5, mountSide: 'front' },
      {
        instanceId: 'w12-shelf-hex',
        templateId: 'mt-hex-s',
        label: 'MT hEX S (Полка)',
        startUnit: 5,
        mountSide: 'front',
        shelfId: 'w12-shelf',
        shelfOffsetX: -0.11,
        shelfOffsetZ: 0.015,
      },
      {
        instanceId: 'w12-shelf-psu',
        templateId: 'psu-12v-shelf',
        label: 'БП 12В (Полка)',
        startUnit: 5,
        mountSide: 'front',
        shelfId: 'w12-shelf',
        shelfOffsetX: 0.1,
        shelfOffsetZ: 0.02,
      },
      { instanceId: 'w12-pdu', templateId: 'pdu-1u', label: 'PDU-1U', startUnit: 3, mountSide: 'front' },
      { instanceId: 'w12-ups', templateId: 'ups-2u', label: 'UPS-1500VA', startUnit: 1, mountSide: 'front' },
      // Example on roof of wall cabinet
      {
        instanceId: 'w12-roof-hex',
        templateId: 'mt-hex-s',
        label: 'Контроллер (На крыше)',
        startUnit: 12,
        mountSide: 'front',
        surface: 'rack-roof',
        shelfOffsetX: 0.09,
        shelfOffsetZ: 0.03,
      },
    ];
    const cables: CableConnection[] = [
      { id: 'w12-o1', fromDeviceId: 'w12-odf', fromPortId: 'lc-1', toDeviceId: 'w12-rtr', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'Магистраль OS2', sag: 0.09 },
      { id: 'w12-o2', fromDeviceId: 'w12-rtr', fromPortId: 'sfp+-2', toDeviceId: 'w12-sw', toPortId: 'sfp+-1', type: 'fiber', color: '#06b6d4', label: 'Uplink 10G', sag: 0.08 },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `w12-pp-${i + 1}`,
        fromDeviceId: 'w12-pp',
        fromPortId: `pp-${i + 1}`,
        toDeviceId: 'w12-sw',
        toPortId: `poe-${i + 1}`,
        type: 'utp' as const,
        color: i < 4 ? '#38bdf8' : i < 6 ? '#22c55e' : '#eab308',
        label: i < 4 ? `РМ-${i + 1}` : i < 6 ? `Wi-Fi-${i - 3}` : `CAM-${i - 5}`,
        sag: 0.08,
      })),
      { id: 'w12-p1', fromDeviceId: 'w12-ups', fromPortId: 'out-1', toDeviceId: 'w12-pdu', toPortId: 'pdu-in', type: 'power', color: '#f59e0b', label: 'UPS → PDU', sag: 0.08 },
      { id: 'w12-p2', fromDeviceId: 'w12-pdu', fromPortId: 'c13-1', toDeviceId: 'w12-sw', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR SW', sag: 0.08 },
      { id: 'w12-p3', fromDeviceId: 'w12-pdu', fromPortId: 'c13-2', toDeviceId: 'w12-rtr', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR GW', sag: 0.08 },
    ];
    return {
      version: 1,
      savedAt,
      rack,
      devices,
      cables,
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${rackName}` },
    };
  }

  if (template === 'elec-empty') {
    const panelName = title || 'Новый электрощит DIN';
    return {
      version: 1,
      savedAt,
      rack: { ...DEMO_RACK, name: panelName },
      devices: [],
      cables: [],
      electrical: {
        version: 1,
        savedAt,
        enclosure: {
          name: panelName,
          kind: 'residential',
          mountType: 'recessed',
          ipRating: 'IP40',
          doorType: 'transparent',
          railsCount: 3,
          modulesPerRail: 12,
          totalModules: 36,
          supplyType: '1p-230',
          earthing: 'tn-c-s',
          cableCoresMode: '3-wire',
          incomingBreakerA: 32,
          incomingCableMm2: 6,
          internalWireMm2: 6,
        },
        modules: [],
        wires: [],
        outgoingCables: [],
        wizardInput: DEFAULT_WIZARD_INPUT,
      },
    };
  }

  if (template === 'datacenter-empty') {
    const dcName = title || 'Новый машинный зал ЦОД';
    const emptyRack: RackConfig = {
      ...DEMO_RACK,
      name: 'Шкаф R1-A',
      units: 42,
      widthMm: 600,
      depthMm: 1000,
      structure: 'cabinet',
      frontDoorType: 'none',
      rearDoorType: 'none',
      showSidePanels: false,
    };
    const firstId = 'dc-rack-1';
    return {
      version: 1,
      savedAt,
      rack: { ...emptyRack },
      devices: [],
      cables: [],
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${emptyRack.name}` },
      datacenter: {
        config: {
          name: dcName,
          layout: 'cold-aisle',
          aisleWidthMm: 1200,
          rackGapMm: 40,
          showOverheadTrays: true,
          showRaisedFloor: true,
        },
        racks: [
          {
            id: firstId,
            code: 'R1-A',
            row: 'A',
            rack: emptyRack,
            devices: [],
            cables: [],
            gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${emptyRack.name}` },
          },
        ],
        links: [],
        activeRackId: firstId,
      },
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

