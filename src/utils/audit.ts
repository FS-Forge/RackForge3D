import { resolveDeviceTemplate } from '../data/catalog';
import {
  CableConnection,
  CableType,
  DeviceTemplate,
  PlacedDevice,
  RackConfig,
  RackIncomingLine,
} from '../types/rack';
import {
  isPatchPanelTemplate,
  tracePatchPortEndToEnd,
} from './patchPanelLogic';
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
  cosPhi: number;
  totalBatteryWh: number;
  activeLoadW: number;
  loadPct: number;
  estimatedMinutes: number | null;
  recommendedUpsVa: number;
}

export interface InputFeedRecommendation {
  totalPowerW: number;
  cosPhi: number;
  designCurrentA: number;
  breakerLabel: string;
  cableLabel: string;
  phaseText: string;
  needsThreePhase: boolean;
}

export interface PoeBudgetSummary {
  deviceId: string;
  label: string;
  unit: number;
  poeBudgetW: number;
  activePoePorts: number;
  estimatedPoeW: number;
  loadPct: number;
  status: 'ok' | 'warning' | 'overload';
}

export interface LayoutAdvisorSummary {
  canImprove: boolean;
  reasons: string[];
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
  inputFeed: InputFeedRecommendation;
  poeBudgets: PoeBudgetSummary[];
  layoutAdvisor: LayoutAdvisorSummary;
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
function estimateUpsSpecs(tpl: DeviceTemplate): {
  va: number;
  cosPhi: number;
  maxW: number;
  batteryWh: number;
} {
  const hay = `${tpl.name} ${tpl.description} ${tpl.specs?.modelCode ?? ''}`.toUpperCase();
  const vaMatch = hay.match(/(\d{3,5})\s*(?:VA|ВА)/);
  if (vaMatch) {
    const va = parseInt(vaMatch[1], 10);
    const cosPhi = va >= 3000 ? 0.9 : 0.8;
    const maxW = Math.round(va * cosPhi);
    // Typical 2U/3U rack online UPS battery bank: ~240 Wh per 1000 VA
    const batteryWh = Math.round((va / 1000) * 240);
    return { va, cosPhi, maxW, batteryWh };
  }
  // Default 2U rack UPS: 3000 VA / 2700 W (cos φ = 0.9) / 6x 12V 9Ah (~648 Wh)
  if (tpl.uHeight >= 3) {
    return { va: 6000, cosPhi: 0.9, maxW: 5400, batteryWh: 1440 };
  }
  return { va: 3000, cosPhi: 0.9, maxW: 2700, batteryWh: 648 };
}

/** Recommends input circuit breaker and copper cable cross-section (ПУЭ-7 aligned) */
export function calculateRackInputFeed(totalPowerW: number): InputFeedRecommendation {
  const cosPhi = 0.85;
  const designCurrentA =
    totalPowerW > 0 ? Number((totalPowerW / (230 * cosPhi)).toFixed(1)) : 0;

  if (designCurrentA <= 8) {
    return {
      totalPowerW,
      cosPhi,
      designCurrentA,
      breakerLabel: '1P/2P C10 (10 А)',
      cableLabel: 'ВВГнг(А)-LS 3×1.5 мм²',
      phaseText: '1 фаза, 230 В',
      needsThreePhase: false,
    };
  }
  if (designCurrentA <= 13.5) {
    return {
      totalPowerW,
      cosPhi,
      designCurrentA,
      breakerLabel: '1P/2P C16 (16 А)',
      cableLabel: 'ВВГнг(А)-LS 3×2.5 мм²',
      phaseText: '1 фаза, 230 В',
      needsThreePhase: false,
    };
  }
  if (designCurrentA <= 17) {
    return {
      totalPowerW,
      cosPhi,
      designCurrentA,
      breakerLabel: '1P/2P C20 (20 А)',
      cableLabel: 'ВВГнг(А)-LS 3×4 мм²',
      phaseText: '1 фаза, 230 В',
      needsThreePhase: false,
    };
  }
  if (designCurrentA <= 21.5) {
    return {
      totalPowerW,
      cosPhi,
      designCurrentA,
      breakerLabel: '1P/2P C25 (25 А)',
      cableLabel: 'ВВГнг(А)-LS 3×4 мм²',
      phaseText: '1 фаза, 230 В',
      needsThreePhase: false,
    };
  }
  if (designCurrentA <= 27) {
    return {
      totalPowerW,
      cosPhi,
      designCurrentA,
      breakerLabel: '1P/2P C32 (32 А)',
      cableLabel: 'ВВГнг(А)-LS 3×6 мм²',
      phaseText: '1 фаза, 230 В',
      needsThreePhase: false,
    };
  }
  const threePhaseCurrentA = Number((totalPowerW / (Math.sqrt(3) * 400 * cosPhi)).toFixed(1));
  const breaker3P = threePhaseCurrentA <= 13.5 ? '3P C16 (16 А)' : threePhaseCurrentA <= 21.5 ? '3P C25 (25 А)' : '3P C32 (32 А)';
  const cable3P = threePhaseCurrentA <= 13.5 ? 'ВВГнг(А)-LS 5×2.5 мм²' : threePhaseCurrentA <= 21.5 ? 'ВВГнг(А)-LS 5×4 мм²' : 'ВВГнг(А)-LS 5×6 мм²';
  return {
    totalPowerW,
    cosPhi,
    designCurrentA,
    breakerLabel: breaker3P,
    cableLabel: cable3P,
    phaseText: `3 фазы, 400 В (~${threePhaseCurrentA} А/фаза)`,
    needsThreePhase: true,
  };
}

/**
 * Auto-arranges 19" front rackmount devices following TIA-942 & mechanical best practices:
 * - Bottom zone (1U upward): UPS -> Heavy servers -> Shelves -> Front PDUs
 * - Top zone (top downward): Interleaved Patch Panel -> 1U Cable Organizer -> Switch/Router -> Accessories
 * - Blanking panels fill remaining empty front slots
 * Preserves all device IDs, cables, shelf children, rear-mounted gear, and free-surface items.
 */
export function computeAutoArrangeDevices(
  rack: RackConfig,
  devices: PlacedDevice[]
): { devices: PlacedDevice[]; movedCount: number } {
  const occupiedFront = new Set<number>();
  const rearFixed: PlacedDevice[] = [];
  const freeFixed: PlacedDevice[] = [];
  const shelfChildrenByParent = new Map<string, PlacedDevice[]>();

  const upsList: PlacedDevice[] = [];
  const serverList: PlacedDevice[] = [];
  const shelfList: PlacedDevice[] = [];
  const pduFrontList: PlacedDevice[] = [];
  const patchList: PlacedDevice[] = [];
  const organizerList: PlacedDevice[] = [];
  const networkList: PlacedDevice[] = [];
  const blankList: PlacedDevice[] = [];
  const otherList: PlacedDevice[] = [];

  for (const dev of devices) {
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) {
      freeFixed.push({ ...dev });
      continue;
    }
    if (dev.shelfId) {
      const list = shelfChildrenByParent.get(dev.shelfId) ?? [];
      list.push({ ...dev });
      shelfChildrenByParent.set(dev.shelfId, list);
      continue;
    }
    if (tpl.formFactor === 'tower' || (dev.surface && dev.surface !== 'rack')) {
      freeFixed.push({ ...dev });
      continue;
    }
    if (dev.mountSide === 'rear') {
      rearFixed.push({ ...dev });
      continue;
    }
    // Front 19" rackmount classification
    if (tpl.visualStyle === 'ups-2u') upsList.push({ ...dev });
    else if (tpl.category === 'server') serverList.push({ ...dev });
    else if (tpl.visualStyle === 'shelf') shelfList.push({ ...dev });
    else if (tpl.visualStyle === 'pdu') pduFrontList.push({ ...dev });
    else if (tpl.category === 'patching') patchList.push({ ...dev });
    else if (tpl.visualStyle === 'organizer') organizerList.push({ ...dev });
    else if (tpl.category === 'switches' || tpl.category === 'routers') networkList.push({ ...dev });
    else if (tpl.visualStyle === 'blank') blankList.push({ ...dev });
    else otherList.push({ ...dev });
  }

