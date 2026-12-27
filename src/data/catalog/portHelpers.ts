import { CustomServerConfig, PortSpec } from '../../types/rack';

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

export function makeRj45Row(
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

export function makeSfpRow(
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

export function makeDualRow48(prefix = 'ETH'): PortSpec[] {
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

export function makeDualRow24(prefix = 'ETH', startX = -0.135): PortSpec[] {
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

