import { resolveDinTemplate } from './catalog';
import {
  CableBrandType,
  ConductorMaterial,
  EnclosureConfig,
  OutgoingCable,
  PlacedDinModule,
  PueAuditReport,
  PueIssue,
} from './types';

export const CABLE_TYPE_LABELS: Record<CableBrandType, string> = {
  'VVGng-LS': 'ВВГнг(А)-LS (Медь)',
  NYM: 'NYM (Медь)',
  PuGV: 'ПуГВ (Медь гибк.)',
  PVS: 'ПВС (Медь гибк.)',
  'AVVGng-LS': 'АВВГнг(А)-LS (Алюминий)',
  'SIP-4': 'СИП-4 (Алюминий, ввод)',
  APV: 'АПВ (Алюминий)',
};

export const CABLE_TYPES_BY_MATERIAL: Record<ConductorMaterial, CableBrandType[]> = {
  cu: ['VVGng-LS', 'NYM', 'PuGV', 'PVS'],
  al: ['AVVGng-LS', 'SIP-4', 'APV'],
};

export const STANDARD_CABLE_GAUGES = [1.5, 2.5, 4, 6, 10, 16, 25, 35] as const;

/**
 * Maximum permitted circuit breaker nominal current (A) for copper cable cross-section (mm²)
 * per ПУЭ-7 (табл. 1.3.4, гл. 3.1.4) & СП 256.1325800.2016 for hidden residential wiring.
 */
export function maxBreakerForCopperCable(cableMm2: number): number {
  if (cableMm2 <= 1.0) return 6;
  if (cableMm2 <= 1.5) return 10;
  if (cableMm2 <= 2.5) return 16;
  if (cableMm2 <= 4.0) return 25;
  if (cableMm2 <= 6.0) return 32;
  if (cableMm2 <= 10.0) return 50;
  if (cableMm2 <= 16.0) return 63;
  if (cableMm2 <= 25.0) return 80;
  return 100;
}

/**
 * Maximum permitted circuit breaker nominal current (A) for aluminum cable cross-section (mm²)
 * per ПУЭ-7 (табл. 1.3.5). Aluminum has ~1.6× higher resistivity than copper!
 */
export function maxBreakerForAluminumCable(cableMm2: number): number {
  if (cableMm2 <= 1.5) return 6;
  if (cableMm2 <= 2.5) return 10;
  if (cableMm2 <= 4.0) return 16;
  if (cableMm2 <= 6.0) return 25;
  if (cableMm2 <= 10.0) return 32;
  if (cableMm2 <= 16.0) return 50;
  if (cableMm2 <= 25.0) return 63;
  return 80;
}

export function maxBreakerForCable(
  cableMm2: number,
  material: ConductorMaterial = 'cu'
): number {
  return material === 'al'
    ? maxBreakerForAluminumCable(cableMm2)
    : maxBreakerForCopperCable(cableMm2);
}

/**
 * Minimum internal PuGV copper wire cross-section (mm²) inside the panel based on incoming breaker (A).
 */
export function minInternalWireForBreaker(incomingBreakerA: number): number {
  if (incomingBreakerA <= 16) return 2.5;
  if (incomingBreakerA <= 25) return 4;
  if (incomingBreakerA <= 40) return 6;
  return 10;
}

/**
 * Minimum cable cross-section (mm²) for a given breaker ratedA & material.
 */
export function minCableForBreaker(
  breakerA: number,
  material: ConductorMaterial = 'cu'
): number {
  if (material === 'al') {
    if (breakerA <= 10) return 2.5;
    if (breakerA <= 16) return 4;
    if (breakerA <= 25) return 6;
    if (breakerA <= 32) return 10;
    if (breakerA <= 50) return 16;
    if (breakerA <= 63) return 25;
    return 35;
  }
  if (breakerA <= 10) return 1.5;
  if (breakerA <= 16) return 2.5;
  if (breakerA <= 25) return 4;
  if (breakerA <= 32) return 6;
  if (breakerA <= 50) return 10;
  if (breakerA <= 63) return 16;
  return 25;
}