  const byWeightDesc = (a: PlacedDevice, b: PlacedDevice) =>
    (resolveDeviceTemplate(b)?.weightKg ?? 0) - (resolveDeviceTemplate(a)?.weightKg ?? 0);

  upsList.sort(byWeightDesc);
  serverList.sort(byWeightDesc);
  networkList.sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  patchList.sort((a, b) => a.label.localeCompare(b.label, 'ru'));

  const placedFront: PlacedDevice[] = [];

  const isRangeFree = (startU: number, uH: number): boolean => {
    if (startU < 1 || startU + uH - 1 > rack.units) return false;
    for (let u = startU; u < startU + uH; u++) {
      if (occupiedFront.has(u)) return false;
    }
    return true;
  };

  const markRange = (startU: number, uH: number) => {
    for (let u = startU; u < startU + uH; u++) occupiedFront.add(u);
  };

  const placeFromBottom = (dev: PlacedDevice): boolean => {
    const uH = resolveDeviceTemplate(dev)?.uHeight ?? 1;
    for (let u = 1; u <= rack.units - uH + 1; u++) {
      if (isRangeFree(u, uH)) {
        markRange(u, uH);
        placedFront.push({ ...dev, startUnit: u });
        return true;
      }
    }
    return false;
  };

  const placeFromTop = (dev: PlacedDevice): boolean => {
    const uH = resolveDeviceTemplate(dev)?.uHeight ?? 1;
    for (let u = rack.units - uH + 1; u >= 1; u--) {
      if (isRangeFree(u, uH)) {
        markRange(u, uH);
        placedFront.push({ ...dev, startUnit: u });
        return true;
      }
    }
    return false;
  };

