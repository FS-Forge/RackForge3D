import { resolveDinTemplate } from './catalog';
import { maxBreakerForCopperCable } from './pueEngine';
import { EnclosureConfig, OutgoingCable, PlacedDinModule } from './types';

export interface AppliancePreset {
  id: string;
  name: string;
  powerW: number;
  inrushMult: number;
  category: 'kitchen' | 'wet' | 'room' | 'power';
}

export const APPLIANCE_PRESETS: AppliancePreset[] = [
  { id: 'kettle', name: 'Электрочайник', powerW: 2200, inrushMult: 1.0, category: 'kitchen' },
  { id: 'oven', name: 'Духовой шкаф', powerW: 3200, inrushMult: 1.0, category: 'kitchen' },
  { id: 'cooktop', name: 'Варочная панель', powerW: 5200, inrushMult: 1.0, category: 'kitchen' },
  { id: 'microwave', name: 'Микроволновка', powerW: 1400, inrushMult: 1.3, category: 'kitchen' },
  { id: 'washer', name: 'Стиральная машина', powerW: 2100, inrushMult: 1.4, category: 'wet' },
  { id: 'boiler', name: 'Бойлер 2 кВт', powerW: 2000, inrushMult: 1.0, category: 'wet' },
  { id: 'hairdryer', name: 'Фен (макс.)', powerW: 2000, inrushMult: 1.1, category: 'wet' },
  { id: 'heater', name: 'Обогреватель 2.5 кВт', powerW: 2500, inrushMult: 1.0, category: 'room' },
  { id: 'fridge', name: 'Холодильник', powerW: 350, inrushMult: 3.0, category: 'kitchen' },
  { id: 'led-light', name: 'Освещение LED', powerW: 250, inrushMult: 1.0, category: 'room' },
  { id: 'motor', name: 'Насос / Станок (пуск 3.5×)', powerW: 1800, inrushMult: 3.5, category: 'power' },
];

export const APPLIANCE_MAP: Record<string, AppliancePreset> = Object.fromEntries(
  APPLIANCE_PRESETS.map((a) => [a.id, a])
);

export interface SimLogEntry {
  id: string;
  time: string;
  severity: 'ok' | 'warn' | 'trip' | 'fire';
  text: string;
}

export interface SimulationState {
  active: boolean;
  /** Attached appliances per outgoing MCB/RCBO moduleId */
  lineAppliances: Record<string, string[]>;
  /** Supply phase voltage (230V nominal, 380V on neutral break) */
  supplyVoltageV: number;
  neutralBreakActive: boolean;
  rknTripped: boolean;
  appliancesBurned: boolean;
  /** Live current (A) flowing through each module */
  liveCurrentA: Record<string, number>;
  /** Thermal bimetallic trip accumulator 0..100% per breaker */
  thermalTripPct: Record<string, number>;
  /** Cable insulation temperature °C (ambient 24°C, PVC limit 70°C) */
  cableTempC: Record<string, number>;
  /** Reason string if a module tripped automatically */
  tripReason: Record<string, string>;
  /** Any cable currently over 70°C */
  fireAlarmModuleIds: string[];
  /** Human-readable event feed */
  logs: SimLogEntry[];
}

export function createInitialSimulationState(): SimulationState {
  return {
    active: false,
    lineAppliances: {},
    supplyVoltageV: 230,
    neutralBreakActive: false,
    rknTripped: false,
    appliancesBurned: false,
    liveCurrentA: {},
    thermalTripPct: {},
    cableTempC: {},
    tripReason: {},
    fireAlarmModuleIds: [],
    logs: [],
  };
}

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function appendLog(
  logs: SimLogEntry[],
  severity: SimLogEntry['severity'],
  text: string
): SimLogEntry[] {
  const entry: SimLogEntry = {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    time: nowTimeStr(),
    severity,
    text,
  };
  return [entry, ...logs].slice(0, 24);
}

