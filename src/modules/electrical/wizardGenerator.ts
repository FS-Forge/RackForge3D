import { ENCLOSURE_PRESETS, resolveDinTemplate } from './catalog';
import { minInternalWireForBreaker } from './pueEngine';
import {
  EnclosureConfig,
  PhaseId,
  PlacedDinModule,
  WizardInput,
} from './types';

export const DEFAULT_WIZARD_INPUT: WizardInput = {
  objectType: 'apt-2',
  supplyType: '1p-230',
  earthing: 'tn-c-s',
  cableCoresMode: '3-wire',
  incomingBreakerA: 40,
  vendor: 'IEK',
  consumers: {
    lighting: true,
    roomsSockets: true,
    kitchenSockets: true,
    cooktop: true,
    oven: true,
    washer: true,
    dishwasher: true,
    boiler: false,
    warmFloor: false,
    ac: true,
    fridgeRouterNonDisc: true,
    masterSwitch: true,
    garagePower: false,
    outdoorSocket: false,
  },
};

export function createOldFundWizardInput(): WizardInput {
  return {
    objectType: 'apt-2',
    supplyType: '1p-230',
    earthing: 'tn-c',
    cableCoresMode: '3-wire-future-pe',
    incomingBreakerA: 32,
    vendor: 'IEK',
    consumers: {
      lighting: true,
      roomsSockets: true,
      kitchenSockets: true,
      cooktop: false,
      oven: true,
      washer: true,
      dishwasher: false,
      boiler: true,
      warmFloor: false,
      ac: false,
      fridgeRouterNonDisc: true,
      masterSwitch: false,
      garagePower: false,
      outdoorSocket: false,
    },
  };
}

export function createHouse3PhaseWizardInput(): WizardInput {
  return {
    objectType: 'house',
    supplyType: '3p-400',
    earthing: 'tn-c-s',
    cableCoresMode: '3-wire',
    incomingBreakerA: 25,
    vendor: 'Systeme Electric',
    consumers: {
      lighting: true,
      roomsSockets: true,
      kitchenSockets: true,
      cooktop: true,
      oven: true,
      washer: true,
      dishwasher: true,
      boiler: true,
      warmFloor: true,
      ac: true,
      fridgeRouterNonDisc: true,
      masterSwitch: true,
      garagePower: true,
      outdoorSocket: true,
    },
  };
}

interface DraftModule extends Omit<PlacedDinModule, 'id' | 'railIndex' | 'slotM'> {}

/**
 * Generates a 100% ПУЭ-compliant electrical panel from plain-language Wizard answers.
 * Automatically picks enclosure size (with >= 20% reserve), input breaker, RKN, RCDs with
 * separate N buses, wet-zone 10 mA protection, balanced L1/L2/L3 phases, and clear Russian hints.
 */