  // 1. Heavy bottom zone: UPS -> Servers -> Shelves -> Front PDUs
  const unplaced: PlacedDevice[] = [];
  for (const dev of [...upsList, ...serverList, ...shelfList, ...pduFrontList]) {
    if (!placeFromBottom(dev)) unplaced.push(dev);
  }

  // 2. Top switching zone: interleave Patch Panel -> Organizer 1U -> Switch/Router
  const topSequence: PlacedDevice[] = [];
  const pQueue = [...patchList];
  const oQueue = [...organizerList];
  const nQueue = [...networkList];

  while (pQueue.length > 0 || nQueue.length > 0) {
    if (pQueue.length > 0) topSequence.push(pQueue.shift()!);
    if (oQueue.length > 0) topSequence.push(oQueue.shift()!);
    if (nQueue.length > 0) topSequence.push(nQueue.shift()!);
  }
  // Remaining organizers & other accessories
  topSequence.push(...oQueue, ...otherList);

  for (const dev of topSequence) {
    if (!placeFromTop(dev)) unplaced.push(dev);
  }

  // 3. Blanking panels fill remaining gaps from top down
  for (const dev of [...blankList, ...unplaced]) {
    if (!placeFromTop(dev) && !placeFromBottom(dev)) {
      placedFront.push(dev);
    }
  }

  // Sync shelf children startUnit to their parent shelf's new startUnit
  const newUnitMap = new Map<string, number>();
  for (const d of placedFront) newUnitMap.set(d.instanceId, d.startUnit);

  const syncedChildren: PlacedDevice[] = [];
  for (const [shelfId, children] of shelfChildrenByParent.entries()) {
    const newShelfUnit = newUnitMap.get(shelfId);
    for (const ch of children) {
      syncedChildren.push({
        ...ch,
        startUnit: newShelfUnit ?? ch.startUnit,
      });
    }
  }

  const oldUnitById = new Map(devices.map((d) => [d.instanceId, d.startUnit]));
  const result = [...placedFront, ...rearFixed, ...freeFixed, ...syncedChildren];
  let movedCount = 0;
  for (const d of result) {
    if (!d.shelfId && oldUnitById.get(d.instanceId) !== d.startUnit) {
      movedCount++;
    }
  }

  return { devices: result, movedCount };
}