export function runPueAudit(
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  outgoingCables: OutgoingCable[] = []
): PueAuditReport {
  const issues: PueIssue[] = [];

  const totalModulesUsed = modules.reduce((acc, m) => {
    const tpl = resolveDinTemplate(m.templateId);
    if (tpl?.kind === 'blank') return acc; // Blanking plates occupy reserve slots cleanly
    return acc + (tpl?.widthM ?? 1);
  }, 0);
  const totalModulesCapacity = Math.max(1, enclosure.railsCount * enclosure.modulesPerRail);
  const reservePct = Math.round(
    ((totalModulesCapacity - totalModulesUsed) / totalModulesCapacity) * 100
  );

  // Detect key protective devices in the panel
  const rcdModules = modules.filter((m) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'rcd';
  });
  const rcboModules = modules.filter((m) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'rcbo';
  });
  const diff30OrLess = [...rcdModules, ...rcboModules].filter((m) => {
    const diff = resolveDinTemplate(m.templateId)?.diffMa ?? 300;
    return diff <= 30;
  });
  const hasVoltageRelay = modules.some(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay'
  );
  const spdModules = modules.filter(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'spd'
  );
  const peBusModules = modules.filter(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'busbar-pe'
  );

  // 1. Legacy 2-wire TN-C (old apartments: L + N without PE) strict Anti-Avos rules
  if (enclosure.earthing === 'tn-c') {
    if (enclosure.hasPeJumperViolation) {
      issues.push({
        id: 'tnc-pe-jumper',
        severity: 'error',
        ruleRef: 'ПУЭ 1.7.132 / Анти-авось',
        title: 'СМЕРТЕЛЬНО ОПАСНО: самодельное «зануление» (перемычка N → PE) в 2-проводной сети!',
        detail:
          'В старом фонде без реального контура PE перемычка с рабочего нуля на клемму PE приводит к появлению 220В на металлических корпусах стиральной машины и плиты при обрыве нуля в подъездном стояке.',
        fixHint:
          'Немедленно уберите перемычку N → PE. В 2-проводном фонде защиту человека обеспечивает УЗО 30мА / 10мА (без подключения PE).',
      });
    }

    if (enclosure.groundedToPipesViolation) {
      issues.push({
        id: 'tnc-pipes-ground',
        severity: 'error',
        ruleRef: 'ПУЭ 1.7.110 / Анти-авось',
        title: 'ЗАПРЕЩЕНО: заземление на трубы отопления или водопровода',
        detail:
          'Использование стояков ХВС/ГВС или батарей как «земли» запрещено: при пластиковых вставках у соседей труба окажется под смертельным напряжением 220В.',
        fixHint:
          'Отключите провод от труб. Для старого 2-проводного фонда используйте связку «2P ввод + РКН + УЗО 30/10 мА».',
      });
    }

    if (spdModules.length > 0) {
      issues.push({
        id: 'tnc-spd-no-pe',
        severity: 'error',
        ruleRef: 'ГОСТ Р 50571 / Анти-авось',
        title: 'УЗИП установлен в 2-проводной сети без контура заземления PE',
        detail:
          'УЗИП не способен сбросить импульс перенапряжения без реального проводника PE и при срабатывании создаёт аварийную ситуацию.',
        fixHint: 'Удалите УЗИП из щита TN-C (до реконструкции стояка на 5-проводный TN-C-S).',
        moduleId: spdModules[0].id,
      });
    }

    if (diff30OrLess.length === 0) {
      issues.push({
        id: 'tnc-no-rcd',
        severity: 'error',
        ruleRef: 'ПУЭ 7.1.71 / Старый фонд',
        title: 'В 2-проводном щите (TN-C) отсутствует обязательное УЗО ≤ 30 мА',
        detail:
          'Распространённый миф, что «УЗО не работает без земли» — ложь. УЗО сравнивает ток в L и N и срабатывает за 20–40 мс при прикосновении к пробитому корпусу, спасая жизнь даже без PE.',
        fixHint:
          'Установите хотя бы одно УЗО 40А/30мА (тип A) на розеточные группы и УЗО/АВДТ 10мА на ванную/стиралку.',
      });
    }

    // Check input breaker is 2P (disconnects both L and N)
    const firstMcb = modules.find((m) => resolveDinTemplate(m.templateId)?.kind === 'mcb');
    const firstMcbTpl = firstMcb ? resolveDinTemplate(firstMcb.templateId) : null;
    if (firstMcb && firstMcbTpl && firstMcbTpl.poles < 2 && enclosure.supplyType === '1p-230') {
      issues.push({
        id: 'tnc-1p-input',
        severity: 'warning',
        ruleRef: 'ПУЭ 7.1.25 / Старый фонд',
        title: 'На вводе в старый фонд рекомендуется 2P автомат (L + N)',
        detail:
          'Однополюсный вводной автомат рвёт только фазу, а в старых подъездах на нуле N может появиться потенциал при аварии стояка.',
        fixHint: 'Поставьте вводной двухполюсный автомат 2P C25/C32.',
        moduleId: firstMcb.id,
      });
    }

    if (peBusModules.length > 0 && enclosure.cableCoresMode === '2-wire') {
      issues.push({
        id: 'tnc-unused-pe-bus',
        severity: 'info',
        ruleRef: 'Старый фонд TN-C',
        title: 'В 2-проводной схеме установлена шина PE',
        detail:
          'В старом фонде без стояка PE шина заземления не подключается. Если прокладываете 3-жильный кабель «на вырост», выберите режим «3 жилы на вырост» и заизолируйте жилу PE.',
        fixHint: 'Либо удалите шину PE, либо переключите режим кабеля на «3 жилы (PE заизолирован на вырост)».',
        moduleId: peBusModules[0].id,
      });
    }
  }

  // 2. Internal panel wiring (PuGV) & Incoming cable Cu/Al PUE checks
  const hasBimetallicTerminal = modules.some((m) => m.templateId === 'din-term-alcu-35');
  const inMat: ConductorMaterial = enclosure.incomingCableMaterial ?? 'cu';
  const inMm2 = enclosure.incomingCableMm2 || 6;
  const maxInA = maxBreakerForCable(inMm2, inMat);
  if (enclosure.incomingBreakerA > maxInA) {
    const reqIn = minCableForBreaker(enclosure.incomingBreakerA, inMat);
    issues.push({
      id: 'incoming-cable-thin',
      severity: 'error',
      ruleRef: inMat === 'al' ? 'ПУЭ табл. 1.3.5 (Алюминий)' : 'ПУЭ табл. 1.3.4 (Медь)',
      title: `Тонкий вводной кабель: ${inMat === 'al' ? 'Алюминий' : 'Медь'} ${inMm2} мм² при вводе ${enclosure.incomingBreakerA}А`,
      detail: `Вводной кабель (${inMat === 'al' ? 'Al' : 'Cu'} ${inMm2} мм²) допускает вводной автомат не выше ${maxInA}А.`,
      fixHint: `Увеличьте вводной кабель до ${reqIn} мм² (${inMat === 'al' ? 'Al' : 'Cu'}) или снизьте вводной автомат до ${maxInA}А.`,
    });
  }

  // ПУЭ 1.7.131: Minimum PEN conductor cross-section for TN-C-S (Cu >= 10 mm², Al >= 16 mm²)
  if (enclosure.earthing === 'tn-c-s') {
    const minPenMm2 = inMat === 'al' ? 16 : 10;
    if (inMm2 < minPenMm2) {
      issues.push({
        id: 'pen-min-section',
        severity: 'warning',
        ruleRef: 'ПУЭ 1.7.131 (PEN)',
        title: `Сечение вводного кабеля (${inMm2} мм² ${inMat === 'al' ? 'Al' : 'Cu'}) меньше нормы для PEN (${minPenMm2} мм²)`,
        detail:
          inMat === 'al'
            ? 'По ПУЭ 1.7.131 алюминиевый совмещённый проводник PEN для разделения в TN-C-S обязан иметь сечение не менее 16 мм² (например, СИП-4 4×16).'
            : 'По ПУЭ 1.7.131 медный совмещённый проводник PEN обязан иметь сечение не менее 10 мм².',
        fixHint: `Увеличьте сечение вводного кабеля до ${minPenMm2} мм² или убедитесь, что разделение PEN выполнено в этажном ВРУ.`,
      });
    }
  }

  // Galvanic Cu-Al direct contact check on incoming aluminum feeder (ПУЭ 2.1.21 / ГОСТ 10434)
  if (inMat === 'al' && !enclosure.incomingHasCuAlAdapter && !hasBimetallicTerminal) {
    issues.push({
      id: 'incoming-cual-galvanic',
      severity: 'error',
      ruleRef: 'ПУЭ 2.1.21 / Гальваническая пара Cu–Al',
      title: 'Алюминиевый ввод подключён к медной разводке щита без переходника Al–Cu',
      detail:
        'Прямой контакт алюминиевого кабеля (СИП/АВВГ) с медными проводами ПуГВ и латунными шинами вызывает электрохимическую коррозию, рост сопротивления и возгорание контакта.',
      fixHint:
        'Добавьте биметаллическую вводную клемму «Клемма Al-Cu» из каталога либо включите опцию «Переходник Al–Cu (ГАМ / паста)» в настройках ввода.',
    });
  }

  // 2a. ATS (АВР) / Transfer Switch engineering validation
  const atsMods = modules.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'ats');
  const atsCtrlMods = modules.filter(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'ats-controller'
  );
  const transferMods = modules.filter(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'transfer-switch'
  );
  const contactorMods = modules.filter(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'contactor'
  );

  for (const ats of [...atsMods, ...transferMods]) {
    const tpl = resolveDinTemplate(ats.templateId);
    if (!tpl) continue;
    if (enclosure.supplyType === '3p-400' && tpl.poles < 4) {
      issues.push({
        id: `ats-poles-${ats.id}`,
        severity: 'error',
        ruleRef: 'ПУЭ / Схемотехника АВР',
        title: `Однофазный АВР/рубильник (${tpl.poles}P) в трёхфазном щите 380В: «${ats.label}»`,
        detail:
          'Для 3-фазного ввода 380В требуется 4-полюсный АВР (3 фазы + разрыв нуля N), чтобы исключить перетекание токов между нейтралями разных источников.',
        fixHint: 'Замените аппарат на 4P АВР (ABB / SE / IEK / EKF / DEKraft / CHINT 4P).',
        moduleId: ats.id,
      });
    }
    if (tpl.ratedA && tpl.ratedA < enclosure.incomingBreakerA) {
      issues.push({
        id: `ats-rated-${ats.id}`,
        severity: 'error',
        ruleRef: 'ПУЭ 3.1 / Номинал АВР',
        title: `Номинал АВР «${ats.label}» (${tpl.ratedA}А) ниже вводного автомата (${enclosure.incomingBreakerA}А)`,
        detail: 'Силовые контакты АВР должны выдерживать не меньше тока вводного автомата.',
        fixHint: `Выберите АВР на номинал ≥ ${enclosure.incomingBreakerA}А или снизьте вводной автомат.`,
        moduleId: ats.id,
      });
    }
  }

  if (atsCtrlMods.length > 0 && atsMods.length === 0 && contactorMods.length < 2) {
    issues.push({
      id: 'ats-ctrl-no-contactors',
      severity: 'warning',
      ruleRef: 'Схемотехника АВР на контакторах',
      title: 'Контроллер АВР установлен без пары силовых контакторов КМ1 / КМ2',
      detail:
        'Для классической схемы АВР с внешним контроллером необходимы 2 реверсивных контактора с механической и электрической блокировкой (КМ1 на Ввод 1 и КМ2 на Ввод 2).',
      fixHint: 'Добавьте 2 контактора из каталога или замените на моноблочный модульный АВР.',
      moduleId: atsCtrlMods[0].id,
    });
  }

  const minInternalWireMm2 = minInternalWireForBreaker(enclosure.incomingBreakerA);
  if (enclosure.internalWireMm2 < minInternalWireMm2) {
    issues.push({
      id: 'internal-wire-thin',
      severity: 'error',
      ruleRef: 'ПУЭ табл. 1.3.4',
      title: `Тонкая внутренняя разводка щита: ПуГВ ${enclosure.internalWireMm2} мм² при вводе ${enclosure.incomingBreakerA}А`,
      detail: `При вводном автомате ${enclosure.incomingBreakerA}А монтажный провод внутри щита должен быть не ниже ПуГВ ${minInternalWireMm2} мм² (с обжимом НШВИ).`,
      fixHint: `Увеличьте сечение внутренней разводки в параметрах щита до ${minInternalWireMm2} мм².`,
    });
  }

  // 3. Voltage relay (RKN) check
  if (!hasVoltageRelay) {
    issues.push({
      id: 'no-rkn',
      severity: enclosure.earthing === 'tn-c' || enclosure.supplyType === '3p-400' ? 'warning' : 'info',
      ruleRef: 'Защита от обрыва нуля (380В)',
      title: 'В щите отсутствует реле контроля напряжения (РКН)',
      detail:
        enclosure.earthing === 'tn-c'
          ? 'В старом фонде повышен риск отгорания нуля в подъездном щите — в розетки придёт до 380В и вся техника сгорит.'
          : 'РКН отключает питание за 0.02–0.04 сек при скачке напряжения >255В или просадке <180В.',
      fixHint:
        enclosure.supplyType === '3p-400'
          ? 'Добавьте 3-фазный РКН-3 (или три 1-фазных РКН 63А по фазам L1/L2/L3).'
          : 'Добавьте РКН 63А сразу после вводного автомата.',
    });
  }

  // 4. Per-module checks: Cable fire safety, PE break prohibition, Wet zone diff protection
  const rcdDownstreamSum = new Map<string, number>();
  const rcdNeutralBuses = new Map<string, string[]>(); // neutralBusId -> list of rcdIds

  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) continue;

    // 4a. Strict prohibition of breaking PE conductor (ПУЭ 1.7.145)
    if (mod.peBrokenViolation) {
      issues.push({
        id: `pe-break-${mod.id}`,
        severity: 'error',
        ruleRef: 'ПУЭ 1.7.145',
        title: `ЗАПРЕЩЕНО: разрыв защитного проводника PE через «${mod.label}»`,
        detail:
          'Проводник PE (жёлто-зелёный) категорически запрещено заводить в автоматы, УЗО или рубильники — он должен идти непрерывно через шину PE.',
        fixHint: 'Снимите флаг разрыва PE у модуля и подключите PE напрямую к шине PE.',
        moduleId: mod.id,
      });
    }

    // 4b. Cable fire safety (over-rated MCB / RCBO on thin copper OR aluminum wire) + Al PUE 7.1.34 & Cu-Al check
    if ((tpl.kind === 'mcb' || tpl.kind === 'rcbo') && tpl.ratedA && mod.cableMm2 && mod.cableMm2 > 0) {
      const linkedCab = outgoingCables.find((c) => c.linkedModuleId === mod.id);
      const mat: ConductorMaterial = linkedCab?.material ?? mod.cableMaterial ?? 'cu';
      const hasAdapter = Boolean(linkedCab?.hasCuAlAdapter || mod.hasCuAlAdapter || hasBimetallicTerminal);
      const maxA = maxBreakerForCable(mod.cableMm2, mat);
      if (tpl.ratedA > maxA) {
        const reqCable = minCableForBreaker(tpl.ratedA, mat);
        issues.push({
          id: `cable-fire-${mod.id}`,
          severity: 'error',
          ruleRef: mat === 'al' ? 'ПУЭ 3.1.4 / Алюминий' : 'ПУЭ 3.1.4 / Пожаробезопасность',
          title: `ПОЖАРООПАСНО: автомат ${tpl.ratedA}А на ${mat === 'al' ? 'алюминиевом' : 'медном'} кабеле ${mod.cableMm2} мм² («${mod.label}»)`,
          detail: `${mat === 'al' ? 'Алюминиевый' : 'Медный'} кабель ${mod.cableMm2} мм² безопасно держит автомат не выше ${maxA}А. При перегрузке изоляция расплавится раньше, чем сработает автомат ${tpl.ratedA}А.`,
          fixHint: `Замените автомат на ≤${maxA}А или увеличьте сечение до ${reqCable} мм² (${mat === 'al' ? 'Al — лучше заменить на медь' : 'Cu'}).`,
          moduleId: mod.id,
        });
      }

      if (mat === 'al' && mod.cableMm2 < 16) {
        issues.push({
          id: `al-small-section-${mod.id}`,
          severity: enclosure.earthing === 'tn-c' ? 'warning' : 'error',
          ruleRef: 'ПУЭ 7.1.34 / СП 256',
          title: `Алюминиевый кабель ${mod.cableMm2} мм² (< 16 мм²) на групповой линии «${mod.label}»`,
          detail:
            'ПУЭ п. 7.1.34 запрещает монтаж новых групповых линий в жилых и общественных зданиях алюминиевым кабелем сечением менее 16 мм² (текучесть алюминия под винтами и хрупкость жил).',
          fixHint:
            enclosure.earthing === 'tn-c'
              ? 'Для старого фонда: ограничьте автомат до ≤10А/16А, протяните клеммы и используйте переходник Al–Cu с пастой.'
              : 'Замените отходящий кабель на медный ВВГнг(А)-LS или увеличьте алюминиевую магистраль до ≥16 мм².',
          moduleId: mod.id,
        });
      }

      if (mat === 'al' && !hasAdapter) {
        issues.push({
          id: `al-cu-contact-${mod.id}`,
          severity: 'error',
          ruleRef: 'ПУЭ 2.1.21 / Гальваническая пара Cu–Al',
          title: `Прямое соединение алюминия с медной/латунной шиной на «${mod.label}»`,
          detail:
            'Алюминиевая жила при прямом контакте с медью/латунью (нулевая шина N, гребёнка, клеммы) быстро окисляется и греется.',
          fixHint:
            'Отметьте «Переходник Al–Cu (клемма с пастой / ГАМ)» в свойствах кабеля или установите клемму Al–Cu на DIN-рейку.',
          moduleId: mod.id,
        });
      }
    }

    // 4c. Wet zone differential protection check
    if (mod.isWetZone && tpl.kind === 'mcb') {
      const parentRcd = mod.rcdGroupId
        ? modules.find((x) => x.id === mod.rcdGroupId)
        : null;
      const parentDiff = parentRcd ? resolveDinTemplate(parentRcd.templateId)?.diffMa : null;
      if (!parentRcd || !parentDiff || parentDiff > 30) {
        issues.push({
          id: `wet-no-rcd-${mod.id}`,
          severity: 'error',
          ruleRef: 'ПУЭ 7.1.48 / ГОСТ Р 50571.7.701',
          title: `Влажная зона без УЗО ≤30 мА: «${mod.label}»`,
          detail:
            'Линии ванной, стиральной машины, бойлера и посудомойки обязаны защищаться дифзащитой не выше 30 мА (рекомендуется 10 мА).',
          fixHint:
            'Привяжите автомат к группе УЗО 10/30 мА или замените его на дифавтомат АВДТ C16/10мА.',
          moduleId: mod.id,
        });
      } else if (parentDiff === 30) {
        issues.push({
          id: `wet-rec-10ma-${mod.id}`,
          severity: 'info',
          ruleRef: 'СП 256 / Влажная зона',
          title: `Рекомендация для «${mod.label}»: УЗО 10 мА вместо 30 мА`,
          detail:
            'УЗО 30 мА допускается нормами, но для ванной комнаты и бойлера 10 мА даёт повышенный запас электробезопасности.',
          fixHint: 'Опционально выделите линию на отдельный АВДТ 16А/10мА.',
          moduleId: mod.id,
        });
      }
    }

    // Accumulate downstream MCB ratings per RCD
    if (tpl.kind === 'mcb' && mod.rcdGroupId && tpl.ratedA) {
      rcdDownstreamSum.set(
        mod.rcdGroupId,
        (rcdDownstreamSum.get(mod.rcdGroupId) ?? 0) + tpl.ratedA
      );
    }

    // Track neutral bus per RCD
    if (tpl.kind === 'rcd') {
      const nBus = (mod.neutralBusId ?? 'N-общая').trim();
      const list = rcdNeutralBuses.get(nBus) ?? [];
      list.push(mod.id);
      rcdNeutralBuses.set(nBus, list);
    }
  }

  // 5. RCD contact protection & separate N buses
  for (const rcd of rcdModules) {
    const tpl = resolveDinTemplate(rcd.templateId);
    if (!tpl || !tpl.ratedA) continue;
    const sumDown = rcdDownstreamSum.get(rcd.id) ?? 0;
    const protectedByInput = tpl.ratedA >= enclosure.incomingBreakerA;
    const protectedByDownstream = sumDown > 0 && tpl.ratedA >= sumDown;

    if (!protectedByInput && !protectedByDownstream) {
      issues.push({
        id: `rcd-undersized-${rcd.id}`,
        severity: 'error',
        ruleRef: 'ПУЭ 7.1.75 / Защита УЗО',
        title: `УЗО «${rcd.label}» (${tpl.ratedA}А) не защищено по току`,
        detail: `Номинал УЗО (${tpl.ratedA}А) ниже вводного автомата (${enclosure.incomingBreakerA}А) и ниже суммы нижестоящих автоматов (${sumDown || 'не задано'}А). Контакты УЗО могут сгореть при перегрузке.`,
        fixHint: `Замените УЗО на номинал не ниже ${enclosure.incomingBreakerA}А (или ограничьте сумму его автоматов до ${tpl.ratedA}А).`,
        moduleId: rcd.id,
      });
    }
  }

  for (const [nBus, rcdIds] of rcdNeutralBuses.entries()) {
    if (rcdIds.length >= 2) {
      issues.push({
        id: `rcd-shared-n-${nBus}`,
        severity: 'error',
        ruleRef: 'Схемотехника УЗО / Анти-авось',
        title: `Объединены нули (${nBus}) у ${rcdIds.length} разных УЗО`,
        detail:
          'После каждого УЗО должна идти строго своя изолированная нулевая шина (N1, N2, N3...). При объединении нулей оба УЗО будут мгновенно выбивать при включении любой нагрузки.',
        fixHint: 'Назначьте каждому УЗО уникальную нулевую шину (N1, N2, N3...) в инспекторе модуля.',
        moduleId: rcdIds[0],
      });
    }
  }

  // 6. Phase load balance (L1 / L2 / L3) & total power with СП 256 demand factor
  const phaseLoadW = { L1: 0, L2: 0, L3: 0 };
  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl || (tpl.kind !== 'mcb' && tpl.kind !== 'rcbo')) continue;
    const w = Math.max(0, mod.loadW ?? 0);
    if (w <= 0) continue;
    if (enclosure.supplyType === '1p-230') {
      phaseLoadW.L1 += w;
    } else if (mod.phase === '3P' || tpl.poles >= 3) {
      phaseLoadW.L1 += w / 3;
      phaseLoadW.L2 += w / 3;
      phaseLoadW.L3 += w / 3;
    } else if (mod.phase === 'L2') {
      phaseLoadW.L2 += w;
    } else if (mod.phase === 'L3') {
      phaseLoadW.L3 += w;
    } else {
      phaseLoadW.L1 += w;
    }
  }

  phaseLoadW.L1 = Math.round(phaseLoadW.L1);
  phaseLoadW.L2 = Math.round(phaseLoadW.L2);
  phaseLoadW.L3 = Math.round(phaseLoadW.L3);

  const totalLoadW = phaseLoadW.L1 + phaseLoadW.L2 + phaseLoadW.L3;
  // Demand factor per СП 256.1325800.2016 (typical 0.65 for apartments with >8 circuits)
  const circuitCount = modules.filter((m) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return (k === 'mcb' || k === 'rcbo') && (m.loadW ?? 0) > 0;
  }).length;
  const demandFactor = circuitCount >= 10 ? 0.6 : circuitCount >= 5 ? 0.7 : 0.85;
  const demandLoadW = Math.round(totalLoadW * demandFactor);

  const phaseCurrentA = {
    L1: Number((phaseLoadW.L1 / 230).toFixed(1)),
    L2: Number((phaseLoadW.L2 / 230).toFixed(1)),
    L3: Number((phaseLoadW.L3 / 230).toFixed(1)),
  };

  let phaseImbalancePct = 0;
  if (enclosure.supplyType === '3p-400' && totalLoadW > 0) {
    const avg = totalLoadW / 3;
    const maxDev = Math.max(
      Math.abs(phaseLoadW.L1 - avg),
      Math.abs(phaseLoadW.L2 - avg),
      Math.abs(phaseLoadW.L3 - avg)
    );
    phaseImbalancePct = Math.round((maxDev / Math.max(1, avg)) * 100);
    if (phaseImbalancePct > 20) {
      issues.push({
        id: 'phase-imbalance',
        severity: phaseImbalancePct > 35 ? 'error' : 'warning',
        ruleRef: 'ПУЭ / Баланс фаз L1–L2–L3',
        title: `Перекос фаз ${phaseImbalancePct}% (L1: ${(phaseLoadW.L1 / 1000).toFixed(1)} кВт, L2: ${(phaseLoadW.L2 / 1000).toFixed(1)} кВт, L3: ${(phaseLoadW.L3 / 1000).toFixed(1)} кВт)`,
        detail:
          'Рекомендуемый перекос нагрузки между фазами — не более 15–20%. Иначе одна фаза будет выбивать вводной автомат 3P, пока остальные простаивают.',
        fixHint: 'Нажмите «Автобаланс фаз L1/L2/L3» в верхней панели щита.',
      });
    }
  }

  // 7. Enclosure reserve space check (15–20% recommended for heat dissipation & future expansion)
  if (totalModulesUsed > totalModulesCapacity) {
    issues.push({
      id: 'enclosure-overflow',
      severity: 'error',
      ruleRef: 'Компоновка щита',
      title: `Не хватает места в корпусе (${totalModulesUsed}М > ${totalModulesCapacity}М)`,
      detail: 'Установленные модули превышают ёмкость выбранного корпуса.',
      fixHint: 'Выберите корпус большего типоразмера (напр. 36М или 54М).',
    });
  } else if (reservePct < 15) {
    issues.push({
      id: 'enclosure-tight',
      severity: 'warning',
      ruleRef: 'СП 256 / Тепловой режим',
      title: `Мало свободного резерва в щите (${reservePct}% при норме 15–20%)`,
      detail:
        'Плотная набивка ухудшает охлаждение автоматов и не оставляет места под будущие линии и прокладку жгутов ПуГВ.',
      fixHint: 'Выберите корпус на 1 типоразмер больше (например, 36М вместо 24М).',
    });
  }

  const totalCurrentA =
    enclosure.supplyType === '3p-400'
      ? Number((demandLoadW / (Math.sqrt(3) * 400)).toFixed(1))
      : Number((demandLoadW / 230).toFixed(1));

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  const score = Math.max(0, 100 - errorCount * 22 - warningCount * 9 - infoCount * 2);
  const status: PueAuditReport['status'] =
    errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'ok';

  return {
    score,
    status,
    errorCount,
    warningCount,
    infoCount,
    issues,
    totalModulesUsed,
    totalModulesCapacity,
    reservePct,
    phaseLoadW,
    phaseCurrentA,
    phaseImbalancePct,
    totalLoadW,
    demandLoadW,
    totalCurrentA,
    minInternalWireMm2,
  };
}
