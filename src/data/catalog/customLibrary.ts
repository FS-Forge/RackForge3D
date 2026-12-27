import { DeviceTemplate, PlacedDevice, PortSpec } from '../../types/rack';
import { DEVICE_CATALOG } from './devices';
import { formatDriveGb, getTotalServerStorageGb } from './portHelpers';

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