export function runProjectAudit(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[],
  incomingLines: RackIncomingLine[] = []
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

  // 3. Depth clearance (+100..120 mm rear cable/door reserve), Center of gravity & rack weight check
  let weightedUnitSum = 0;
  let totalWeightForCog = 0;
  const frontRailSetbackMm = 60;
  const requiredRearCableReserveMm = 110;

  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl) continue;
    const midU = dev.shelfId ? dev.startUnit : dev.startUnit + (tpl.uHeight - 1) / 2;
    weightedUnitSum += midU * tpl.weightKg;
    totalWeightForCog += tpl.weightKg;

    const isRackMounted =
      !dev.shelfId &&
      (!dev.surface || dev.surface === 'rack') &&
      tpl.formFactor !== 'tower';

    // Depth & rear cable bend clearance check (100–120 mm reserve behind chassis)
    if (isRackMounted) {
      const remainingRearMm = rack.depthMm - frontRailSetbackMm - tpl.depthMm;
      const hasRearPorts = tpl.ports.some((p) => p.face === 'rear');
      if (remainingRearMm < 0) {
        findings.push({
          id: `depth-over-${dev.instanceId}`,
          severity: 'error',
          category: 'mechanics',
          title: `Не помещается по глубине шкафа: ${dev.label}`,
          detail: `Глубина ${tpl.depthMm} мм превышает полезную глубину шкафа ${rack.depthMm} мм (с учётом передних направляющих ~60 мм). Выберите шкаф глубже (${tpl.depthMm + 200} мм).`,
          deviceId: dev.instanceId,
        });
      } else if (
        remainingRearMm < requiredRearCableReserveMm &&
        (hasRearPorts || tpl.depthMm >= 300) &&
        rack.rearDoorType !== 'none'
      ) {
        findings.push({
          id: `depth-tight-${dev.instanceId}`,
          severity: 'warning',
          category: 'mechanics',
          title: `Мало запаса сзади под кабели и дверь: ${dev.label} (${remainingRearMm} мм)`,
          detail: `За корпусом (${tpl.depthMm} мм в шкафу ${rack.depthMm} мм) остаётся ${remainingRearMm} мм при рекомендуемом запасе 100–120 мм под вилки C13, радиус изгиба кабелей и заднюю дверь.`,
          deviceId: dev.instanceId,
        });
      }
    }

    // Heavy UPS or heavy server mounted in upper half of rack
    const isHeavy = tpl.weightKg >= 12 || tpl.visualStyle === 'ups-2u';
    const highThreshold = Math.max(8, Math.ceil(rack.units * 0.55));
    if (
      isHeavy &&
      isRackMounted &&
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

  // 5. UPS autonomy calculation (with explicit cos φ) + Input Breaker / Cable + PoE budgets
  const inputFeed = calculateRackInputFeed(stats.totalPowerW);
  if (inputFeed.needsThreePhase) {
    findings.push({
      id: 'feed-3phase',
      severity: 'warning',
      category: 'power',
      title: `Высокая мощность стойки (${stats.totalPowerW} Вт) — требуется 3-фазный ввод`,
      detail: `Однофазный ток ${inputFeed.designCurrentA} А (cos φ = ${inputFeed.cosPhi}) превышает типовую линию 230В/32А. Рекомендуется ввод ${inputFeed.phaseText}, автомат ${inputFeed.breakerLabel}, кабель ${inputFeed.cableLabel}.`,
    });
  }

  // PoE switch budget check (estimates ~12.5W Class 3/4 per connected access/patch-panel copper link)
  const poeBudgets: PoeBudgetSummary[] = [];
  for (const dev of devices) {
    const tpl = tplMap.get(dev.instanceId);
    if (!tpl || (!tpl.hasPoe && !(tpl.poeBudgetW && tpl.poeBudgetW > 0))) continue;
    const budgetW = tpl.poeBudgetW ?? Math.max(65, Math.round(tpl.powerW * 0.78));
    let activePoePorts = 0;

    for (const cab of cables) {
      if (cab.type !== 'utp') continue;
      if (cab.fromDeviceId !== dev.instanceId && cab.toDeviceId !== dev.instanceId) continue;
      const peerId = cab.fromDeviceId === dev.instanceId ? cab.toDeviceId : cab.fromDeviceId;
      const peerTpl = tplMap.get(peerId);
      // Links to patch panels or unknown endpoints represent field PoE lines (cameras, APs, VoIP); skip uplinks to routers/servers/switches
      if (!peerTpl || peerTpl.category === 'patching') {
        activePoePorts++;
      }
    }

    const estimatedPoeW = Math.round(activePoePorts * 12.5);
    const loadPct = budgetW > 0 ? Math.round((estimatedPoeW / budgetW) * 100) : 0;
    const status: PoeBudgetSummary['status'] =
      estimatedPoeW > budgetW ? 'overload' : loadPct >= 85 ? 'warning' : 'ok';

    poeBudgets.push({
      deviceId: dev.instanceId,
      label: dev.label,
      unit: dev.startUnit,
      poeBudgetW: budgetW,
      activePoePorts,
      estimatedPoeW,
      loadPct,
      status,
    });

    if (status === 'overload') {
      findings.push({
        id: `poe-over-${dev.instanceId}`,
        severity: 'error',
        category: 'power',
        title: `Превышен PoE-бюджет коммутатора ${dev.label} (${estimatedPoeW} > ${budgetW} Вт)`,
        detail: `Подключено ${activePoePorts} линий (расчёт ~12.5 Вт/порт). Распределите PoE-потребители (камеры, точки доступа) между несколькими коммутаторами.`,
        deviceId: dev.instanceId,
      });
    } else if (status === 'warning') {
      findings.push({
        id: `poe-warn-${dev.instanceId}`,
        severity: 'warning',
        category: 'power',
        title: `PoE-бюджет ${dev.label} загружен на ${loadPct}% (${estimatedPoeW}/${budgetW} Вт)`,
        detail: `Остаётся менее 15% запаса PoE-мощности. При добавлении камер с ИК-подсветкой возможны перезагрузки портов.`,
        deviceId: dev.instanceId,
      });
    }
  }

  // === End-to-End Structured Cabling (SCS) Audit: Incoming Trunk Bundle & Patch Panels ===
  if (incomingLines.length > 0) {
    const unterminated = incomingLines.filter((ln) => !ln.patchPanelId || !ln.patchPortId);
    if (unterminated.length > 0) {
      findings.push({
        id: 'scs-unterminated-bundle',
        severity: 'warning',
        category: 'cables',
        title: `Не расшито кабелей из косы: ${unterminated.length} из ${incomingLines.length}`,
        detail: `Кабели с 2D-плана (${unterminated
          .slice(0, 4)
          .map((l) => l.label)
          .join(', ')}${unterminated.length > 4 ? '…' : ''}) висят в вводе шкафа. Расшейте их в тыл патч-панели / ODF.`,
      });
    }

    let unpatchedFrontCount = 0;
    let emptyRearCount = 0;

    for (const dev of devices) {
      const tpl = tplMap.get(dev.instanceId);
      if (!isPatchPanelTemplate(tpl)) continue;
      for (const port of tpl!.ports) {
        const trace = tracePatchPortEndToEnd(dev, port, devices, cables, incomingLines);
        if (trace.status === 'unpatched-front') {
          unpatchedFrontCount++;
        } else if (trace.status === 'empty-rear') {
          emptyRearCount++;
        }
        if (trace.poeWarning && trace.incomingLine) {
          findings.push({
            id: `scs-poe-${dev.instanceId}-${port.id}`,
            severity: 'error',
            category: 'power',
            title: `Нет PoE для «${trace.incomingLine.label}» (${dev.label} / ${port.label})`,
            detail: `${trace.poeWarning}. Переключите патч-корд в PoE-коммутатор или добавьте PoE-инжектор.`,
            deviceId: trace.peerDevice?.instanceId ?? dev.instanceId,
          });
        }
        if (trace.lengthWarning && trace.incomingLine) {
          findings.push({
            id: `scs-len-${dev.instanceId}-${port.id}`,
            severity: (trace.totalChannelM ?? 0) > 100 ? 'error' : 'warning',
            category: 'cables',
            title: `Длина линии «${trace.incomingLine.label}»: ${trace.totalChannelM ?? trace.incomingLine.lengthM} м`,
            detail: `${trace.lengthWarning}. По стандарту TIA-568 максимальная длина медного канала UTP — 100 м (90 м стационарно + 10 м патч-корды).`,
            deviceId: dev.instanceId,
          });
        }
      }
    }

    if (unpatchedFrontCount > 0) {
      findings.push({
        id: 'scs-unpatched-front',
        severity: 'warning',
        category: 'cables',
        title: `Расшито в патч-панель, но без патч-корда: ${unpatchedFrontCount} шт.`,
        detail: `Линии заведены в тыл IDC патч-панели, но с лицевой стороны не соединены патч-кордом с коммутатором.`,
      });
    }
    if (emptyRearCount > 0) {
      findings.push({
        id: 'scs-empty-rear',
        severity: 'info',
        category: 'cables',
        title: `Патч-корды в пустые порты патч-панели: ${emptyRearCount} шт.`,
        detail: `На лицевую сторону патч-панели подключены патч-корды, но в тыл этих портов не заведено ни одной линии из косы.`,
      });
    }

    // Check economy 2×100Mbps (4+4 wire) split cables for Gigabit / high-PoE limitations
    const splitWifi = incomingLines.filter(
      (ln) => ln.splitPairGroupId && ln.category === 'wifi'
    );
    if (splitWifi.length > 0) {
      findings.push({
        id: 'scs-split-wifi-100m',
        severity: 'warning',
        category: 'cables',
        title: `Wi-Fi точки на сплит-кабеле 100 Мбит/с: ${splitWifi.length} шт.`,
        detail: `Расщепление UTP (4+4 жилы) ограничивает линк до 100 Мбит/с и отключает 4-парный PoE. Для современных Wi-Fi 6 точек рекомендуется полноценный 8-жильный UTP (1 Гбит/с).`,
      });
    }
    const splitHighPoe = incomingLines.filter(
      (ln) => ln.splitPairGroupId && (ln.poeW ?? 0) > 15.4
    );
    if (splitHighPoe.length > 0) {
      findings.push({
        id: 'scs-split-high-poe',
        severity: 'warning',
        category: 'power',
        title: `Высокий PoE (>15.4 Вт) по 4-жильному сплит-кабелю: ${splitHighPoe.length} шт.`,
        detail: `На расщеплённых линиях 4+4 жилы работает только PoE Mode A (по жилам 1-2/3-6). Убедитесь, что коммутатор поддерживает Mode A, а не только Mode B / 802.3bt.`,
      });
    }
  }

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
  const upsCosPhi = totalRatedVa > 0 ? Number((totalRatedW / totalRatedVa).toFixed(2)) : 0.85;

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
        title: `Перегрузка ИБП: ${activeLoadW} Вт > ${totalRatedW} Вт (${totalRatedVa} ВА × cos φ ${upsCosPhi})`,
        detail: `Установленных ИБП (${upsLabels.join(', ')}) недостаточно для активной мощности стойки с учётом коэффициента мощности cos φ = ${upsCosPhi}. Добавьте ИБП или увеличьте номинал.`,
      });
    } else if (upsLoadPct > 80) {
      findings.push({
        id: 'ups-high-load',
        severity: 'warning',
        category: 'power',
        title: `Загрузка ИБП выше 80% (${upsLoadPct}%, ${activeLoadW} / ${totalRatedW} Вт)`,
        detail: `Рекомендуемый рабочий диапазон ИБП — до 75–80% от активной мощности (с учётом cos φ = ${upsCosPhi}) для запаса под пусковые токи и старение АКБ.`,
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

  // Layout advisor check (compares current positions against optimal bottom-heavy + top patch/org/switch layout)
  const autoPreview = computeAutoArrangeDevices(rack, devices);
  const advisorReasons: string[] = [];
  if (centerOfGravityPct > 52 && totalWeightForCog >= 15) {
    advisorReasons.push('опустить тяжёлые ИБП и серверы вниз (1–10U)');
  }
  const hasPatchAndSwitch =
    devices.some((d) => tplMap.get(d.instanceId)?.category === 'patching') &&
    devices.some((d) => tplMap.get(d.instanceId)?.category === 'switches');
  if (hasPatchAndSwitch && autoPreview.movedCount > 0) {
    advisorReasons.push('выстроить чередование «Патч-панель → Органайзер 1U → Коммутатор» наверху под короткие патч-корды 0.5 м');
  } else if (autoPreview.movedCount > 0 && advisorReasons.length === 0) {
    advisorReasons.push(`упорядочить ${autoPreview.movedCount} устр. по зонам (питание/серверы снизу, сеть сверху)`);
  }
  const layoutAdvisor: LayoutAdvisorSummary = {
    canImprove: autoPreview.movedCount > 0,
    reasons: advisorReasons,
  };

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
      cosPhi: upsCosPhi,
      totalBatteryWh,
      activeLoadW,
      loadPct: upsLoadPct,
      estimatedMinutes,
      recommendedUpsVa,
    },
    inputFeed,
    poeBudgets,
    layoutAdvisor,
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
