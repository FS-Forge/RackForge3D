import { CustomServerConfig, DeviceTemplate, PlacedDevice, PortSpec } from '../types/rack';

export const DRIVE_CAPACITY_OPTIONS_GB: number[] = [
  0, 250, 500, 1000, 2000, 4000, 6000, 8000, 10000, 12000, 16000, 18000, 20000, 22000, 24000,
  30000, 32000, 36000, 40000,
];

export function formatDriveGb(gb: number): string {
  if (gb <= 0) return 'Пусто';
  if (gb < 1000) return `${gb} ГБ`;
  const tb = gb / 1000;
  return Number.isInteger(tb) ? `${tb} ТБ` : `${tb.toFixed(1)} ТБ`;
}

/**
 * Physical port compatibility matrix:
 * - RJ45 <-> RJ45 (copper Ethernet)
 * - SFP / Fiber LC <-> SFP / Fiber LC (optical fiber)
 * - Power C13 (outlet) <-> Power C14 (inlet)
 * - Console <-> Console
 */
export function checkPortCompatibility(
  fromKind: PortSpec['kind'],
  toKind: PortSpec['kind']
): { ok: boolean; reason?: string } {
  const isFromPower = fromKind === 'power-c13' || fromKind === 'power-c14';
  const isToPower = toKind === 'power-c13' || toKind === 'power-c14';
  if (isFromPower !== isToPower) {
    return { ok: false, reason: 'Нельзя соединить силовой разъем 220В со слаботочным портом' };
  }
  if (isFromPower && isToPower) {
    if (fromKind === toKind) {
      return {
        ok: false,
        reason:
          fromKind === 'power-c13'
            ? 'Нельзя соединить две розетки C13 — выберите вход питания C14'
            : 'Нельзя соединить два входа питания C14 — выберите розетку C13 (PDU/ИБП)',
      };
    }
    return { ok: true };
  }

  const isFromOptical = fromKind === 'sfp' || fromKind === 'fiber-lc';
  const isToOptical = toKind === 'sfp' || toKind === 'fiber-lc';
  if (isFromOptical && isToOptical) return { ok: true };
  if (isFromOptical !== isToOptical) {
    return {
      ok: false,
      reason: 'Несовместимые интерфейсы: оптику (SFP/LC) нельзя подключить напрямую в RJ-45',
    };
  }

  if (fromKind === 'console' || toKind === 'console') {
    if (fromKind === 'console' && toKind === 'console') return { ok: true };
    return {
      ok: false,
      reason: 'Порт Console несовместим с обычным Ethernet RJ-45',
    };
  }

  if (fromKind === 'rj45' && toKind === 'rj45') return { ok: true };

  return { ok: false, reason: 'Несовместимые типы портов' };
}

export function getTotalServerStorageGb(cfg: CustomServerConfig): number {
  let sum = 0;
  for (let i = 0; i < cfg.bayCount; i++) {
    sum += cfg.drivesGb[i] ?? 0;
  }
  return sum;
}

export function getDefaultServerConfig(): CustomServerConfig {
  return {
    uHeight: 2,
    depthMm: 650,
    rj45Count: 4,
    psuCount: 2,
    bayCount: 8,
    drivesGb: [1000, 1000, 4000, 4000, 4000, 4000, 0, 0],
  };
}

function makeRj45Row(
  count: number,
  startX: number,
  spacing: number,
  y: number,
  prefix = 'ETH',
  startIndex = 1,
  groupSize = 0,
  groupGap = 0.012
): PortSpec[] {
  const ports: PortSpec[] = [];
  for (let i = 0; i < count; i++) {
    const groupsBefore = groupSize > 0 ? Math.floor(i / groupSize) : 0;
    const x = startX + i * spacing + groupsBefore * groupGap;
    const num = startIndex + i;
    ports.push({
      id: `${prefix.toLowerCase()}-${num}`,
      label: `${prefix} ${num}`,
      kind: 'rj45',
      face: 'front',
      x,
      y,
    });
  }
  return ports;
}

