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
        trunkEntrySide: 'top' as const,
      },
      devices: [],
      cables: [],
      gost: { ...FLOORPLAN_BASE_GOST, drawingTitle: `Компоновка шкафа ${name}` },
    };
  }
  return {
    rack: {
      ...FLOORPLAN_BASE_RACK,
      name,
      units: 42,
      depthMm: 1000,
      trunkEntrySide: 'top' as const,
    },
    devices: [],
    cables: [],
    gost: { ...FLOORPLAN_BASE_GOST, drawingTitle: `Компоновка шкафа ${name}` },
  };
}

function createEmptyNestedElectrical(name: string) {
  const generated = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
  return {
    version: 1 as const,
    savedAt: new Date().toISOString(),
    enclosure: {
      ...generated.enclosure,
      name,
      railsCount: 4,
      modulesPerRail: 18,
      totalModules: 72,
      supplyType: '3p-400' as const,
    },
    modules: [],
    wires: [],
    outgoingCables: [],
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
 * Large enterprise business-center office floor (60 × 30 m = 1,800 m²):
 * - 16 zoned rooms (4 large open-spaces, 4 glass meeting rooms, 2 executive offices,
 *   central Server/Electrical room, Print/Archive, Kitchen, Restrooms, Reception/Lobby, 60m Corridor)
 * - 4 Racks (2×42U in Server room + 2×12U wall wing closets) & 4 Electrical Panels (ЩР-1+ЩР-2 adjacent in same room + ЩР-3/ЩР-4 wings)
 * - Strictly 150 electrical sockets (220V/IP44), 200 RJ-45 sockets, 50 IP cameras, 20 Wi-Fi APs,
 *   plus 18 light switches, 32 ceiling lights, 2 SKUD panels and pre-routed orthogonal cables.
 */
export function createSampleBuildingFloorplan(
  name = 'Большой офис БЦ (1 800 м²)'
): FloorplanProjectData {
  const walls = [
    // Outer perimeter (60000 × 30000 mm)
    { id: 'w-top', x1: 0, y1: 0, x2: 60000, y2: 0, thicknessMm: 240, material: 'concrete' as const },
    { id: 'w-right', x1: 60000, y1: 0, x2: 60000, y2: 30000, thicknessMm: 240, material: 'concrete' as const },
    { id: 'w-bot', x1: 60000, y1: 30000, x2: 0, y2: 30000, thicknessMm: 240, material: 'concrete' as const },
    { id: 'w-left', x1: 0, y1: 30000, x2: 0, y2: 0, thicknessMm: 240, material: 'concrete' as const },

    // Main horizontal corridor walls (Y = 12000 & Y = 16000)
    { id: 'w-cor-n1', x1: 0, y1: 12000, x2: 18000, y2: 12000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-cor-n2', x1: 18000, y1: 12000, x2: 24000, y2: 12000, thicknessMm: 40, material: 'glass' as const },
    { id: 'w-cor-n3', x1: 24000, y1: 12000, x2: 32000, y2: 12000, thicknessMm: 120, material: 'brick' as const },
    { id: 'w-cor-n4', x1: 32000, y1: 12000, x2: 40000, y2: 12000, thicknessMm: 40, material: 'glass' as const },
    { id: 'w-cor-n5', x1: 40000, y1: 12000, x2: 60000, y2: 12000, thicknessMm: 120, material: 'drywall' as const },

    { id: 'w-cor-s1', x1: 0, y1: 16000, x2: 18000, y2: 16000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-cor-s2', x1: 18000, y1: 16000, x2: 26000, y2: 16000, thicknessMm: 120, material: 'brick' as const },
    { id: 'w-cor-s3', x1: 26000, y1: 16000, x2: 36000, y2: 16000, thicknessMm: 40, material: 'glass' as const },
    { id: 'w-cor-s4', x1: 36000, y1: 16000, x2: 44000, y2: 16000, thicknessMm: 40, material: 'glass' as const },
    { id: 'w-cor-s5', x1: 44000, y1: 16000, x2: 60000, y2: 16000, thicknessMm: 120, material: 'drywall' as const },

    // North wing vertical & internal partitions (Y = 0..12000)
    { id: 'w-n-18', x1: 18000, y1: 0, x2: 18000, y2: 12000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-n-24', x1: 24000, y1: 0, x2: 24000, y2: 12000, thicknessMm: 150, material: 'brick' as const },
    { id: 'w-n-32', x1: 32000, y1: 0, x2: 32000, y2: 12000, thicknessMm: 150, material: 'brick' as const },
    { id: 'w-n-40', x1: 40000, y1: 0, x2: 40000, y2: 12000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-meet12', x1: 18000, y1: 6000, x2: 24000, y2: 6000, thicknessMm: 100, material: 'drywall' as const },
    { id: 'w-srv-b', x1: 24000, y1: 8000, x2: 32000, y2: 8000, thicknessMm: 150, material: 'brick' as const },
    { id: 'w-exec12', x1: 32000, y1: 6000, x2: 40000, y2: 6000, thicknessMm: 100, material: 'drywall' as const },

    // South wing vertical & internal partitions (Y = 16000..30000)
    { id: 'w-s-18', x1: 18000, y1: 16000, x2: 18000, y2: 30000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-s-26', x1: 26000, y1: 16000, x2: 26000, y2: 30000, thicknessMm: 120, material: 'brick' as const },
    { id: 'w-s-36', x1: 36000, y1: 16000, x2: 36000, y2: 30000, thicknessMm: 40, material: 'glass' as const },
    { id: 'w-s-44', x1: 44000, y1: 16000, x2: 44000, y2: 30000, thicknessMm: 120, material: 'drywall' as const },
    { id: 'w-kit-wc', x1: 18000, y1: 24000, x2: 26000, y2: 24000, thicknessMm: 120, material: 'brick' as const },
    { id: 'w-meet34', x1: 36000, y1: 23000, x2: 44000, y2: 23000, thicknessMm: 100, material: 'drywall' as const },
  ];

  const openings = [
    // Main office entrance (bottom lobby)
    { id: 'op-main', wallId: 'w-bot', kind: 'glass-door' as const, offsetMm: 29000, widthMm: 1800, swingSide: 1 as const },
    // North wing doors
    { id: 'op-nw-1', wallId: 'w-cor-n1', kind: 'door' as const, offsetMm: 5000, widthMm: 1000, swingSide: -1 as const },
    { id: 'op-nw-2', wallId: 'w-cor-n1', kind: 'door' as const, offsetMm: 14000, widthMm: 1000, swingSide: -1 as const },
    { id: 'op-m2', wallId: 'w-cor-n2', kind: 'glass-door' as const, offsetMm: 3000, widthMm: 900, swingSide: -1 as const },
    { id: 'op-m1', wallId: 'w-meet12', kind: 'door' as const, offsetMm: 3000, widthMm: 900, swingSide: -1 as const },
    { id: 'op-print', wallId: 'w-cor-n3', kind: 'door' as const, offsetMm: 4000, widthMm: 900, swingSide: -1 as const },
    { id: 'op-srv', wallId: 'w-srv-b', kind: 'door' as const, offsetMm: 4000, widthMm: 1000, swingSide: -1 as const },
    { id: 'op-ex2', wallId: 'w-cor-n4', kind: 'glass-door' as const, offsetMm: 4000, widthMm: 900, swingSide: -1 as const },
    { id: 'op-ex1', wallId: 'w-exec12', kind: 'door' as const, offsetMm: 4000, widthMm: 900, swingSide: -1 as const },
    { id: 'op-ne-1', wallId: 'w-cor-n5', kind: 'door' as const, offsetMm: 5000, widthMm: 1000, swingSide: -1 as const },
    { id: 'op-ne-2', wallId: 'w-cor-n5', kind: 'door' as const, offsetMm: 15000, widthMm: 1000, swingSide: -1 as const },
    // South wing doors
    { id: 'op-sw-1', wallId: 'w-cor-s1', kind: 'door' as const, offsetMm: 5000, widthMm: 1000, swingSide: 1 as const },
    { id: 'op-sw-2', wallId: 'w-cor-s1', kind: 'door' as const, offsetMm: 14000, widthMm: 1000, swingSide: 1 as const },
    { id: 'op-kit', wallId: 'w-cor-s2', kind: 'door' as const, offsetMm: 4000, widthMm: 1000, swingSide: 1 as const },
    { id: 'op-wc', wallId: 'w-kit-wc', kind: 'door' as const, offsetMm: 4000, widthMm: 800, swingSide: 1 as const },
    { id: 'op-lobby', wallId: 'w-cor-s3', kind: 'glass-door' as const, offsetMm: 5000, widthMm: 1600, swingSide: 1 as const },
    { id: 'op-m3', wallId: 'w-cor-s4', kind: 'glass-door' as const, offsetMm: 4000, widthMm: 900, swingSide: 1 as const },
    { id: 'op-m4', wallId: 'w-meet34', kind: 'door' as const, offsetMm: 4000, widthMm: 900, swingSide: 1 as const },
    { id: 'op-se-1', wallId: 'w-cor-s5', kind: 'door' as const, offsetMm: 4500, widthMm: 1000, swingSide: 1 as const },
    { id: 'op-se-2', wallId: 'w-cor-s5', kind: 'door' as const, offsetMm: 12000, widthMm: 1000, swingSide: 1 as const },
    // Panoramic facade windows (north & south)
    { id: 'op-wn1', wallId: 'w-top', kind: 'window' as const, offsetMm: 5000, widthMm: 4200, swingSide: 1 as const },
    { id: 'op-wn2', wallId: 'w-top', kind: 'window' as const, offsetMm: 13000, widthMm: 4200, swingSide: 1 as const },
    { id: 'op-wn3', wallId: 'w-top', kind: 'window' as const, offsetMm: 36000, widthMm: 3800, swingSide: 1 as const },
    { id: 'op-wn4', wallId: 'w-top', kind: 'window' as const, offsetMm: 46000, widthMm: 4400, swingSide: 1 as const },
    { id: 'op-wn5', wallId: 'w-top', kind: 'window' as const, offsetMm: 54500, widthMm: 4400, swingSide: 1 as const },
    { id: 'op-ws1', wallId: 'w-bot', kind: 'window' as const, offsetMm: 48000, widthMm: 4200, swingSide: 1 as const },
    { id: 'op-ws2', wallId: 'w-bot', kind: 'window' as const, offsetMm: 55500, widthMm: 4200, swingSide: 1 as const },
    { id: 'op-ws3', wallId: 'w-bot', kind: 'window' as const, offsetMm: 8000, widthMm: 4200, swingSide: 1 as const },
  ];

  const rectPoly = (x1: number, y1: number, x2: number, y2: number) => [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];

  const rooms = [
    { id: 'rm-nw', name: 'Опенспейс СЗ (Продажи)', x: 9000, y: 6000, areaM2: 216, polygon: rectPoly(0, 0, 18000, 12000) },
    { id: 'rm-m1', name: 'Переговорная 1', x: 21000, y: 3000, areaM2: 36, polygon: rectPoly(18000, 0, 24000, 6000) },
    { id: 'rm-m2', name: 'Переговорная 2', x: 21000, y: 9000, areaM2: 36, polygon: rectPoly(18000, 6000, 24000, 12000) },
    { id: 'rm-srv', name: 'Серверная / Щитовая', x: 28000, y: 4000, areaM2: 64, polygon: rectPoly(24000, 0, 32000, 8000) },
    { id: 'rm-prt', name: 'Принт-зона / Архив', x: 28000, y: 10000, areaM2: 32, polygon: rectPoly(24000, 8000, 32000, 12000) },
    { id: 'rm-ex1', name: 'Кабинет директора', x: 36000, y: 3000, areaM2: 48, polygon: rectPoly(32000, 0, 40000, 6000) },
    { id: 'rm-ex2', name: 'Кабинет финдиректора', x: 36000, y: 9000, areaM2: 48, polygon: rectPoly(32000, 6000, 40000, 12000) },
    { id: 'rm-ne', name: 'Опенспейс СВ (Разработка)', x: 50000, y: 6000, areaM2: 240, polygon: rectPoly(40000, 0, 60000, 12000) },
    { id: 'rm-cor', name: 'Центральный коридор', x: 30000, y: 14000, areaM2: 240, polygon: rectPoly(0, 12000, 60000, 16000) },
    { id: 'rm-sw', name: 'Опенспейс ЮЗ (Техподдержка)', x: 9000, y: 23000, areaM2: 252, polygon: rectPoly(0, 16000, 18000, 30000) },
    { id: 'rm-kit', name: 'Кухня / Кофепойнт', x: 22000, y: 20000, areaM2: 64, polygon: rectPoly(18000, 16000, 26000, 24000) },
    { id: 'rm-wc', name: 'Санузел', x: 22000, y: 27000, areaM2: 48, polygon: rectPoly(18000, 24000, 26000, 30000) },
    { id: 'rm-lob', name: 'Ресепшн и Холл', x: 31000, y: 23000, areaM2: 140, polygon: rectPoly(26000, 16000, 36000, 30000) },
    { id: 'rm-m3', name: 'Переговорная 3 (Большая)', x: 40000, y: 19500, areaM2: 56, polygon: rectPoly(36000, 16000, 44000, 23000) },
    { id: 'rm-m4', name: 'Переговорная 4 (ВКС)', x: 40000, y: 26500, areaM2: 56, polygon: rectPoly(36000, 23000, 44000, 30000) },
    { id: 'rm-se', name: 'Опенспейс ЮВ (Маркетинг и HR)', x: 52000, y: 23000, areaM2: 224, polygon: rectPoly(44000, 16000, 60000, 30000) },
  ];

  const items: FloorplanItem[] = [
    // === CONTAINERS: 4 Racks + 4 Empty DIN Panels ===
    {
      id: 'it-rack-1',
      templateId: 'fp-rack-floor-42u',
      kind: 'rack-floor',
      label: 'ШК-1 (42U)',
      x: 25400,
      y: 1400,
      rotationDeg: 0,
      heightMm: 0,
      widthMm: 600,
      depthMm: 1000,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШК-1 (42U Центр)', false),
    },
    {
      id: 'it-rack-2',
      templateId: 'fp-rack-floor-42u',
      kind: 'rack-floor',
      label: 'ШК-2 (42U)',
      x: 26900,
      y: 1400,
      rotationDeg: 0,
      heightMm: 0,
      widthMm: 600,
      depthMm: 1000,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШК-2 (42U Центр)', false),
    },
    {
      id: 'it-elec-1',
      templateId: 'fp-elec-panel-36m',
      kind: 'elec-panel',
      label: 'ЩР-1',
      x: 29600,
      y: 260,
      rotationDeg: 0,
      heightMm: 1500,
      widthMm: 360,
      depthMm: 160,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
      nestedElectrical: createEmptyNestedElectrical('ЩР-1 (Главный)'),
    },
    {
      id: 'it-elec-2',
      templateId: 'fp-elec-panel-36m',
      kind: 'elec-panel',
      label: 'ЩР-2',
      x: 30450,
      y: 260,
      rotationDeg: 0,
      heightMm: 1500,
      widthMm: 360,
      depthMm: 160,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
      nestedElectrical: createEmptyNestedElectrical('ЩР-2 (Резерв / Свет)'),
    },
    {
      id: 'it-rack-wall-1',
      templateId: 'fp-rack-wall-12u',
      kind: 'rack-wall',
      label: 'ШТК-1 (12U)',
      x: 360,
      y: 13200,
      rotationDeg: 270,
      heightMm: 1800,
      widthMm: 600,
      depthMm: 450,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШТК-1 (Западное крыло)', true),
    },
    {
      id: 'it-elec-3',
      templateId: 'fp-elec-panel-36m',
      kind: 'elec-panel',
      label: 'ЩР-3',
      x: 260,
      y: 14700,
      rotationDeg: 270,
      heightMm: 1500,
      widthMm: 360,
      depthMm: 160,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
      nestedElectrical: createEmptyNestedElectrical('ЩР-3 (Западное крыло)'),
    },
    {
      id: 'it-rack-wall-2',
      templateId: 'fp-rack-wall-12u',
      kind: 'rack-wall',
      label: 'ШТК-2 (12U)',
      x: 59640,
      y: 13200,
      rotationDeg: 90,
      heightMm: 1800,
      widthMm: 600,
      depthMm: 450,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 4×2×0.57',
      nestedRack: createDefaultNestedRack('ШТК-2 (Восточное крыло)', true),
    },
    {
      id: 'it-elec-4',
      templateId: 'fp-elec-panel-36m',
      kind: 'elec-panel',
      label: 'ЩР-4',
      x: 59740,
      y: 14700,
      rotationDeg: 90,
      heightMm: 1500,
      widthMm: 360,
      depthMm: 160,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
      nestedElectrical: createEmptyNestedElectrical('ЩР-4 (Восточное крыло)'),
    },
  ];

  // === Helper builders for exact deterministic counts ===
  let sockNum = 0;
  const pushSocket = (x: number, y: number, rot = 0, ip44 = false) => {
    sockNum++;
    const pad = String(sockNum).padStart(3, '0');
    items.push({
      id: `it-sock-${sockNum}`,
      templateId: ip44 ? 'fp-socket-ip44' : 'fp-socket-220-double',
      kind: ip44 ? 'socket-ip44' : 'socket-220-double',
      label: `${ip44 ? 'РВ' : 'Р'}-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: rot,
      heightMm: ip44 ? 1100 : 300,
      widthMm: ip44 ? 86 : 156,
      depthMm: ip44 ? 52 : 45,
      powerW: 2200,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×2.5',
    });
  };

  let rjNum = 0;
  const pushRj45 = (x: number, y: number, rot = 0) => {
    rjNum++;
    const pad = String(rjNum).padStart(3, '0');
    items.push({
      id: `it-rj-${rjNum}`,
      templateId: 'fp-rj45-2',
      kind: 'rj45-2',
      label: `RJ-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: rot,
      heightMm: 300,
      widthMm: 86,
      depthMm: 45,
      powerW: 0,
      poeW: 0,
      cableType: 'utp-cat6',
      cableSpec: '2×UTP Cat6',
    });
  };

  let camNum = 0;
  const pushCam = (x: number, y: number, rot = 0, bullet = false) => {
    camNum++;
    const pad = String(camNum).padStart(2, '0');
    items.push({
      id: `it-cam-${camNum}`,
      templateId: bullet ? 'fp-cam-bullet' : 'fp-cam-dome',
      kind: bullet ? 'cam-bullet' : 'cam-dome',
      label: `CAM-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: rot,
      heightMm: 2950,
      widthMm: bullet ? 90 : 120,
      depthMm: bullet ? 190 : 120,
      powerW: bullet ? 12 : 8,
      poeW: bullet ? 12 : 8,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 (PoE)',
      camRangeM: bullet ? 8.5 : 6.0,
      camFovDeg: bullet ? 68 : 86,
    });
  };

  let apNum = 0;
  const pushWifi = (x: number, y: number) => {
    apNum++;
    const pad = String(apNum).padStart(2, '0');
    const isUnifi = apNum % 2 === 1;
    items.push({
      id: `it-ap-${apNum}`,
      templateId: isUnifi ? 'fp-wifi-unifi-u6-pro' : 'fp-wifi-mt-cap-ax',
      kind: 'wifi-ceiling',
      label: `AP-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: 0,
      heightMm: 3150,
      widthMm: isUnifi ? 197 : 228,
      depthMm: isUnifi ? 197 : 228,
      powerW: isUnifi ? 13 : 9,
      poeW: isUnifi ? 13 : 9,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat6 (PoE+)',
      wifiRadiusM: isUnifi ? 7.5 : 8.0,
    });
  };

  let swNum = 0;
  const pushSwitch = (x: number, y: number, rot = 0, twoGang = true) => {
    swNum++;
    const pad = String(swNum).padStart(2, '0');
    items.push({
      id: `it-sw-${swNum}`,
      templateId: twoGang ? 'fp-switch-2g' : 'fp-switch-1g',
      kind: twoGang ? 'switch-2g' : 'switch-1g',
      label: `В-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: rot,
      heightMm: 900,
      widthMm: 86,
      depthMm: 40,
      powerW: 0,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×1.5',
    });
  };

  let ltNum = 0;
  const pushLight = (x: number, y: number) => {
    ltNum++;
    const pad = String(ltNum).padStart(2, '0');
    items.push({
      id: `it-lt-${ltNum}`,
      templateId: 'fp-light-ceiling',
      kind: 'light-ceiling',
      label: `СВ-${pad}`,
      x: Math.round(x),
      y: Math.round(y),
      rotationDeg: 0,
      heightMm: 3200,
      widthMm: 300,
      depthMm: 300,
      powerW: 36,
      poeW: 0,
      cableType: 'power-vvg',
      cableSpec: 'ВВГнг(А)-LS 3×1.5',
    });
  };

  const addGrid = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    cols: number,
    rows: number,
    fn: (x: number, y: number, col: number, row: number) => void
  ) => {
    for (let r = 0; r < rows; r++) {
      const y = rows === 1 ? (y1 + y2) / 2 : y1 + ((y2 - y1) * r) / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const x = cols === 1 ? (x1 + x2) / 2 : x1 + ((x2 - x1) * c) / (cols - 1);
        fn(x, y, c, r);
      }
    }
  };

  // ==================== 1. ELECTRICAL SOCKETS: EXACTLY 150 ====================
  // NW Open-space: 7×4 = 28
  addGrid(1800, 1700, 16200, 10200, 7, 4, (x, y) => pushSocket(x, y, 0));
  // NE Open-space: 8×4 = 32
  addGrid(41600, 1700, 58400, 10200, 8, 4, (x, y) => pushSocket(x, y, 0));
  // SW Open-space: 6×5 = 30
  addGrid(1800, 17800, 16200, 28200, 6, 5, (x, y) => pushSocket(x, y, 0));
  // SE Open-space: 6×4 = 24
  addGrid(45600, 17900, 58400, 28100, 6, 4, (x, y) => pushSocket(x, y, 0));
  // Meeting rooms 1..4: 4×4 = 16
  addGrid(19500, 1400, 22500, 4600, 2, 2, (x, y) => pushSocket(x, y, 0));
  addGrid(19500, 7400, 22500, 10600, 2, 2, (x, y) => pushSocket(x, y, 0));
  addGrid(37800, 17600, 42200, 21400, 2, 2, (x, y) => pushSocket(x, y, 0));
  addGrid(37800, 24600, 42200, 28400, 2, 2, (x, y) => pushSocket(x, y, 0));
  // Executive offices 1..2: 2×4 = 8
  addGrid(33800, 1400, 38200, 4600, 2, 2, (x, y) => pushSocket(x, y, 0));
  addGrid(33800, 7400, 38200, 10600, 2, 2, (x, y) => pushSocket(x, y, 0));
  // Kitchen / Coffee point: 6 (4×IP44 + 2×220V)
  addGrid(19200, 17200, 24800, 22600, 3, 2, (x, y, c) => pushSocket(x, y, 0, c < 2));
  // Restrooms: 2×IP44
  pushSocket(20000, 25500, 0, true);
  pushSocket(24000, 25500, 0, true);
  // Reception & Lobby: 2
  pushSocket(29000, 21000, 0);
  pushSocket(33000, 21000, 0);
  // Print / Archive: 2
  pushSocket(26000, 9600, 0);
  pushSocket(30000, 9600, 0);
  // Total = 28 + 32 + 30 + 24 + 16 + 8 + 6 + 2 + 2 + 2 = 150

  // ==================== 2. RJ-45 SOCKETS: EXACTLY 200 ====================
  // NW Open-space: 8×5 = 40
  addGrid(1400, 1300, 16600, 10700, 8, 5, (x, y) => pushRj45(x + 240, y + 220, 0));
  // NE Open-space: 8×6 = 48
  addGrid(41400, 1200, 58600, 10800, 8, 6, (x, y) => pushRj45(x + 240, y + 220, 0));
  // SW Open-space: 7×6 = 42
  addGrid(1500, 17300, 16500, 28700, 7, 6, (x, y) => pushRj45(x + 240, y + 220, 0));
  // SE Open-space: 6×5 = 30 + 4 wall stations = 34
  addGrid(45400, 17400, 58400, 27600, 6, 5, (x, y) => pushRj45(x + 240, y + 220, 0));
  addGrid(46800, 29400, 57200, 29400, 4, 1, (x, y) => pushRj45(x, y, 180));
  // Meeting rooms 1..4: 4 + 4 + 6 + 6 = 20
  addGrid(19800, 1700, 22800, 4900, 2, 2, (x, y) => pushRj45(x, y, 0));
  addGrid(19800, 7700, 22800, 10900, 2, 2, (x, y) => pushRj45(x, y, 0));
  addGrid(37400, 17900, 42600, 21700, 3, 2, (x, y) => pushRj45(x, y, 0));
  addGrid(37400, 24900, 42600, 28700, 3, 2, (x, y) => pushRj45(x, y, 0));
  // Executive offices 1..2: 4 + 4 = 8
  addGrid(34100, 1700, 38500, 4900, 2, 2, (x, y) => pushRj45(x, y, 0));
  addGrid(34100, 7700, 38500, 10900, 2, 2, (x, y) => pushRj45(x, y, 0));
  // Reception & Lobby: 4
  addGrid(28500, 21400, 33500, 24800, 2, 2, (x, y) => pushRj45(x, y, 0));
  // Print / Archive: 4
  addGrid(25400, 10100, 30600, 11100, 2, 2, (x, y) => pushRj45(x, y, 0));
  // Total = 40 + 48 + 42 + 34 + 20 + 8 + 4 + 4 = 200

  // ==================== 3. IP CAMERAS: EXACTLY 50 ====================
  // NW Open-space: 4×2 = 8
  addGrid(2200, 2500, 15800, 9500, 4, 2, (x, y, _c, r) => pushCam(x, y, r === 0 ? 90 : 270));
  // NE Open-space: 4×2 = 8
  addGrid(42200, 2500, 57800, 9500, 4, 2, (x, y, _c, r) => pushCam(x, y, r === 0 ? 90 : 270));
  // SW Open-space: 4×2 = 8
  addGrid(2200, 18800, 15800, 27200, 4, 2, (x, y, _c, r) => pushCam(x, y, r === 0 ? 90 : 270));
  // SE Open-space: 3×2 = 6
  addGrid(46500, 18800, 57500, 27200, 3, 2, (x, y, _c, r) => pushCam(x, y, r === 0 ? 90 : 270));
  // Central 60m corridor: 6 directional cameras
  addGrid(5000, 14000, 55000, 14000, 6, 1, (x, y, c) => pushCam(x, y, c % 2 === 0 ? 0 : 180, true));
  // Reception & Main Entrance: 4
  pushCam(27200, 17400, 45);
  pushCam(34800, 17400, 135);
  pushCam(27600, 28600, 315, true);
  pushCam(34400, 28600, 225, true);
  // Meeting rooms 1..4: 4
  pushCam(19000, 1100, 45);
  pushCam(19000, 7100, 45);
  pushCam(37000, 17100, 45);
  pushCam(37000, 24100, 45);
  // Server / Electrical room: 2
  pushCam(24900, 6900, 315);
  pushCam(31100, 6900, 225);
  // Executive offices: 2
  pushCam(33100, 1100, 45);
  pushCam(33100, 7100, 45);
  // Kitchen: 1
  pushCam(19000, 17100, 45);
  // Print / Archive: 1
  pushCam(24900, 8900, 45);
  // Total = 8 + 8 + 8 + 6 + 6 + 4 + 4 + 2 + 2 + 1 + 1 = 50

  // ==================== 4. WI-FI ACCESS POINTS: EXACTLY 20 ====================
  // NW Open-space: 3
  pushWifi(3500, 6000);
  pushWifi(9000, 6000);
  pushWifi(14500, 6000);
  // NE Open-space: 4
  pushWifi(42800, 6000);
  pushWifi(47600, 6000);
  pushWifi(52400, 6000);
  pushWifi(57200, 6000);
  // SW Open-space: 3
  pushWifi(3500, 23000);
  pushWifi(9000, 23000);
  pushWifi(14500, 23000);
  // SE Open-space: 3
  pushWifi(47000, 23000);
  pushWifi(52000, 23000);
  pushWifi(57000, 23000);
  // Central corridor: 2
  pushWifi(16000, 14000);
  pushWifi(44000, 14000);
  // Reception & Lobby: 1
  pushWifi(31000, 23000);
  // Meeting zones: 2
  pushWifi(21000, 3000);
  pushWifi(40000, 19500);
  // Executive & Kitchen zones: 2
  pushWifi(36000, 3000);
  pushWifi(22000, 20000);
  // Total = 3 + 4 + 3 + 3 + 2 + 1 + 2 + 2 = 20

  // ==================== 5. SWITCHES (18) + LIGHTS (32) + SKUD (2) ====================
  // Light switches next to room doors
  pushSwitch(4000, 11750, 180, true);
  pushSwitch(13000, 11750, 180, true);
  pushSwitch(20100, 11750, 180, false);
  pushSwitch(20100, 5750, 180, false);
  pushSwitch(27100, 11750, 180, false);
  pushSwitch(27100, 7750, 180, false);
  pushSwitch(35100, 11750, 180, false);
  pushSwitch(35100, 5750, 180, false);
  pushSwitch(44000, 11750, 180, true);
  pushSwitch(54000, 11750, 180, true);
  pushSwitch(4000, 16250, 0, true);
  pushSwitch(13000, 16250, 0, true);
  pushSwitch(21100, 16250, 0, true);
  pushSwitch(21100, 24250, 0, false);
  pushSwitch(29800, 16250, 0, true);
  pushSwitch(39100, 16250, 0, false);
  pushSwitch(47500, 16250, 0, true);
  pushSwitch(55000, 16250, 0, true);

  // Ceiling LED lighting groups (32)
  addGrid(4500, 3500, 13500, 8500, 2, 2, (x, y) => pushLight(x, y));
  addGrid(44500, 3500, 55500, 8500, 3, 2, (x, y) => pushLight(x, y));
  addGrid(4500, 19500, 13500, 26500, 2, 2, (x, y) => pushLight(x, y));
  addGrid(48000, 19500, 56000, 26500, 2, 2, (x, y) => pushLight(x, y));
  addGrid(6000, 14000, 54000, 14000, 5, 1, (x, y) => pushLight(x, y));
  pushLight(21000, 3000);
  pushLight(21000, 9000);
  pushLight(28000, 4200);
  pushLight(28000, 10000);
  pushLight(36000, 3000);
  pushLight(36000, 9000);
  pushLight(22000, 20000);
  pushLight(22000, 27000);
  pushLight(31000, 20000);
  pushLight(31000, 26000);
  pushLight(40000, 19500);
  pushLight(40000, 26500);

  // SKUD access control (main entrance & server room) + Intercom (entrance call panel & reception monitor)
  items.push(
    {
      id: 'it-skud-1',
      templateId: 'fp-skud-panel',
      kind: 'skud-panel',
      label: 'СКУД-01 (Вход)',
      x: 27700,
      y: 29700,
      rotationDeg: 180,
      heightMm: 1250,
      widthMm: 110,
      depthMm: 40,
      powerW: 10,
      poeW: 10,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat5e + ШВВП',
    },
    {
      id: 'it-skud-2',
      templateId: 'fp-skud-panel',
      kind: 'skud-panel',
      label: 'СКУД-02 (Серверная)',
      x: 29200,
      y: 8250,
      rotationDeg: 0,
      heightMm: 1250,
      widthMm: 110,
      depthMm: 40,
      powerW: 10,
      poeW: 10,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat5e + ШВВП',
    },
    {
      id: 'it-dom-1',
      templateId: 'fp-intercom-panel',
      kind: 'intercom-panel',
      label: 'ДОМ-01 (Вход)',
      x: 32300,
      y: 29700,
      rotationDeg: 180,
      heightMm: 1450,
      widthMm: 125,
      depthMm: 42,
      powerW: 10,
      poeW: 10,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat5e/6 (PoE)',
    },
    {
      id: 'it-mon-1',
      templateId: 'fp-intercom-monitor',
      kind: 'intercom-monitor',
      label: 'МОН-01 (Ресепшн)',
      x: 31000,
      y: 21400,
      rotationDeg: 0,
      heightMm: 1500,
      widthMm: 200,
      depthMm: 28,
      powerW: 8,
      poeW: 8,
      cableType: 'utp-cat6',
      cableSpec: 'UTP Cat5e/6 (PoE)',
    }
  );

  const itemsWithLayers = items.map((it) => ({
    ...it,
    layerId: it.layerId || getAutoLayerPresetForKind(it.kind).id,
  }));
  const layers = ensureLayersForItems(BASE_ARCHITECTURAL_LAYERS, itemsWithLayers);

  return {
    version: 1,
    name,
    ceilingHeightMm: 3200,
    gridMm: 100,
    displayMode: 'ugo',
    allowDirectRoutes: false,
    routeStrokeMm: 16,
    autoLayersEnabled: true,
    layers,
    activeLayerId: 'layer-walls',
    // Disabled by default on 1800 m² / 420+ point floorplan for smooth 60fps zoom & pan (toggleable in 1 click)
    showWifiCoverage: false,
    showWifiHeatmap: false,
    wifiBand: '5ghz',
    showCamFov: false,
    showDimensions: true,
    walls,
    openings,
    rooms,
    items: itemsWithLayers,
    routes: buildAutoFloorplanRoutes(itemsWithLayers, walls, false),
    underlay: null,
  };
}
