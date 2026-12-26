import { resolveDeviceTemplate } from '../data/catalog';
import {
  CableConnection,
  CableType,
  DeviceTemplate,
  PlacedDevice,
  RackConfig,
} from '../types/rack';
import {
  buildCableCurve,
  computeRackStats,
  estimateCableLengthMeters,
  getPortWorldTransform,
} from './geometry';

export type AuditSeverity = 'error' | 'warning' | 'info';

export interface AuditFinding {
  id: string;
  severity: AuditSeverity;
  category: 'power' | 'redundancy' | 'mechanics' | 'thermal' | 'cables';
  title: string;
  detail: string;
  deviceId?: string;
}

export interface PduLoadSummary {
  deviceId: string;
  label: string;
  unit: number;
  connectedDevicesCount: number;
  loadW: number;
  currentA: number;
  ratedA: number;
  loadPct: number;
  status: 'ok' | 'warning' | 'overload';
}

export interface UpsAutonomySummary {
  upsCount: number;
  upsLabels: string[];
  totalRatedVa: number;
  totalRatedW: number;
  totalBatteryWh: number;
  activeLoadW: number;
  loadPct: number;
  estimatedMinutes: number | null;
  recommendedUpsVa: number;
}

export interface PatchCordProcurementRow {
  type: CableType;
  typeLabel: string;
  color: string;
  standardLengthM: number;
  quantity: number;
}

export interface MountingHardwareSummary {
  rackDevicesCount: number;
  m6SetsRequired: number;
  m6SetsWithSpare: number;
  packsOf50: number;
}

export interface ProjectAuditReport {
  score: number;
  status: 'ok' | 'warning' | 'error';
  errorCount: number;
  warningCount: number;
  infoCount: number;
  findings: AuditFinding[];
  pduLoads: PduLoadSummary[];
  ups: UpsAutonomySummary;
  centerOfGravityPct: number;
  maxRackLoadKg: number;
  totalWeightKg: number;
  totalPowerW: number;
  totalCurrentA: number;
  patchCords: PatchCordProcurementRow[];
  totalPatchCords: number;
  mountingHardware: MountingHardwareSummary;
}

const STANDARD_PATCH_LENGTHS = [0.5, 1.0, 1.5, 2.0, 3.0, 5.0];

export function snapToStandardPatchLength(rawMeters: number): number {
  for (const std of STANDARD_PATCH_LENGTHS) {
    if (rawMeters <= std) return std;
  }
  return Math.ceil(rawMeters);
}

function isPowerPort(kind: string): boolean {
  return kind === 'power-c14' || kind === 'power-c13';
}

function isPowerSourceDevice(tpl: DeviceTemplate): boolean {
  return (
    tpl.visualStyle === 'pdu' ||
    tpl.visualStyle === 'ups-2u' ||
    tpl.visualStyle === 'ups-tower'
  );
}

/**
 * Estimates UPS VA rating and internal battery energy (Wh) from template metadata.
 */
function estimateUpsSpecs(tpl: DeviceTemplate): { va: number; maxW: number; batteryWh: number } {
  const hay = `${tpl.name} ${tpl.description} ${tpl.specs?.modelCode ?? ''}`.toUpperCase();
  const vaMatch = hay.match(/(\d{3,5})\s*(?:VA|ВА)/);
  if (vaMatch) {
    const va = parseInt(vaMatch[1], 10);
    const maxW = Math.round(va * 0.85);
    // Typical 2U/3U rack online UPS battery bank: ~240 Wh per 1000 VA
    const batteryWh = Math.round((va / 1000) * 240);
    return { va, maxW, batteryWh };
  }
  // Default 2U rack UPS: 3000 VA / 2700 W / 6x 12V 9Ah (~648 Wh)
  if (tpl.uHeight >= 3) {
    return { va: 6000, maxW: 5400, batteryWh: 1440 };
  }
  return { va: 3000, maxW: 2700, batteryWh: 648 };
}