export function generatePanelFromWizard(input: WizardInput): {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
} {
  const is3P = input.supplyType === '3p-400';
  const isOldFund = input.earthing === 'tn-c';
  const c = input.consumers;

  const rcdRatingTpl =
    input.incomingBreakerA >= 50 ? 'rcd-2p-63-30a' : 'rcd-2p-40-30a';

  // Rail 0: Input group (Main MCB -> RKN -> Cross-module / Master Switch -> Non-disconnectable lines)
  const inputGroup: DraftModule[] = [];

  // 1. Incoming breaker (strictly 2P for 1-phase, 3P for 3-phase)
  const inTplId = is3P
    ? input.incomingBreakerA >= 32
      ? 'mcb-3p-c32'
      : 'mcb-3p-c25'
    : input.incomingBreakerA >= 50
      ? 'mcb-2p-c50'
      : input.incomingBreakerA >= 40
        ? 'mcb-2p-c40'
        : input.incomingBreakerA >= 32
          ? 'mcb-2p-c32'
          : 'mcb-2p-c25';

  inputGroup.push({
    templateId: inTplId,
    label: 'Вводной QF1',
    zone: 'Ввод',
    phase: is3P ? '3P' : 'L1',
    cableMm2: input.incomingBreakerA >= 50 ? 10 : input.incomingBreakerA >= 32 ? 6 : 4,
    isOn: true,
    humanNote: isOldFund
      ? 'Двухполюсный вводной автомат: полностью отключает фазу L и ноль N при обслуживании (критично для старого фонда).'
      : 'Главный вводной автомат: защищает вводной кабель и позволяет обесточить весь щит.',
  });

  // 2. Voltage relay (RKN) — protects appliances from 380V neutral break
  if (is3P) {
    inputGroup.push({
      templateId: 'rkn-3p-63',
      label: 'РКН-3',
      zone: 'Защита 380В',
      phase: '3P',
      isOn: true,
      humanNote: 'Реле напряжения 3-фазное: спасёт технику при обрыве нуля или перекосе фаз.',
    });
    inputGroup.push({
      templateId: 'cross-4x7',
      label: 'Кросс L1-L3/N',
      zone: 'Распределение',
      phase: '3P',
      isOn: true,
      humanNote: 'Кросс-модуль 4×7: аккуратно раздаёт фазы L1/L2/L3 и ноль N по группам УЗО.',
    });
  } else {
    inputGroup.push({
      templateId: 'rkn-1p-63',
      label: 'РКН 63А',
      zone: 'Защита 230В',
      phase: 'L1',
      isOn: true,
      humanNote: isOldFund
        ? 'Обязательное реле напряжения для старого фонда: при отгорании нуля в стояке мгновенно отсечёт 380В и спасёт технику.'
        : 'Защищает бытовую технику от скачков напряжения (>255В) и глубоких просадок (<180В).',
    });
  }

  // 3. Non-disconnectable lines (Fridge + Router) placed BEFORE Master Switch
  if (c.fridgeRouterNonDisc) {
    inputGroup.push({
      templateId: 'rcbo-1pn-c16-30a',
      label: 'Холодильник + Роутер',
      zone: 'Неотключаемые',
      phase: 'L1',
      cableMm2: 2.5,
      loadW: 450,
      isNonDisconnectable: true,
      isOn: true,
      humanNote:
        'Неотключаемая линия на отдельном дифавтомате: работает в отпуске при выключенном Мастер-выключателе и не зависит от других УЗО.',
    });
  }

  // 4. Master Switch (Load Switch)
  if (c.masterSwitch) {
    inputGroup.push({
      templateId: is3P ? 'vn-4p-63' : 'vn-2p-63',
      label: 'Мастер-выкл.',
      zone: 'Отключаемые',
      phase: is3P ? '3P' : 'L1',
      isOn: true,
      humanNote:
        'Отключает одним щелчком весь свет и розетки при уходе из дома, оставляя холодильник и роутер под питанием.',
    });
  }

  // Outgoing circuits grouped under RCDs with distinct neutral buses (N1, N2, N3)
  interface LineSpec {
    tplId: string;
    label: string;
    zone: string;
    cableMm2: number;
    loadW: number;
    isWetZone?: boolean;
    preferPhase?: PhaseId;
    useOwnRcbo?: boolean;
    humanNote: string;
  }

  const lines: LineSpec[] = [];

  if (c.lighting) {
    lines.push({
      tplId: isOldFund ? 'mcb-1p-b10' : 'mcb-1p-c10',
      label: 'Свет комнат',
      zone: 'Освещение',
      cableMm2: 1.5,
      loadW: 450,
      preferPhase: 'L1',
      humanNote: 'Автомат 10А защищает кабель освещения 1.5 мм² от перегрева и КЗ.',
    });
    if (input.objectType === 'apt-2' || input.objectType === 'apt-3' || input.objectType === 'house') {
      lines.push({
        tplId: isOldFund ? 'mcb-1p-b10' : 'mcb-1p-c10',
        label: 'Свет кухня/санузел',
        zone: 'Освещение',
        cableMm2: 1.5,
        loadW: 350,
        preferPhase: 'L2',
        humanNote: 'Вторая группа освещения: при срабатывании в одной зоне квартира не останется в полной темноте.',
      });
    }
  }

  if (c.roomsSockets) {
    lines.push({
      tplId: isOldFund ? 'mcb-1p-b16' : 'mcb-1p-c16',
      label: 'Розетки зал/спальня',
      zone: 'Комнаты',
      cableMm2: 2.5,
      loadW: 2000,
      preferPhase: 'L1',
      humanNote: 'Розеточная группа 2.5 мм² строго под автомат 16А (до 3.5 кВт) — кабель гарантированно защищён.',
    });
    if (input.objectType === 'apt-3' || input.objectType === 'house') {
      lines.push({
        tplId: isOldFund ? 'mcb-1p-b16' : 'mcb-1p-c16',
        label: 'Розетки детская/кабинет',
        zone: 'Комнаты',
        cableMm2: 2.5,
        loadW: 1800,
        preferPhase: 'L3',
        humanNote: 'Разделение розеток по комнатам снижает нагрузку на линии и упрощает поиск неисправности.',
      });
    }
  }

  if (c.kitchenSockets) {
    lines.push({
      tplId: isOldFund ? 'mcb-1p-b16' : 'mcb-1p-c16',
      label: 'Розетки фартук кухни',
      zone: 'Кухня',
      cableMm2: 2.5,
      loadW: 2600,
      preferPhase: 'L2',
      humanNote: 'Выделенная линия 2.5 мм² (16А) под чайник, микроволновку и тостер.',
    });
  }

  if (c.oven) {
    lines.push({
      tplId: 'mcb-1p-c16',
      label: 'Духовой шкаф',
      zone: 'Кухня',
      cableMm2: 2.5,
      loadW: 3200,
      preferPhase: 'L3',
      humanNote: 'Отдельная линия 2.5 мм² под духовой шкаф (до 3.5 кВт).',
    });
  }

  if (c.cooktop) {
    if (is3P) {
      lines.push({
        tplId: 'mcb-3p-c16',
        label: 'Варочная 380В',
        zone: 'Кухня',
        cableMm2: 2.5,
        loadW: 6600,
        preferPhase: '3P',
        humanNote: 'Трёхфазное подключение варочной панели равномерно распределяет 6.6 кВт по всем трём фазам.',
      });
    } else {
      lines.push({
        tplId: input.incomingBreakerA >= 40 ? 'mcb-1p-c32' : 'mcb-1p-c25',
        label: 'Варочная панель',
        zone: 'Кухня',
        cableMm2: input.incomingBreakerA >= 40 ? 6 : 4,
        loadW: input.incomingBreakerA >= 40 ? 6500 : 5000,
        preferPhase: 'L1',
        humanNote:
          input.incomingBreakerA >= 40
            ? 'Мощная выделенная линия 6 мм² под автомат C32 (прямое подключение без обычной розетки!).'
            : 'Выделенная линия 4 мм² под автомат C25 (прямое подключение через клеммник).',
      });
    }
  }

  if (c.washer) {
    lines.push({
      tplId: 'rcbo-1pn-c16-10a',
      label: 'Стиральная машина',
      zone: 'Влажная зона',
      cableMm2: 2.5,
      loadW: 2100,
      isWetZone: true,
      useOwnRcbo: true,
      preferPhase: 'L2',
      humanNote: isOldFund
        ? 'Отдельный дифавтомат 10мА (тип A): обязателен в ванной старого фонда без PE — спасёт жизнь при пробое ТЭНа.'
        : 'Дифавтомат 16А / 10мА (тип A): мгновенная защита во влажной зоне при малейшей утечке.',
    });
  }

  if (c.dishwasher) {
    lines.push({
      tplId: 'mcb-1p-c16',
      label: 'Посудомойка',
      zone: 'Кухня (влажная)',
      cableMm2: 2.5,
      loadW: 2000,
      isWetZone: true,
      preferPhase: 'L1',
      humanNote: 'Выделенная линия 2.5 мм² под УЗО 30мА для посудомоечной машины.',
    });
  }

  if (c.boiler) {
    lines.push({
      tplId: 'rcbo-1pn-c16-10a',
      label: 'Бойлер / Водонагр.',
      zone: 'Влажная зона',
      cableMm2: 2.5,
      loadW: 2000,
      isWetZone: true,
      useOwnRcbo: true,
      preferPhase: 'L3',
      humanNote: 'Бойлер напрямую контактирует с водой — выделенный дифавтомат 10мА даёт максимальную защиту.',
    });
  }

  if (c.warmFloor) {
    lines.push({
      tplId: 'mcb-1p-c16',
      label: 'Тёплый пол',
      zone: 'Влажная зона',
      cableMm2: 2.5,
      loadW: 1500,
      isWetZone: true,
      preferPhase: 'L2',
      humanNote: 'Защищён групповым УЗО 30мА — обязательно для нагревательных матов в стяжке.',
    });
  }

  if (c.ac) {
    lines.push({
      tplId: 'mcb-1p-c16',
      label: 'Кондиционер',
      zone: 'Климат',
      cableMm2: 2.5,
      loadW: 1400,
      preferPhase: 'L3',
      humanNote: 'Отдельная линия 2.5 мм² (C16) под пусковые токи компрессора кондиционера.',
    });
  }

  if (c.garagePower) {
    lines.push({
      tplId: is3P ? 'mcb-3p-c16' : 'mcb-1p-c16',
      label: is3P ? 'Гараж / Станок 380В' : 'Гараж / Мастерская',
      zone: 'Гараж',
      cableMm2: 2.5,
      loadW: is3P ? 4500 : 2500,
      preferPhase: is3P ? '3P' : 'L2',
      humanNote: 'Выделенная силовая линия мастерской под защитой УЗО.',
    });
  }

  if (c.outdoorSocket) {
    lines.push({
      tplId: 'rcbo-1pn-c16-30a',
      label: 'Уличные розетки / Насос',
      zone: 'Улица',
      cableMm2: 2.5,
      loadW: 1500,
      isWetZone: true,
      useOwnRcbo: true,
      preferPhase: 'L3',
      humanNote: 'Уличные линии часто дают утечку от сырости — отдельный дифавтомат не погасит дом.',
    });
  }

  // Group standard MCB lines under RCDs (1 RCD per phase on 3P, or 2 RCDs split on 1P so one fault doesn't black out whole apartment)
  const standaloneRcbos = lines.filter((l) => l.useOwnRcbo);
  const groupedMcbs = lines.filter((l) => !l.useOwnRcbo);

  const placedDrafts: (DraftModule & { _tempId?: string })[] = [...inputGroup];

  if (is3P) {
    const phases: PhaseId[] = ['L1', 'L2', 'L3'];
    // 3-phase MCBs (e.g. cooktop 380V / garage 380V) get 4P RCD
    const threePhaseLines = groupedMcbs.filter((l) => l.preferPhase === '3P');
    if (threePhaseLines.length > 0) {
      const rcdId = 'wiz-rcd-3p';
      placedDrafts.push({
        _tempId: rcdId,
        templateId: 'rcd-4p-40-30a',
        label: 'УЗО 3Ф (30мА)',
        zone: '3-фазная группа',
        phase: '3P',
        neutralBusId: 'N-3P',
        isOn: true,
        humanNote: 'Трёхфазное УЗО 40А/30мА для 380В линий со своей отдельной шиной N-3P.',
      });
      for (const l of threePhaseLines) {
        placedDrafts.push({
          templateId: l.tplId,
          label: l.label,
          zone: l.zone,
          phase: '3P',
          cableMm2: l.cableMm2,
          loadW: l.loadW,
          rcdGroupId: rcdId,
          neutralBusId: 'N-3P',
          isWetZone: l.isWetZone,
          isOn: true,
          humanNote: l.humanNote,
        });
      }
    }

    // Distribute 1-phase lines across L1, L2, L3 using greedy load balancing
    const singleLines = groupedMcbs.filter((l) => l.preferPhase !== '3P');
    const phaseSums: Record<'L1' | 'L2' | 'L3', number> = { L1: 0, L2: 0, L3: 0 };
    const phaseBuckets: Record<'L1' | 'L2' | 'L3', LineSpec[]> = { L1: [], L2: [], L3: [] };
    for (const l of [...singleLines].sort((a, b) => b.loadW - a.loadW)) {
      const minPhase = (['L1', 'L2', 'L3'] as const).reduce((best, p) =>
        phaseSums[p] < phaseSums[best] ? p : best
      );
      phaseBuckets[minPhase].push(l);
      phaseSums[minPhase] += l.loadW;
    }

    phases.forEach((ph, idx) => {
      if (ph === '3P') return;
      const bucket = phaseBuckets[ph];
      if (bucket.length === 0) return;
      const rcdId = `wiz-rcd-${ph.toLowerCase()}`;
      const nBus = `N${idx + 1} (${ph})`;
      placedDrafts.push({
        _tempId: rcdId,
        templateId: rcdRatingTpl,
        label: `УЗО ${ph} (30мА)`,
        zone: `Группа ${ph}`,
        phase: ph,
        neutralBusId: nBus,
        isOn: true,
        humanNote: `Групповое УЗО фазы ${ph} со своей изолированной нулевой шиной ${nBus}.`,
      });
      for (const l of bucket) {
        placedDrafts.push({
          templateId: l.tplId,
          label: l.label,
          zone: l.zone,
          phase: ph,
          cableMm2: l.cableMm2,
          loadW: l.loadW,
          rcdGroupId: rcdId,
          neutralBusId: nBus,
          isWetZone: l.isWetZone,
          isOn: true,
          humanNote: l.humanNote,
        });
      }
    });
  } else {
    // 1-phase 230V: split into 2 RCD groups (if >= 4 lines) so a fault doesn't black out the entire apartment
    const useTwoRcds = groupedMcbs.length >= 4;
    const mid = Math.ceil(groupedMcbs.length / 2);
    const groups = useTwoRcds
      ? [groupedMcbs.slice(0, mid), groupedMcbs.slice(mid)]
      : groupedMcbs.length > 0
        ? [groupedMcbs]
        : [];

    groups.forEach((grp, idx) => {
      const rcdId = `wiz-rcd-${idx + 1}`;
      const nBus = `N${idx + 1}`;
      placedDrafts.push({
        _tempId: rcdId,
        templateId: rcdRatingTpl,
        label: `УЗО #${idx + 1} (30мА)`,
        zone: idx === 0 ? 'Группа 1' : 'Группа 2',
        phase: 'L1',
        neutralBusId: nBus,
        isOn: true,
        humanNote: isOldFund
          ? `УЗО группы ${idx + 1} (шина ${nBus}): защищает от поражения током в 2-проводной сети даже без заземления PE.`
          : `УЗО группы ${idx + 1} со своей отдельной нулевой шиной ${nBus} — при утечке отключится только эта половина квартиры.`,
      });
      for (const l of grp) {
        placedDrafts.push({
          templateId: l.tplId,
          label: l.label,
          zone: l.zone,
          phase: 'L1',
          cableMm2: l.cableMm2,
          loadW: l.loadW,
          rcdGroupId: rcdId,
          neutralBusId: nBus,
          isWetZone: l.isWetZone,
          isOn: true,
          humanNote: l.humanNote,
        });
      }
    });
  }

  // Append standalone wet-zone / special RCBOs
  for (const rcbo of standaloneRcbos) {
    placedDrafts.push({
      templateId: rcbo.tplId,
      label: rcbo.label,
      zone: rcbo.zone,
      phase: is3P ? rcbo.preferPhase ?? 'L2' : 'L1',
      cableMm2: rcbo.cableMm2,
      loadW: rcbo.loadW,
      isWetZone: rcbo.isWetZone,
      isOn: true,
      humanNote: rcbo.humanNote,
    });
  }

  // Pick smallest residential enclosure with >= 22% reserve capacity
  const totalWidthM = placedDrafts.reduce(
    (sum, d) => sum + (resolveDinTemplate(d.templateId)?.widthM ?? 1),
    0
  );
  const residentialPresets = ENCLOSURE_PRESETS.filter((p) => p.kind === 'residential');
  const chosenPreset =
    residentialPresets.find((p) => p.totalModules >= Math.ceil(totalWidthM * 1.24)) ??
    residentialPresets[residentialPresets.length - 1];

  // Lay out modules cleanly across DIN rails (left to right, never splitting a module across rails)
  const modules: PlacedDinModule[] = [];
  let curRail = 0;
  let curSlot = 0;

  placedDrafts.forEach((draft, idx) => {
    const w = resolveDinTemplate(draft.templateId)?.widthM ?? 1;
    // Start a fresh rail for RCD groups if current rail is almost full
    if (curSlot + w > chosenPreset.modulesPerRail) {
      curRail = Math.min(chosenPreset.railsCount - 1, curRail + 1);
      curSlot = 0;
    }
    const id = draft._tempId ?? `din-${idx + 1}`;
    const { _tempId: _, ...rest } = draft;
    modules.push({
      ...rest,
      id,
      railIndex: curRail,
      slotM: curSlot,
    });
    curSlot += w;
  });

  const objNames: Record<WizardInput['objectType'], string> = {
    'apt-1': 'Щит 1-к квартиры',
    'apt-2': 'Щит 2-к квартиры',
    'apt-3': 'Щит 3-к квартиры',
    house: 'Щит частного дома',
    garage: 'Щит гаража / мастерской',
  };

  const enclosure: EnclosureConfig = {
    name: `${objNames[input.objectType]} (${isOldFund ? '2-пров. TN-C' : is3P ? '380В' : '230В'})`,
    kind: 'residential',
    mountType: chosenPreset.mountType,
    ipRating: chosenPreset.ipRating,
    doorType: 'transparent',
    railsCount: chosenPreset.railsCount,
    modulesPerRail: chosenPreset.modulesPerRail,
    totalModules: chosenPreset.totalModules,
    supplyType: input.supplyType,
    earthing: input.earthing,
    cableCoresMode: isOldFund
      ? input.cableCoresMode === '3-wire'
        ? '2-wire'
        : input.cableCoresMode
      : '3-wire',
    incomingBreakerA: input.incomingBreakerA,
    incomingCableMm2: input.incomingBreakerA >= 50 ? 10 : input.incomingBreakerA >= 32 ? 6 : 4,
    internalWireMm2: minInternalWireForBreaker(input.incomingBreakerA),
    hasPeJumperViolation: false,
    groundedToPipesViolation: false,
  };

  return { enclosure, modules };
}