/**
 * Computes which modules are electrically energized given current toggle states & RKN cut-off.
 */
export function computeEnergizedModules(
  modules: PlacedDinModule[],
  rknTripped: boolean
): Map<string, boolean> {
  const firstInput = modules.find(
    (m) =>
      m.railIndex === 0 &&
      m.slotM === 0 &&
      (resolveDinTemplate(m.templateId)?.kind === 'mcb' ||
        resolveDinTemplate(m.templateId)?.kind === 'load-switch')
  );
  const inputOn = firstInput ? firstInput.isOn : true;
  const masterSwitch = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== firstInput?.id
  );
  const masterOn = masterSwitch ? masterSwitch.isOn : true;
  const rknModule = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay'
  );
  const rknPowerOk = !rknTripped && (!rknModule || rknModule.isOn);

  const rcdState = new Map<string, boolean>();
  for (const m of modules) {
    if (resolveDinTemplate(m.templateId)?.kind === 'rcd') {
      rcdState.set(m.id, m.isOn);
    }
  }

  const res = new Map<string, boolean>();
  for (const m of modules) {
    const tpl = resolveDinTemplate(m.templateId);
    if (m.id === firstInput?.id) {
      res.set(m.id, m.isOn);
      continue;
    }
    if (!inputOn) {
      res.set(m.id, false);
      continue;
    }
    if (tpl?.kind === 'voltage-relay') {
      res.set(m.id, m.isOn && !rknTripped);
      continue;
    }
    if (!rknPowerOk) {
      res.set(m.id, false);
      continue;
    }
    if (m.id === masterSwitch?.id) {
      res.set(m.id, m.isOn);
      continue;
    }
    const blockedByMaster =
      !masterOn &&
      !m.isNonDisconnectable &&
      tpl?.kind !== 'cross-module' &&
      tpl?.kind !== 'meter';
    if (blockedByMaster) {
      res.set(m.id, false);
      continue;
    }
    if (m.rcdGroupId && rcdState.get(m.rcdGroupId) === false) {
      res.set(m.id, false);
      continue;
    }
    res.set(m.id, m.isOn);
  }
  return res;
}

/**
 * Advances simulation by dtSec (typically 0.2s):
 * - Sums live current (A) on outgoing circuits, RCDs, Master Switch, RKN, and Input Breaker
 * - Integrates ГОСТ Р 50345 B/C/D thermal & magnetic tripping curves
 * - Integrates copper cable insulation temperature (°C) — catches "C25 on 2.5 mm²" fire hazard (>70°C)!
 */