export function runProjectAudit(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[]
): ProjectAuditReport {
  const findings: AuditFinding[] = [];
  const stats = computeRackStats(devices, resolveDeviceTemplate);

  const devMap = new Map<string, PlacedDevice>();
  const tplMap = new Map<string, DeviceTemplate>();

  for (const d of devices) {
    const tpl = resolveDeviceTemplate(d);
    if (!tpl) continue;
    devMap.set(d.instanceId, d);
    tplMap.set(d.instanceId, tpl);
  }

  // Build adjacency for power cables: deviceId -> list of { myPortId, peerDeviceId, peerPortId }
  const powerLinks = new Map<
    string,
    Array<{ myPortId: string; peerDeviceId: string; peerPortId: string }>
  >();

  for (const cab of cables) {
    if (cab.type !== 'power') continue;
    const listA = powerLinks.get(cab.fromDeviceId) ?? [];
    listA.push({
      myPortId: cab.fromPortId,
      peerDeviceId: cab.toDeviceId,
      peerPortId: cab.toPortId,
    });
    powerLinks.set(cab.fromDeviceId, listA);

    const listB = powerLinks.get(cab.toDeviceId) ?? [];
    listB.push({
      myPortId: cab.toPortId,
      peerDeviceId: cab.fromDeviceId,
      peerPortId: cab.fromPortId,
    });
    powerLinks.set(cab.toDeviceId, listB);
  }

  // Track load per PDU
  const pduLoadAccum = new Map<string, { w: number; count: number }>();

  // 1. Power connectivity & A+B redundancy checks
  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl) continue;

    if (isPowerSourceDevice(tpl)) {
      if (tpl.visualStyle === 'pdu') {
        pduLoadAccum.set(dev.instanceId, { w: 0, count: 0 });
      }
      continue;
    }

    const c14Ports = tpl.ports.filter((p) => p.kind === 'power-c14');
    const links = powerLinks.get(dev.instanceId) ?? [];
    const connectedPowerPorts = links.filter((l) => {
      const p = tpl.ports.find((pp) => pp.id === l.myPortId);
      return p && isPowerPort(p.kind);
    });

    // Check unpowered active device
    if (tpl.powerW > 0 && c14Ports.length > 0 && connectedPowerPorts.length === 0) {
      findings.push({
        id: `unpowered-${dev.instanceId}`,
        severity: 'error',
        category: 'power',
        title: `Нет питания 220В: ${dev.label}`,
        detail: `${tpl.name} (${tpl.powerW} Вт, ${dev.startUnit}U) не подключено ни к одному PDU или ИБП.`,
        deviceId: dev.instanceId,
      });
    }

    // Check dual-PSU redundancy (A+B)
    if (c14Ports.length >= 2) {
      if (connectedPowerPorts.length === 1) {
        findings.push({
          id: `single-psu-${dev.instanceId}`,
          severity: 'warning',
          category: 'redundancy',
          title: `Подключён только 1 БП из ${c14Ports.length}: ${dev.label}`,
          detail: `Устройство поддерживает резервирование питания, но запитан только один вход PSU.`,
          deviceId: dev.instanceId,
        });
      } else if (connectedPowerPorts.length >= 2) {
        const sourceIds = new Set(connectedPowerPorts.map((l) => l.peerDeviceId));
        if (sourceIds.size === 1) {
          const singleSrcId = connectedPowerPorts[0].peerDeviceId;
          const srcLabel = devMap.get(singleSrcId)?.label ?? singleSrcId;
          findings.push({
            id: `same-pdu-${dev.instanceId}`,
            severity: 'error',
            category: 'redundancy',
            title: `Нет реального резервирования A+B: ${dev.label}`,
            detail: `Оба блока питания подключены к одному источнику (${srcLabel}). Разведите БП на разные PDU / ИБП.`,
            deviceId: dev.instanceId,
          });
        }
      }
    }

    // Attribute device power load across its connected PDUs
    if (connectedPowerPorts.length > 0 && tpl.powerW > 0) {
      const shareW = tpl.powerW / connectedPowerPorts.length;
      for (const link of connectedPowerPorts) {
        const peerTpl = tplMap.get(link.peerDeviceId);
        if (peerTpl?.visualStyle === 'pdu') {
          const acc = pduLoadAccum.get(link.peerDeviceId) ?? { w: 0, count: 0 };
          acc.w += shareW;
          acc.count += 1;
          pduLoadAccum.set(link.peerDeviceId, acc);
        }
      }
    }
  }

  // 2. PDU current overload check (230V, PF=0.9, standard 16A PDU)
  const pduLoads: PduLoadSummary[] = [];
  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl || tpl.visualStyle !== 'pdu') continue;
    const acc = pduLoadAccum.get(dev.instanceId) ?? { w: 0, count: 0 };
    const ratedA = 16;
    const currentA = Number((acc.w / (230 * 0.9)).toFixed(2));
    const loadPct = Math.round((currentA / ratedA) * 100);
    const status: PduLoadSummary['status'] =
      currentA > ratedA ? 'overload' : currentA > ratedA * 0.78 ? 'warning' : 'ok';

    pduLoads.push({
      deviceId: dev.instanceId,
      label: dev.label,
      unit: dev.startUnit,
      connectedDevicesCount: acc.count,
      loadW: Math.round(acc.w),
      currentA,
      ratedA,
      loadPct,
      status,
    });

    if (status === 'overload') {
      findings.push({
        id: `pdu-over-${dev.instanceId}`,
        severity: 'error',
        category: 'power',
        title: `Перегрузка ${dev.label} по току (${currentA} А > ${ratedA} А)`,
        detail: `Нагрузка ${Math.round(acc.w)} Вт превышает номинал 16А. Перераспределите серверы/коммутаторы на второй PDU.`,
        deviceId: dev.instanceId,
      });
    } else if (status === 'warning') {
      findings.push({
        id: `pdu-warn-${dev.instanceId}`,
        severity: 'warning',
        category: 'power',
        title: `Высокая загрузка ${dev.label}: ${loadPct}% (${currentA} А)`,
        detail: `Рекомендуемый рабочий предел для 16А PDU с учётом пусковых токов — до 12.5 А (~2.6 кВт).`,
        deviceId: dev.instanceId,
      });
    }
  }

  // 3. Center of gravity & rack structural weight check
  let weightedUnitSum = 0;
  let totalWeightForCog = 0;
  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl) continue;
    const midU = dev.shelfId ? dev.startUnit : dev.startUnit + (tpl.uHeight - 1) / 2;
    weightedUnitSum += midU * tpl.weightKg;
    totalWeightForCog += tpl.weightKg;

    // Heavy UPS or heavy server mounted in upper half of rack
    const isHeavy = tpl.weightKg >= 12 || tpl.visualStyle === 'ups-2u';
    const highThreshold = Math.max(8, Math.ceil(rack.units * 0.55));
    if (
      isHeavy &&
      !dev.shelfId &&
      (!dev.surface || dev.surface === 'rack') &&
      tpl.formFactor !== 'tower' &&
      dev.startUnit >= highThreshold
    ) {
      findings.push({
        id: `heavy-high-${dev.instanceId}`,
        severity: 'warning',
        category: 'mechanics',
        title: `Тяжёлое устройство установлено высоко: ${dev.label}`,
        detail: `${tpl.name} (${tpl.weightKg} кг) находится на ${dev.startUnit}U (выше середины шкафа). Рекомендуется перенести вниз (1–10U) для устойчивости.`,
        deviceId: dev.instanceId,
      });
    }
  }

  const centerOfGravityPct =
    totalWeightForCog > 0
      ? Math.round((weightedUnitSum / totalWeightForCog / Math.max(1, rack.units)) * 100)
      : 0;

  if (centerOfGravityPct > 58 && totalWeightForCog >= 25) {
    findings.push({
      id: 'cog-high',
      severity: 'warning',
      category: 'mechanics',
      title: `Смещённый вверх центр тяжести (${centerOfGravityPct}% высоты)`,
      detail: `Основная масса оборудования (${totalWeightForCog.toFixed(1)} кг) расположена выше середины шкафа. Закрепите шкаф анкерами к полу или опустите тяжёлые блоки вниз.`,
    });
  }

  const maxRackLoadKg =
    rack.structure === 'wall-cabinet'
      ? 80
      : rack.widthMm >= 800 || rack.depthMm >= 1000
        ? 1000
        : 600;
  if (stats.totalWeightKg > maxRackLoadKg) {
    findings.push({
      id: 'weight-over',
      severity: 'error',
      category: 'mechanics',
      title: `Превышена нагрузочная способность шкафа (${stats.totalWeightKg.toFixed(1)} > ${maxRackLoadKg} кг)`,
      detail: `Суммарная масса оборудования превышает типовую статическую нагрузку шкафа ${rack.widthMm}×${rack.depthMm} мм.`,
    });
  }

  // 4. Open empty front units check (blanking panels)
  const frontOcc = new Set<number>();
  for (const d of devices) {
    const tpl = tplMap.get(d.instanceId);
    if (!tpl || d.shelfId || d.mountSide !== 'front') continue;
    for (let u = d.startUnit; u < d.startUnit + tpl.uHeight; u++) {
      frontOcc.add(u);
    }
  }
  const openEmptyFront = Math.max(0, rack.units - frontOcc.size);
  if (
    (rack.structure === 'cabinet' || rack.structure === 'wall-cabinet') &&
    openEmptyFront >= 4 &&
    stats.totalPowerW >= 400
  ) {
    findings.push({
      id: 'missing-blanks',
      severity: 'info',
      category: 'thermal',
      title: `Свободные юниты без заглушек: ${openEmptyFront}U`,
      detail: `Для разделения холодного и горячего потоков закройте пустые слоты фальшпанелями ФП-1.4 / 2.4 / 4.4.`,
    });
  }

  // 5. UPS autonomy calculation
  const upsDevices = devices.filter((d) => {
    const style = tplMap.get(d.instanceId)?.visualStyle;
    return style === 'ups-2u' || style === 'ups-tower';
  });
  let totalRatedVa = 0;
  let totalRatedW = 0;
  let totalBatteryWh = 0;
  const upsLabels: string[] = [];

  for (const uDev of upsDevices) {
    const tpl = tplMap.get(uDev.instanceId)!;
    const spec = estimateUpsSpecs(tpl);
    totalRatedVa += spec.va;
    totalRatedW += spec.maxW;
    totalBatteryWh += spec.batteryWh;
    upsLabels.push(uDev.label);
  }

  // Active load excludes UPS own standby draw
  const activeLoadW = devices.reduce((sum, d) => {
    const tpl = tplMap.get(d.instanceId);
    if (!tpl || tpl.visualStyle === 'ups-2u' || tpl.visualStyle === 'ups-tower') return sum;
    return sum + tpl.powerW;
  }, 0);

  // Operational draw (~75% of nameplate max) for realistic autonomy estimate
  const typicalLoadW = Math.round(activeLoadW * 0.75);
  let estimatedMinutes: number | null = null;
  const upsLoadPct = totalRatedW > 0 ? Math.round((activeLoadW / totalRatedW) * 100) : 0;

  if (upsDevices.length > 0 && typicalLoadW > 0) {
    // Inverter efficiency ~0.86, Peukert derating at higher C-rate
    const loadRatio = Math.min(1.5, typicalLoadW / Math.max(1, totalRatedW));
    const peukertFactor = Math.max(0.58, 1.0 - loadRatio * 0.32);
    const usableWh = totalBatteryWh * 0.86 * peukertFactor;
    estimatedMinutes = Math.max(1, Math.round((usableWh / typicalLoadW) * 60));

    if (activeLoadW > totalRatedW) {
      findings.push({
        id: 'ups-overload',
        severity: 'error',
        category: 'power',
        title: `Перегрузка ИБП: нагрузка ${activeLoadW} Вт > запас ${totalRatedW} Вт`,
        detail: `Установленных ИБП (${upsLabels.join(', ')}) недостаточно для пиковой мощности стойки. Добавьте ИБП или увеличьте номинал.`,
      });
    } else if (estimatedMinutes < 8) {
      findings.push({
        id: 'ups-short-runtime',
        severity: 'warning',
        category: 'power',
        title: `Малое время автономии ИБП (~${estimatedMinutes} мин)`,
        detail: `При пропадании сети времени может не хватить на корректное завершение работы серверов. Рассмотрите дополнительный батарейный блок (EBM).`,
      });
    }
  } else if (upsDevices.length === 0 && activeLoadW >= 250) {
    findings.push({
      id: 'no-ups',
      severity: 'info',
      category: 'power',
      title: 'В стойке отсутствует ИБП',
      detail: `Для защиты активной нагрузки ${activeLoadW} Вт рекомендуется ИБП от ${Math.ceil((activeLoadW * 1.35) / 500) * 500} ВА.`,
    });
  }

  const recommendedUpsVa = Math.max(
    1000,
    Math.ceil(((activeLoadW / 0.85) * 1.3) / 500) * 500
  );

  // 6. Standard factory patch cord procurement calculation
  const cordBuckets = new Map<string, PatchCordProcurementRow>();
  const typeLabelMap: Record<CableType, string> = {
    utp: 'Патч-корд витая пара (RJ-45 Cat6)',
    fiber: 'Оптический патч-корд (LC-LC / SFP)',
    power: 'Шнур питания (IEC C13–C14)',
  };

  cables.forEach((cab, idx) => {
    const fromDev = devMap.get(cab.fromDeviceId);
    const toDev = devMap.get(cab.toDeviceId);
    const fromTpl = fromDev ? tplMap.get(fromDev.instanceId) : null;
    const toTpl = toDev ? tplMap.get(toDev.instanceId) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
    const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);

    let rawLen = 1.0;
    if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
      const curve = buildCableCurve(
        getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices),
        getPortWorldTransform(toDev, toTpl, toPort, rack, devices),
        rack,
        devices,
        cab,
        idx
      );
      rawLen = estimateCableLengthMeters(curve);
    }

    const stdLen = snapToStandardPatchLength(rawLen);
    const key = `${cab.type}|${cab.color.toLowerCase()}|${stdLen}`;
    const existing = cordBuckets.get(key);
    if (existing) {
      existing.quantity += 1;
    } else {
      cordBuckets.set(key, {
        type: cab.type,
        typeLabel: typeLabelMap[cab.type],
        color: cab.color,
        standardLengthM: stdLen,
        quantity: 1,
      });
    }
  });

  const patchCords = Array.from(cordBuckets.values()).sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    if (a.standardLengthM !== b.standardLengthM) return a.standardLengthM - b.standardLengthM;
    return a.color.localeCompare(b.color);
  });

  // 7. M6 cage-nut & screw hardware count
  let rackDevicesCount = 0;
  let m6SetsRequired = 0;
  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl || dev.shelfId || (dev.surface && dev.surface !== 'rack') || tpl.formFactor === 'tower') {
      continue;
    }
    rackDevicesCount += 1;
    // 1U-2U = 4 sets (2 per ear), 3U-4U = 6 sets, 5U+ = 8 sets
    m6SetsRequired += tpl.uHeight >= 5 ? 8 : tpl.uHeight >= 3 ? 6 : 4;
  }
  const m6SetsWithSpare =
    m6SetsRequired > 0 ? Math.ceil((m6SetsRequired * 1.1) / 2) * 2 : 0;
  const packsOf50 = m6SetsWithSpare > 0 ? Math.ceil(m6SetsWithSpare / 50) : 0;

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;

  const score = Math.max(0, 100 - errorCount * 20 - warningCount * 8 - infoCount * 2);
  const status: ProjectAuditReport['status'] =
    errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'ok';

  return {
    score,
    status,
    errorCount,
    warningCount,
    infoCount,
    findings,
    pduLoads,
    ups: {
      upsCount: upsDevices.length,
      upsLabels,
      totalRatedVa,
      totalRatedW,
      totalBatteryWh,
      activeLoadW,
      loadPct: upsLoadPct,
      estimatedMinutes,
      recommendedUpsVa,
    },
    centerOfGravityPct,
    maxRackLoadKg,
    totalWeightKg: stats.totalWeightKg,
    totalPowerW: stats.totalPowerW,
    totalCurrentA: Number((stats.totalPowerW / (230 * 0.9)).toFixed(1)),
    patchCords,
    totalPatchCords: cables.length,
    mountingHardware: {
      rackDevicesCount,
      m6SetsRequired,
      m6SetsWithSpare,
      packsOf50,
    },
  };
}