function makeSfpRow(
  count: number,
  startX: number,
  spacing: number,
  y: number,
  prefix = 'SFP'
): PortSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix.toLowerCase()}-${i + 1}`,
    label: `${prefix} ${i + 1}`,
    kind: 'sfp',
    face: 'front',
    x: startX + i * spacing,
    y,
  }));
}

function makeDualRow48(prefix = 'ETH'): PortSpec[] {
  const ports: PortSpec[] = [];
  const spacing = 0.0132;
  const startX = -0.178;
  for (let col = 0; col < 24; col++) {
    const groupGap = Math.floor(col / 12) * 0.012;
    const x = startX + col * spacing + groupGap;
    const topNum = col * 2 + 1;
    const botNum = col * 2 + 2;
    ports.push(
      { id: `${prefix.toLowerCase()}-${topNum}`, label: `${prefix} ${topNum}`, kind: 'rj45', face: 'front', x, y: 0.0085 },
      { id: `${prefix.toLowerCase()}-${botNum}`, label: `${prefix} ${botNum}`, kind: 'rj45', face: 'front', x, y: -0.0085 }
    );
  }
  return ports;
}

function makeDualRow24(prefix = 'ETH', startX = -0.135): PortSpec[] {
  const ports: PortSpec[] = [];
  const spacing = 0.0155;
  for (let col = 0; col < 12; col++) {
    const groupGap = Math.floor(col / 4) * 0.008;
    const x = startX + col * spacing + groupGap;
    const topNum = col * 2 + 1;
    const botNum = col * 2 + 2;
    ports.push(
      { id: `${prefix.toLowerCase()}-${topNum}`, label: `${prefix} ${topNum}`, kind: 'rj45', face: 'front', x, y: 0.0082 },
      { id: `${prefix.toLowerCase()}-${botNum}`, label: `${prefix} ${botNum}`, kind: 'rj45', face: 'front', x, y: -0.0082 }
    );
  }
  return ports;
}

export const DEVICE_CATALOG: DeviceTemplate[] = [
  // =========================================================================
  // 1. КОММУТАТОРЫ — D-Link (L1 Неуправляемые и L2/L2+ Управляемые, PoE / Без PoE)
  // =========================================================================
  {
    id: 'dlink-dgs-1016d',
    name: 'D-Link DGS-1016D (16× 1G, L1)',
    shortName: 'DGS-1016D',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L1',
    hasPoe: false,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 180,
    powerW: 11,
    weightKg: 1.35,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Неуправляемый L1 гигабитный коммутатор D-Link на 16 портов RJ-45, безвентиляторный.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1016D',
      formFactorText: '19" 1U (комплектные крепления)',
      layer: 'L1 (Неуправляемый)',
      portsSummary: '16 × 10/100/1000 Мбит/с RJ-45',
      switchingCapacity: '32 Гбит/с',
      forwardingRate: '23.8 Mpps',
      powerSupply: 'Встроенный AC 100–240 В, 50/60 Гц',
      maxPowerW: '10.1 Вт',
      dimensionsMm: '280 × 180 × 44 мм',
      weightText: '1.35 кг',
      cooling: 'Пассивное (Fanless, 0 дБА)',
      operatingTemp: '0°C … +40°C',
      features: ['802.3az Energy-Efficient Ethernet', 'Jumbo-кадры 9 КБ', 'Грозозащита портов 4 кВ'],
    },
    ports: [
      ...makeRj45Row(8, -0.11, 0.017, 0.008, 'LAN', 1, 4, 0.008),
      ...makeRj45Row(8, -0.11, 0.017, -0.008, 'LAN', 9, 4, 0.008),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1024d',
    name: 'D-Link DGS-1024D (24× 1G, L1)',
    shortName: 'DGS-1024D',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L1',
    hasPoe: false,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 180,
    powerW: 14,
    weightKg: 1.55,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Неуправляемый L1 гигабитный коммутатор D-Link на 24 порта RJ-45, бесшумный.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1024D',
      formFactorText: '19" 1U (комплектные крепления)',
      layer: 'L1 (Неуправляемый)',
      portsSummary: '24 × 10/100/1000 Мбит/с RJ-45',
      switchingCapacity: '48 Гбит/с',
      forwardingRate: '35.7 Mpps',
      powerSupply: 'Встроенный AC 100–240 В, 50/60 Гц',
      maxPowerW: '13.5 Вт',
      dimensionsMm: '280 × 180 × 44 мм',
      weightText: '1.55 кг',
      cooling: 'Пассивное (Fanless, 0 дБА)',
      operatingTemp: '0°C … +40°C',
      features: ['802.3az EEE', 'QoS 802.1p (4 очереди)', 'Таблица MAC-адресов 8K'],
    },
    ports: [
      ...makeDualRow24('LAN', -0.11),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1026mp',
    name: 'D-Link DGS-1026MP (24 PoE+ 370Вт + 2 SFP, L1)',
    shortName: 'DGS-1026MP',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L1',
    hasPoe: true,
    poeBudgetW: 370,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 250,
    powerW: 434,
    weightKg: 3.8,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#f59e0b',
    description: 'Неуправляемый L1 PoE+ коммутатор D-Link: 24× 1G PoE (370 Вт) + 2 комбо-порта SFP.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1026MP',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L1 (Неуправляемый PoE+)',
      portsSummary: '24 × 1G RJ-45 (PoE+) + 2 × Combo 1G RJ-45/SFP',
      switchingCapacity: '52 Гбит/с',
      forwardingRate: '38.7 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '370 Вт',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '434 Вт (с полной нагрузкой PoE)',
      dimensionsMm: '440 × 250 × 44 мм',
      weightText: '3.8 кг',
      cooling: 'Активное (2× Smart Fan)',
      operatingTemp: '0°C … +50°C',
      features: ['Индикация бюджета PoE', 'Грозозащита 6 кВ', 'Таблица MAC 8K'],
    },
    ports: [
      ...makeDualRow24('PoE', -0.145),
      ...makeSfpRow(2, 0.125, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-10p',
    name: 'D-Link DGS-1210-10P (8 PoE+ 65Вт + 2 SFP, L2)',
    shortName: 'DGS-1210-10P',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 65,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 180,
    powerW: 81,
    weightKg: 1.8,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Управляемый L2 Smart PoE+ коммутатор D-Link: 8× 1G PoE (65 Вт) + 2× SFP, бесшумный.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-10P',
      formFactorText: '19" 1U (компактный, с ушами)',
      layer: 'L2 Smart (VLAN, STP, IGMP, LACP, Static Routing)',
      portsSummary: '8 × 1G RJ-45 (PoE+) + 2 × 1G SFP',
      switchingCapacity: '20 Гбит/с',
      forwardingRate: '14.88 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '65 Вт',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '80.6 Вт (с PoE)',
      dimensionsMm: '330 × 180 × 44 мм',
      weightText: '1.8 кг',
      cooling: 'Пассивное (Fanless, 0 дБА)',
      operatingTemp: '-5°C … +50°C',
      features: ['Web / CLI / SNMP', 'Surveillance Mode (Auto-VLAN камер)', 'PD Alive Check (перезагрузка зависших камер)'],
    },
    ports: [
      ...makeRj45Row(8, -0.095, 0.0175, 0, 'PoE', 1, 4, 0.01),
      ...makeSfpRow(2, 0.095, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-28',
    name: 'D-Link DGS-1210-28 (24× 1G + 4 SFP, L2)',
    shortName: 'DGS-1210-28',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: false,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 140,
    powerW: 17,
    weightKg: 1.67,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Управляемый L2 Smart коммутатор D-Link без PoE: 24× 1G RJ-45 + 4× SFP, бесшумный.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-28',
      formFactorText: '19" 1U (малая глубина 140 мм)',
      layer: 'L2 Smart (VLAN, STP/RSTP, IGMP, LACP, Static Routing)',
      portsSummary: '24 × 1G RJ-45 + 4 × 1G SFP',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '41.7 Mpps',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '16.9 Вт',
      dimensionsMm: '440 × 140 × 44 мм',
      weightText: '1.67 кг',
      cooling: 'Пассивное (Fanless, 0 дБА)',
      operatingTemp: '-5°C … +50°C',
      features: ['Web / CLI / SNMP v1/v2c/v3', 'Loopback Detection', 'Voice VLAN + ACL'],
    },
    ports: [
      ...makeDualRow24('ETH', -0.15),
      ...makeSfpRow(4, 0.085, 0.021, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-28p',
    name: 'D-Link DGS-1210-28P (24 PoE+ 193Вт + 4 SFP, L2)',
    shortName: 'DGS-1210-28P',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 193,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 250,
    powerW: 247,
    weightKg: 3.75,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Управляемый L2 Smart PoE+ коммутатор D-Link: 24× 1G PoE (193 Вт) + 4× SFP.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-28P',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L2 Smart (VLAN, STP, IGMP, LACP, Static Routing)',
      portsSummary: '24 × 1G RJ-45 (PoE+) + 4 × 1G SFP',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '41.7 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '193 Вт',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '247 Вт (с PoE)',
      dimensionsMm: '440 × 250 × 44 мм',
      weightText: '3.75 кг',
      cooling: 'Активное (2× Smart Fan)',
      operatingTemp: '-5°C … +50°C',
      features: ['Time-Based PoE', 'PD Alive Check', 'Surveillance Mode', 'Web / CLI / SNMP'],
    },
    ports: [
      ...makeDualRow24('PoE', -0.15),
      ...makeSfpRow(4, 0.085, 0.021, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-28mp',
    name: 'D-Link DGS-1210-28MP (24 PoE+ 370Вт + 4 SFP, L2)',
    shortName: 'DGS-1210-28MP',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 370,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 250,
    powerW: 424,
    weightKg: 3.85,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Управляемый L2 Smart PoE+ коммутатор D-Link с увеличенным бюджетом 370 Вт (24 PoE + 4 SFP).',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-28MP',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L2 Smart (VLAN, STP, IGMP, LACP, Static Routing)',
      portsSummary: '24 × 1G RJ-45 (PoE+) + 4 × 1G SFP',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '41.7 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '370 Вт',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '424 Вт (с полной нагрузкой PoE)',
      dimensionsMm: '440 × 250 × 44 мм',
      weightText: '3.85 кг',
      cooling: 'Активное (2× Smart Fan)',
      operatingTemp: '-5°C … +50°C',
      features: ['Усиленный PoE-бюджет 370 Вт', 'PD Alive Check', 'Surveillance & Voice VLAN', 'Web / CLI / SNMP'],
    },
    ports: [
      ...makeDualRow24('PoE', -0.15),
      ...makeSfpRow(4, 0.085, 0.021, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-52',
    name: 'D-Link DGS-1210-52 (48× 1G + 4 SFP, L2)',
    shortName: 'DGS-1210-52',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: false,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 210,
    powerW: 35,
    weightKg: 3.46,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Управляемый L2 Smart коммутатор D-Link без PoE на 48 портов 1G + 4 слота SFP.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-52',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L2 Smart (VLAN, STP, IGMP, LACP, Static Routing)',
      portsSummary: '48 × 1G RJ-45 + 4 × 1G SFP',
      switchingCapacity: '104 Гбит/с',
      forwardingRate: '77.4 Mpps',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '34.9 Вт',
      dimensionsMm: '440 × 210 × 44 мм',
      weightText: '3.46 кг',
      cooling: 'Активное (2× Smart Fan)',
      operatingTemp: '-5°C … +50°C',
      features: ['Таблица MAC 16K', 'IGMP / MLD Snooping', 'Web / CLI / SNMP'],
    },
    ports: [
      ...makeDualRow48('ETH'),
      ...makeSfpRow(2, 0.162, 0.019, 0.0085, 'SFP'),
      ...makeSfpRow(2, 0.162, 0.019, -0.0085, 'SFPB'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1210-52mp',
    name: 'D-Link DGS-1210-52MP (48 PoE+ 370Вт + 4 SFP, L2)',
    shortName: 'DGS-1210-52MP',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 370,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 430,
    powerW: 454,
    weightKg: 6.26,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#00a3c4',
    description: 'Высокоплотный L2 PoE+ коммутатор D-Link: 48× 1G PoE (370 Вт) + 4× SFP.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1210-52MP',
      formFactorText: '19" 1U (глубокий корпус 430 мм)',
      layer: 'L2 Smart (VLAN, STP, IGMP, LACP, Static Routing)',
      portsSummary: '48 × 1G RJ-45 (PoE+) + 4 × 1G SFP',
      switchingCapacity: '104 Гбит/с',
      forwardingRate: '77.4 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '370 Вт',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '454 Вт (с PoE)',
      dimensionsMm: '440 × 430 × 44 мм',
      weightText: '6.26 кг',
      cooling: 'Активное (3× Smart Fan)',
      operatingTemp: '-5°C … +50°C',
      features: ['48 портов PoE+', 'PD Alive Check', 'ACL + 802.1X', 'Web / CLI / SNMP'],
    },
    ports: [
      ...makeDualRow48('PoE'),
      ...makeSfpRow(2, 0.162, 0.019, 0.0085, 'SFP'),
      ...makeSfpRow(2, 0.162, 0.019, -0.0085, 'SFPB'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'dlink-dgs-1510-28x',
    name: 'D-Link DGS-1510-28X (24× 1G + 4× 10G SFP+, L2+)',
    shortName: 'DGS-1510-28X',
    vendor: 'D-Link',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: false,
    visualStyle: 'dlink-switch',
    uHeight: 1,
    depthMm: 210,
    powerW: 25,
    weightKg: 2.0,
    chassisColor: '#1a1e24',
    faceplateColor: '#212730',
    accentColor: '#0284c7',
    description: 'Стекируемый L2+/L3-Lite коммутатор D-Link с 4 аплинками 10G SFP+ и консольным портом.',
    specs: {
      manufacturer: 'D-Link',
      modelCode: 'DGS-1510-28X',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L2+ / L3 Lite (Стекирование до 6 устр., Static Routing)',
      portsSummary: '24 × 1G RJ-45 + 4 × 10G SFP+ + Console RJ-45',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.24 Mpps',
      powerSupply: 'Встроенный AC 100–240 В',
      maxPowerW: '24.4 Вт',
      dimensionsMm: '440 × 210 × 44 мм',
      weightText: '2.0 кг',
      cooling: 'Активное (1× Smart Fan)',
      operatingTemp: '-5°C … +50°C',
      features: ['Физическое стекирование 40G', 'Полный CLI / SSH / SNMP', 'Таблица MAC 16K'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.19, y: 0 },
      ...makeDualRow24('ETH', -0.155),
      ...makeSfpRow(4, 0.088, 0.021, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },

  // =========================================================================
  // 2. КОММУТАТОРЫ — MikroTik (L2/L3, PoE / Без PoE, Стоечные и На полку)
  // =========================================================================
  {
    id: 'mt-crs328-24p',
    name: 'MikroTik CRS328-24P-4S+RM (24 PoE 450Вт + 4 SFP+, L2/L3)',
    shortName: 'MT CRS328-24P',
    vendor: 'MikroTik',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: true,
    poeBudgetW: 450,
    visualStyle: 'mikrotik-switch',
    uHeight: 1,
    depthMm: 300,
    powerW: 494,
    weightKg: 3.9,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#1d4ed8',
    description: 'Управляемый L2/L3 PoE+ коммутатор MikroTik: 24× 1G PoE (450 Вт), 4× 10G SFP+, Console.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CRS328-24P-4S+RM',
      formFactorText: '19" 1U (стоечный, белый стальной корпус)',
      layer: 'L2+ / L3 (Dual Boot: RouterOS L5 / SwOS)',
      portsSummary: '24 × 1G RJ-45 (PoE Out) + 4 × 10G SFP+ + Console RJ-45',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.2 Mpps (L2 hardware offload)',
      poeStandard: '802.3af/at + Passive PoE 26V/53V (автовыбор)',
      poeBudget: '450 Вт (3 группы по 8 портов × 150 Вт)',
      cpuRam: '98DX3236 800 МГц / 512 МБ RAM / 16 МБ Flash',
      powerSupply: 'Встроенный AC 100–240 В (500 Вт)',
      maxPowerW: '494 Вт (44 Вт без PoE)',
      dimensionsMm: '443 × 300 × 44 мм',
      weightText: '3.9 кг',
      cooling: 'Активное (2× вентилятора с контролем оборотов)',
      operatingTemp: '-20°C … +60°C',
      features: ['RouterOS v7 / SwOS', 'Аппаратный L2/VLAN offload', 'Passive PoE 24V + 802.3at'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      ...makeRj45Row(12, -0.16, 0.0155, 0.0085, 'ETH', 1, 8, 0.008),
      ...makeRj45Row(12, -0.16, 0.0155, -0.0085, 'ETH', 13, 8, 0.008),
      ...makeSfpRow(4, 0.095, 0.021, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'mt-crs326-24g',
    name: 'MikroTik CRS326-24G-2S+RM (24× 1G + 2 SFP+, L2/L3)',
    shortName: 'MT CRS326-24G',
    vendor: 'MikroTik',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: false,
    visualStyle: 'mikrotik-switch',
    uHeight: 1,
    depthMm: 144,
    powerW: 24,
    weightKg: 1.6,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0284c7',
    description: 'Бесшумный компактный 1U коммутатор MikroTik (глубина 144 мм): 24× 1G RJ-45, 2× 10G SFP+.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CRS326-24G-2S+RM',
      formFactorText: '19" 1U (малая глубина 144 мм)',
      layer: 'L2+ / L3 (Dual Boot: RouterOS L5 / SwOS)',
      portsSummary: '24 × 1G RJ-45 + 2 × 10G SFP+ + Console RJ-45',
      switchingCapacity: '88 Гбит/с',
      forwardingRate: '65.5 Mpps',
      cpuRam: '98DX3236 800 МГц / 512 МБ RAM / 16 МБ Flash',
      powerSupply: 'Внешний БП 24 В / 1.2 А или Passive PoE-in (ETH1)',
      maxPowerW: '24 Вт',
      dimensionsMm: '443 × 144 × 44 мм',
      weightText: '1.6 кг',
      cooling: 'Пассивное (Fanless, 0 дБА)',
      operatingTemp: '-40°C … +60°C',
      features: ['Полностью бесшумный', 'Dual Boot RouterOS / SwOS', 'Широкий диапазон температур'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0155, 0.0085, 'ETH', 1, 8, 0.008),
      ...makeRj45Row(12, -0.155, 0.0155, -0.0085, 'ETH', 13, 8, 0.008),
      ...makeSfpRow(2, 0.115, 0.022, 0, 'SFP+'),
      { id: 'pwr-in', label: 'DC / 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'mt-crs317-16s',
    name: 'MikroTik CRS317-1G-16S+RM (16× 10G SFP+, L2/L3)',
    shortName: 'MT CRS317-16S+',
    vendor: 'MikroTik',
    category: 'switches',
    networkLayer: 'L3',
    hasPoe: false,
    visualStyle: 'mikrotik-sfp',
    uHeight: 1,
    depthMm: 224,
    powerW: 44,
    weightKg: 2.5,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0f766e',
    description: 'Оптический коммутатор агрегации MikroTik: 16× 10G SFP+, 1× 1G MGMT, 2× БП сзади.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CRS317-1G-16S+RM',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L3 Hardware Offload (RouterOS L6 / SwOS)',
      portsSummary: '16 × 10G SFP+ + 1 × 1G RJ-45 MGMT + Console',
      switchingCapacity: '322 Гбит/с',
      forwardingRate: '239.5 Mpps',
      cpuRam: 'Dual-Core ARM 800 МГц / 1 ГБ RAM / 16 МБ Flash',
      powerSupply: '2 × встроенных резервированных БП AC 100–240 В',
      maxPowerW: '44 Вт',
      dimensionsMm: '443 × 224 × 44 мм',
      weightText: '2.5 кг',
      cooling: 'Гибридное (пассивное + 2 резервных вентилятора)',
      operatingTemp: '-20°C … +60°C',
      features: ['Двойное резервирование питания', 'L3 HW Offloading (маршрутизация на скорости порта)', 'RouterOS L6'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      { id: 'mgmt-1', label: 'MGMT 1G', kind: 'rj45', face: 'front', x: -0.172, y: 0 },
      ...makeSfpRow(16, -0.135, 0.0185, 0, 'SFP+'),
      { id: 'pwr-1', label: 'PSU 1', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'mt-crs326-24s',
    name: 'MikroTik CRS326-24S+2Q+RM (24 SFP+ / 2 QSFP+, L3)',
    shortName: 'MT CRS326-24S+',
    vendor: 'MikroTik',
    category: 'switches',
    networkLayer: 'L3',
    hasPoe: false,
    visualStyle: 'mikrotik-sfp',
    uHeight: 1,
    depthMm: 183,
    powerW: 69,
    weightKg: 2.7,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0d9488',
    description: 'Оптический коммутатор ядра MikroTik: 24× 10G SFP+, 2× 40G QSFP+, 2× БП 220В.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CRS326-24S+2Q+RM',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L3 Hardware Offload (RouterOS L6 / SwOS)',
      portsSummary: '24 × 10G SFP+ + 2 × 40G QSFP+ + 1 × 100M MGMT + Console',
      switchingCapacity: '640 Гбит/с',
      forwardingRate: '252 Mpps',
      cpuRam: 'QCA9531 650 МГц / 64 МБ RAM / 16 МБ Flash',
      powerSupply: '2 × встроенных резервированных БП AC 100–240 В',
      maxPowerW: '69 Вт (42 Вт без модулей)',
      dimensionsMm: '443 × 183 × 44 мм',
      weightText: '2.7 кг',
      cooling: 'Активное (3× вентилятора)',
      operatingTemp: '-20°C … +60°C',
      features: ['Два порта 40G QSFP+', 'Двойной БП 220В', 'Аппаратный L3 Offload'],
    },
    ports: [
      { id: 'mgmt-1', label: 'MGMT', kind: 'rj45', face: 'front', x: -0.195, y: 0 },
      ...makeSfpRow(12, -0.16, 0.0185, 0.0085, 'SFP+'),
      ...makeSfpRow(12, -0.16, 0.0185, -0.0085, 'SFP+B'),
      ...makeSfpRow(2, 0.13, 0.026, 0, 'QSFP+'),
      { id: 'pwr-1', label: 'PSU 1', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'mt-css610-8g',
    name: 'MikroTik CSS610-8G-2S+IN (8× 1G + 2 SFP+, L2)',
    shortName: 'MT CSS610',
    vendor: 'MikroTik',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: false,
    visualStyle: 'desktop-switch',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 200,
    heightMm: 34,
    depthMm: 165,
    powerW: 11,
    weightKg: 0.6,
    chassisColor: '#e6ebf0',
    faceplateColor: '#f1f5f9',
    accentColor: '#2563eb',
    description: 'Настольный управляемый коммутатор (кладётся на полку 1U): 8× 1G RJ-45 + 2× 10G SFP+.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CSS610-8G-2S+IN',
      formFactorText: 'Настольный / на консольную полку 1U',
      layer: 'L2 (SwOS Lite)',
      portsSummary: '8 × 1G RJ-45 + 2 × 10G SFP+',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '41.7 Mpps',
      powerSupply: 'DC 12–57 В или PoE-in 802.3af/at (ETH1)',
      maxPowerW: '11 Вт',
      dimensionsMm: '200 × 166 × 34 мм',
      weightText: '0.6 кг',
      cooling: 'Пассивное (Fanless)',
      operatingTemp: '-20°C … +60°C',
      features: ['Два 10G SFP+ порта в настольном корпусе', 'VLAN / Port Isolation / Mirroring'],
    },
    ports: [
      ...makeRj45Row(8, -0.075, 0.0155, 0, 'ETH', 1, 4, 0.006),
      ...makeSfpRow(2, 0.064, 0.02, 0, 'SFP+'),
      { id: 'pwr-in', label: 'DC IN', kind: 'power-c14', face: 'rear', x: 0.065, y: 0 },
    ],
  },

  // =========================================================================
  // 3. КОММУТАТОРЫ — Универсальные (Generic L1/L2, PoE / Без PoE)
  // =========================================================================
  {
    id: 'switch-24-nopoe',
    name: 'Коммутатор 24p 1G + 4 SFP (без PoE, L2)',
    shortName: 'SW 24p L2',
    vendor: 'Generic',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: false,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 220,
    powerW: 28,
    weightKg: 2.9,
    chassisColor: '#1b212a',
    faceplateColor: '#242c37',
    accentColor: '#64748b',
    description: 'Универсальный управляемый L2 коммутатор без PoE: 24× 1G RJ-45 + 4× SFP.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'SW-24G-4SFP-L2',
      formFactorText: '19" 1U',
      layer: 'L2 (Управляемый, без PoE)',
      portsSummary: '24 × 1G RJ-45 + 4 × 1G SFP + Console',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '41.7 Mpps',
      powerSupply: 'AC 100–240 В',
      maxPowerW: '28 Вт',
      dimensionsMm: '440 × 220 × 44 мм',
      weightText: '2.9 кг',
      cooling: 'Пассивное / 1 тихий вентилятор',
      operatingTemp: '0°C … +45°C',
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      ...makeRj45Row(12, -0.158, 0.0155, 0.0085, 'ETH', 1, 6, 0.008),
      ...makeRj45Row(12, -0.158, 0.0155, -0.0085, 'ETH', 13, 6, 0.008),
      ...makeSfpRow(4, 0.09, 0.021, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'switch-8-poe',
    name: 'Коммутатор PoE 8p + 2 SFP (L2)',
    shortName: 'SW 8p PoE',
    vendor: 'Generic',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 120,
    visualStyle: 'switch-8',
    uHeight: 1,
    depthMm: 210,
    powerW: 130,
    weightKg: 2.2,
    chassisColor: '#1f252e',
    faceplateColor: '#272f3a',
    accentColor: '#3b82f6',
    description: 'Управляемый L2 PoE-коммутатор на 8 портов 1G RJ-45 + 2 аплинка SFP.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'SW-8P-2SFP-L2',
      formFactorText: '19" 1U',
      layer: 'L2 (Управляемый PoE+)',
      portsSummary: '8 × 1G RJ-45 PoE+ + 2 × SFP + Console',
      switchingCapacity: '20 Гбит/с',
      forwardingRate: '14.9 Mpps',
      poeStandard: 'IEEE 802.3af/at',
      poeBudget: '120 Вт',
      powerSupply: 'AC 100–240 В',
      maxPowerW: '130 Вт',
      dimensionsMm: '440 × 210 × 44 мм',
      weightText: '2.2 кг',
      cooling: 'Активное (1 вентилятор)',
      operatingTemp: '0°C … +45°C',
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.155, y: 0 },
      ...makeRj45Row(8, -0.085, 0.0175, 0, 'PoE', 1, 4, 0.01),
      ...makeSfpRow(2, 0.095, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'switch-16-poe',
    name: 'Коммутатор PoE 16p + 2 SFP (L2)',
    shortName: 'SW 16p PoE',
    vendor: 'Generic',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 240,
    visualStyle: 'switch-16',
    uHeight: 1,
    depthMm: 260,
    powerW: 250,
    weightKg: 3.1,
    chassisColor: '#1e242d',
    faceplateColor: '#252d38',
    accentColor: '#3b82f6',
    description: 'PoE+ коммутатор L2 на 16 портов 1G для камер, точек доступа и IP-оборудования.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'SW-16P-2SFP-L2',
      formFactorText: '19" 1U',
      layer: 'L2 (Управляемый PoE+)',
      portsSummary: '16 × 1G RJ-45 PoE+ + 2 × SFP + Console',
      switchingCapacity: '36 Гбит/с',
      forwardingRate: '26.8 Mpps',
      poeStandard: 'IEEE 802.3af/at',
      poeBudget: '240 Вт',
      powerSupply: 'AC 100–240 В',
      maxPowerW: '250 Вт',
      dimensionsMm: '440 × 260 × 44 мм',
      weightText: '3.1 кг',
      cooling: 'Активное (2 вентилятора)',
      operatingTemp: '0°C … +45°C',
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(16, -0.145, 0.016, 0, 'PoE', 1, 8, 0.012),
      ...makeSfpRow(2, 0.145, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'switch-24-poe',
    name: 'Коммутатор PoE 24p + 4 SFP+ (L2)',
    shortName: 'SW 24p PoE',
    vendor: 'Generic',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 370,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 330,
    powerW: 380,
    weightKg: 4.3,
    chassisColor: '#1b212a',
    faceplateColor: '#242c37',
    accentColor: '#2563eb',
    description: 'Стоечный 24-портовый гигабитный PoE+ коммутатор с 4 слотами SFP+ 10G.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'SW-24P-4X-L2',
      formFactorText: '19" 1U',
      layer: 'L2+ (Управляемый PoE+)',
      portsSummary: '24 × 1G RJ-45 PoE+ + 4 × 10G SFP+ + Console',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.2 Mpps',
      poeStandard: 'IEEE 802.3af/at',
      poeBudget: '370 Вт',
      powerSupply: 'AC 100–240 В',
      maxPowerW: '380 Вт',
      dimensionsMm: '440 × 330 × 44 мм',
      weightText: '4.3 кг',
      cooling: 'Активное (2 вентилятора)',
      operatingTemp: '0°C … +50°C',
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      ...makeRj45Row(12, -0.158, 0.0155, 0.0085, 'PoE', 1, 6, 0.008),
      ...makeRj45Row(12, -0.158, 0.0155, -0.0085, 'PoE', 13, 6, 0.008),
      ...makeSfpRow(4, 0.09, 0.021, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'switch-48-poe',
    name: 'Коммутатор PoE 48p + 4 SFP+ (L2+)',
    shortName: 'SW 48p PoE',
    vendor: 'Generic',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: true,
    poeBudgetW: 720,
    visualStyle: 'switch-48',
    uHeight: 1,
    depthMm: 420,
    powerW: 740,
    weightKg: 5.9,
    chassisColor: '#181e27',
    faceplateColor: '#202833',
    accentColor: '#1d4ed8',
    description: 'Высокоплотный 48-портовый PoE+ коммутатор с 4× 10G SFP+ и резервным БП.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'SW-48P-4X-L2+',
      formFactorText: '19" 1U',
      layer: 'L2+ / L3 (Управляемый PoE+)',
      portsSummary: '48 × 1G RJ-45 PoE+ + 4 × 10G SFP+',
      switchingCapacity: '176 Гбит/с',
      forwardingRate: '130.9 Mpps',
      poeStandard: 'IEEE 802.3af/at',
      poeBudget: '720 Вт',
      powerSupply: '2 × резервированных БП AC 100–240 В',
      maxPowerW: '740 Вт',
      dimensionsMm: '440 × 420 × 44 мм',
      weightText: '5.9 кг',
      cooling: 'Активное (3 вентилятора)',
      operatingTemp: '0°C … +50°C',
    },
    ports: [
      ...makeDualRow48('ETH'),
      ...makeSfpRow(2, 0.162, 0.019, 0.0085, 'SFP+'),
      ...makeSfpRow(2, 0.162, 0.019, -0.0085, 'SFP+B'),
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.14, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.18, y: 0 },
    ],
  },

  // =========================================================================
  // 4. МАРШРУТИЗАТОРЫ (MikroTik Стоечные + На полку, Generic)
  // =========================================================================
  {
    id: 'mt-ccr2004-16g',
    name: 'MikroTik CCR2004-16G-2S+ (16× 1G + 2× 10G SFP+)',
    shortName: 'MT CCR2004',
    vendor: 'MikroTik',
    category: 'routers',
    networkLayer: 'L3',
    visualStyle: 'mikrotik-router',
    uHeight: 1,
    depthMm: 210,
    powerW: 48,
    weightKg: 2.3,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#2563eb',
    description: 'Стоечный маршрутизатор Cloud Core Router: 16× 1G RJ-45, 2× 10G SFP+, 2× БП 220В.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CCR2004-16G-2S+',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L3 (RouterOS v7 License Level 6)',
      portsSummary: '16 × 1G RJ-45 + 2 × 10G SFP+ + Console RJ-45 + USB 3.0',
      switchingCapacity: '2× Marvell Amethyst (10G на группу из 8 портов)',
      forwardingRate: 'До 35 Гбит/с (IPsec до 3.5 Гбит/с)',
      cpuRam: 'AL32400 4× ARMv8 1.7 ГГц / 4 ГБ DDR4 RAM / 128 МБ NAND',
      powerSupply: '2 × встроенных резервированных БП AC 100–240 В',
      maxPowerW: '48 Вт (35 Вт без нагрузки USB/SFP)',
      dimensionsMm: '443 × 210 × 44 мм',
      weightText: '2.3 кг',
      cooling: 'Активное (2× тихих вентилятора)',
      operatingTemp: '-20°C … +60°C',
      features: ['Двойное питание 220В', 'Аппаратное ускорение IPsec / WireGuard', 'BGP / OSPF / MPLS'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.19, y: 0 },
      ...makeRj45Row(16, -0.15, 0.016, 0, 'ETH', 1, 8, 0.012),
      ...makeSfpRow(2, 0.145, 0.022, 0, 'SFP+'),
      { id: 'pwr-1', label: 'PSU 1', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'mt-ccr2116-12g',
    name: 'MikroTik CCR2116-12G-4S+ (13× 1G + 4× 10G SFP+)',
    shortName: 'MT CCR2116',
    vendor: 'MikroTik',
    category: 'routers',
    networkLayer: 'L3',
    visualStyle: 'mikrotik-router',
    uHeight: 1,
    depthMm: 220,
    powerW: 60,
    weightKg: 2.6,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#1e40af',
    description: 'Флагманский 16-ядерный маршрутизатор MikroTik: 13× 1G RJ-45, 4× 10G SFP+, 2× БП 220В.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'CCR2116-12G-4S+',
      formFactorText: '19" 1U (стоечный)',
      layer: 'L3 Core (RouterOS v7 License Level 6)',
      portsSummary: '12 × 1G (Switch) + 1 × 1G CPU + 4 × 10G SFP+ + Console + M.2 PCIe',
      switchingCapacity: 'Marvell 98DX3255 + прямой 10G линк к CPU',
      forwardingRate: 'До 85 Гбит/с (BGP Full View ~2–3 сек)',
      cpuRam: 'AL73400 16× ARMv8 2.0 ГГц / 16 ГБ DDR4 RAM / 128 МБ NAND',
      powerSupply: '2 × встроенных резервированных БП AC 100–240 В',
      maxPowerW: '60 Вт',
      dimensionsMm: '443 × 220 × 44 мм',
      weightText: '2.6 кг',
      cooling: 'Активное (4× вентилятора сзади)',
      operatingTemp: '-20°C … +60°C',
      features: ['16-ядерный ARM 2.0 ГГц + 16 ГБ ОЗУ', 'Слот M.2 NVMe для контейнеров/логов', 'Двойное резервирование БП'],
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      { id: 'mgmt', label: 'ETH13', kind: 'rj45', face: 'front', x: -0.172, y: 0 },
      ...makeRj45Row(12, -0.14, 0.016, 0, 'ETH', 1, 4, 0.008),
      ...makeSfpRow(4, 0.095, 0.021, 0, 'SFP+'),
      { id: 'pwr-1', label: 'PSU 1', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'mt-rb5009',
    name: 'MikroTik RB5009UG+S+IN (7× 1G + 2.5G + SFP+)',
    shortName: 'MT RB5009',
    vendor: 'MikroTik',
    category: 'routers',
    networkLayer: 'L3',
    visualStyle: 'desktop-rb5009',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 220,
    heightMm: 24,
    depthMm: 125,
    powerW: 20,
    weightKg: 0.7,
    chassisColor: '#252b34',
    faceplateColor: '#2e3642',
    accentColor: '#38bdf8',
    description: 'Мощный компактный маршрутизатор (кладётся на полку 1U): 7× 1G, 1× 2.5G, 1× 10G SFP+.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'RB5009UG+S+IN',
      formFactorText: 'Настольный / на консольную полку 1U (литой корпус-радиатор)',
      layer: 'L3 (RouterOS v7 License Level 5)',
      portsSummary: '7 × 1G RJ-45 + 1 × 2.5G RJ-45 (PoE-in) + 1 × 10G SFP+ + USB 3.0',
      forwardingRate: 'До 9.8 Гбит/с (IPsec до 2.4 Гбит/с)',
      cpuRam: '88F7040 4× ARMv8 1.4 ГГц / 1 ГБ DDR4 / 1 ГБ NAND',
      powerSupply: 'DC Jack 24–57 В / 2-pin клемма / PoE-in 802.3af/at',
      maxPowerW: '20 Вт',
      dimensionsMm: '220 × 125 × 22 мм',
      weightText: '0.7 кг',
      cooling: 'Пассивное (алюминиевый корпус-радиатор)',
      operatingTemp: '-40°C … +60°C',
      features: ['3 независимых способа питания', '10G SFP+ + 2.5G WAN', 'Бесшумная работа'],
    },
    ports: [
      ...makeRj45Row(8, -0.082, 0.0165, 0, 'ETH', 1, 4, 0.006),
      { id: 'sfp+-1', label: 'SFP+ 10G', kind: 'sfp', face: 'front', x: 0.078, y: 0 },
      { id: 'pwr-in', label: 'DC 24-57V', kind: 'power-c14', face: 'rear', x: 0.07, y: 0 },
    ],
  },
  {
    id: 'mt-hex-s',
    name: 'MikroTik hEX S / RB760iGS (5× 1G + SFP)',
    shortName: 'MT hEX S',
    vendor: 'MikroTik',
    category: 'routers',
    networkLayer: 'L3',
    visualStyle: 'desktop-hex',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 113,
    heightMm: 28,
    depthMm: 90,
    powerW: 24,
    weightKg: 0.3,
    chassisColor: '#edf1f5',
    faceplateColor: '#f8fafc',
    accentColor: '#0284c7',
    description: 'Компактный проводной маршрутизатор MikroTik (на полку 1U): 5× 1G RJ-45 + 1× SFP.',
    specs: {
      manufacturer: 'MikroTik',
      modelCode: 'RB760iGS (hEX S)',
      formFactorText: 'Настольный / на консольную полку 1U',
      layer: 'L3 (RouterOS License Level 4)',
      portsSummary: '5 × 1G RJ-45 (ETH5 PoE-out) + 1 × 1.25G SFP + USB + microSD',
      forwardingRate: 'До 1.9 Гбит/с (IPsec до 470 Мбит/с)',
      cpuRam: 'MT7621A 2× 880 МГц (4 потока) / 256 МБ RAM / 16 МБ Flash',
      powerSupply: 'DC 12–57 В или PoE-in 802.3af/at (ETH1)',
      maxPowerW: '24 Вт (6 Вт без PoE-out)',
      dimensionsMm: '113 × 89 × 28 мм',
      weightText: '0.3 кг',
      cooling: 'Пассивное (Fanless)',
      operatingTemp: '-40°C … +70°C',
      features: ['Аппаратный IPsec', 'Passive PoE-out на порту 5', 'Слот microSD'],
    },
    ports: [
      ...makeRj45Row(5, -0.04, 0.0145, -0.002, 'ETH', 1),
      { id: 'sfp-1', label: 'SFP 1', kind: 'sfp', face: 'front', x: 0.038, y: -0.002 },
      { id: 'pwr-in', label: 'DC IN', kind: 'power-c14', face: 'rear', x: 0.025, y: 0 },
    ],
  },
  {
    id: 'router-1u',
    name: 'Маршрутизатор 1U (2 WAN + 8 LAN + 2 SFP+)',
    shortName: 'Router 1U',
    vendor: 'Generic',
    category: 'routers',
    networkLayer: 'L3',
    visualStyle: 'router',
    uHeight: 1,
    depthMm: 270,
    powerW: 65,
    weightKg: 2.8,
    chassisColor: '#252a33',
    faceplateColor: '#313844',
    accentColor: '#0ea5e9',
    description: 'Пограничный маршрутизатор / VPN-шлюз 1U с двумя WAN и оптическими аплинками.',
    specs: {
      manufacturer: 'Generic (19" стандарт)',
      modelCode: 'RTR-1U-2W8L2X',
      formFactorText: '19" 1U',
      layer: 'L3 (NGFW / VPN-шлюз)',
      portsSummary: '2 × 1G WAN + 8 × 1G LAN + 2 × 10G SFP+ + Console',
      forwardingRate: 'До 10 Гбит/с',
      powerSupply: 'AC 100–240 В',
      maxPowerW: '65 Вт',
      dimensionsMm: '440 × 270 × 44 мм',
      weightText: '2.8 кг',
      cooling: 'Активное (2 вентилятора)',
      operatingTemp: '0°C … +45°C',
    },
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.175, y: 0 },
      ...makeRj45Row(2, -0.125, 0.019, 0, 'WAN', 1),
      ...makeRj45Row(8, -0.06, 0.018, 0, 'LAN', 1, 4, 0.01),
      ...makeSfpRow(2, 0.125, 0.022, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },

  // =========================================================================
  // 5. ПАТЧ-ПАНЕЛИ И ОПТИКА (СКС)
  // =========================================================================
  {
    id: 'patch-24',
    name: 'Патч-панель 24p Cat6 (1U)',
    shortName: 'Patch 24p',
    vendor: 'Generic',
    category: 'patching',
    visualStyle: 'patch-panel',
    uHeight: 1,
    depthMm: 120,
    powerW: 0,
    weightKg: 1.1,
    chassisColor: '#16191f',
    faceplateColor: '#191d24',
    accentColor: '#94a3b8',
    description: '24-портовая наборная патч-панель RJ-45 Cat6 с нумерацией портов и задним организатором.',
    specs: {
      manufacturer: 'Generic (СКС 19")',
      modelCode: 'PP-24-CAT6-1U',
      formFactorText: '19" 1U',
      portsSummary: '24 × RJ-45 Cat6 (сзади IDC 110 / Krone Dual)',
      powerSupply: 'Пассивное (не требует питания)',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 120 × 44.4 мм',
      weightText: '1.1 кг',
      cooling: 'Не требуется',
      operatingTemp: '-10°C … +60°C',
      features: ['Поддержка 10GBASE-T до 55 м', 'Съемная задняя планка поддержки кабеля', 'Поля маркировки 1–24'],
    },
    ports: makeRj45Row(24, -0.193, 0.0156, 0, 'PP', 1, 6, 0.009),
  },
  {
    id: 'odf-1u',
    name: 'Оптический кросс ODF 1U (12 LC Duplex)',
    shortName: 'ODF 12 LC',
    vendor: 'Generic',
    category: 'patching',
    visualStyle: 'odf',
    uHeight: 1,
    depthMm: 240,
    powerW: 0,
    weightKg: 2.3,
    chassisColor: '#22262e',
    faceplateColor: '#2b303a',
    accentColor: '#eab308',
    description: 'Выдвижной оптический кросс 1U на 12 дуплексных адаптеров LC (24 волокна).',
    specs: {
      manufacturer: 'Generic (СКС 19")',
      modelCode: 'ODF-1U-12LC-DX',
      formFactorText: '19" 1U (выдвижной лоток)',
      portsSummary: '12 × LC Duplex (24 оптических волокна OS2 / OM3 / OM4)',
      powerSupply: 'Пассивное (не требует питания)',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 240 × 44.4 мм',
      weightText: '2.3 кг',
      cooling: 'Не требуется',
      operatingTemp: '-20°C … +60°C',
      features: ['Сплайс-кассета на 24 КДЗС', '4 задних кабельных сальника PG13.5', 'Фиксаторы-барашки спереди'],
    },
    ports: Array.from({ length: 12 }, (_, i) => ({
      id: `lc-${i + 1}`,
      label: `LC ${i + 1}`,
      kind: 'fiber-lc',
      face: 'front',
      x: -0.145 + i * 0.024 + Math.floor(i / 6) * 0.014,
      y: 0,
    })),
  },
  {
    id: 'media-conv-1g',
    name: 'Медиаконвертер 1G SFP → RJ45',
    shortName: 'Медиаконвертер',
    vendor: 'Generic',
    category: 'patching',
    visualStyle: 'desktop-media',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 95,
    heightMm: 26,
    depthMm: 75,
    powerW: 5,
    weightKg: 0.25,
    chassisColor: '#222730',
    faceplateColor: '#2b313c',
    accentColor: '#eab308',
    description: 'Компактный медиаконвертер 1000M (кладётся на полку 1U): 1× SFP + 1× RJ-45.',
    specs: {
      manufacturer: 'Generic',
      modelCode: 'MC-1000-SFP',
      formFactorText: 'Настольный / на консольную полку 1U',
      layer: 'L1 (Преобразователь среды)',
      portsSummary: '1 × 1G SFP + 1 × 10/100/1000 RJ-45',
      powerSupply: 'Внешний БП DC 5 В / 1 А',
      maxPowerW: '5 Вт',
      dimensionsMm: '95 × 75 × 26 мм',
      weightText: '0.25 кг',
      cooling: 'Пассивное',
      operatingTemp: '0°C … +50°C',
    },
    ports: [
      { id: 'sfp-1', label: 'SFP', kind: 'sfp', face: 'front', x: -0.016, y: 0 },
      { id: 'eth-1', label: 'RJ45', kind: 'rj45', face: 'front', x: 0.016, y: 0 },
      { id: 'pwr-in', label: 'DC 5V', kind: 'power-c14', face: 'rear', x: 0, y: 0 },
    ],
  },

  // =========================================================================
  // 6. СЕРВЕРЫ
  // =========================================================================
  {
    id: 'custom-server',
    name: 'Сервер настраиваемый (1–6U, RJ45, диски)',
    shortName: 'Сервер Custom',
    vendor: 'Generic',
    category: 'server',
    visualStyle: 'custom-server',
    uHeight: 2,
    depthMm: 650,
    powerW: 420,
    weightKg: 19.5,
    chassisColor: '#1b2028',
    faceplateColor: '#232a35',
    accentColor: '#10b981',
    description: 'Конфигурируемый сервер: высота 1–6U, от 1 до 10 портов RJ-45 и дисковые каретки (250 ГБ – 40 ТБ).',
    specs: {
      manufacturer: 'Конфигурируемая платформа',
      modelCode: 'SRV-CUSTOM-1U..6U',
      formFactorText: '19" от 1U до 6U (настраивается в Инспекторе)',
      portsSummary: '1–10 × 1G/10G RJ-45 + 1–2 × Hot-Swap PSU (сзади)',
      powerSupply: '1 или 2 × Hot-Swap 80+ Platinum AC 100–240 В',
      maxPowerW: 'Расчёт по конфигурации (150–900 Вт)',
      dimensionsMm: '442 × 450–950 × 44–266 мм',
      weightText: '11–42 кг (зависит от дисков)',
      cooling: 'Активное (Hot-Swap вентиляторы туннельного охлаждения)',
      operatingTemp: '+10°C … +35°C',
      features: ['Настраиваемые каретки 3.5"/2.5" до 40 ТБ', 'Резервирование БП 1+1', 'IPMI / KVM over IP'],
    },
    ports: [
      ...makeRj45Row(4, -0.15, 0.02, 0, 'LAN', 1).map((p) => ({ ...p, face: 'rear' as const })),
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'server-1u',
    name: 'Сервер 1U (4-Bay 3.5")',
    shortName: 'Server 1U',
    vendor: 'Generic',
    category: 'server',
    visualStyle: 'server-1u',
    uHeight: 1,
    depthMm: 640,
    powerW: 350,
    weightKg: 12.0,
    chassisColor: '#1d2229',
    faceplateColor: '#252b34',
    accentColor: '#10b981',
    description: 'Стоечный сервер 1U на 4 диска (2× LAN, IPMI, 2× БП с тыльной стороны).',
    specs: {
      manufacturer: 'Generic Rack Server',
      modelCode: 'SRV-1U-4LFF',
      formFactorText: '19" 1U (на телескопических рельсах)',
      portsSummary: '2 × 1G RJ-45 + 1 × IPMI RJ-45 + VGA + 2× USB + 2× PSU',
      powerSupply: '2 × 550 Вт Hot-Swap 80+ Platinum (1+1)',
      maxPowerW: '350 Вт (типовая нагрузка)',
      dimensionsMm: '442 × 640 × 44 мм',
      weightText: '12.0 кг',
      cooling: 'Активное (5× 40-мм вентиляторов с ШИМ)',
      operatingTemp: '+10°C … +35°C',
      features: ['4 отсека Hot-Swap 3.5" SATA/SAS', 'Аппаратный RAID 0/1/5/10', 'Встроенный IPMI 2.0'],
    },
    ports: [
      { id: 'lan-1', label: 'LAN 1', kind: 'rj45', face: 'rear', x: -0.11, y: 0 },
      { id: 'lan-2', label: 'LAN 2', kind: 'rj45', face: 'rear', x: -0.088, y: 0 },
      { id: 'ipmi', label: 'IPMI', kind: 'rj45', face: 'rear', x: -0.06, y: 0 },
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'server-2u',
    name: 'Сервер 2U (NVR / Хранилище 8-Bay)',
    shortName: 'Server 2U',
    vendor: 'Generic',
    category: 'server',
    visualStyle: 'server-2u',
    uHeight: 2,
    depthMm: 700,
    powerW: 550,
    weightKg: 18.5,
    chassisColor: '#1b2028',
    faceplateColor: '#222831',
    accentColor: '#10b981',
    description: 'Сервер 2U с 8 горячими отсеками 3.5" (4× LAN, 2× SFP+, 2× БП сзади).',
    specs: {
      manufacturer: 'Generic Rack Storage',
      modelCode: 'SRV-2U-8LFF-NVR',
      formFactorText: '19" 2U (на телескопических рельсах)',
      portsSummary: '4 × 1G RJ-45 + 2 × 10G SFP+ + VGA + USB + 2× PSU',
      powerSupply: '2 × 800 Вт Hot-Swap 80+ Platinum (1+1)',
      maxPowerW: '550 Вт (типовая нагрузка)',
      dimensionsMm: '442 × 700 × 88 мм',
      weightText: '18.5 кг',
      cooling: 'Активное (4× 80-мм Hot-Swap вентилятора)',
      operatingTemp: '+10°C … +35°C',
      features: ['8 отсеков Hot-Swap 3.5"', 'Два оптических интерфейса 10G SFP+', '3 слота PCIe 4.0'],
    },
    ports: [
      { id: 'lan-1', label: 'LAN 1', kind: 'rj45', face: 'rear', x: -0.14, y: -0.012 },
      { id: 'lan-2', label: 'LAN 2', kind: 'rj45', face: 'rear', x: -0.118, y: -0.012 },
      { id: 'lan-3', label: 'LAN 3', kind: 'rj45', face: 'rear', x: -0.096, y: -0.012 },
      { id: 'lan-4', label: 'LAN 4', kind: 'rj45', face: 'rear', x: -0.074, y: -0.012 },
      { id: 'sfp-1', label: 'SFP+ 1', kind: 'sfp', face: 'rear', x: -0.03, y: -0.012 },
      { id: 'sfp-2', label: 'SFP+ 2', kind: 'sfp', face: 'rear', x: -0.008, y: -0.012 },
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0.012 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0.012 },
    ],
  },

  // =========================================================================
  // 7. ЭЛЕКТРОПИТАНИЕ (ИБП, PDU, Настольный БП 12В)
  // =========================================================================
  {
    id: 'ups-2u',
    name: 'ИБП 2U Online 3000VA (2700 Вт)',
    shortName: 'UPS 2U',
    vendor: 'Generic',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 610,
    powerW: 40,
    weightKg: 26.5,
    chassisColor: '#16191e',
    faceplateColor: '#1c2027',
    accentColor: '#f59e0b',
    description: 'Источник бесперебойного питания Online 2U с ЖК-дисплеем и 6 выходами IEC C13 сзади.',
    specs: {
      manufacturer: 'Generic Power Systems',
      modelCode: 'UPS-RT-3000VA-2U',
      formFactorText: '19" 2U (Rack/Tower)',
      portsSummary: 'Вход IEC C14 (16A) + 6 × IEC C13 (выходы) + SNMP RJ-45',
      powerSupply: 'Online двойного преобразования, 3000 ВА / 2700 Вт (PF 0.9)',
      maxPowerW: '40 Вт (собственное потребление / зарядка АКБ)',
      dimensionsMm: '440 × 610 × 88 мм',
      weightText: '26.5 кг (6× АКБ 12В 9Ач)',
      cooling: 'Активное (вентилятор с переменной скоростью)',
      operatingTemp: '0°C … +40°C',
      features: ['Чистая синусоида (0 мс переключения)', 'Слот SNMP-карты мониторинга', 'Горячая замена батарей'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.11, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.07, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: -0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.11, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.07, y: -0.014 },
      { id: 'snmp', label: 'SNMP LAN', kind: 'rj45', face: 'rear', x: 0.04, y: 0 },
      { id: 'in-ac', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'pdu-1u',
    name: 'Блок розеток PDU 1U (8× C13)',
    shortName: 'PDU 1U',
    vendor: 'Generic',
    category: 'power',
    visualStyle: 'pdu',
    uHeight: 1,
    depthMm: 95,
    powerW: 0,
    weightKg: 1.4,
    chassisColor: '#181b20',
    faceplateColor: '#1d2128',
    accentColor: '#ef4444',
    defaultMountSide: 'rear',
    description: 'Распределитель питания 1U на 8 розеток IEC C13 с выключателем. По умолчанию ставится сзади.',
    specs: {
      manufacturer: 'Generic Power',
      modelCode: 'PDU-1U-8C13-SW',
      formFactorText: '19" 1U (тыльная/фронтальная установка)',
      portsSummary: '1 × IEC C14 (ввод) + 8 × IEC C13 (розетки) + выключатель с защитной рамкой',
      powerSupply: 'AC 220–250 В, макс. ток 10 А / 16 А (до 3.5 кВт)',
      maxPowerW: '0 Вт (распределитель)',
      dimensionsMm: '482.6 × 95 × 44.4 мм',
      weightText: '1.4 кг',
      cooling: 'Не требуется',
      operatingTemp: '-10°C … +50°C',
    },
    ports: [
      { id: 'pdu-in', label: 'PDU IN', kind: 'power-c14', face: 'front', x: -0.185, y: 0 },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `c13-${i + 1}`,
        label: `PDU ${i + 1}`,
        kind: 'power-c13' as const,
        face: 'front' as const,
        x: -0.125 + i * 0.036,
        y: 0,
      })),
    ],
  },
  {
    id: 'psu-12v-shelf',
    name: 'Блок питания 12В / 5А (60 Вт)',
    shortName: 'БП 12В 5А',
    vendor: 'Generic',
    category: 'power',
    visualStyle: 'desktop-psu12v',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 120,
    heightMm: 36,
    depthMm: 100,
    powerW: 60,
    weightKg: 0.45,
    chassisColor: '#bfc8d1',
    faceplateColor: '#cfd6de',
    accentColor: '#f59e0b',
    description: 'Импульсный перфорированный БП 12В/5А для слаботочных устройств (ставится на полку 1U).',
    specs: {
      manufacturer: 'Generic Industrial',
      modelCode: 'PSU-12V-5A-60W',
      formFactorText: 'Перфорированный металлический / на полку 1U',
      portsSummary: 'Клеммная колодка 5-pin (L, N, PE, -V, +V) + подстройка +V ADJ',
      powerSupply: 'Вход AC 100–240 В → Выход DC 12 В / 5 А (60 Вт)',
      maxPowerW: '60 Вт',
      dimensionsMm: '120 × 100 × 36 мм',
      weightText: '0.45 кг',
      cooling: 'Естественная конвекция (сетчатый корпус)',
      operatingTemp: '-20°C … +60°C',
    },
    ports: [
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0, y: 0 },
    ],
  },

  // =========================================================================
  // 8. ОСНАСТКА (Органайзеры, Полки, Заглушки ЦМО)
  // =========================================================================
  {
    id: 'organizer-1u',
    name: 'Кабельный органайзер 1U (5 колец)',
    shortName: 'Органайзер 1U',
    vendor: 'Generic',
    category: 'accessory',
    visualStyle: 'organizer',
    uHeight: 1,
    depthMm: 85,
    powerW: 0,
    weightKg: 0.8,
    chassisColor: '#161a20',
    faceplateColor: '#1c2128',
    accentColor: '#64748b',
    description: 'Металлическая панель 1U с 5 кольцами и окнами прохода для аккуратной укладки патч-кордов.',
    specs: {
      manufacturer: 'Generic (19" СКС)',
      modelCode: 'ORG-1U-5R',
      formFactorText: '19" 1U',
      portsSummary: '5 металлических D-колец + 4 проходных окна',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 85 × 44.4 мм',
      weightText: '0.8 кг',
      cooling: 'Не требуется',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  {
    id: 'shelf-1u',
    name: 'Полка консольная 1U (350 мм)',
    shortName: 'Полка 1U',
    vendor: 'Generic',
    category: 'accessory',
    visualStyle: 'shelf',
    uHeight: 1,
    depthMm: 350,
    powerW: 0,
    weightKg: 2.1,
    chassisColor: '#222730',
    faceplateColor: '#272d37',
    accentColor: '#64748b',
    description: 'Перфорированная консольная полка 1U с открытым фронтом под настольные устройства и БП.',
    specs: {
      manufacturer: 'Generic (19" СКС)',
      modelCode: 'SHLF-1U-350',
      formFactorText: '19" 1U консольная (крепление к 2 передним стойкам)',
      portsSummary: 'Рабочая зона 424 × 330 мм (до 20 кг распределённой нагрузки)',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 350 × 44.4 мм',
      weightText: '2.1 кг',
      cooling: 'Перфорация по всей площади лотка',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  {
    id: 'blank-1u',
    name: 'Заглушка перф. 1U (ЦМО ФП-1.4)',
    shortName: 'ФП-1.4 (1U)',
    vendor: 'ЦМО',
    category: 'accessory',
    visualStyle: 'blank',
    uHeight: 1,
    depthMm: 18,
    powerW: 0,
    weightKg: 0.2,
    chassisColor: '#cfd4d8',
    faceplateColor: '#cfd4d8',
    accentColor: '#94a3b8',
    description: 'Перфорированная стальная фальшпанель 19" высотой 1U (RAL 7035), по типу ЦМО ФП-1.4.',
    specs: {
      manufacturer: 'ЦМО',
      modelCode: 'ФП-1.4 (1U)',
      formFactorText: '19" 1U (RAL 7035)',
      portsSummary: 'Перфорация по всей площади лицевой панели',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 18 × 44.4 мм',
      weightText: '0.2 кг',
      cooling: 'Вентиляционная перфорация',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  {
    id: 'blank-2u',
    name: 'Заглушка перф. 2U (ЦМО ФП-2.4)',
    shortName: 'ФП-2.4 (2U)',
    vendor: 'ЦМО',
    category: 'accessory',
    visualStyle: 'blank',
    uHeight: 2,
    depthMm: 18,
    powerW: 0,
    weightKg: 0.4,
    chassisColor: '#cfd4d8',
    faceplateColor: '#cfd4d8',
    accentColor: '#94a3b8',
    description: 'Перфорированная стальная фальшпанель 19" высотой 2U (RAL 7035) для вентиляции пустых юнитов.',
    specs: {
      manufacturer: 'ЦМО',
      modelCode: 'ФП-2.4 (2U)',
      formFactorText: '19" 2U (RAL 7035)',
      portsSummary: 'Перфорация по всей площади лицевой панели',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 18 × 88.9 мм',
      weightText: '0.4 кг',
      cooling: 'Вентиляционная перфорация',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  {
    id: 'blank-3u',
    name: 'Заглушка перф. 3U (ЦМО ФП-3.4)',
    shortName: 'ФП-3.4 (3U)',
    vendor: 'ЦМО',
    category: 'accessory',
    visualStyle: 'blank',
    uHeight: 3,
    depthMm: 18,
    powerW: 0,
    weightKg: 0.6,
    chassisColor: '#cfd4d8',
    faceplateColor: '#cfd4d8',
    accentColor: '#94a3b8',
    description: 'Перфорированная стальная фальшпанель 19" высотой 3U (RAL 7035) для закрытия свободных слотов.',
    specs: {
      manufacturer: 'ЦМО',
      modelCode: 'ФП-3.4 (3U)',
      formFactorText: '19" 3U (RAL 7035)',
      portsSummary: 'Перфорация по всей площади лицевой панели',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 18 × 133.3 мм',
      weightText: '0.6 кг',
      cooling: 'Вентиляционная перфорация',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  {
    id: 'blank-4u',
    name: 'Заглушка перф. 4U (ЦМО ФП-4.4)',
    shortName: 'ФП-4.4 (4U)',
    vendor: 'ЦМО',
    category: 'accessory',
    visualStyle: 'blank',
    uHeight: 4,
    depthMm: 18,
    powerW: 0,
    weightKg: 0.8,
    chassisColor: '#cfd4d8',
    faceplateColor: '#cfd4d8',
    accentColor: '#94a3b8',
    description: 'Перфорированная стальная фальшпанель 19" высотой 4U (RAL 7035) с отгибами жёсткости.',
    specs: {
      manufacturer: 'ЦМО',
      modelCode: 'ФП-4.4 (4U)',
      formFactorText: '19" 4U (RAL 7035)',
      portsSummary: 'Перфорация по всей площади лицевой панели',
      powerSupply: 'Не требуется',
      maxPowerW: '0 Вт',
      dimensionsMm: '482.6 × 18 × 177.8 мм',
      weightText: '0.8 кг',
      cooling: 'Вентиляционная перфорация',
      operatingTemp: '-40°C … +70°C',
    },
    ports: [],
  },
  // === Eltex (Switches & Routers) ===
  {
    id: 'eltex-mes2324',
    name: 'Eltex MES2324 (24×1G + 4×10G SFP+)',
    shortName: 'MES2324',
    vendor: 'Eltex',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: false,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 210,
    powerW: 32,
    weightKg: 3.1,
    chassisColor: '#1f2937',
    faceplateColor: '#293548',
    accentColor: '#38bdf8',
    description: 'Управляемый L2+ коммутатор доступа Eltex MES2324 (24×1G RJ-45, 4×10G SFP+, стекирование до 8 шт.).',
    specs: {
      manufacturer: 'Eltex (Элтекс)',
      modelCode: 'MES2324',
      formFactorText: '19" 1U (реестр ТОРП)',
      layer: 'L2+ управляемый (CLI / Web / SNMP)',
      portsSummary: '24 × 10/100/1000BASE-T + 4 × 10GBASE-X SFP+ + Console RJ-45',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.2 Mpps',
      powerSupply: '100–240 В AC 50/60 Гц (встроенный БП)',
      maxPowerW: '32 Вт',
      dimensionsMm: '430 × 210 × 44 мм',
      weightText: '3.1 кг',
      cooling: 'Пассивное (безвентиляторное)',
      operatingTemp: '-20°C … +50°C',
      features: ['Стекирование до 8 коммутаторов', 'ERPS, STP/RSTP/MSTP, LACP', 'Статическая маршрутизация L3'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'Gi1/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'Gi1/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'Te1/0/'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'eltex-mes2324p',
    name: 'Eltex MES2324P (24×1G PoE+ 380Вт + 4×10G SFP+)',
    shortName: 'MES2324P PoE',
    vendor: 'Eltex',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: true,
    poeBudgetW: 380,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 310,
    powerW: 440,
    weightKg: 4.5,
    chassisColor: '#1f2937',
    faceplateColor: '#293548',
    accentColor: '#f59e0b',
    description: 'Управляемый L2+ PoE+ коммутатор Eltex MES2324P с бюджетом 380 Вт и 4×10G SFP+.',
    specs: {
      manufacturer: 'Eltex (Элтекс)',
      modelCode: 'MES2324P',
      formFactorText: '19" 1U',
      layer: 'L2+ управляемый (CLI / Web / SNMP)',
      portsSummary: '24 × 1G PoE/PoE+ + 4 × 10G SFP+ + Console RJ-45',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.2 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (до 30 Вт/порт)',
      poeBudget: '380 Вт',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '440 Вт (с полной нагрузкой PoE)',
      dimensionsMm: '430 × 310 × 44 мм',
      weightText: '4.5 кг',
      cooling: 'Активное (2× Smart Fan)',
      operatingTemp: '-10°C … +45°C',
      features: ['Бюджет PoE+ 380 Вт', 'Стекирование до 8 шт.', 'Защита от петель и штормов'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'Gi1/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'Gi1/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'Te1/0/'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'eltex-esr20',
    name: 'Eltex ESR-20 (Маршрутизатор 6×1G + 2×SFP)',
    shortName: 'Eltex ESR-20',
    vendor: 'Eltex',
    category: 'routers',
    networkLayer: 'L3',
    hasPoe: false,
    visualStyle: 'router',
    uHeight: 1,
    depthMm: 220,
    powerW: 25,
    weightKg: 2.3,
    chassisColor: '#1e293b',
    faceplateColor: '#273449',
    accentColor: '#0ea5e9',
    description: 'Сервисный маршрутизатор Eltex ESR-20 с аппаратным IPsec VPN и межсетевым экраном.',
    specs: {
      manufacturer: 'Eltex (Элтекс)',
      modelCode: 'ESR-20',
      formFactorText: '19" 1U (реестр ТОРП)',
      layer: 'L3 маршрутизатор / NGFW / VPN',
      portsSummary: '6 × 1G RJ-45 + 2 × 1G Combo SFP + Console RJ-45',
      forwardingRate: 'До 2.5 Гбит/с (routing) / 500 Мбит/с (IPsec)',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '25 Вт',
      dimensionsMm: '430 × 220 × 44 мм',
      weightText: '2.3 кг',
      cooling: 'Пассивное',
      operatingTemp: '0°C … +45°C',
      features: ['BGP, OSPF, RIP, VRRP', 'IPsec / L2TP / WireGuard / GRE', 'Межсетевой экран SPI'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.175, y: 0 },
      ...makeRj45Row(6, -0.125, 0.024, 0, 'Gi1/0/', 1),
      ...makeSfpRow(2, 0.065, 0.026, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  // === Cisco (Catalyst & ISR) ===
  {
    id: 'cisco-c2960x-24ts',
    name: 'Cisco Catalyst 2960-X-24TS-L (24×1G + 4×SFP)',
    shortName: 'C2960X-24TS',
    vendor: 'Cisco',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: false,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 279,
    powerW: 39,
    weightKg: 4.0,
    chassisColor: '#1f2d36',
    faceplateColor: '#2b3e49',
    accentColor: '#06b6d4',
    description: 'Корпоративный L2 коммутатор Cisco Catalyst 2960-X на 24 порта 1G и 4×1G SFP.',
    specs: {
      manufacturer: 'Cisco Systems',
      modelCode: 'WS-C2960X-24TS-L',
      formFactorText: '19" 1U',
      layer: 'L2 управляемый (Cisco IOS LAN Base)',
      portsSummary: '24 × 10/100/1000 RJ-45 + 4 × 1G SFP + Console',
      switchingCapacity: '216 Гбит/с (с FlexStack-Plus)',
      forwardingRate: '71.4 Mpps',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '39 Вт',
      dimensionsMm: '445 × 279 × 44.5 мм',
      weightText: '4.0 кг',
      cooling: 'Активное (малошумный вентилятор)',
      operatingTemp: '-5°C … +45°C',
      features: ['FlexStack-Plus 80 Гбит/с', 'NetFlow Lite', '802.1X, DHCP Snooping, DAI'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'Gi1/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'Gi1/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'Gi1/0/SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'cisco-c2960x-24ps',
    name: 'Cisco Catalyst 2960-X-24PS-L (24×1G PoE+ 370Вт)',
    shortName: 'C2960X-24PS',
    vendor: 'Cisco',
    category: 'switches',
    networkLayer: 'L2',
    hasPoe: true,
    poeBudgetW: 370,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 368,
    powerW: 430,
    weightKg: 5.8,
    chassisColor: '#1f2d36',
    faceplateColor: '#2b3e49',
    accentColor: '#f59e0b',
    description: 'Коммутатор Cisco Catalyst 2960-X с PoE+ бюджетом 370 Вт и 4×1G SFP.',
    specs: {
      manufacturer: 'Cisco Systems',
      modelCode: 'WS-C2960X-24PS-L',
      formFactorText: '19" 1U',
      layer: 'L2 управляемый (Cisco IOS LAN Base)',
      portsSummary: '24 × 1G PoE+ RJ-45 + 4 × 1G SFP + Console',
      switchingCapacity: '216 Гбит/с',
      forwardingRate: '71.4 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (PoE+)',
      poeBudget: '370 Вт',
      powerSupply: '100–240 В AC + разъём RPS2300',
      maxPowerW: '430 Вт',
      dimensionsMm: '445 × 368 × 44.5 мм',
      weightText: '5.8 кг',
      cooling: 'Активное',
      operatingTemp: '-5°C … +45°C',
      features: ['Perpetual PoE', 'FlexStack-Plus', 'Cisco TrustSec / 802.1X'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'Gi1/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'Gi1/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'Gi1/0/SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'cisco-isr4331',
    name: 'Cisco ISR 4331 (Маршрутизатор 3×GE + 2×SFP)',
    shortName: 'Cisco ISR 4331',
    vendor: 'Cisco',
    category: 'routers',
    networkLayer: 'L3',
    hasPoe: false,
    visualStyle: 'router',
    uHeight: 1,
    depthMm: 438,
    powerW: 65,
    weightKg: 6.2,
    chassisColor: '#242c35',
    faceplateColor: '#303b47',
    accentColor: '#06b6d4',
    description: 'Корпоративный маршрутизатор Cisco ISR 4331 (IOS XE, 3×GE, 2×SFP, 2×NIM, SM-X).',
    specs: {
      manufacturer: 'Cisco Systems',
      modelCode: 'ISR4331/K9',
      formFactorText: '19" 1U',
      layer: 'L3 маршрутизатор (Cisco IOS XE)',
      portsSummary: '3 × 1G RJ-45 + 2 × 1G SFP + Console + Mgmt',
      forwardingRate: '100–300 Мбит/с (с шифрованием и сервисами)',
      powerSupply: '100–240 В AC 250 Вт',
      maxPowerW: '65 Вт (типовая)',
      dimensionsMm: '438 × 438 × 44.5 мм',
      weightText: '6.2 кг',
      cooling: 'Активное (туннельное спереди-назад)',
      operatingTemp: '0°C … +40°C',
      features: ['2 слота NIM + 1 слот SM-X', 'DMVPN / IPsec / SD-WAN', 'Встроенный криптоускоритель'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.175, y: 0 },
      ...makeRj45Row(4, -0.125, 0.026, 0, 'GE0/0/', 0),
      ...makeSfpRow(2, 0.04, 0.026, 0, 'SFP0/0/'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  // === Huawei (CloudEngine) ===
  {
    id: 'huawei-s5735-l24t4s',
    name: 'Huawei CloudEngine S5735-L24T4S-A1 (24×1G + 4×SFP)',
    shortName: 'S5735-L24T4S',
    vendor: 'Huawei',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: false,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 220,
    powerW: 33,
    weightKg: 3.0,
    chassisColor: '#262b33',
    faceplateColor: '#323842',
    accentColor: '#ef4444',
    description: 'Коммутатор доступа Huawei CloudEngine S5735-L (24×1G RJ-45 + 4×1G SFP, L2+/L3 Lite).',
    specs: {
      manufacturer: 'Huawei',
      modelCode: 'S5735-L24T4S-A1',
      formFactorText: '19" 1U',
      layer: 'L2+ / L3 Lite (VRP)',
      portsSummary: '24 × 10/100/1000BASE-T + 4 × 1G SFP + Console',
      switchingCapacity: '56 Гбит/с (до 336 Гбит/с)',
      forwardingRate: '42 Mpps',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '33 Вт',
      dimensionsMm: '442 × 220 × 43.6 мм',
      weightText: '3.0 кг',
      cooling: 'Интеллектуальное активное',
      operatingTemp: '-5°C … +50°C',
      features: ['iStack до 9 устройств', 'OSPF, RIP, статическая маршрутизация', 'iMaster NCE Cloud Management'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'GE0/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'GE0/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'huawei-s5735-l24p4s',
    name: 'Huawei CloudEngine S5735-L24P4S-A1 (24×1G PoE+ 380Вт)',
    shortName: 'S5735-L24P4S',
    vendor: 'Huawei',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: true,
    poeBudgetW: 380,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 310,
    powerW: 445,
    weightKg: 4.6,
    chassisColor: '#262b33',
    faceplateColor: '#323842',
    accentColor: '#ef4444',
    description: 'Коммутатор Huawei S5735-L с PoE+ бюджетом 380 Вт и 4×1G SFP.',
    specs: {
      manufacturer: 'Huawei',
      modelCode: 'S5735-L24P4S-A1',
      formFactorText: '19" 1U',
      layer: 'L2+ / L3 Lite (VRP)',
      portsSummary: '24 × 1G PoE+ RJ-45 + 4 × 1G SFP + Console',
      switchingCapacity: '56 Гбит/с',
      forwardingRate: '42 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (PoE+)',
      poeBudget: '380 Вт',
      powerSupply: '100–240 В AC',
      maxPowerW: '445 Вт',
      dimensionsMm: '442 × 310 × 43.6 мм',
      weightText: '4.6 кг',
      cooling: 'Активное (2 вентилятора)',
      operatingTemp: '-5°C … +45°C',
      features: ['Perpetual PoE', 'iStack', 'Расширенная защита от перенапряжений 7 кВ'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'GE0/0/', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'GE0/0/', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  // === TP-Link Omada ===
  {
    id: 'tplink-sg3428x',
    name: 'TP-Link Omada SG3428X (24×1G + 4×10G SFP+)',
    shortName: 'Omada SG3428X',
    vendor: 'TP-Link',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: false,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 180,
    powerW: 24,
    weightKg: 2.5,
    chassisColor: '#1a202c',
    faceplateColor: '#252f3f',
    accentColor: '#14b8a6',
    description: 'Управляемый L2+ коммутатор TP-Link Omada SG3428X с 4 аплинками 10G SFP+.',
    specs: {
      manufacturer: 'TP-Link (Omada SDN)',
      modelCode: 'TL-SG3428X',
      formFactorText: '19" 1U',
      layer: 'L2+ управляемый (Omada SDN / CLI / Web)',
      portsSummary: '24 × 1G RJ-45 + 4 × 10G SFP+ + Console RJ-45',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.23 Mpps',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '24 Вт',
      dimensionsMm: '440 × 180 × 44 мм',
      weightText: '2.5 кг',
      cooling: 'Пассивное (бесшумное)',
      operatingTemp: '0°C … +45°C',
      features: ['Интеграция с Omada SDN', 'Статическая маршрутизация L2+', 'VLAN / ACL / QoS / IGMP'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'ETH', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'ETH', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'tplink-sg3428xmp',
    name: 'TP-Link Omada SG3428XMP (24×1G PoE+ 384Вт + 4×10G)',
    shortName: 'SG3428XMP PoE',
    vendor: 'TP-Link',
    category: 'switches',
    networkLayer: 'L2+',
    hasPoe: true,
    poeBudgetW: 384,
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 330,
    powerW: 460,
    weightKg: 4.8,
    chassisColor: '#1a202c',
    faceplateColor: '#252f3f',
    accentColor: '#14b8a6',
    description: 'Управляемый PoE+ коммутатор TP-Link Omada на 24 порта (бюджет 384 Вт) и 4×10G SFP+.',
    specs: {
      manufacturer: 'TP-Link (Omada SDN)',
      modelCode: 'TL-SG3428XMP',
      formFactorText: '19" 1U',
      layer: 'L2+ управляемый (Omada SDN)',
      portsSummary: '24 × 1G PoE+ RJ-45 + 4 × 10G SFP+ + Console',
      switchingCapacity: '128 Гбит/с',
      forwardingRate: '95.23 Mpps',
      poeStandard: 'IEEE 802.3af / 802.3at (PoE+)',
      poeBudget: '384 Вт',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '460 Вт (макс. с PoE)',
      dimensionsMm: '440 × 330 × 44 мм',
      weightText: '4.8 кг',
      cooling: 'Активное (2 вентилятора)',
      operatingTemp: '0°C … +45°C',
      features: ['Бюджет PoE+ 384 Вт', 'Omada Cloud SDN', 'Auto-Recovery зависших PoE-камер'],
    },
    ports: [
      { id: 'con', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(12, -0.155, 0.0185, 0.0085, 'ETH', 1, 6, 0.008),
      ...makeRj45Row(12, -0.155, 0.0185, -0.0085, 'ETH', 13, 6, 0.008),
      ...makeSfpRow(4, 0.115, 0.02, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'tplink-er7206',
    name: 'TP-Link Omada ER7206 (Multi-WAN VPN Маршрутизатор)',
    shortName: 'Omada ER7206',
    vendor: 'TP-Link',
    category: 'routers',
    networkLayer: 'L3',
    hasPoe: false,
    visualStyle: 'desktop-switch',
    formFactor: 'shelf',
    uHeight: 1,
    widthMm: 226,
    heightMm: 35,
    depthMm: 131,
    powerW: 12,
    weightKg: 1.1,
    chassisColor: '#1f2937',
    faceplateColor: '#2a3441',
    accentColor: '#14b8a6',
    description: 'Гигабитный Multi-WAN VPN-маршрутизатор Omada ER7206 (1×SFP WAN, 5×1G RJ-45), установка на полку.',
    specs: {
      manufacturer: 'TP-Link (Omada SDN)',
      modelCode: 'ER7206 (TL-ER7206)',
      formFactorText: 'Настольный / на полку 1U (226 мм)',
      layer: 'L3 Multi-WAN VPN',
      portsSummary: '1 × 1G SFP WAN + 5 × 1G RJ-45 (до 4 WAN)',
      forwardingRate: 'IPsec до 291 Мбит/с, NAT до 940 Мбит/с',
      powerSupply: '100–240 В AC (встроенный БП)',
      maxPowerW: '12 Вт',
      dimensionsMm: '226 × 131 × 35 мм',
      weightText: '1.1 кг',
      cooling: 'Пассивное',
      operatingTemp: '0°C … +40°C',
      features: ['Балансировка до 4 провайдеров', 'IPsec / OpenVPN / WireGuard', 'Omada SDN'],
    },
    ports: [
      { id: 'sfp-wan', label: 'SFP WAN', kind: 'sfp', face: 'front', x: -0.075, y: 0 },
      ...makeRj45Row(5, -0.04, 0.022, 0, 'ETH', 1),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.06, y: 0 },
    ],
  },
  // === CCTV NVR (Hikvision / Dahua) ===
  {
    id: 'hikvision-ds7732ni',
    name: 'Hikvision DS-7732NI-M4 (NVR 32 кан., 4 HDD, 2U)',
    shortName: 'Hikvision NVR 32',
    vendor: 'Hikvision',
    category: 'server',
    visualStyle: 'server-2u',
    uHeight: 2,
    depthMm: 400,
    powerW: 65,
    weightKg: 6.5,
    chassisColor: '#181c22',
    faceplateColor: '#21262e',
    accentColor: '#dc2626',
    description: 'Профессиональный IP-видеорегистратор 8K на 32 канала, 4× SATA HDD до 16 ТБ, 2×1G RJ-45.',
    specs: {
      manufacturer: 'Hikvision',
      modelCode: 'DS-7732NI-M4',
      formFactorText: '19" 1.5U / 2U (в комплекте уши)',
      portsSummary: '2 × 1G RJ-45 + 2 × HDMI (8K/4K) + VGA + Audio + Alarm I/O',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '65 Вт (с 4× HDD)',
      dimensionsMm: '445 × 400 × 75 мм',
      weightText: '6.5 кг (с дисками)',
      cooling: 'Активное (малошумные вентиляторы)',
      operatingTemp: '-10°C … +55°C',
      features: ['Входящий поток 320 Мбит/с', '4 отсека SATA до 64 ТБ', 'Аппаратное декодирование H.265+'],
    },
    ports: [
      { id: 'lan-1', label: 'LAN 1', kind: 'rj45', face: 'rear', x: -0.1, y: 0 },
      { id: 'lan-2', label: 'LAN 2', kind: 'rj45', face: 'rear', x: -0.075, y: 0 },
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.155, y: 0 },
    ],
  },
  {
    id: 'dahua-nvr5432',
    name: 'Dahua NVR5432-EI (AI NVR 32 кан., 4 HDD, 2U)',
    shortName: 'Dahua NVR5432',
    vendor: 'Dahua',
    category: 'server',
    visualStyle: 'server-2u',
    uHeight: 2,
    depthMm: 415,
    powerW: 60,
    weightKg: 6.2,
    chassisColor: '#191d24',
    faceplateColor: '#232832',
    accentColor: '#ef4444',
    description: 'Сетевой AI-видеорегистратор Dahua WizSense на 32 канала (384 Мбит/с), 4× SATA HDD, 2×1G RJ-45.',
    specs: {
      manufacturer: 'Dahua Technology',
      modelCode: 'NVR5432-EI',
      formFactorText: '19" 1.5U / 2U',
      portsSummary: '2 × 1G RJ-45 + 2 × HDMI + 2 × VGA + eSATA + Alarm 16/6',
      powerSupply: '100–240 В AC 50/60 Гц',
      maxPowerW: '60 Вт (с 4× HDD)',
      dimensionsMm: '440 × 415 × 76 мм',
      weightText: '6.2 кг (с дисками)',
      cooling: 'Активное',
      operatingTemp: '-10°C … +55°C',
      features: ['WizSense AI (SMD Plus / распознавание лиц / ANPR)', 'Входящий поток 384 Мбит/с', 'RAID 0/1/5/10'],
    },
    ports: [
      { id: 'lan-1', label: 'LAN 1', kind: 'rj45', face: 'rear', x: -0.1, y: 0 },
      { id: 'lan-2', label: 'LAN 2', kind: 'rj45', face: 'rear', x: -0.075, y: 0 },
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.155, y: 0 },
    ],
  },
  // === Branded Enterprise Servers (Dell / HPE) ===
  {
    id: 'dell-r650',
    name: 'Dell PowerEdge R650 (1U, 2×Xeon, 8×2.5", 2×PSU)',
    shortName: 'Dell R650 (1U)',
    vendor: 'Dell',
    category: 'server',
    visualStyle: 'server-1u',
    uHeight: 1,
    depthMm: 758,
    powerW: 520,
    weightKg: 17.5,
    chassisColor: '#181c22',
    faceplateColor: '#252c36',
    accentColor: '#3b82f6',
    description: 'Двухпроцессорный сервер Dell PowerEdge R650 1U (4×1G/10G, 2×SFP28, iDRAC9, 2×Hot-Swap PSU).',
    specs: {
      manufacturer: 'Dell Technologies',
      modelCode: 'PowerEdge R650',
      formFactorText: '19" 1U (телескопические рельсы ReadyRails)',
      portsSummary: '2 × 1G/10G RJ-45 + 2 × 10G/25G SFP28 + 1 × iDRAC9 + 2 × PSU',
      cpuRam: 'До 2× Intel Xeon Scalable Gen3, до 32× DDR4 RDIMM (4 ТБ)',
      powerSupply: '2 × 800/1100 Вт Hot-Swap 80+ Platinum (1+1)',
      maxPowerW: '520 Вт (типовая рабочая)',
      dimensionsMm: '482 × 758 × 42.8 мм',
      weightText: '17.5 кг',
      cooling: 'Активное (8× High-Performance Hot-Swap вентиляторов)',
      operatingTemp: '+10°C … +35°C',
      features: ['iDRAC9 Enterprise', 'PERC H755 аппаратный RAID', 'До 10× 2.5" NVMe/SAS/SATA'],
    },
    ports: [
      { id: 'nic-1', label: 'NIC 1', kind: 'rj45', face: 'rear', x: -0.14, y: 0 },
      { id: 'nic-2', label: 'NIC 2', kind: 'rj45', face: 'rear', x: -0.118, y: 0 },
      { id: 'idrac', label: 'iDRAC9', kind: 'rj45', face: 'rear', x: -0.09, y: 0 },
      { id: 'sfp-1', label: 'SFP28 1', kind: 'sfp', face: 'rear', x: -0.055, y: 0 },
      { id: 'sfp-2', label: 'SFP28 2', kind: 'sfp', face: 'rear', x: -0.03, y: 0 },
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'hpe-dl380-g11',
    name: 'HPE ProLiant DL380 Gen11 (2U, 12×3.5", 2×PSU)',
    shortName: 'HPE DL380 G11',
    vendor: 'HPE',
    category: 'server',
    visualStyle: 'server-2u',
    uHeight: 2,
    depthMm: 745,
    powerW: 680,
    weightKg: 24.5,
    chassisColor: '#1a1f26',
    faceplateColor: '#252d38',
    accentColor: '#10b981',
    description: 'Универсальный корпоративный сервер HPE ProLiant DL380 Gen11 2U (4×RJ-45, 2×SFP+, iLO 6, 2×PSU).',
    specs: {
      manufacturer: 'Hewlett Packard Enterprise',
      modelCode: 'ProLiant DL380 Gen11',
      formFactorText: '19" 2U',
      portsSummary: '4 × 1G/10G RJ-45 + 2 × 10G SFP+ + 1 × iLO 6 + 2 × Flex Slot PSU',
      cpuRam: 'До 2× Intel Xeon Scalable Gen4/Gen5, до 32× DDR5 (8 ТБ)',
      powerSupply: '2 × 1000 Вт HPE Flex Slot Titanium (1+1)',
      maxPowerW: '680 Вт (типовая рабочая)',
      dimensionsMm: '445.4 × 745 × 87.5 мм',
      weightText: '24.5 кг',
      cooling: 'Активное (6× Hot-Swap вентиляторов с резервированием N+1)',
      operatingTemp: '+10°C … +35°C',
      features: ['HPE iLO 6 Silicon Root of Trust', 'До 12× 3.5" LFF или 24× 2.5" SFF', 'PCIe Gen5'],
    },
    ports: [
      { id: 'nic-1', label: 'NIC 1', kind: 'rj45', face: 'rear', x: -0.15, y: -0.01 },
      { id: 'nic-2', label: 'NIC 2', kind: 'rj45', face: 'rear', x: -0.128, y: -0.01 },
      { id: 'nic-3', label: 'NIC 3', kind: 'rj45', face: 'rear', x: -0.106, y: -0.01 },
      { id: 'nic-4', label: 'NIC 4', kind: 'rj45', face: 'rear', x: -0.084, y: -0.01 },
      { id: 'ilo', label: 'iLO 6', kind: 'rj45', face: 'rear', x: -0.056, y: -0.01 },
      { id: 'sfp-1', label: 'SFP+ 1', kind: 'sfp', face: 'rear', x: -0.024, y: -0.01 },
      { id: 'sfp-2', label: 'SFP+ 2', kind: 'sfp', face: 'rear', x: 0.0, y: -0.01 },
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  // === APC Smart-UPS (Rackmount & Floor Tower on Wheels) ===
  {
    id: 'apc-srt-2200-rm',
    name: 'APC Smart-UPS SRT 2200VA RM 2U',
    shortName: 'APC SRT 2200',
    vendor: 'APC',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 584,
    powerW: 1980,
    weightKg: 25.0,
    chassisColor: '#16191f',
    faceplateColor: '#1f242d',
    accentColor: '#22c55e',
    description: 'Онлайн ИБП с двойным преобразованием APC Smart-UPS SRT 2200 ВА / 1980 Вт (2U, 6×C13 + SNMP).',
    specs: {
      manufacturer: 'APC by Schneider Electric',
      modelCode: 'SRT2200RMXLI',
      formFactorText: '19" 2U (Rack/Tower)',
      portsSummary: '6 × IEC C13 + 2 × IEC C19 + SmartSlot (SNMP) + USB + EPO',
      powerSupply: '230 В AC (вход C20, чистый синус, Online)',
      maxPowerW: '2200 ВА / 1980 Вт',
      dimensionsMm: '432 × 584 × 85 мм',
      weightText: '25.0 кг',
      cooling: 'Активное (регулируемый вентилятор)',
      operatingTemp: '0°C … +40°C',
      features: ['Двойное преобразование Online', 'Цветной графический ЖК-дисплей', 'Подключение доп. батарей SRT72RMBP'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.115, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.08, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: -0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.115, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.08, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.03, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'apc-srt-3000-rm',
    name: 'APC Smart-UPS SRT 3000VA RM 2U',
    shortName: 'APC SRT 3000',
    vendor: 'APC',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 635,
    powerW: 2700,
    weightKg: 31.3,
    chassisColor: '#16191f',
    faceplateColor: '#1f242d',
    accentColor: '#22c55e',
    description: 'Онлайн ИБП APC Smart-UPS SRT 3000 ВА / 2700 Вт (2U, 8×C13 + SNMP).',
    specs: {
      manufacturer: 'APC by Schneider Electric',
      modelCode: 'SRT3000RMXLI',
      formFactorText: '19" 2U',
      portsSummary: '8 × IEC C13 + 2 × IEC C19 + SmartSlot (SNMP) + EPO',
      powerSupply: '230 В AC (Online двойное преобразование)',
      maxPowerW: '3000 ВА / 2700 Вт',
      dimensionsMm: '432 × 635 × 85 мм',
      weightText: '31.3 кг',
      cooling: 'Активное',
      operatingTemp: '0°C … +40°C',
      features: ['КПД до 92% / Green Mode до 97%', 'Нулевое время переключения', 'Масштабируемая автономия (EBM)'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: 0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: -0.014 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: -0.014 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.04, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'apc-srt-6000-tower',
    name: 'APC Smart-UPS SRT 6000VA Tower (На колёсиках)',
    shortName: 'APC SRT 6000W',
    vendor: 'APC',
    category: 'power',
    visualStyle: 'ups-tower',
    formFactor: 'tower',
    hasWheels: true,
    uHeight: 10,
    widthMm: 195,
    heightMm: 455,
    depthMm: 690,
    powerW: 5400,
    weightKg: 60.0,
    chassisColor: '#16191f',
    faceplateColor: '#212731',
    accentColor: '#22c55e',
    description: 'Напольный башенный онлайн-ИБП на колёсиках APC Smart-UPS SRT 6000 ВА / 5400 Вт (ставится на пол рядом со шкафом).',
    specs: {
      manufacturer: 'APC by Schneider Electric',
      modelCode: 'SRT6KXLI (Tower)',
      formFactorText: 'Напольный башенный (на роликовых колёсах)',
      portsSummary: '6 × IEC C13 + 4 × IEC C19 + Клеммы + NMC SNMP',
      powerSupply: '230 В AC (Online, чистый синус)',
      maxPowerW: '6000 ВА / 5400 Вт',
      dimensionsMm: '195 × 690 × 455 мм',
      weightText: '60.0 кг',
      cooling: 'Активное (2 мощных вытяжных вентилятора)',
      operatingTemp: '0°C … +40°C',
      features: ['Установка на пол рядом со шкафом', 'Встроенная сетевая карта NMC3', 'Байпас и горячая замена АКБ'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.045, y: 0.09 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.09 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: 0.045, y: 0.09 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.045, y: 0.04 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.04 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: 0.045, y: 0.04 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.045, y: -0.01 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: -0.01 },
      { id: 'snmp', label: 'NMC SNMP', kind: 'rj45', face: 'rear', x: 0.045, y: -0.01 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.0, y: -0.09 },
    ],
  },
  // === Ippon (Rackmount & Tower) ===
  {
    id: 'ippon-innova-rt-2000',
    name: 'Ippon Innova RT II 2000 (2000ВА / 1800Вт, 2U)',
    shortName: 'Ippon RT 2000',
    vendor: 'Ippon',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 510,
    powerW: 1800,
    weightKg: 20.6,
    chassisColor: '#181c24',
    faceplateColor: '#232934',
    accentColor: '#f97316',
    description: 'Стоечный онлайн ИБП Ippon Innova RT II 2000 ВА / 1800 Вт (2U, 8×C13, поворотный ЖК-экран).',
    specs: {
      manufacturer: 'Ippon',
      modelCode: 'Innova RT II 2000',
      formFactorText: '19" 2U (Rack/Tower)',
      portsSummary: '8 × IEC C13 + USB + RS-232 + слот SNMP + EPO',
      powerSupply: '220/230 В AC (Online двойное преобразование)',
      maxPowerW: '2000 ВА / 1800 Вт (PF 0.9)',
      dimensionsMm: '438 × 510 × 88 мм',
      weightText: '20.6 кг',
      cooling: 'Активное (интеллектуальное)',
      operatingTemp: '0°C … +40°C',
      features: ['Двойное преобразование (Online)', 'Управляемые сегменты нагрузки', 'Поворотный ЖК-экран'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: 0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: -0.014 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: -0.014 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.04, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'ippon-innova-rt-3000',
    name: 'Ippon Innova RT II 3000 (3000ВА / 2700Вт, 2U)',
    shortName: 'Ippon RT 3000',
    vendor: 'Ippon',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 630,
    powerW: 2700,
    weightKg: 27.5,
    chassisColor: '#181c24',
    faceplateColor: '#232934',
    accentColor: '#f97316',
    description: 'Стоечный онлайн ИБП Ippon Innova RT II 3000 ВА / 2700 Вт (2U, 8×C13 + C19).',
    specs: {
      manufacturer: 'Ippon',
      modelCode: 'Innova RT II 3000',
      formFactorText: '19" 2U',
      portsSummary: '8 × IEC C13 + 1 × IEC C19 + SNMP-слот + EPO',
      powerSupply: '220/230 В AC (Online)',
      maxPowerW: '3000 ВА / 2700 Вт',
      dimensionsMm: '438 × 630 × 88 мм',
      weightText: '27.5 кг',
      cooling: 'Активное',
      operatingTemp: '0°C … +40°C',
      features: ['Чистая синусоида', 'Подключение внешних батарейных модулей', 'Эко-режим КПД 96%'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: 0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: -0.014 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: -0.014 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.04, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'ippon-innova-g2-3000-tower',
    name: 'Ippon Innova G2 3000 Tower (Напольный)',
    shortName: 'Ippon G2 3000T',
    vendor: 'Ippon',
    category: 'power',
    visualStyle: 'ups-tower',
    formFactor: 'tower',
    hasWheels: false,
    uHeight: 8,
    widthMm: 190,
    heightMm: 340,
    depthMm: 430,
    powerW: 2700,
    weightKg: 27.6,
    chassisColor: '#191d26',
    faceplateColor: '#252c38',
    accentColor: '#f97316',
    description: 'Напольный башенный онлайн-ИБП Ippon Innova G2 3000 ВА / 2700 Вт (ставится на пол рядом со шкафом).',
    specs: {
      manufacturer: 'Ippon',
      modelCode: 'Innova G2 3000',
      formFactorText: 'Напольный башенный (Tower)',
      portsSummary: '6 × IEC C13 + USB + RS-232 + SNMP-слот',
      powerSupply: '220/230 В AC (Online)',
      maxPowerW: '3000 ВА / 2700 Вт',
      dimensionsMm: '190 × 430 × 340 мм',
      weightText: '27.6 кг',
      cooling: 'Активное',
      operatingTemp: '0°C … +40°C',
      features: ['Компактный башенный корпус', 'Встроенные 6× АКБ 12В 9Ач', 'ЖК-индикация нагрузки и заряда'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.04, y: 0.07 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.07 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: 0.04, y: 0.07 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.04, y: 0.02 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.02 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: 0.04, y: 0.02 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: -0.03, y: -0.04 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.03, y: -0.06 },
    ],
  },
  // === Бастион (SKAT-UPS Rackmount & Industrial Rolling Tower) ===
  {
    id: 'bastion-skat-1000-rack',
    name: 'Бастион SKAT-UPS 1000 RACK (2U)',
    shortName: 'SKAT-UPS 1000',
    vendor: 'Бастион',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 430,
    powerW: 900,
    weightKg: 14.2,
    chassisColor: '#1b2028',
    faceplateColor: '#242c37',
    accentColor: '#3b82f6',
    description: 'Стоечный онлайн-ИБП Бастион SKAT-UPS 1000 ВА / 900 Вт (2U, 6×C13, широкий входной диапазон).',
    specs: {
      manufacturer: 'ПО «Бастион»',
      modelCode: 'SKAT-UPS 1000 RACK',
      formFactorText: '19" 2U',
      portsSummary: '6 × IEC C13 + USB + RS-232 + слот SNMP',
      powerSupply: '110–300 В AC (Online, чистый синус)',
      maxPowerW: '1000 ВА / 900 Вт',
      dimensionsMm: '440 × 430 × 86.5 мм',
      weightText: '14.2 кг',
      cooling: 'Активное (малошумное)',
      operatingTemp: '0°C … +40°C',
      features: ['Российское производство', 'Умный заряд внешних АКБ', 'Автоматический байпас'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.115, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.08, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.15, y: -0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.115, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.08, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.03, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'bastion-skat-3000-rack',
    name: 'Бастион SKAT-UPS 3000 RACK (2U)',
    shortName: 'SKAT-UPS 3000',
    vendor: 'Бастион',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 610,
    powerW: 2700,
    weightKg: 27.4,
    chassisColor: '#1b2028',
    faceplateColor: '#242c37',
    accentColor: '#3b82f6',
    description: 'Стоечный онлайн-ИБП Бастион SKAT-UPS 3000 ВА / 2700 Вт (2U, 8×C13, двойное преобразование).',
    specs: {
      manufacturer: 'ПО «Бастион»',
      modelCode: 'SKAT-UPS 3000 RACK',
      formFactorText: '19" 2U',
      portsSummary: '8 × IEC C13 + SNMP-слот + EPO',
      powerSupply: '110–300 В AC (Online)',
      maxPowerW: '3000 ВА / 2700 Вт',
      dimensionsMm: '440 × 610 × 86.5 мм',
      weightText: '27.4 кг',
      cooling: 'Активное',
      operatingTemp: '0°C … +40°C',
      features: ['Коэффициент мощности 0.9', 'Подключение внешних батарейных кабинетов', 'Защита от глубокого разряда'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: 0.014 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: 0.014 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: 0.014 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: 0.014 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: -0.16, y: -0.014 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: -0.125, y: -0.014 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.09, y: -0.014 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: -0.055, y: -0.014 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.04, y: 0 },
      { id: 'pwr-in', label: 'IN 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'bastion-skat-10000-tower',
    name: 'Бастион SKAT-UPS 10000 Tower (На колёсиках)',
    shortName: 'SKAT 10kVA Roll',
    vendor: 'Бастион',
    category: 'power',
    visualStyle: 'ups-tower',
    formFactor: 'tower',
    hasWheels: true,
    uHeight: 15,
    widthMm: 260,
    heightMm: 690,
    depthMm: 620,
    powerW: 9000,
    weightKg: 78.0,
    chassisColor: '#1b2028',
    faceplateColor: '#252d3a',
    accentColor: '#3b82f6',
    description: 'Промышленный передвижной онлайн-ИБП на колёсиках Бастион SKAT-UPS 10 000 ВА / 9 000 Вт (ставится на пол рядом со шкафом).',
    specs: {
      manufacturer: 'ПО «Бастион»',
      modelCode: 'SKAT-UPS 10000/6000 (Tower)',
      formFactorText: 'Напольный шкафной на роликовых колёсах',
      portsSummary: '8 × IEC C13 + силовые клеммы + SNMP + EPO',
      powerSupply: '220/380 В AC (Online двойное преобразование)',
      maxPowerW: '10 000 ВА / 9 000 Вт',
      dimensionsMm: '260 × 620 × 690 мм',
      weightText: '78.0 кг',
      cooling: 'Активное (принудительный туннельный обдув)',
      operatingTemp: '0°C … +40°C',
      features: ['Передвижное исполнение на 4 роликах со стопорами', 'Сервисный байпас', 'Защита целой серверной стойки'],
    },
    ports: [
      { id: 'out-1', label: 'OUT 1 (C13)', kind: 'power-c13', face: 'rear', x: -0.06, y: 0.16 },
      { id: 'out-2', label: 'OUT 2 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.16 },
      { id: 'out-3', label: 'OUT 3 (C13)', kind: 'power-c13', face: 'rear', x: 0.06, y: 0.16 },
      { id: 'out-4', label: 'OUT 4 (C13)', kind: 'power-c13', face: 'rear', x: -0.06, y: 0.1 },
      { id: 'out-5', label: 'OUT 5 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.1 },
      { id: 'out-6', label: 'OUT 6 (C13)', kind: 'power-c13', face: 'rear', x: 0.06, y: 0.1 },
      { id: 'out-7', label: 'OUT 7 (C13)', kind: 'power-c13', face: 'rear', x: -0.06, y: 0.04 },
      { id: 'out-8', label: 'OUT 8 (C13)', kind: 'power-c13', face: 'rear', x: 0.0, y: 0.04 },
      { id: 'snmp', label: 'SNMP', kind: 'rj45', face: 'rear', x: 0.06, y: 0.04 },
      { id: 'pwr-in', label: 'IN 220/380V', kind: 'power-c14', face: 'rear', x: 0.0, y: -0.14 },
    ],
  },
];

export const DEVICE_CATALOG_MAP: Record<string, DeviceTemplate> = Object.fromEntries(
  DEVICE_CATALOG.map((item) => [item.id, item])
);

const CUSTOM_STORAGE_KEY = 'rackforge-custom-templates';

function loadStoredCustomTemplates(): DeviceTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is DeviceTemplate => Boolean(t?.id && t?.name && Array.isArray(t?.ports)));
  } catch {
    return [];
  }
}

function persistCustomTemplates(list: DeviceTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

let customTemplatesList: DeviceTemplate[] = loadStoredCustomTemplates();

function syncCustomIntoCatalogMap() {
  for (const key of Object.keys(DEVICE_CATALOG_MAP)) {
    if (DEVICE_CATALOG_MAP[key]?.isCustom) {
      delete DEVICE_CATALOG_MAP[key];
    }
  }
  for (const tpl of customTemplatesList) {
    DEVICE_CATALOG_MAP[tpl.id] = tpl;
  }
}
syncCustomIntoCatalogMap();

export function getCustomTemplates(): DeviceTemplate[] {
  return [...customTemplatesList];
}

export function getAllDeviceTemplates(): DeviceTemplate[] {
  return [...DEVICE_CATALOG, ...customTemplatesList];
}

export function registerCustomTemplate(tpl: DeviceTemplate): DeviceTemplate[] {
  const stamped: DeviceTemplate = { ...tpl, isCustom: true };
  const idx = customTemplatesList.findIndex((item) => item.id === stamped.id);
  if (idx >= 0) {
    customTemplatesList = [
      ...customTemplatesList.slice(0, idx),
      stamped,
      ...customTemplatesList.slice(idx + 1),
    ];
  } else {
    customTemplatesList = [...customTemplatesList, stamped];
  }
  syncCustomIntoCatalogMap();
  persistCustomTemplates(customTemplatesList);
  return getCustomTemplates();
}

export function unregisterCustomTemplate(id: string): DeviceTemplate[] {
  customTemplatesList = customTemplatesList.filter((item) => item.id !== id);
  syncCustomIntoCatalogMap();
  persistCustomTemplates(customTemplatesList);
  return getCustomTemplates();
}

export function mergeCustomTemplates(incoming: DeviceTemplate[]): DeviceTemplate[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return getCustomTemplates();
  const map = new Map<string, DeviceTemplate>();
  for (const t of customTemplatesList) map.set(t.id, t);
  for (const t of incoming) {
    if (t?.id && t?.name && Array.isArray(t.ports)) {
      map.set(t.id, { ...t, isCustom: true });
    }
  }
  customTemplatesList = Array.from(map.values());
  syncCustomIntoCatalogMap();
  persistCustomTemplates(customTemplatesList);
  return getCustomTemplates();
}

export interface CustomPortLayoutInput {
  formFactor: 'rack' | 'shelf';
  widthMm: number;
  uHeight: number;
  rj45Count: number;
  rj45Face: 'front' | 'rear';
  sfpCount: number;
  lcCount: number;
  hasConsole: boolean;
  c14Count: number;
  c13Count: number;
}

/** Auto-generates clean, non-overlapping 3D/2D port coordinates for custom user models */
export function buildCustomDevicePorts(cfg: CustomPortLayoutInput): PortSpec[] {
  const ports: PortSpec[] = [];
  const usableW =
    cfg.formFactor === 'shelf'
      ? Math.max(0.06, (cfg.widthMm - 22) / 1000)
      : 0.37;
  const leftEdge = -usableW / 2;

  // Front console port
  let frontCursorX = leftEdge + 0.012;
  if (cfg.hasConsole) {
    ports.push({
      id: 'console',
      label: 'Console',
      kind: 'console',
      face: 'front',
      x: frontCursorX,
      y: 0,
    });
    frontCursorX += 0.022;
  }

  // RJ-45 ports (1 row if <= 12 or compact shelf, 2 rows if > 12)
  const rjCount = Math.max(0, Math.min(48, Math.round(cfg.rj45Count)));
  if (rjCount > 0) {
    const dualRow = rjCount > 12 && cfg.formFactor === 'rack';
    const cols = dualRow ? Math.ceil(rjCount / 2) : rjCount;
    const maxSpan =
      cfg.rj45Face === 'front'
        ? Math.max(0.05, usableW * (cfg.sfpCount > 0 || cfg.lcCount > 0 ? 0.68 : 0.88))
        : Math.max(0.05, usableW * 0.62);
    const spacing = Math.min(0.0165, maxSpan / Math.max(1, cols));
    const startX = cfg.rj45Face === 'front' ? frontCursorX + 0.008 : leftEdge + 0.022;

    if (dualRow) {
      for (let col = 0; col < cols; col++) {
        const x = startX + col * spacing;
        const nTop = col * 2 + 1;
        const nBot = col * 2 + 2;
        if (nTop <= rjCount) {
          ports.push({
            id: `eth-${nTop}`,
            label: `ETH ${nTop}`,
            kind: 'rj45',
            face: cfg.rj45Face,
            x,
            y: 0.0082,
          });
        }
        if (nBot <= rjCount) {
          ports.push({
            id: `eth-${nBot}`,
            label: `ETH ${nBot}`,
            kind: 'rj45',
            face: cfg.rj45Face,
            x,
            y: -0.0082,
          });
        }
      }
      if (cfg.rj45Face === 'front') frontCursorX = startX + cols * spacing + 0.014;
    } else {
      for (let i = 0; i < rjCount; i++) {
        ports.push({
          id: `eth-${i + 1}`,
          label: `ETH ${i + 1}`,
          kind: 'rj45',
          face: cfg.rj45Face,
          x: startX + i * spacing,
          y: 0,
        });
      }
      if (cfg.rj45Face === 'front') frontCursorX = startX + rjCount * spacing + 0.014;
    }
  }

  // SFP / SFP+ ports on front right
  const sfpCount = Math.max(0, Math.min(16, Math.round(cfg.sfpCount)));
  if (sfpCount > 0) {
    const dualSfp = sfpCount > 6 && cfg.formFactor === 'rack';
    const cols = dualSfp ? Math.ceil(sfpCount / 2) : sfpCount;
    const availW = Math.max(0.04, usableW / 2 - frontCursorX - 0.01);
    const step = Math.min(0.02, availW / Math.max(1, cols));
    const startX = Math.min(frontCursorX + 0.004, usableW / 2 - cols * step - 0.008);
    if (dualSfp) {
      for (let c = 0; c < cols; c++) {
        const x = startX + c * step;
        const n1 = c * 2 + 1;
        const n2 = c * 2 + 2;
        if (n1 <= sfpCount) {
          ports.push({ id: `sfp-${n1}`, label: `SFP ${n1}`, kind: 'sfp', face: 'front', x, y: 0.0082 });
        }
        if (n2 <= sfpCount) {
          ports.push({ id: `sfp-${n2}`, label: `SFP ${n2}`, kind: 'sfp', face: 'front', x, y: -0.0082 });
        }
      }
    } else {
      for (let i = 0; i < sfpCount; i++) {
        ports.push({
          id: `sfp-${i + 1}`,
          label: `SFP ${i + 1}`,
          kind: 'sfp',
          face: 'front',
          x: startX + i * step,
          y: 0,
        });
      }
    }
    frontCursorX = startX + cols * step + 0.012;
  }

  // Fiber LC Duplex ports
  const lcCount = Math.max(0, Math.min(12, Math.round(cfg.lcCount)));
  if (lcCount > 0) {
    const step = Math.min(0.022, (usableW * 0.85) / Math.max(1, lcCount));
    const startX = Math.min(frontCursorX, -((lcCount - 1) * step) / 2);
    for (let i = 0; i < lcCount; i++) {
      ports.push({
        id: `lc-${i + 1}`,
        label: `LC ${i + 1}`,
        kind: 'fiber-lc',
        face: 'front',
        x: startX + i * step,
        y: 0,
      });
    }
  }

  // C13 Power outlets (front for PDU-like custom items)
  const c13Count = Math.max(0, Math.min(8, Math.round(cfg.c13Count)));
  if (c13Count > 0) {
    const step = Math.min(0.036, (usableW * 0.82) / Math.max(1, c13Count));
    const startX = -((c13Count - 1) * step) / 2;
    for (let i = 0; i < c13Count; i++) {
      ports.push({
        id: `c13-${i + 1}`,
        label: `OUT ${i + 1}`,
        kind: 'power-c13',
        face: 'front',
        x: startX + i * step,
        y: 0,
      });
    }
  }

  // Rear C14 Power inlets (1 or 2)
  const c14Count = Math.max(0, Math.min(2, Math.round(cfg.c14Count)));
  if (c14Count === 1) {
    ports.push({
      id: 'pwr-in',
      label: 'AC 220V',
      kind: 'power-c14',
      face: 'rear',
      x: cfg.formFactor === 'shelf' ? usableW * 0.3 : 0.16,
      y: 0,
    });
  } else if (c14Count === 2) {
    ports.push(
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 }
    );
  }

  return ports;
}

/**
 * Resolves the effective DeviceTemplate for any placed device.
 * For configurable servers ('custom-server'), synthesizes exact uHeight, depth,
 * power/weight, specs, and rear RJ45/PSU port layout dynamically from device.serverConfig.
 */
export function resolveDeviceTemplate(device: PlacedDevice): DeviceTemplate | null {
  const base = DEVICE_CATALOG_MAP[device.templateId];
  if (!base) return null;
  if (base.visualStyle !== 'custom-server' || !device.serverConfig) {
    return base;
  }

  const cfg = device.serverConfig;
  const rjCount = Math.max(1, Math.min(10, Math.round(cfg.rj45Count)));
  const psuCount = cfg.psuCount === 1 ? 1 : 2;
  const activeDrives = cfg.drivesGb
    .slice(0, cfg.bayCount)
    .filter((gb) => gb > 0).length;
  const totalGb = getTotalServerStorageGb(cfg);

  const ports: PortSpec[] = [];
  if (rjCount <= 6 || cfg.uHeight === 1) {
    const spacing = rjCount > 7 ? 0.0175 : 0.0205;
    const startX = -0.175;
    for (let i = 0; i < rjCount; i++) {
      ports.push({
        id: `lan-${i + 1}`,
        label: `LAN ${i + 1}`,
        kind: 'rj45',
        face: 'rear',
        x: startX + i * spacing,
        y: cfg.uHeight > 1 ? -0.01 : 0,
      });
    }
  } else {
    const topCols = Math.ceil(rjCount / 2);
    const botCols = rjCount - topCols;
    const spacing = 0.022;
    const startX = -0.165;
    for (let i = 0; i < topCols; i++) {
      ports.push({
        id: `lan-${i + 1}`,
        label: `LAN ${i + 1}`,
        kind: 'rj45',
        face: 'rear',
        x: startX + i * spacing,
        y: 0.01,
      });
    }
    for (let i = 0; i < botCols; i++) {
      ports.push({
        id: `lan-${topCols + i + 1}`,
        label: `LAN ${topCols + i + 1}`,
        kind: 'rj45',
        face: 'rear',
        x: startX + i * spacing,
        y: -0.012,
      });
    }
  }

  if (psuCount === 1) {
    ports.push({ id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 });
  } else {
    ports.push(
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 }
    );
  }

  const powerW = Math.round(150 + cfg.uHeight * 65 + activeDrives * 10);
  const weightKg = Number((7 + cfg.uHeight * 4.2 + activeDrives * 0.65).toFixed(1));
  const storageSummary = totalGb > 0 ? formatDriveGb(totalGb) : 'без дисков';

  return {
    ...base,
    name: `Сервер ${cfg.uHeight}U (${cfg.bayCount} отс., ${storageSummary}, ${rjCount}×RJ45)`,
    uHeight: cfg.uHeight,
    depthMm: cfg.depthMm,
    powerW,
    weightKg,
    specs: {
      ...(base.specs ?? {
        manufacturer: 'Конфигурируемая платформа',
        modelCode: `SRV-CUSTOM-${cfg.uHeight}U`,
        formFactorText: `19" ${cfg.uHeight}U`,
        portsSummary: '',
        powerSupply: '',
        maxPowerW: '',
        dimensionsMm: '',
        weightText: '',
        cooling: 'Активное',
        operatingTemp: '+10°C … +35°C',
      }),
      modelCode: `SRV-CUSTOM-${cfg.uHeight}U`,
      formFactorText: `19" ${cfg.uHeight}U (глубина ${cfg.depthMm} мм)`,
      portsSummary: `${rjCount} × RJ-45 + ${psuCount} × PSU (C14) + ${cfg.bayCount} кареток (${storageSummary})`,
      powerSupply: `${psuCount} × Hot-Swap PSU AC 100–240 В`,
      maxPowerW: `${powerW} Вт (расчётная)`,
      dimensionsMm: `442 × ${cfg.depthMm} × ${Math.round(cfg.uHeight * 44.45)} мм`,
      weightText: `${weightKg} кг (${activeDrives} дисков установлено)`,
    },
    ports,
  };
}