export function stepSimulationTick(
  sim: SimulationState,
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  dtSec: number,
  outgoingCables: OutgoingCable[] = []
): { nextSim: SimulationState; trippedModuleIds: string[] } {
  const energized = computeEnergizedModules(modules, sim.rknTripped);
  const liveCurrentA: Record<string, number> = {};
  const thermalTripPct: Record<string, number> = { ...sim.thermalTripPct };
  const cableTempC: Record<string, number> = { ...sim.cableTempC };
  const tripReason: Record<string, string> = { ...sim.tripReason };
  let logs = sim.logs;
  const trippedModuleIds: string[] = [];

  const vEff = sim.supplyVoltageV;
  const firstInput = modules.find(
    (m) =>
      m.railIndex === 0 &&
      m.slotM === 0 &&
      (resolveDinTemplate(m.templateId)?.kind === 'mcb' ||
        resolveDinTemplate(m.templateId)?.kind === 'load-switch')
  );
  const masterSwitch = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== firstInput?.id
  );
  const rknModule = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay'
  );

  // 1. Outgoing circuit currents (MCB / RCBO)
  const rcdCurrentAccum = new Map<string, number>();
  let totalPhaseCurrentA = { L1: 0, L2: 0, L3: 0 };
  let masterCurrentA = 0;

  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) continue;
    if (mod.id === firstInput?.id) continue;

    if (tpl.kind === 'mcb' || tpl.kind === 'rcbo') {
      const isLive = energized.get(mod.id) ?? false;
      const appIds = sim.lineAppliances[mod.id] ?? [];
      let totalW = 0;
      for (const aid of appIds) {
        totalW += APPLIANCE_MAP[aid]?.powerW ?? 0;
      }
      // Include active appliances configured on linked Outgoing Cables!
      for (const cab of outgoingCables) {
        if (cab.linkedModuleId !== mod.id) continue;
        for (const ap of cab.appliances) {
          if (ap.active) totalW += ap.powerW;
        }
      }
      // If neutral break raises voltage to 380V on active resistive loads, current jumps proportionally
      const voltFactor = vEff / 230;
      const denom = tpl.poles >= 3 ? Math.sqrt(3) * 400 : 230;
      const currentA = isLive && totalW > 0 ? Number(((totalW / denom) * voltFactor).toFixed(1)) : 0;
      liveCurrentA[mod.id] = currentA;

      if (mod.rcdGroupId) {
        rcdCurrentAccum.set(mod.rcdGroupId, (rcdCurrentAccum.get(mod.rcdGroupId) ?? 0) + currentA);
      }
      if (!mod.isNonDisconnectable) {
        masterCurrentA += currentA;
      }
      if (enclosure.supplyType === '1p-230') {
        totalPhaseCurrentA.L1 += currentA;
      } else if (mod.phase === '3P' || tpl.poles >= 3) {
        totalPhaseCurrentA.L1 += currentA;
        totalPhaseCurrentA.L2 += currentA;
        totalPhaseCurrentA.L3 += currentA;
      } else if (mod.phase === 'L2') {
        totalPhaseCurrentA.L2 += currentA;
      } else if (mod.phase === 'L3') {
        totalPhaseCurrentA.L3 += currentA;
      } else {
        totalPhaseCurrentA.L1 += currentA;
      }

      // 1a. Cable insulation thermal model (ambient 24°C, PVC rated 70°C)
      const cableMm2 = mod.cableMm2 ?? 2.5;
      const maxSafeA = maxBreakerForCopperCable(cableMm2);
      const loadRatioCable = currentA / Math.max(1, maxSafeA);
      // Equilibrium temp: 24°C at 0A, ~52°C at 1.0×I_safe, ~96°C at 1.45×I_safe, >130°C at 1.8×
      const targetTemp = 24 + 28 * loadRatioCable * loadRatioCable;
      const prevTemp = cableTempC[mod.id] ?? 24;
      const rate = targetTemp > prevTemp ? 0.55 : 0.35;
      const nextTemp = Number((prevTemp + (targetTemp - prevTemp) * Math.min(1, dtSec * rate)).toFixed(1));
      cableTempC[mod.id] = nextTemp;

      if (prevTemp < 70 && nextTemp >= 70) {
        logs = appendLog(
          logs,
          'fire',
          `ОПАСНОСТЬ ПОЖАРА на «${mod.label}»: кабель ${cableMm2} мм² перегрет до ${nextTemp}°C (${currentA}А > нормы ${maxSafeA}А)! Изоляция плавится раньше срабатывания автомата ${tpl.shortName}!`
        );
      }

      // 1b. Breaker B/C/D thermal & magnetic trip curve (ГОСТ Р 50345)
      const ratedA = tpl.ratedA ?? 16;
      const ratio = currentA / Math.max(1, ratedA);
      const magThreshold = tpl.curve === 'B' ? 3.5 : tpl.curve === 'D' ? 12 : 6.5;
      const prevHeat = thermalTripPct[mod.id] ?? 0;

      if (isLive && ratio >= magThreshold) {
        // Instant electromagnetic trip
        thermalTripPct[mod.id] = 100;
        trippedModuleIds.push(mod.id);
        tripReason[mod.id] = `Э/м отсечка кривой ${tpl.curve ?? 'C'} (${currentA}А ≥ ${magThreshold}×${ratedA}А)`;
        logs = appendLog(
          logs,
          'trip',
          `Отщёлкнулся «${mod.label}» (${tpl.shortName}): мгновенная отсечка ${currentA}А.`
        );
      } else if (isLive && ratio > 1.13) {
        // Accelerated interactive thermal release:
        // At 1.45×In -> trips in ~4–5s; at 2.0×In -> trips in ~1.5s
        const deltaPct = Math.pow(ratio - 1.1, 1.85) * 48 * dtSec;
        const nextHeat = Math.min(100, prevHeat + deltaPct);
        thermalTripPct[mod.id] = Number(nextHeat.toFixed(1));
        if (nextHeat >= 100) {
          trippedModuleIds.push(mod.id);
          tripReason[mod.id] = `Тепловой расцепитель: перегрузка ${currentA}А (${ratio.toFixed(2)}×${ratedA}А)`;
          logs = appendLog(
            logs,
            'trip',
            `Отщёлкнулся «${mod.label}» (${tpl.shortName}): тепловая защита при ${currentA}А (${ratio.toFixed(2)}×Iн).`
          );
        }
      } else {
        // Cool down bimetallic strip when load drops below 1.13×In
        thermalTripPct[mod.id] = Number(Math.max(0, prevHeat - 16 * dtSec).toFixed(1));
      }
    }
  }

  // 2. Upstream aggregates: RCDs, Master Switch, RKN, Input Breaker
  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) continue;
    if (tpl.kind === 'rcd') {
      liveCurrentA[mod.id] = Number((rcdCurrentAccum.get(mod.id) ?? 0).toFixed(1));
    } else if (mod.id === masterSwitch?.id) {
      liveCurrentA[mod.id] = Number(masterCurrentA.toFixed(1));
    } else if (mod.id === rknModule?.id) {
      const peakPhase = Math.max(totalPhaseCurrentA.L1, totalPhaseCurrentA.L2, totalPhaseCurrentA.L3);
      liveCurrentA[mod.id] = Number(peakPhase.toFixed(1));
    } else if (mod.id === firstInput?.id) {
      const peakPhase = Math.max(totalPhaseCurrentA.L1, totalPhaseCurrentA.L2, totalPhaseCurrentA.L3);
      liveCurrentA[mod.id] = Number(peakPhase.toFixed(1));
      const ratedIn = tpl.ratedA ?? enclosure.incomingBreakerA;
      const ratioIn = peakPhase / Math.max(1, ratedIn);
      const prevHeat = thermalTripPct[mod.id] ?? 0;
      if (mod.isOn && ratioIn > 1.13) {
        const nextHeat = Math.min(100, prevHeat + Math.pow(ratioIn - 1.1, 1.85) * 42 * dtSec);
        thermalTripPct[mod.id] = Number(nextHeat.toFixed(1));
        if (nextHeat >= 100) {
          trippedModuleIds.push(mod.id);
          tripReason[mod.id] = `Вводная перегрузка ${peakPhase.toFixed(1)}А > ${ratedIn}А`;
          logs = appendLog(
            logs,
            'trip',
            `ОТКЛЮЧИЛСЯ ВВОДНОЙ АВТОМАТ «${mod.label}» (${peakPhase.toFixed(1)}А > ${ratedIn}А) — обесточен весь щит!`
          );
        }
      } else {
        thermalTripPct[mod.id] = Number(Math.max(0, prevHeat - 14 * dtSec).toFixed(1));
      }
    }
  }

  const fireAlarmModuleIds = Object.entries(cableTempC)
    .filter(([, temp]) => temp >= 70)
    .map(([id]) => id);

  return {
    nextSim: {
      ...sim,
      liveCurrentA,
      thermalTripPct,
      cableTempC,
      tripReason,
      fireAlarmModuleIds,
      logs,
    },
    trippedModuleIds,
  };
}

