import { DIN_CATALOG, resolveDinTemplate } from './catalog';
import { maxBreakerForCable, minInternalWireForBreaker } from './pueEngine';
import {
  DinModuleKind,
  DinVendor,
  DinWire,
  EnclosureConfig,
  OutgoingCable,
  PhaseId,
  PlacedDinModule,
} from './types';
import { autoGeneratePanelWires } from './wireRouting';

export type AutoBuildVendor =
  | 'Systeme Electric'
  | 'ABB'
  | 'IEK'
  | 'EKF'
  | 'DEKraft'
  | 'CHINT';

export const AUTO_BUILD_VENDORS: { id: AutoBuildVendor; label: string }[] = [
  { id: 'Systeme Electric', label: 'Schneider Electric (Systeme Electric)' },
  { id: 'ABB', label: 'ABB' },
  { id: 'IEK', label: 'IEK' },
  { id: 'EKF', label: 'EKF' },
  { id: 'DEKraft', label: 'DEKraft' },
  { id: 'CHINT', label: 'CHINT' },
];

export interface ClassifiedCableProfile {
  cableId: string;
  zone: string;
  isLight: boolean;
  isWet: boolean;
  needs10mA: boolean;
  isNonDisconnectable: boolean;
  isHeavyPower: boolean;
  is3Phase: boolean;
  recommendedA: number;
  recommendedCurve: 'B' | 'C';
  recommendedMm2: number;
  loadW: number;
  reason: string;
}

const KW_WET_10MA = [
  'ванн',
  'душев',
  'сануз',
  'с/у',
  'стирал',
  'сушил',
  'бойлер',
  'водонагрев',
  'джакуз',
  'полотенц',
  'посудомой',
  'пмм',
  'баня',
  'сауна',
];

const KW_WET_30MA = [
  'кухн',
  'гараж',
  'улиц',
  'террас',
  'веранд',
  'беседк',
  'теплиц',
  'подвал',
  'погреб',
  'туалет',
  'теплый пол',
  'тёплый пол',
  'насос',
  'скважин',
  'септик',
  'ворот',
  'ip44',
  'ip54',
  'мойк',
];

const KW_NON_DISCONNECTABLE = [
  'холодиль',
  'морозиль',
  'котёл',
  'котел',
  'отоплен',
  'насос',
  'скважин',
  'сервер',
  'шк-',
  'штк',
  'роутер',
  'интернет',
  'wi-fi',
  'wifi',
  'скуд',
  'домофон',
  'охран',
  'сигнализац',
  'видеонабл',
  'камер',
  'nvr',
  'пожар',
  'умный дом',
  'автоматик',
  'септик',
  'слаботоч',
];

const KW_LIGHT = [
  'свет',
  'освещ',
  'люстр',
  'светильн',
  'бра',
  'спот',
  'выключат',
  'подсветк',
  'led',
  'св-',
];

const KW_HEAVY = [
  'варочн',
  'плит',
  'индукц',
  'электрокамен',
  'печь',
  '380',
  'силов',
  'станок',
  'зарядк',
  'электромобил',
];

const KW_OFFICE = [
  'офис',
  'кабинет',
  'компьютер',
  'пк',
  'принтер',
  'рабоч',
  'рм-',
  'переговор',
  'ресепш',
  'опенспейс',
  'open space',
];

function hasAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw));
}

/**
 * Built-in room & load knowledge base: classifies any outgoing cable coming from a 2D floorplan
 * (or named manually) into breaker rating, curve, wet-zone RCD/RCBO protection, and non-disconnectable priority.
 */
