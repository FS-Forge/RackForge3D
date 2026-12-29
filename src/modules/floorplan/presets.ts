import { DEFAULT_WIZARD_INPUT, generatePanelFromWizard } from '../electrical/wizardGenerator';
import type { GostSettings, RackConfig } from '../../types/rack';
import {
  BASE_ARCHITECTURAL_LAYERS,
  buildAutoFloorplanRoutes,
  ensureLayersForItems,
  getAutoLayerPresetForKind,
} from './routing';
import { FloorplanItem, FloorplanProjectData } from './types';

export const FLOORPLAN_BASE_RACK: RackConfig = {
  name: 'Шкаф 19"',
  units: 42,
  widthMm: 600,
  depthMm: 1000,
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

export const FLOORPLAN_BASE_GOST: GostSettings = {
  format: 'A3-landscape',
  customScale: null,
  docCode: 'ШК-1-СС.01',
  objectName: 'Серверный шкаф',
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

function createDefaultNestedRack(name: string, isWall: boolean) {
  if (isWall) {
    return {
      rack: {
        ...FLOORPLAN_BASE_RACK,
        name,
        units: 12,
        widthMm: 600 as const,
        depthMm: 450,
        structure: 'wall-cabinet' as const,
        frontDoorType: 'glass' as const,
        rearDoorType: 'solid' as const,
        showSidePanels: false,
      },
      devices: [],
      cables: [],
      gost: { ...FLOORPLAN_BASE_GOST, drawingTitle: `Компоновка шкафа ${name}` },
    };
  }
  return {
    rack: { ...FLOORPLAN_BASE_RACK, name, units: 42, depthMm: 1000 },
    devices: [
      { instanceId: 'fp-odf', templateId: 'odf-1u', label: 'ODF-01', startUnit: 41, mountSide: 'front' as const },
      { instanceId: 'fp-pp1', templateId: 'patch-24', label: 'PP-01 (24p)', startUnit: 40, mountSide: 'front' as const },
      { instanceId: 'fp-org', templateId: 'organizer-1u', label: 'Орг. 1U', startUnit: 39, mountSide: 'front' as const },
      { instanceId: 'fp-sw1', templateId: 'eltex-mes2324p', label: 'SW-POE-01', startUnit: 38, mountSide: 'front' as const },
      { instanceId: 'fp-ups', templateId: 'ups-2u-3000', label: 'UPS-3000VA', startUnit: 2, mountSide: 'front' as const },
    ],
    cables: [],
    gost: { ...FLOORPLAN_BASE_GOST, drawingTitle: `Компоновка шкафа ${name}` },
  };
}

function createDefaultNestedElectrical(name: string) {
  const generated = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
  return {
    version: 1 as const,
    savedAt: new Date().toISOString(),
    enclosure: { ...generated.enclosure, name },
    modules: generated.modules,
    wizardInput: DEFAULT_WIZARD_INPUT,
  };
}

/**
 * Clean empty 2D floorplan sheet ready for drawing walls, placing racks, electrical panels,
 * outlets and Wi-Fi access points from scratch.
 */
export function createEmptyFloorplan(name = 'Новый план помещения'): FloorplanProjectData {
  return {
    version: 1,
    name,
    ceilingHeightMm: 2800,
    gridMm: 100,
    displayMode: 'ugo',
    allowDirectRoutes: false,
    autoLayersEnabled: true,
    layers: BASE_ARCHITECTURAL_LAYERS.map((l) => ({ ...l })),
    activeLayerId: 'layer-walls',
    showWifiCoverage: true,
    showCamFov: true,
    showDimensions: true,
    walls: [],
    openings: [],
    rooms: [],
    items: [],
    routes: [],
    underlay: null,
  };
}

/**
 * Ready-to-explore sample building (12 × 6.5 m office / commercial suite):
 * Server room + Corridor + Main office + Meeting room, with a floor rack, wall cabinet,
 * electrical DIN panel, outlets, switches, lights, RJ-45, Wi-Fi APs, IP cameras and auto-routed cables.
 */
export function createSampleBuildingFloorplan(
  name = 'Условное здание (Офис 78 м²)'
): FloorplanProjectData {
  const walls = [
    // Outer perimeter (12000 x 6500 mm)
    { id: 'w-top', x1: 0, y1: 0, x2: 12000, y2: 0, thicknessMm: 200, material: 'concrete' as const },
    { id: 'w-right', x1: 12000, y1: 0, x2: 12000, y2: 6500, thicknessMm: 200, material: 'concrete' as const },
    { id: 'w-bot', x1: 12000, y1: 6500, x2: 0, y2: 6500, thicknessMm: 200, material: 'concrete' as const },
    { id: 'w-left', x1: 0, y1: 6500, x2: 0, y2: 0, thicknessMm: 200, material: 'concrete' as const },

    // Server & Electrical Room (top-left: 0..3200 x 0..3000)
    { id: 'w-srv-r', x1: 3200, y1: 0, x2: 3200, y2: 3000, thicknessMm: 120, material: 'brick' as const },
    { id: 'w-srv-b', x1: 0, y1: 3000, x2: 3200, y2: 3000, thicknessMm: 120, material: 'brick' as const },

    // Meeting Room (right: 8200..12000 x 0..4500 — glass office partition facing corridor!)
    { id: 'w-meet-l', x1: 8200, y1: 0, x2: 8200, y2: 4500, thicknessMm: 100, material: 'drywall' as const },
    { id: 'w-meet-b', x1: 8200, y1: 4500, x2: 12000, y2: 4500, thicknessMm: 40, material: 'glass' as const },

    // Corridor partition (bottom-left: 0..3200 x 3000..6500 open hall to 8200)
    { id: 'w-hall-b', x1: 3200, y1: 4500, x2: 8200, y2: 4500, thicknessMm: 100, material: 'drywall' as const },
  ];

  const openings = [
    // Main building entry door (bottom-left)
    { id: 'op-main-door', wallId: 'w-bot', kind: 'door' as const, offsetMm: 10400, widthMm: 1000, swingSide: 1 as const },
    // Server room door
    { id: 'op-srv-door', wallId: 'w-srv-b', kind: 'door' as const, offsetMm: 2100, widthMm: 900, swingSide: -1 as const },
    // Main office door from corridor
    { id: 'op-off-door', wallId: 'w-hall-b', kind: 'door' as const, offsetMm: 1400, widthMm: 900, swingSide: -1 as const },
    // Meeting room glass door from corridor
    { id: 'op-meet-door', wallId: 'w-meet-b', kind: 'glass-door' as const, offsetMm: 1400, widthMm: 900, swingSide: -1 as const },
    // Windows along top facade
    { id: 'op-win-1', wallId: 'w-top', kind: 'window' as const, offsetMm: 5700, widthMm: 2200, swingSide: 1 as const },
    { id: 'op-win-2', wallId: 'w-top', kind: 'window' as const, offsetMm: 10100, widthMm: 2000, swingSide: 1 as const },
  ];

  const rooms = [
    {
      id: 'rm-1',
      name: 'Серверная / Щитовая',
      x: 1600,
      y: 1500,
      areaM2: 9.6,
      polygon: [
        { x: 0, y: 0 },
        { x: 3200, y: 0 },
        { x: 3200, y: 3000 },
        { x: 0, y: 3000 },
      ],
    },
    {
      id: 'rm-2',
      name: 'Офис (Опенспейс)',
      x: 5700,
      y: 2250,
      areaM2: 22.5,
      polygon: [
        { x: 3200, y: 0 },
        { x: 8200, y: 0 },
        { x: 8200, y: 4500 },
        { x: 3200, y: 4500 },
      ],
    },
    {
      id: 'rm-3',
      name: 'Переговорная',
      x: 10100,
      y: 2250,
      areaM2: 17.1,
      polygon: [
        { x: 8200, y: 0 },
        { x: 12000, y: 0 },
        { x: 12000, y: 4500 },
        { x: 8200, y: 4500 },
      ],
    },
    {
      id: 'rm-4',
      name: 'Холл / Коридор',
      x: 5700,
      y: 5500,
      areaM2: 28.8,
      polygon: [
        { x: 0, y: 3000 },
        { x: 3200, y: 3000 },
        { x: 3200, y: 4500 },
        { x: 12000, y: 4500 },
        { x: 12000, y: 6500 },
        { x: 0, y: 6500 },
      ],
    },
  ];

  const items: FloorplanItem[] = [
    // Containers
    {
      id: 'it-rack-1',
      templateId: 'fp-rack-floor-42u',
      kind: 'rack-floor',
      label: 'ШК-1 (42U)',
      x: 900,
      y: 750,
      rotationDeg: 0,
      heightMm: 0,
      widthMm: 600,
      depthMm: 1000,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШК-1 (42U)', false),
    },
    {
      id: 'it-elec-1',
      templateId: 'fp-elec-panel-36m',
      kind: 'elec-panel',
      label: 'ЩР-1',
      x: 2450,
      y: 260,
      rotationDeg: 0,
      heightMm: 1500,
      widthMm: 360,
      depthMm: 160,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
      nestedElectrical: createDefaultNestedElectrical('ЩР-1 (Главный щит)'),
    },
    {
      id: 'it-rack-wall-1',
      templateId: 'fp-rack-wall-12u',
      kind: 'rack-wall',
      label: 'ШТК-1 (12U)',
      x: 11675,
      y: 5550,
      rotationDeg: 90,
      heightMm: 1800,
      widthMm: 600,
      depthMm: 450,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШТК-1 (Коридор)', true),
    },

    // Network: real Ubiquiti UniFi & MikroTik Wi-Fi APs, RJ-45, IP Cameras, SKUD
    {
      id: 'it-ap-1',
      templateId: 'fp-wifi-unifi-u6-pro',
      kind: 'wifi-ceiling',
      label: 'AP-01 (U6-Pro)',
      x: 5700,
      y: 3200,
      rotationDeg: 0,
      heightMm: 2800,
      widthMm: 197,
      depthMm: 197,
      powerW: 13,
      poeW: 13,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 (PoE+)',
      wifiRadiusM: 7.5,
    },
    {
      id: 'it-ap-2',
      templateId: 'fp-wifi-mt-cap-ax',
      kind: 'wifi-ceiling',
      label: 'AP-02 (cAP ax)',
      x: 10100,
      y: 3400,
      rotationDeg: 0,
      heightMm: 2800,
      widthMm: 228,
      depthMm: 228,
      powerW: 9,
      poeW: 9,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 (PoE-in)',
      wifiRadiusM: 8.0,
    },
    {
      id: 'it-rj-1',
      templateId: 'fp-rj45-2',
      kind: 'rj45-2',
      label: 'RJ-01',
      x: 4750,
      y: 320,
      rotationDeg: 0,
      heightMm: 300,
      widthMm: 86,
      depthMm: 45,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: '2×UTP Cat6',
    },
    {
      id: 'it-rj-2',
      templateId: 'fp-rj45-2',
      kind: 'rj45-2',
      label: 'RJ-02',
      x: 7400,
      y: 320,
      rotationDeg: 0,
      heightMm: 300,
      widthMm: 86,
      depthMm: 45,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: '2×UTP Cat6',
    },
    {
      id: 'it-rj-3',
      templateId: 'fp-rj45-2',
      kind: 'rj45-2',
      label: 'RJ-03',
      x: 11800,
      y: 2700,
      rotationDeg: 90,
      heightMm: 300,
      widthMm: 86,
      depthMm: 45,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: '2×UTP Cat6',
    },
    {
      id: 'it-cam-1',
      templateId: 'fp-cam-dome',
      kind: 'cam-dome',
      label: 'CAM-01',
      x: 1100,
      y: 6150,
      rotationDeg: 225,
      heightMm: 2750,
      widthMm: 120,
      depthMm: 120,
      powerW: 8,
      poeW: 8,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 (PoE)',
      camRangeM: 6.0,
      camFovDeg: 86,
    },
    {
      id: 'it-skud-1',
      templateId: 'fp-skud-panel',
      kind: 'skud-panel',
      label: 'СКУД-01',
      x: 2400,
      y: 6250,
      rotationDeg: 180,
      heightMm: 1250,
      widthMm: 110,
      depthMm: 40,
      powerW: 10,
      poeW: 10,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat5e + ШВВП',
    },

    // Electrical: outlets, switches, ceiling lights
    {
      id: 'it-sock-1',
      templateId: 'fp-socket-220-double',
      kind: 'socket-220-double',
      label: 'Р-01',
      x: 4100,
      y: 260,
      rotationDeg: 0,
      heightMm: 300,
      widthMm: 156,
      depthMm: 45,
      powerW: 2200,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
    },
    {
      id: 'it-sock-2',
      templateId: 'fp-socket-220-double',
      kind: 'socket-220-double',
      label: 'Р-02',
      x: 6700,
      y: 260,
      rotationDeg: 0,
      heightMm: 300,
      widthMm: 156,
      depthMm: 45,
      powerW: 2200,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
    },
    {
      id: 'it-sock-3',
      templateId: 'fp-socket-220-double',
      kind: 'socket-220-double',
      label: 'Р-03',
      x: 11795,
      y: 1900,
      rotationDeg: 90,
      heightMm: 300,
      widthMm: 156,
      depthMm: 45,
      powerW: 2200,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
    },
    {
      id: 'it-sw-1',
      templateId: 'fp-switch-2g',
      kind: 'switch-2g',
      label: 'В-01',
      x: 3750,
      y: 4370,
      rotationDeg: 180,
      heightMm: 900,
      widthMm: 86,
      depthMm: 40,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×1.5',
    },
    {
      id: 'it-lt-1',
      templateId: 'fp-light-ceiling',
      kind: 'light-ceiling',
      label: 'СВ-01',
      x: 5700,
      y: 1300,
      rotationDeg: 0,
      heightMm: 2800,
      widthMm: 300,
      depthMm: 300,
      powerW: 36,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×1.5',
    },
    {
      id: 'it-lt-2',
      templateId: 'fp-light-ceiling',
      kind: 'light-ceiling',
      label: 'СВ-02',
      x: 10100,
      y: 1800,
      rotationDeg: 0,
      heightMm: 2800,
      widthMm: 300,
      depthMm: 300,
      powerW: 36,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×1.5',
    },
  ];

  const itemsWithLayers = items.map((it) => ({
    ...it,
    layerId: it.layerId || getAutoLayerPresetForKind(it.kind).id,
  }));
  const layers = ensureLayersForItems(BASE_ARCHITECTURAL_LAYERS, itemsWithLayers);

  return {
    version: 1,
    name,
    ceilingHeightMm: 2800,
    gridMm: 100,
    displayMode: 'ugo',
    allowDirectRoutes: false,
    routeStrokeMm: 14,
    autoLayersEnabled: true,
    layers,
    activeLayerId: 'layer-walls',
    showWifiCoverage: false,
    showWifiHeatmap: true,
    wifiBand: '5ghz',
    showCamFov: true,
    showDimensions: true,
    walls,
    openings,
    rooms,
    items: itemsWithLayers,
    routes: buildAutoFloorplanRoutes(itemsWithLayers, walls, false),
    underlay: null,
  };
}