/**
 * Triggers a 1-click Short Circuit (КЗ) on target circuit and checks selectivity.
 */
export function triggerShortCircuitFault(
  sim: SimulationState,
  modules: PlacedDinModule[],
  targetModuleId: string
): { nextSim: SimulationState; trippedModuleIds: string[] } {
  const mod = modules.find((m) => m.id === targetModuleId);
  if (!mod) return { nextSim: sim, trippedModuleIds: [] };
  const tpl = resolveDinTemplate(mod.templateId);
  const energized = computeEnergizedModules(modules, sim.rknTripped);
  if (!energized.get(mod.id)) {
    return {
      nextSim: {
        ...sim,
        logs: appendLog(sim.logs, 'warn', `Линия «${mod.label}» уже обесточена — КЗ не произошло.`),
      },
      trippedModuleIds: [],
    };
  }

  const firstInput = modules.find(
    (m) =>
      m.railIndex === 0 &&
      m.slotM === 0 &&
      resolveDinTemplate(m.templateId)?.kind === 'mcb'
  );
  const firstInputTpl = firstInput ? resolveDinTemplate(firstInput.templateId) : null;

  const tripped: string[] = [mod.id];
  const tripReason = {
    ...sim.tripReason,
    [mod.id]: 'Короткое замыкание (~180А) — э/м отсечка',
  };

  // Check selectivity: if group breaker has same or higher curve/rating near input breaker (e.g. C25 under C25/C32), input also trips!
  const groupA = tpl?.ratedA ?? 16;
  const inputA = firstInputTpl?.ratedA ?? 40;
  const nonSelective = firstInput && firstInput.id !== mod.id && groupA >= inputA * 0.75;
  let logs = sim.logs;

  if (nonSelective && firstInput) {
    tripped.push(firstInput.id);
    tripReason[firstInput.id] = 'Неселективное отключение вместе с групповым при КЗ';
    logs = appendLog(
      logs,
      'trip',
      `КЗ на «${mod.label}» (180А): отщёлкнулся и групповой (${groupA}А), и вводной «${firstInput.label}» (${inputA}А) — нет селективности!`
    );
  } else {
    logs = appendLog(
      logs,
      'ok',
      `КЗ на «${mod.label}» (180А): мгновенно отщёлкнулся только групповой ${tpl?.shortName ?? ''}. Вводной автомат удержался!`
    );
  }

  return {
    nextSim: { ...sim, tripReason, logs },
    trippedModuleIds: tripped,
  };
}