export function classifyOutgoingCable(cab: OutgoingCable): ClassifiedCableProfile {
  const appText = cab.appliances.map((a) => a.name).join(' ');
  const text = `${cab.name} ${appText}`.toLowerCase();

  const isLight = hasAny(text, KW_LIGHT);
  const needs10mA = hasAny(text, KW_WET_10MA);
  const isWet = Boolean(cab.isWetZone) || needs10mA || hasAny(text, KW_WET_30MA);
  const isNonDisconnectable = hasAny(text, KW_NON_DISCONNECTABLE);
  const isHeavyPower = hasAny(text, KW_HEAVY);
  const isOffice = hasAny(text, KW_OFFICE);
  const is3Phase = cab.phases === 3 || text.includes('380') || text.includes('3ф');

  const rawAppW = cab.appliances.reduce((s, a) => s + Math.max(0, a.powerW || 0), 0);
  const loadW =
    rawAppW > 0
      ? rawAppW
      : isHeavyPower
        ? is3Phase
          ? 7200
          : 5500
        : isLight
          ? 300
          : isOffice
            ? 2200
            : 2000;

  let recommendedMm2 = cab.gaugeMm2 || (isLight ? 1.5 : isHeavyPower ? (is3Phase ? 4 : 6) : 2.5);
  const mat = cab.material ?? 'cu';
  const maxByCable = maxBreakerForCable(recommendedMm2, mat);

  let recommendedA = 16;
  let recommendedCurve: 'B' | 'C' = 'C';
  let zone = 'Общие';
  const reasons: string[] = [];

  if (isLight) {
    recommendedA = Math.min(10, maxByCable);
    recommendedCurve = 'B';
    zone = 'Освещение';
    reasons.push('освещение (B10 под 1.5 мм²)');
  } else if (isHeavyPower) {
    recommendedA = is3Phase
      ? Math.min(16, maxByCable)
      : Math.min(recommendedMm2 >= 6 ? 32 : 25, maxByCable);
    recommendedCurve = 'C';
    zone = 'Силовая';
    reasons.push(is3Phase ? 'силовая 3Ф' : 'мощная линия (плита/силовая)');
  } else {
    recommendedA = Math.min(16, maxByCable);
    recommendedCurve = isOffice ? 'B' : 'C';
    zone = isOffice ? 'Офис / ПК' : isWet ? 'Влажная зона' : 'Розетки';
    if (isOffice) reasons.push('офисная техника / ПК');
  }

  if (needs10mA) {
    zone = 'Влажная (10мА)';
    reasons.push('особо влажная зона -> дифзащита 10 мА');
  } else if (isWet) {
    reasons.push('влажная зона -> УЗО 30 мА');
  }
  if (isNonDisconnectable) {
    zone = 'Неотключаемые';
    reasons.push('неотключаемая линия (до Мастер-выкл.)');
  }

  // Snap to standard breaker nominal <= maxByCable
  const stdNominals = [6, 10, 16, 20, 25, 32, 40, 50, 63];
  const validNominal =
    stdNominals.filter((n) => n <= maxByCable && n <= recommendedA).pop() ??
    stdNominals.filter((n) => n <= maxByCable).pop() ??
    10;

  return {
    cableId: cab.id,
    zone,
    isLight,
    isWet,
    needs10mA,
    isNonDisconnectable,
    isHeavyPower,
    is3Phase,
    recommendedA: validNominal,
    recommendedCurve,
    recommendedMm2,
    loadW,
    reason: reasons.join(', ') || 'розеточная группа',
  };
}

function pickTemplateId(
  vendor: DinVendor,
  kind: DinModuleKind,
  opts: { poles?: number; ratedA?: number; curve?: 'B' | 'C'; diffMa?: number }
): string {
  const matchesKind = DIN_CATALOG.filter((t) => t.kind === kind);

  const score = (t: (typeof DIN_CATALOG)[number]) => {
    let s = 0;
    if (t.vendor === vendor) s += 100;
    if (opts.poles !== undefined) {
      if (t.poles === opts.poles) s += 40;
      else s -= 60;
    }
    if (opts.diffMa !== undefined) {
      if (t.diffMa === opts.diffMa) s += 35;
      else s -= 30;
    }
    if (opts.ratedA !== undefined && t.ratedA !== undefined) {
      if (t.ratedA === opts.ratedA) s += 30;
      else if (t.ratedA >= opts.ratedA) s += 12 - Math.min(10, Math.abs(t.ratedA - opts.ratedA) * 0.3);
      else s -= 25;
    }
    if (opts.curve && t.curve) {
      if (t.curve === opts.curve) s += 8;
    }
    return s;
  };

  const sorted = [...matchesKind].sort((a, b) => score(b) - score(a));
  return sorted[0]?.id ?? 'mcb-1p-c16';
}

/**
 * Automatically builds a full PUE-compliant DIN panel around existing OutgoingCables
 * (typically imported from the 2D floorplan): picks enclosure size, input breaker, RKN,
 * Master Switch, grouped RCDs (separate N buses), 10mA RCBOs for wet zones, group MCBs,
 * binds every cable to its breaker, and generates all internal PuGV wires & comb busbars.
 */