export const CATEGORY_LABELS: Record<DeviceTemplate['category'], string> = {
  switches: 'Коммутаторы',
  routers: 'Маршрутизаторы',
  patching: 'Патч-панели и оптика',
  server: 'Серверы',
  power: 'Электропитание',
  accessory: 'Оснастка',
};

export const VENDOR_ORDER: DeviceTemplate['vendor'][] = [
  'D-Link',
  'MikroTik',
  'Eltex',
  'Cisco',
  'Huawei',
  'TP-Link',
  'APC',
  'Ippon',
  'Бастион',
  'Dell',
  'HPE',
  'Hikvision',
  'Dahua',
  'ЦМО',
  'Своя',
  'Generic',
];

export const VENDOR_LABELS: Record<DeviceTemplate['vendor'], string> = {
  'D-Link': 'D-Link',
  MikroTik: 'MikroTik',
  Eltex: 'Eltex (Элтекс)',
  Cisco: 'Cisco',
  Huawei: 'Huawei',
  'TP-Link': 'TP-Link Omada',
  APC: 'APC by Schneider Electric',
  Ippon: 'Ippon',
  Бастион: 'Бастион (SKAT-UPS)',
  Dell: 'Dell PowerEdge',
  HPE: 'HPE ProLiant',
  Hikvision: 'Hikvision (NVR)',
  Dahua: 'Dahua (NVR)',
  ЦМО: 'ЦМО',
  Своя: 'Пользовательские модели',
  Generic: 'Универсальные / Базовые',
};

export const CABLE_COLOR_PRESETS: Record<'utp' | 'fiber' | 'power', { hex: string; name: string }[]> = {
  utp: [
    { hex: '#38bdf8', name: 'Голубой (LAN)' },
    { hex: '#22c55e', name: 'Зеленый (PoE / СКУД)' },
    { hex: '#f97316', name: 'Оранжевый (WAN / Uplink)' },
    { hex: '#eab308', name: 'Желтый (IP-камеры)' },
    { hex: '#a855f7', name: 'Фиолетовый (VoIP / SIP)' },
    { hex: '#e2e8f0', name: 'Серый (Служебный)' },
    { hex: '#ef4444', name: 'Красный (Критичный)' },
  ],
  fiber: [
    { hex: '#facc15', name: 'Желтый (Singlemode OS2)' },
    { hex: '#06b6d4', name: 'Бирюзовый (Multimode OM3/OM4)' },
    { hex: '#ec4899', name: 'Малиновый (OM4 Violet)' },
  ],
  power: [
    { hex: '#1e293b', name: 'Черный (Основной ввод)' },
    { hex: '#dc2626', name: 'Красный (Резервный ввод B)' },
    { hex: '#f59e0b', name: 'Янтарный (Линия ИБП)' },
  ],
};
