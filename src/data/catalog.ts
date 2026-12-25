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

function makeDualRow48(): PortSpec[] {
  const ports: PortSpec[] = [];
  const spacing = 0.0132;
  const startX = -0.178;
  for (let col = 0; col < 24; col++) {
    const groupGap = Math.floor(col / 12) * 0.012;
    const x = startX + col * spacing + groupGap;
    // Odd ports top row, even ports bottom row (standard 48-port switch numbering)
    const topNum = col * 2 + 1;
    const botNum = col * 2 + 2;
    ports.push(
      { id: `eth-${topNum}`, label: `ETH ${topNum}`, kind: 'rj45', face: 'front', x, y: 0.0085 },
      { id: `eth-${botNum}`, label: `ETH ${botNum}`, kind: 'rj45', face: 'front', x, y: -0.0085 }
    );
  }
  return ports;
}

export const DEVICE_CATALOG: DeviceTemplate[] = [
  {
    id: 'switch-8-poe',
    name: 'Коммутатор PoE 8p + 2 SFP',
    shortName: 'SW 8p PoE',
    category: 'network',
    visualStyle: 'switch-8',
    uHeight: 1,
    depthMm: 210,
    powerW: 130,
    weightKg: 2.2,
    chassisColor: '#1f252e',
    faceplateColor: '#272f3a',
    accentColor: '#3b82f6',
    description: 'Управляемый L2 PoE-коммутатор на 8 портов 1G RJ45 + 2 аплинка SFP.',
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.155, y: 0 },
      ...makeRj45Row(8, -0.085, 0.0175, 0, 'PoE', 1, 4, 0.01),
      ...makeSfpRow(2, 0.095, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'switch-16-poe',
    name: 'Коммутатор PoE 16p + 2 SFP',
    shortName: 'SW 16p PoE',
    category: 'network',
    visualStyle: 'switch-16',
    uHeight: 1,
    depthMm: 260,
    powerW: 250,
    weightKg: 3.1,
    chassisColor: '#1e242d',
    faceplateColor: '#252d38',
    accentColor: '#3b82f6',
    description: 'PoE+ коммутатор на 16 портов 1G для домофонии, камер и точек доступа.',
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.185, y: 0 },
      ...makeRj45Row(16, -0.145, 0.016, 0, 'PoE', 1, 8, 0.012),
      ...makeSfpRow(2, 0.145, 0.022, 0, 'SFP'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.165, y: 0 },
    ],
  },
  {
    id: 'switch-24-poe',
    name: 'Коммутатор PoE 24p + 4 SFP+',
    shortName: 'SW 24p PoE',
    category: 'network',
    visualStyle: 'switch-24',
    uHeight: 1,
    depthMm: 330,
    powerW: 380,
    weightKg: 4.3,
    chassisColor: '#1b212a',
    faceplateColor: '#242c37',
    accentColor: '#2563eb',
    description: 'Стоечный 24-портовый гигабитный PoE+ коммутатор с 4 слотами SFP+ 10G.',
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
    name: 'Коммутатор PoE 48p + 4 SFP+',
    shortName: 'SW 48p PoE',
    category: 'network',
    visualStyle: 'switch-48',
    uHeight: 1,
    depthMm: 420,
    powerW: 740,
    weightKg: 5.9,
    chassisColor: '#181e27',
    faceplateColor: '#202833',
    accentColor: '#1d4ed8',
    description: 'Высокоплотный 48-портовый PoE-коммутатор ядра/доступа с резервным БП.',
    ports: [
      ...makeDualRow48(),
      ...makeSfpRow(2, 0.162, 0.019, 0.0085, 'SFP+'),
      ...makeSfpRow(2, 0.162, 0.019, -0.0085, 'SFP+B'),
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.14, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.18, y: 0 },
    ],
  },
  {
    id: 'router-1u',
    name: 'Маршрутизатор 1U (2 WAN + 8 LAN + 2 SFP)',
    shortName: 'Router 1U',
    category: 'network',
    visualStyle: 'router',
    uHeight: 1,
    depthMm: 270,
    powerW: 65,
    weightKg: 2.8,
    chassisColor: '#252a33',
    faceplateColor: '#313844',
    accentColor: '#0ea5e9',
    description: 'Пограничный маршрутизатор / VPN-шлюз 1U с двумя WAN и оптическими аплинками.',
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.175, y: 0 },
      ...makeRj45Row(2, -0.125, 0.019, 0, 'WAN', 1),
      ...makeRj45Row(8, -0.06, 0.018, 0, 'LAN', 1, 4, 0.01),
      ...makeSfpRow(2, 0.125, 0.022, 0, 'SFP+'),
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0.16, y: 0 },
    ],
  },
  {
    id: 'patch-24',
    name: 'Патч-панель 24p Cat6 (1U)',
    shortName: 'Patch 24p',
    category: 'network',
    visualStyle: 'patch-panel',
    uHeight: 1,
    depthMm: 120,
    powerW: 0,
    weightKg: 1.1,
    chassisColor: '#16191f',
    faceplateColor: '#191d24',
    accentColor: '#94a3b8',
    description: '24-портовая наборная патч-панель RJ45 Cat6 с нумерацией портов.',
    ports: makeRj45Row(24, -0.193, 0.0156, 0, 'PP', 1, 6, 0.009),
  },
  {
    id: 'odf-1u',
    name: 'Оптический кросс ODF 1U (12 LC Duplex)',
    shortName: 'ODF 12 LC',
    category: 'network',
    visualStyle: 'odf',
    uHeight: 1,
    depthMm: 240,
    powerW: 0,
    weightKg: 2.3,
    chassisColor: '#22262e',
    faceplateColor: '#2b303a',
    accentColor: '#eab308',
    description: 'Выдвижной оптический кросс 1U на 12 дуплексных адаптеров LC (24 волокна).',
    ports: Array.from({ length: 12 }, (_, i) => ({
      id: `lc-${i + 1}`,
      label: `LC ${i + 1}`,
      kind: 'fiber-lc',
      face: 'front',
      x: -0.145 + i * 0.024 + Math.floor(i / 6) * 0.014,
      y: 0,
    })),
  },

  // === MikroTik 19" Rackmount Series (Xcom-shop catalog) ===
  {
    id: 'mt-crs328-24p',
    name: 'MikroTik CRS328-24P-4S+RM (24 PoE + 4 SFP+)',
    shortName: 'MT CRS328-24P',
    category: 'mikrotik',
    visualStyle: 'mikrotik-switch',
    uHeight: 1,
    depthMm: 300,
    powerW: 494,
    weightKg: 3.9,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#1d4ed8',
    description: 'Управляемый L2/L3 PoE+ коммутатор MikroTik: 24x 1G PoE (450 Вт), 4x 10G SFP+, Console.',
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
    name: 'MikroTik CRS326-24G-2S+RM (24G + 2 SFP+)',
    shortName: 'MT CRS326-24G',
    category: 'mikrotik',
    visualStyle: 'mikrotik-switch',
    uHeight: 1,
    depthMm: 144,
    powerW: 24,
    weightKg: 1.6,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0284c7',
    description: 'Компактный 1U коммутатор MikroTik (глубина 144 мм): 24x 1G RJ45, 2x 10G SFP+, Console.',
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
    name: 'MikroTik CRS317-1G-16S+RM (16 SFP+ 10G)',
    shortName: 'MT CRS317-16S+',
    category: 'mikrotik',
    visualStyle: 'mikrotik-sfp',
    uHeight: 1,
    depthMm: 224,
    powerW: 44,
    weightKg: 2.5,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0f766e',
    description: 'Оптический коммутатор агрегации MikroTik: 16x 10G SFP+, 1x 1G MGMT, 2x БП сзади.',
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
    name: 'MikroTik CRS326-24S+2Q+RM (24 SFP+ / 2 QSFP+)',
    shortName: 'MT CRS326-24S+',
    category: 'mikrotik',
    visualStyle: 'mikrotik-sfp',
    uHeight: 1,
    depthMm: 183,
    powerW: 69,
    weightKg: 2.7,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#0d9488',
    description: 'Оптический коммутатор ядра MikroTik: 24x 10G SFP+, 2x 40G QSFP+, резервное питание.',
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
    id: 'mt-ccr2004-16g',
    name: 'MikroTik CCR2004-16G-2S+ (16G + 2 SFP+)',
    shortName: 'MT CCR2004',
    category: 'mikrotik',
    visualStyle: 'mikrotik-router',
    uHeight: 1,
    depthMm: 210,
    powerW: 48,
    weightKg: 2.3,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#2563eb',
    description: 'Стоечный маршрутизатор Cloud Core Router: 16x 1G RJ45, 2x 10G SFP+, 2x БП 220В.',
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
    name: 'MikroTik CCR2116-12G-4S+ (13G + 4 SFP+)',
    shortName: 'MT CCR2116',
    category: 'mikrotik',
    visualStyle: 'mikrotik-router',
    uHeight: 1,
    depthMm: 220,
    powerW: 60,
    weightKg: 2.6,
    chassisColor: '#e6ebf0',
    faceplateColor: '#eef2f6',
    accentColor: '#1e40af',
    description: 'Флагманский 16-ядерный маршрутизатор MikroTik: 13x 1G RJ45, 4x 10G SFP+, 2x БП 220В.',
    ports: [
      { id: 'console', label: 'Console', kind: 'console', face: 'front', x: -0.195, y: 0 },
      { id: 'mgmt', label: 'ETH13', kind: 'rj45', face: 'front', x: -0.172, y: 0 },
      ...makeRj45Row(12, -0.14, 0.016, 0, 'ETH', 1, 4, 0.008),
      ...makeSfpRow(4, 0.095, 0.021, 0, 'SFP+'),
      { id: 'pwr-1', label: 'PSU 1', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },

  // === Desktop / Non-Rackmount Devices (Placed on a 1U Cantilever Shelf) ===
  {
    id: 'mt-rb5009',
    name: 'MikroTik RB5009UG+S+IN (на полку)',
    shortName: 'MT RB5009',
    category: 'desktop',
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
    description: 'Мощный компактный маршрутизатор (кладется на полку 1U): 7x 1G, 1x 2.5G, 1x 10G SFP+.',
    ports: [
      ...makeRj45Row(8, -0.082, 0.0165, 0, 'ETH', 1, 4, 0.006),
      { id: 'sfp+-1', label: 'SFP+ 10G', kind: 'sfp', face: 'front', x: 0.078, y: 0 },
      { id: 'pwr-in', label: 'DC 24-57V', kind: 'power-c14', face: 'rear', x: 0.07, y: 0 },
    ],
  },
  {
    id: 'mt-hex-s',
    name: 'MikroTik hEX S / RB760iGS (на полку)',
    shortName: 'MT hEX S',
    category: 'desktop',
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
    description: 'Компактный проводной маршрутизатор MikroTik (на полку 1U): 5x 1G RJ45 + 1x SFP.',
    ports: [
      ...makeRj45Row(5, -0.04, 0.0145, -0.002, 'ETH', 1),
      { id: 'sfp-1', label: 'SFP 1', kind: 'sfp', face: 'front', x: 0.038, y: -0.002 },
      { id: 'pwr-in', label: 'DC IN', kind: 'power-c14', face: 'rear', x: 0.025, y: 0 },
    ],
  },
  {
    id: 'mt-css610-8g',
    name: 'MikroTik CSS610-8G-2S+IN (на полку)',
    shortName: 'MT CSS610',
    category: 'desktop',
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
    description: 'Настольный управляемый коммутатор (на полку 1U): 8x 1G RJ45 + 2x 10G SFP+.',
    ports: [
      ...makeRj45Row(8, -0.075, 0.0155, 0, 'ETH', 1, 4, 0.006),
      ...makeSfpRow(2, 0.064, 0.02, 0, 'SFP+'),
      { id: 'pwr-in', label: 'DC IN', kind: 'power-c14', face: 'rear', x: 0.065, y: 0 },
    ],
  },
  {
    id: 'media-conv-1g',
    name: 'Медиаконвертер 1G SFP -> RJ45 (на полку)',
    shortName: 'Медиаконвертер',
    category: 'desktop',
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
    description: 'Компактный медиаконвертер 1000M (на полку 1U): 1x SFP + 1x RJ45.',
    ports: [
      { id: 'sfp-1', label: 'SFP', kind: 'sfp', face: 'front', x: -0.016, y: 0 },
      { id: 'eth-1', label: 'RJ45', kind: 'rj45', face: 'front', x: 0.016, y: 0 },
      { id: 'pwr-in', label: 'DC 5V', kind: 'power-c14', face: 'rear', x: 0, y: 0 },
    ],
  },
  {
    id: 'psu-12v-shelf',
    name: 'Блок питания 12В / 5А (на полку)',
    shortName: 'БП 12В 5А',
    category: 'desktop',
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
    ports: [
      { id: 'pwr-in', label: 'AC 220V', kind: 'power-c14', face: 'rear', x: 0, y: 0 },
    ],
  },
  {
    id: 'custom-server',
    name: 'Сервер настраиваемый (1–6U, RJ45, диски)',
    shortName: 'Сервер Custom',
    category: 'server',
    visualStyle: 'custom-server',
    uHeight: 2,
    depthMm: 650,
    powerW: 420,
    weightKg: 19.5,
    chassisColor: '#1b2028',
    faceplateColor: '#232a35',
    accentColor: '#10b981',
    description: 'Конфигурируемый сервер: высота 1–6U, от 1 до 10 портов RJ45 и дисковые каретки (250 ГБ – 40 ТБ).',
    ports: [
      ...makeRj45Row(4, -0.15, 0.02, 0, 'LAN', 1).map((p) => ({ ...p, face: 'rear' as const })),
      { id: 'pwr-1', label: 'PSU 1 (220V)', kind: 'power-c14', face: 'rear', x: 0.135, y: 0 },
      { id: 'pwr-2', label: 'PSU 2 (220V)', kind: 'power-c14', face: 'rear', x: 0.175, y: 0 },
    ],
  },
  {
    id: 'server-1u',
    name: 'Сервер 1U (4-Bay)',
    shortName: 'Server 1U',
    category: 'server',
    visualStyle: 'server-1u',
    uHeight: 1,
    depthMm: 640,
    powerW: 350,
    weightKg: 12.0,
    chassisColor: '#1d2229',
    faceplateColor: '#252b34',
    accentColor: '#10b981',
    description: 'Стоечный сервер 1U на 4 диска (2x LAN, IPMI, 2x БП с тыльной стороны).',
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
    category: 'server',
    visualStyle: 'server-2u',
    uHeight: 2,
    depthMm: 700,
    powerW: 550,
    weightKg: 18.5,
    chassisColor: '#1b2028',
    faceplateColor: '#222831',
    accentColor: '#10b981',
    description: 'Сервер 2U с 8 горячими отсеками 3.5" (4x LAN, 2x SFP+, 2x БП сзади).',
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
  {
    id: 'ups-2u',
    name: 'ИБП 2U Online 3000VA',
    shortName: 'UPS 2U',
    category: 'power',
    visualStyle: 'ups-2u',
    uHeight: 2,
    depthMm: 610,
    powerW: 40,
    weightKg: 26.5,
    chassisColor: '#16191e',
    faceplateColor: '#1c2027',
    accentColor: '#f59e0b',
    description: 'Источник бесперебойного питания 2U с ЖК-дисплеем и 6 выходами IEC C13 сзади.',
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
    name: 'Блок розеток PDU 1U (8x C13)',
    shortName: 'PDU 1U',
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
    id: 'organizer-1u',
    name: 'Кабельный органайзер 1U (5 колец)',
    shortName: 'Органайзер 1U',
    category: 'accessory',
    visualStyle: 'organizer',
    uHeight: 1,
    depthMm: 85,
    powerW: 0,
    weightKg: 0.8,
    chassisColor: '#161a20',
    faceplateColor: '#1c2128',
    accentColor: '#64748b',
    description: 'Металлическая панель 1U с 5 кольцами для аккуратной укладки патч-кордов.',
    ports: [],
  },
  {
    id: 'shelf-1u',
    name: 'Полка консольная 1U (350 мм)',
    shortName: 'Полка 1U',
    category: 'accessory',
    visualStyle: 'shelf',
    uHeight: 1,
    depthMm: 350,
    powerW: 0,
    weightKg: 2.1,
    chassisColor: '#222730',
    faceplateColor: '#272d37',
    accentColor: '#64748b',
    description: 'Перфорированная полка 1U под блоки питания, медиаконвертеры или адаптеры.',
    ports: [],
  },
  {
    id: 'blank-1u',
    name: 'Заглушка перф. 1U (ЦМО ФП-1.4)',
    shortName: 'ФП-1.4 (1U)',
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
    ports: [],
  },
  {
    id: 'blank-2u',
    name: 'Заглушка перф. 2U (ЦМО ФП-2.4)',
    shortName: 'ФП-2.4 (2U)',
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
    ports: [],
  },
  {
    id: 'blank-3u',
    name: 'Заглушка перф. 3U (ЦМО ФП-3.4)',
    shortName: 'ФП-3.4 (3U)',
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
    ports: [],
  },
  {
    id: 'blank-4u',
    name: 'Заглушка перф. 4U (ЦМО ФП-4.4)',
    shortName: 'ФП-4.4 (4U)',
    category: 'accessory',
    visualStyle: 'blank',
    uHeight: 4,
    depthMm: 18,
    powerW: 0,
    weightKg: 0.8,
    chassisColor: '#cfd4d8',
    faceplateColor: '#cfd4d8',
    accentColor: '#94a3b8',
    description: 'Перфорированная стальная фальшпанель 19" высотой 4U (RAL 7035) с отгибами жесткости.',
    ports: [],
  },
];

export const DEVICE_CATALOG_MAP: Record<string, DeviceTemplate> = Object.fromEntries(
  DEVICE_CATALOG.map((item) => [item.id, item])
);

/**
 * Resolves the effective DeviceTemplate for any placed device.
 * For configurable servers ('custom-server'), synthesizes exact uHeight, depth,
 * power/weight, and rear RJ45/PSU port layout dynamically from device.serverConfig.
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
  // Arrange 1..10 rear RJ45 ports neatly on the left/center rear panel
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
    // 2U..6U with 7..10 RJ45: split cleanly into 2 neat rows of up to 5 ports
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
    ports,
  };
}

export const CATEGORY_LABELS: Record<DeviceTemplate['category'], string> = {
  network: 'Сетевое оборудование',
  mikrotik: 'MikroTik (стоечные 19")',
  desktop: 'На полку (нестоечные)',
  server: 'Серверы',
  power: 'Электропитание',
  accessory: 'Оснастка',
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