/**
 * Triggers a 1-click Earth Leakage / Touch Fault (30 mA) on target circuit.
 * Demonstrates:
 * - RCD/RCBO trips in 28 ms (even in 2-wire TN-C without PE!)
 * - Shared neutral bus N between 2 RCDs causes BOTH to falsely trip
 * - Unprotected circuit triggers life-safety electrocution alarm
 */
export function triggerLeakageFault(
  sim: SimulationState,
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  targetModuleId: string
): { nextSim: SimulationState; trippedModuleIds: string[] } {
  const mod = modules.find((m) => m.id === targetModuleId);
  if (!mod) return { nextSim: sim, trippedModuleIds: [] };
  const tpl = resolveDinTemplate(mod.templateId);
  const energized = computeEnergizedModules(modules, sim.rknTripped);
  if (!energized.get(mod.id)) {
    return {
      nextSim: {
        ...sim,
        logs: appendLog(sim.logs, 'warn', `Линия «${mod.label}» обесточена — утечки нет.`),
      },
      trippedModuleIds: [],
    };
  }

  // Case 1: Circuit itself is an RCBO (АВДТ)
  if (tpl?.kind === 'rcbo') {
    return {
      nextSim: {
        ...sim,
        tripReason: {
          ...sim.tripReason,
          [mod.id]: `Утечка 30 мА — АВДТ сработал за 24 мс`,
        },
        logs: appendLog(
          sim.logs,
          'ok',
          `Утечка 30 мА на «${mod.label}»: дифавтомат ${tpl.shortName} отсёк питание за 24 мс — человек спасён${enclosure.earthing === 'tn-c' ? ' (работает даже без PE!)' : ''}!`
        ),
      },
      trippedModuleIds: [mod.id],
    };
  }

  // Case 2: Circuit is under a group RCD
  const parentRcd = mod.rcdGroupId
    ? modules.find((m) => m.id === mod.rcdGroupId)
    : null;
  if (parentRcd) {
    const sharedN = parentRcd.neutralBusId?.trim() || 'N-общая';
    const siblingRcdsSharingN = modules.filter(
      (m) =>
        m.id !== parentRcd.id &&
        resolveDinTemplate(m.templateId)?.kind === 'rcd' &&
        (m.neutralBusId?.trim() || 'N-общая') === sharedN
    );

    const tripped = [parentRcd.id, ...siblingRcdsSharingN.map((r) => r.id)];
    const tripReason = { ...sim.tripReason };
    tripReason[parentRcd.id] = `Утечка 30 мА на «${mod.label}» (сработало за 28 мс)`;
    for (const sib of siblingRcdsSharingN) {
      tripReason[sib.id] = `Ложное срабатывание: общий ноль ${sharedN} с «${parentRcd.label}»!`;
    }

    const msg =
      siblingRcdsSharingN.length > 0
        ? `Утечка на «${mod.label}»: выбило «${parentRcd.label}» И ЕЩЁ ${siblingRcdsSharingN.length} УЗО из-за объединённого нуля (${sharedN})!`
        : `Утечка 30 мА на «${mod.label}»: сработало «${parentRcd.label}» за 28 мс — человек спасён${enclosure.earthing === 'tn-c' ? ' (без земли PE!)' : ''}!`;

    return {
      nextSim: {
        ...sim,
        tripReason,
        logs: appendLog(sim.logs, siblingRcdsSharingN.length > 0 ? 'warn' : 'ok', msg),
      },
      trippedModuleIds: tripped,
    };
  }

  // Case 3: NO RCD protection at all -> fatal hazard!
  return {
    nextSim: {
      ...sim,
      logs: appendLog(
        sim.logs,
        'fire',
        `СМЕРТЕЛЬНАЯ ОПАСНОСТЬ на «${mod.label}»: утечка 30 мА НЕ отключена! Обычный автомат ${tpl?.shortName ?? ''} не чувствует утечку — требуется УЗО или АВДТ!`
      ),
    },
    trippedModuleIds: [],
  };
}