export function autoBuildPanelFromCables(
  baseEnclosure: EnclosureConfig,
  outgoingCables: OutgoingCable[],
  vendor: AutoBuildVendor = 'Systeme Electric'
): {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  outgoingCables: OutgoingCable[];
  wires: DinWire[];
  summaryText: string;
} {
  const profiles = outgoingCables.map(classifyOutgoingCable);
  const totalPowerW = profiles.reduce((s, p) => s + p.loadW, 0);
  const hasAny3P = profiles.some((p) => p.is3Phase);
  const supplyType =
    hasAny3P || totalPowerW > 11000 || baseEnclosure.supplyType === '3p-400'
      ? '3p-400'
      : '1p-230';

  const designW = Math.max(3500, totalPowerW * 0.68);
  const designA =
    supplyType === '3p-400' ? designW / (Math.sqrt(3) * 400 * 0.92) : designW / (230 * 0.92);
  const incomingBreakerA =
    designA <= 22 ? 25 : designA <= 30 ? 32 : designA <= 38 ? 40 : designA <= 48 ? 50 : 63;
  const incomingCableMm2 =
    incomingBreakerA <= 25 ? 4 : incomingBreakerA <= 32 ? 6 : incomingBreakerA <= 50 ? 10 : 16;
  const internalWireMm2 = minInternalWireForBreaker(incomingBreakerA);

  const nonDisc = profiles.filter((p) => p.isNonDisconnectable);
  const wet10 = profiles.filter((p) => !p.isNonDisconnectable && p.needs10mA);
  const regular = profiles.filter((p) => !p.isNonDisconnectable && !p.needs10mA);

  // Build ordered list of modules to lay out on DIN rails
  const draft: Omit<PlacedDinModule, 'railIndex' | 'slotM'>[] = [];
  const cableLinkMap = new Map<string, string>();
  let qfNum = 1;
  let qfdNum = 1;
  let qdNum = 1;

  // 1. Input breaker
  const inputTplId = pickTemplateId(vendor, 'mcb', {
    poles: supplyType === '3p-400' ? 3 : 2,
    ratedA: incomingBreakerA,
    curve: 'C',
  });
  draft.push({
    id: 'ab-input',
    templateId: inputTplId,
    label: `Вводной ${incomingBreakerA}А`,
    zone: 'Ввод',
    phase: supplyType === '3p-400' ? '3P' : 'L1',
    isNonDisconnectable: true,
    sysCode: `QF${qfNum++}`,
    isOn: true,
  });

  // 2. Voltage Relay (RKN)
  const rknTplId = pickTemplateId(vendor, 'voltage-relay', {
    poles: supplyType === '3p-400' ? 3 : 2,
    ratedA: 63,
  });
  draft.push({
    id: 'ab-rkn',
    templateId: rknTplId,
    label: 'РКН 63А',
    zone: 'Ввод',
    phase: supplyType === '3p-400' ? '3P' : 'L1',
    isNonDisconnectable: true,
    sysCode: 'KV1',
    isOn: true,
  });

  // 3. Master Switch (when there are both non-disconnectable & regular groups)
  if (regular.length > 0 || wet10.length > 0) {
    const vnTplId = pickTemplateId(vendor, 'load-switch', {
      poles: supplyType === '3p-400' ? 4 : 2,
      ratedA: 63,
    });
    draft.push({
      id: 'ab-master',
      templateId: vnTplId,
      label: 'Мастер-выкл.',
      zone: 'Ввод',
      phase: supplyType === '3p-400' ? '3P' : 'L1',
      sysCode: 'QS1',
      isOn: true,
    });
  }

  // 4. Non-disconnectable lines (dedicated RCBOs 30mA so they never depend on group RCD or Master Switch!)
  const phases3: PhaseId[] = ['L1', 'L2', 'L3'];
  let phCursor = 0;
  const nextPhase = (is3P: boolean): PhaseId => {
    if (is3P) return '3P';
    if (supplyType === '1p-230') return 'L1';
    const ph = phases3[phCursor % 3];
    phCursor++;
    return ph;
  };

  for (const prof of nonDisc) {
    const cab = outgoingCables.find((c) => c.id === prof.cableId)!;
    const modId = `ab-nd-${qdNum}`;
    const tplId = prof.is3Phase
      ? pickTemplateId(vendor, 'mcb', { poles: 3, ratedA: prof.recommendedA, curve: prof.recommendedCurve })
      : pickTemplateId(vendor, 'rcbo', {
          poles: 2,
          ratedA: prof.recommendedA,
          curve: prof.recommendedCurve,
          diffMa: prof.needs10mA ? 10 : 30,
        });
    draft.push({
      id: modId,
      templateId: tplId,
      label: cab.name.replace(/\s*·\s*[\d.,]+\s*м$/i, '').slice(0, 26),
      zone: prof.zone,
      phase: nextPhase(prof.is3Phase),
      cableMm2: prof.recommendedMm2,
      cableMaterial: cab.material ?? 'cu',
      cableType: cab.cableType ?? 'VVGng-LS',
      loadW: prof.loadW,
      isWetZone: prof.isWet,
      isNonDisconnectable: true,
      sysCode: `QD${qdNum++}`,
      isOn: true,
    });
    cableLinkMap.set(cab.id, modId);
  }

  // 5. High-sensitivity Wet Zones (10mA individual RCBOs: bathroom, boiler, washer, dishwasher)
  for (const prof of wet10) {
    const cab = outgoingCables.find((c) => c.id === prof.cableId)!;
    const modId = `ab-w10-${qdNum}`;
    const tplId = pickTemplateId(vendor, 'rcbo', {
      poles: 2,
      ratedA: prof.recommendedA,
      curve: prof.recommendedCurve,
      diffMa: 10,
    });
    draft.push({
      id: modId,
      templateId: tplId,
      label: cab.name.replace(/\s*·\s*[\d.,]+\s*м$/i, '').slice(0, 26),
      zone: prof.zone,
      phase: nextPhase(false),
      cableMm2: prof.recommendedMm2,
      cableMaterial: cab.material ?? 'cu',
      cableType: cab.cableType ?? 'VVGng-LS',
      loadW: prof.loadW,
      isWetZone: true,
      sysCode: `QD${qdNum++}`,
      isOn: true,
    });
    cableLinkMap.set(cab.id, modId);
  }

  // 6. Regular lines grouped under RCDs (max 5-6 breakers per RCD, separate neutral buses N1, N2, N3...)
  const rcdRatedA = Math.max(40, incomingBreakerA >= 50 ? 63 : 40);
  const regular3P = regular.filter((p) => p.is3Phase);
  const regular1P = regular.filter((p) => !p.is3Phase);

  // Split 1P regular lines into chunks of up to 5 breakers per group RCD
  const chunkSize = 5;
  const groupCount = Math.max(
    regular1P.length > 0 ? 1 : 0,
    supplyType === '3p-400' ? Math.min(3, Math.ceil(regular1P.length / chunkSize)) : Math.ceil(regular1P.length / chunkSize)
  );

  for (let g = 0; g < groupCount; g++) {
    const grpItems = regular1P.filter((_, idx) => idx % groupCount === g);
    if (grpItems.length === 0) continue;
    const grpPhase: PhaseId = supplyType === '3p-400' ? phases3[g % 3] : 'L1';
    const rcdId = `ab-rcd-${qfdNum}`;
    const nBus = `N${qfdNum}`;
    const rcdTplId = pickTemplateId(vendor, 'rcd', {
      poles: 2,
      ratedA: rcdRatedA,
      diffMa: 30,
    });
    draft.push({
      id: rcdId,
      templateId: rcdTplId,
      label: `УЗО гр.${qfdNum}${supplyType === '3p-400' ? ` (${grpPhase})` : ''}`,
      zone: 'Дифзащита',
      phase: grpPhase,
      neutralBusId: nBus,
      sysCode: `QFD${qfdNum++}`,
      isOn: true,
    });

    for (const prof of grpItems) {
      const cab = outgoingCables.find((c) => c.id === prof.cableId)!;
      const modId = `ab-mcb-${qfNum}`;
      const tplId = pickTemplateId(vendor, 'mcb', {
        poles: 1,
        ratedA: prof.recommendedA,
        curve: prof.recommendedCurve,
      });
      draft.push({
        id: modId,
        templateId: tplId,
        label: cab.name.replace(/\s*·\s*[\d.,]+\s*м$/i, '').slice(0, 26),
        zone: prof.zone,
        phase: grpPhase,
        cableMm2: prof.recommendedMm2,
        cableMaterial: cab.material ?? 'cu',
        cableType: cab.cableType ?? 'VVGng-LS',
        loadW: prof.loadW,
        isWetZone: prof.isWet,
        rcdGroupId: rcdId,
        neutralBusId: nBus,
        sysCode: `QF${qfNum++}`,
        isOn: true,
      });
      cableLinkMap.set(cab.id, modId);
    }
  }

  // 3-phase regular outgoing loads (e.g. 380V stove / workshop socket)
  if (regular3P.length > 0) {
    const rcd4Id = `ab-rcd-${qfdNum}`;
    const nBus4 = `N${qfdNum}`;
    draft.push({
      id: rcd4Id,
      templateId: pickTemplateId(vendor, 'rcd', { poles: 4, ratedA: rcdRatedA, diffMa: 30 }),
      label: 'УЗО 3Ф 30мА',
      zone: 'Силовая 3Ф',
      phase: '3P',
      neutralBusId: nBus4,
      sysCode: `QFD${qfdNum++}`,
      isOn: true,
    });
    for (const prof of regular3P) {
      const cab = outgoingCables.find((c) => c.id === prof.cableId)!;
      const modId = `ab-mcb-${qfNum}`;
      draft.push({
        id: modId,
        templateId: pickTemplateId(vendor, 'mcb', {
          poles: 3,
          ratedA: prof.recommendedA,
          curve: prof.recommendedCurve,
        }),
        label: cab.name.replace(/\s*·\s*[\d.,]+\s*м$/i, '').slice(0, 26),
        zone: prof.zone,
        phase: '3P',
        cableMm2: prof.recommendedMm2,
        cableMaterial: cab.material ?? 'cu',
        cableType: cab.cableType ?? 'VVGng-LS',
        loadW: prof.loadW,
        isWetZone: prof.isWet,
        rcdGroupId: rcd4Id,
        neutralBusId: nBus4,
        sysCode: `QF${qfNum++}`,
        isOn: true,
      });
      cableLinkMap.set(cab.id, modId);
    }
  }

  // 7. Compute required DIN enclosure size with >=20% reserve
  const neededM = draft.reduce(
    (s, m) => s + (resolveDinTemplate(m.templateId)?.widthM ?? 1),
    0
  );
  const withReserve = Math.ceil(neededM * 1.25);
  let modulesPerRail = withReserve <= 36 ? 12 : withReserve <= 72 ? 18 : 24;
  let railsCount = Math.max(2, Math.min(8, Math.ceil(withReserve / modulesPerRail)));

  // Pack modules onto rails cleanly (never splitting a module across rails)
  const placed: PlacedDinModule[] = [];
  let rIdx = 0;
  let slotCursor = 0;
  for (const m of draft) {
    const wm = resolveDinTemplate(m.templateId)?.widthM ?? 1;
    if (slotCursor + wm > modulesPerRail) {
      rIdx++;
      slotCursor = 0;
    }
    if (rIdx >= railsCount) {
      railsCount = Math.min(8, rIdx + 1);
    }
    placed.push({ ...m, railIndex: rIdx, slotM: slotCursor });
    slotCursor += wm;
  }

  const nextEnclosure: EnclosureConfig = {
    ...baseEnclosure,
    railsCount,
    modulesPerRail,
    totalModules: railsCount * modulesPerRail,
    supplyType,
    incomingBreakerA,
    incomingCableMm2,
    internalWireMm2,
  };

  const linkedCables = outgoingCables.map((c) => ({
    ...c,
    linkedModuleId: cableLinkMap.get(c.id) ?? c.linkedModuleId,
  }));

  const wires = autoGeneratePanelWires(nextEnclosure, placed, linkedCables);

  return {
    enclosure: nextEnclosure,
    modules: placed,
    outgoingCables: linkedCables,
    wires,
    summaryText: `Собрано ${placed.length} модулей (${neededM}М из ${nextEnclosure.totalModules}М), подключено ${cableLinkMap.size} кабелей (${supplyType === '3p-400' ? '380В' : '230В'}, ввод ${incomingBreakerA}А).`,
  };
}