/**
 * Triggers a 1-click Neutral Break in the riser (voltage spikes to 380V).
 */
export function triggerNeutralBreakFault(
  sim: SimulationState,
  modules: PlacedDinModule[]
): SimulationState {
  const rkn = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay' && m.isOn
  );

  if (rkn) {
    return {
      ...sim,
      supplyVoltageV: 380,
      neutralBreakActive: true,
      rknTripped: true,
      appliancesBurned: false,
      tripReason: {
        ...sim.tripReason,
        [rkn.id]: 'Обрыв нуля (380В > 255В) — РКН отсёк за 0.03 с',
      },
      logs: appendLog(
        sim.logs,
        'ok',
        `ОБРЫВ НУЛЯ В СТОЯКЕ (380В!): «${rkn.label}» мгновенно отсёк щит за 0.03 с — вся бытовая техника спасена!`
      ),
    };
  }

  return {
    ...sim,
    supplyVoltageV: 380,
    neutralBreakActive: true,
    rknTripped: false,
    appliancesBurned: true,
    logs: appendLog(
      sim.logs,
      'fire',
      `АВАРИЯ — ОБРЫВ НУЛЯ (380В В РОЗЕТКАХ!): в щите отсутствует РКН! Холодильник, ТВ и электроника вышли из строя!`
    ),
  };
}
