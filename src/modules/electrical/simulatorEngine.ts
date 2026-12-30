import { resolveDinTemplate } from './catalog';
import { maxBreakerForCable } from './pueEngine';
import { ConductorMaterial, EnclosureConfig, OutgoingCable, PlacedDinModule } from './types';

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

export type AtsInputFault = 'ok' | 'blackout' | 'undervoltage' | 'overvoltage' | 'phase-loss';

export type AtsMachinePhase =
  | 'idle'
  | 'confirm-loss'
  | 'gen-starting'
  | 'switching-zero'
  | 'return-wait'
  | 'gen-cooldown';

export interface AtsRuntimeState {
  input1Status: AtsInputFault;
  input2Status: AtsInputFault;
  /** Currently closed & energized bus source: 1 = Input 1, 2 = Input 2, 0 = Open / De-energized */
  activeSource: 0 | 1 | 2;
  phase: AtsMachinePhase;
  countdownSec: number;
  pendingTargetSource: 0 | 1 | 2;
  generatorRunning: boolean;
  statusText: string;
}

export type TestBenchScope = 'single' | 'panel';

export interface SimulationState {
  active: boolean;
  /** 'single' = load only selected targetModuleId (no background cable pileup); 'panel' = full panel load */
  scope: TestBenchScope;
  /** Currently focused module under test in single mode */
  targetModuleId: string | null;
  /** Manual test load current (A) injected directly per moduleId */
  manualTestCurrentA: Record<string, number>;
  /** Attached appliances per outgoing MCB/RCBO moduleId */
  lineAppliances: Record<string, string[]>;
  /** Supply phase voltage (230V nominal, 380V on neutral break) */
  supplyVoltageV: number;
  neutralBreakActive: boolean;
  rknTripped: boolean;
  appliancesBurned: boolean;
  /** Real-time ATS (АВР) dual-source state machine */
  ats: AtsRuntimeState;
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

export function createInitialAtsState(): AtsRuntimeState {
  return {
    input1Status: 'ok',
    input2Status: 'ok',
    activeSource: 1,
    phase: 'idle',
    countdownSec: 0,
    pendingTargetSource: 1,
    generatorRunning: false,
    statusText: 'Ввод 1 (Основная сеть) · Норма',
  };
}

export function createInitialSimulationState(): SimulationState {
  return {
    active: false,
    scope: 'single',
    targetModuleId: null,
    manualTestCurrentA: {},
    lineAppliances: {},
    supplyVoltageV: 230,
    neutralBreakActive: false,
    rknTripped: false,
    appliancesBurned: false,
    ats: createInitialAtsState(),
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

export function findAtsDevice(modules: PlacedDinModule[]): PlacedDinModule | undefined {
  return (
    modules.find((m) => resolveDinTemplate(m.templateId)?.kind === 'ats') ??
    modules.find((m) => resolveDinTemplate(m.templateId)?.kind === 'transfer-switch') ??
    modules.find((m) => resolveDinTemplate(m.templateId)?.kind === 'ats-controller')
  );
}

export function findInputBreakerModule(modules: PlacedDinModule[]): PlacedDinModule | undefined {
  const isSwitch = (m: PlacedDinModule) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'mcb' || k === 'load-switch';
  };
  return (
    modules.find(
      (m) => isSwitch(m) && (m.zone === 'Ввод' || m.label.toLowerCase().includes('ввод'))
    ) ?? modules.find((m) => m.railIndex === 0 && m.slotM === 0 && isSwitch(m))
  );
}

/**
 * Advances real-world ATS (АВР) state machine by dtSec:
 * - Reacts BOTH to Test Bench input faults AND to flipping the main Input 1 breaker (QF1) OFF/ON!
 * - Mechanical & electrical interlock (guaranteed break-before-make through '0' position!)
 * - Priority modes: 'input1' | 'equal' | 'input2'
 * - Reserve types: 'grid-2' (second utility line) | 'generator' (auto-start warmup & cooldown)
 * - Auto vs Manual modes (including manual I-0-II transfer switch)
 */
export function stepAtsStateMachine(
  prevAts: AtsRuntimeState,
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  dtSec: number,
  logs: SimLogEntry[]
): { ats: AtsRuntimeState; logs: SimLogEntry[] } {
  const atsMod = findAtsDevice(modules);
  if (!atsMod) {
    return { ats: prevAts, logs };
  }

  const tpl = resolveDinTemplate(atsMod.templateId);
  const firstInput = findInputBreakerModule(modules);
  const isManualSwitch = tpl?.kind === 'transfer-switch' || enclosure.atsMode === 'manual';
  const reserveKind = enclosure.atsReserveKind ?? 'grid-2';
  const priority = enclosure.atsPriority ?? 'input1';
  const tLoss = Math.max(0.4, enclosure.atsTransferDelaySec ?? 1.5);
  const tReturn = Math.max(0.6, enclosure.atsReturnDelaySec ?? 4.0);
  const tWarmup = Math.max(1.0, enclosure.atsGenWarmupSec ?? 3.5);

  const input1BreakerOn = firstInput ? firstInput.isOn : true;
  const in1Ok = prevAts.input1Status === 'ok' && input1BreakerOn;
  const in2Available = prevAts.input2Status === 'ok';
  let next: AtsRuntimeState = { ...prevAts };
  let nextLogs = logs;

  // Manual I-0-II switch OR ATS in Manual mode
  if (isManualSwitch) {
    const manualPos: 0 | 1 | 2 = atsMod.atsManualPosition ?? (atsMod.isOn ? 1 : 0);
    const energizedSrc: 0 | 1 | 2 =
      manualPos === 1 && in1Ok ? 1 : manualPos === 2 && in2Available ? 2 : 0;
    next.activeSource = energizedSrc;
    next.phase = 'idle';
    next.countdownSec = 0;
    next.pendingTargetSource = manualPos;
    next.statusText =
      manualPos === 0
        ? 'Ручной режим · Положение «0» (всё отключено)'
        : manualPos === 1
          ? in1Ok
            ? 'Ручной режим · Ввод 1 (Сеть)'
            : 'Ручной режим · Ввод 1 в аварии (нет питания)'
          : in2Available
            ? `Ручной режим · Ввод 2 (${reserveKind === 'generator' ? 'Генератор' : 'Резерв'})`
            : 'Ручной режим · Ввод 2 в аварии (нет питания)';
    return { ats: next, logs: nextLogs };
  }

  // Controller-only check: needs >= 2 contactors to actually switch
  if (tpl?.kind === 'ats-controller') {
    const contactors = modules.filter(
      (m) => resolveDinTemplate(m.templateId)?.kind === 'contactor'
    );
    if (contactors.length < 2) {
      next.activeSource = in1Ok ? 1 : 0;
      next.phase = 'idle';
      next.statusText = 'Контроллер АВР: добавьте 2 контактора КМ1/КМ2 для переключения';
      return { ats: next, logs: nextLogs };
    }
  }

  // Auto ATS always monitors both inputs regardless of any prior manual '0' position
  // Handle active timed transitions first
  if (next.phase !== 'idle') {
    const rem = Math.max(0, Number((next.countdownSec - dtSec).toFixed(2)));
    next.countdownSec = rem;

    if (next.phase === 'confirm-loss') {
      // Cancel if active source recovered during confirmation delay
      if (
        (next.activeSource === 1 && in1Ok) ||
        (next.activeSource === 2 && in2Available)
      ) {
        next.phase = 'idle';
        next.countdownSec = 0;
        next.statusText = `Ввод ${next.activeSource} восстановился до переключения`;
        return { ats: next, logs: nextLogs };
      }
      if (rem > 0) {
        next.statusText = `АВР: подтверждение аварии Ввода ${next.activeSource || 1} (${rem.toFixed(1)} с)...`;
        return { ats: next, logs: nextLogs };
      }
      // Confirmed loss -> break current source immediately (interlock!)
      next.activeSource = 0;
      const target = next.pendingTargetSource;
      if (target === 2 && reserveKind === 'generator' && !next.generatorRunning && in2Available) {
        next.phase = 'gen-starting';
        next.countdownSec = tWarmup;
        next.statusText = `АВР: автозапуск и прогрев генератора (${tWarmup.toFixed(1)} с)...`;
        nextLogs = appendLog(
          nextLogs,
          'warn',
          `АВР: Ввод 1 потерян — подана команда автозапуска генератора (прогрев ${tWarmup.toFixed(1)} с).`
        );
        return { ats: next, logs: nextLogs };
      }
      if ((target === 1 && in1Ok) || (target === 2 && in2Available)) {
        next.phase = 'switching-zero';
        next.countdownSec = 0.4;
        next.statusText = `АВР: разрыв через «0» (блокировка) → Ввод ${target}...`;
        return { ats: next, logs: nextLogs };
      }
      next.phase = 'idle';
      next.statusText = 'АВР: оба ввода в аварии — нагрузка обесточена';
      return { ats: next, logs: nextLogs };
    }

    if (next.phase === 'gen-starting') {
      if (!in2Available) {
        next.phase = 'idle';
        next.generatorRunning = false;
        next.statusText = 'АВР: ошибка пуска генератора (Ввод 2 недоступен)';
        nextLogs = appendLog(nextLogs, 'trip', 'АВР: генератор не вышел на режим — Ввод 2 недоступен!');
        return { ats: next, logs: nextLogs };
      }
      if (rem > 0) {
        next.statusText = `АВР: прогрев генератора (${rem.toFixed(1)} с)...`;
        return { ats: next, logs: nextLogs };
      }
      next.generatorRunning = true;
      next.phase = 'switching-zero';
      next.countdownSec = 0.4;
      next.statusText = 'АВР: генератор готов — переключение через «0» на Ввод 2...';
      nextLogs = appendLog(nextLogs, 'ok', 'АВР: генератор вышел на рабочее напряжение 230/400В.');
      return { ats: next, logs: nextLogs };
    }

    if (next.phase === 'return-wait') {
      const target = next.pendingTargetSource;
      const targetStillOk = (target === 1 && in1Ok) || (target === 2 && in2Available);
      if (!targetStillOk) {
        next.phase = 'idle';
        next.countdownSec = 0;
        next.statusText = `АВР: возврат отменён — Ввод ${target} нестабилен`;
        return { ats: next, logs: nextLogs };
      }
      if (rem > 0) {
        next.statusText = `АВР: контроль стабильности Ввода ${target} (${rem.toFixed(1)} с)...`;
        return { ats: next, logs: nextLogs };
      }
      next.activeSource = 0;
      next.phase = 'switching-zero';
      next.countdownSec = 0.4;
      next.statusText = `АВР: обратный переход через «0» → Ввод ${target}...`;
      return { ats: next, logs: nextLogs };
    }

    if (next.phase === 'switching-zero') {
      next.activeSource = 0;
      if (rem > 0) {
        next.statusText = `АВР: пауза в «0» (взаимная блокировка) → Ввод ${next.pendingTargetSource}...`;
        return { ats: next, logs: nextLogs };
      }
      const target = next.pendingTargetSource;
      const ok = (target === 1 && in1Ok) || (target === 2 && in2Available);
      if (ok) {
        next.activeSource = target;
        nextLogs = appendLog(
          nextLogs,
          'ok',
          `АВР: питание переведено на Ввод ${target} (${target === 1 ? 'Основная сеть' : reserveKind === 'generator' ? 'Генератор' : 'Резервная линия'}).`
        );
        if (target === 1 && next.generatorRunning) {
          next.phase = 'gen-cooldown';
          next.countdownSec = 3.0;
          next.statusText = 'Ввод 1 (Сеть) · Охлаждение генератора (3.0 с)...';
        } else {
          next.phase = 'idle';
          next.statusText =
            target === 1
              ? 'Ввод 1 (Основная сеть) · Норма'
              : `Ввод 2 (${reserveKind === 'generator' ? 'Генератор' : 'Резервная линия'}) · Активен`;
        }
      } else {
        next.phase = 'idle';
        next.activeSource = 0;
        next.statusText = 'АВР: целевой ввод пропал при переключении';
      }
      return { ats: next, logs: nextLogs };
    }

    if (next.phase === 'gen-cooldown') {
      if (rem > 0) {
        next.statusText = `Ввод 1 (Сеть) · Охлаждение генератора (${rem.toFixed(1)} с)...`;
        return { ats: next, logs: nextLogs };
      }
      next.generatorRunning = false;
      next.phase = 'idle';
      next.statusText = 'Ввод 1 (Основная сеть) · Генератор остановлен';
      nextLogs = appendLog(nextLogs, 'ok', 'АВР: генератор охлаждён и остановлен (дежурный режим).');
      return { ats: next, logs: nextLogs };
    }
  }

  // Idle state evaluation
  const cur = next.activeSource;
  const curHealthy = (cur === 1 && in1Ok) || (cur === 2 && in2Available);

  if (!curHealthy) {
    // Current source lost or never energized
    const fallbackTarget: 0 | 1 | 2 =
      cur === 1
        ? in2Available
          ? 2
          : 0
        : cur === 2
          ? in1Ok
            ? 1
            : 0
          : priority === 'input2'
            ? in2Available
              ? 2
              : in1Ok
                ? 1
                : 0
            : in1Ok
              ? 1
              : in2Available
                ? 2
                : 0;

    if (fallbackTarget === 0) {
      next.activeSource = 0;
      next.statusText = 'АВР: оба ввода в аварии — щит обесточен';
      return { ats: next, logs: nextLogs };
    }

    next.pendingTargetSource = fallbackTarget;
    next.phase = 'confirm-loss';
    next.countdownSec = cur === 0 ? 0.4 : tLoss;
    next.statusText = `АВР: обнаружена авария Ввода ${cur || 1} — переход на Ввод ${fallbackTarget} (${next.countdownSec.toFixed(1)} с)...`;
    nextLogs = appendLog(
      nextLogs,
      'warn',
      `АВР: авария на Вводе ${cur || 1} (${cur === 2 ? prevAts.input2Status : prevAts.input1Status}) — запущен таймер переключения на Ввод ${fallbackTarget}.`
    );
    return { ats: next, logs: nextLogs };
  }

  // Current source is healthy -> check priority return (only if priority !== 'equal')
  if (priority === 'input1' && cur === 2 && in1Ok) {
    next.pendingTargetSource = 1;
    next.phase = 'return-wait';
    next.countdownSec = tReturn;
    next.statusText = `АВР: Ввод 1 восстановился — выдержка возврата (${tReturn.toFixed(1)} с)...`;
    nextLogs = appendLog(
      nextLogs,
      'ok',
      `АВР: Ввод 1 (основной) восстановлен — ожидание стабильности ${tReturn.toFixed(1)} с перед обратным переходом.`
    );
    return { ats: next, logs: nextLogs };
  }

  if (priority === 'input2' && cur === 1 && in2Available) {
    next.pendingTargetSource = 2;
    next.phase = 'return-wait';
    next.countdownSec = tReturn;
    next.statusText = `АВР: Ввод 2 (приоритетный) восстановлен — выдержка (${tReturn.toFixed(1)} с)...`;
    return { ats: next, logs: nextLogs };
  }

  next.statusText =
    cur === 1
      ? 'Ввод 1 (Основная сеть) · Норма'
      : `Ввод 2 (${reserveKind === 'generator' ? 'Генератор' : 'Резервная линия'}) · Активен${priority === 'equal' ? ' (равнозначн.)' : ''}`;
  return { ats: next, logs: nextLogs };
}

/**
 * Computes which modules are electrically energized given current toggle states, ATS source & RKN cut-off.
 */
export function computeEnergizedModules(
  modules: PlacedDinModule[],
  rknTripped: boolean,
  atsState?: AtsRuntimeState
): Map<string, boolean> {
  const firstInput = findInputBreakerModule(modules);
  const atsMod = findAtsDevice(modules);
  const input1Live = (!atsState || atsState.input1Status === 'ok') && (firstInput ? firstInput.isOn : true);
  const input2Live = !atsState || atsState.input2Status === 'ok';
  const inputOn = atsMod
    ? Boolean(
        atsState
          ? (atsState.activeSource === 1 && input1Live) ||
            (atsState.activeSource === 2 && input2Live)
          : atsMod.isOn
      )
    : input1Live;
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
      res.set(m.id, m.isOn && input1Live);
      continue;
    }
    if (m.id === atsMod?.id) {
      res.set(m.id, inputOn);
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
  const atsStep = stepAtsStateMachine(sim.ats, enclosure, modules, dtSec, sim.logs);
  const nextAts = atsStep.ats;
  let logs = atsStep.logs;
  const energized = computeEnergizedModules(modules, sim.rknTripped, nextAts);
  const liveCurrentA: Record<string, number> = {};
  const thermalTripPct: Record<string, number> = { ...sim.thermalTripPct };
  const cableTempC: Record<string, number> = { ...sim.cableTempC };
  const tripReason: Record<string, string> = { ...sim.tripReason };
  const trippedModuleIds: string[] = [];

  const vEff = sim.supplyVoltageV;
  const voltFactor = vEff / 230;
  const normalizedScope: TestBenchScope = sim.scope ?? 'single';
  const isSingleScope = normalizedScope === 'single';
  const targetId = sim.targetModuleId ?? null;
  const manualMap = sim.manualTestCurrentA ?? {};

  const firstInput = findInputBreakerModule(modules);
  const atsMod = findAtsDevice(modules);
  const masterSwitch = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== firstInput?.id
  );
  const rknModule = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay'
  );

  // Helper: compute manual + appliance current (A) for a specific module
  const calcDirectTestCurrentA = (mod: PlacedDinModule, poles: number, includeBackgroundCables: boolean) => {
    const isLive = energized.get(mod.id) ?? false;
    if (!isLive) return 0;
    const manualA = Math.max(0, manualMap[mod.id] ?? 0);
    const appIds = sim.lineAppliances[mod.id] ?? [];
    let totalW = 0;
    for (const aid of appIds) {
      totalW += APPLIANCE_MAP[aid]?.powerW ?? 0;
    }
    if (includeBackgroundCables) {
      for (const cab of outgoingCables) {
        if (cab.linkedModuleId !== mod.id) continue;
        for (const ap of cab.appliances) {
          if (ap.active) totalW += ap.powerW;
        }
      }
    }
    const denom = poles >= 3 ? Math.sqrt(3) * 400 : 230;
    const appA = totalW > 0 ? (totalW / denom) * voltFactor : 0;
    return Number((manualA + appA).toFixed(1));
  };

  // 1. Outgoing & inline circuits
  const rcdCurrentAccum = new Map<string, number>();
  const totalPhaseCurrentA = { L1: 0, L2: 0, L3: 0 };
  let masterCurrentA = 0;

  const addToPhaseTotals = (mod: PlacedDinModule, poles: number, currentA: number) => {
    if (currentA <= 0) return;
    if (enclosure.supplyType === '1p-230') {
      totalPhaseCurrentA.L1 += currentA;
    } else if (mod.phase === '3P' || poles >= 3) {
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
  };

  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) continue;
    if (mod.id === firstInput?.id) continue;

    // In 'single' mode, only the focused target module receives active test load; all others cool down cleanly
    const isTarget = !isSingleScope || mod.id === targetId;

    if (tpl.kind === 'mcb' || tpl.kind === 'rcbo') {
      const isLive = energized.get(mod.id) ?? false;
      const currentA = isTarget
        ? calcDirectTestCurrentA(mod, tpl.poles, !isSingleScope)
        : 0;
      liveCurrentA[mod.id] = currentA;

      if (currentA > 0) {
        if (mod.rcdGroupId) {
          rcdCurrentAccum.set(mod.rcdGroupId, (rcdCurrentAccum.get(mod.rcdGroupId) ?? 0) + currentA);
        }
        if (!mod.isNonDisconnectable) {
          masterCurrentA += currentA;
        }
        addToPhaseTotals(mod, tpl.poles, currentA);
      }

      // 1a. Cable insulation thermal model (ambient 24°C, PVC rated 70°C, Cu vs Al resistivity)
      const linkedCab = outgoingCables.find((c) => c.linkedModuleId === mod.id);
      const cableMm2 = linkedCab?.gaugeMm2 ?? mod.cableMm2 ?? 2.5;
      const cableMat: ConductorMaterial = linkedCab?.material ?? mod.cableMaterial ?? 'cu';
      const maxSafeA = maxBreakerForCable(cableMm2, cableMat);
      const loadRatioCable = currentA / Math.max(1, maxSafeA);
      const targetTemp = 24 + 28 * loadRatioCable * loadRatioCable;
      const prevTemp = cableTempC[mod.id] ?? 24;
      const rate = targetTemp > prevTemp ? 0.55 : 0.45;
      const nextTemp = Number((prevTemp + (targetTemp - prevTemp) * Math.min(1, dtSec * rate)).toFixed(1));
      cableTempC[mod.id] = nextTemp;

      if (prevTemp < 70 && nextTemp >= 70) {
        logs = appendLog(
          logs,
          'fire',
          `ОПАСНОСТЬ ПОЖАРА на «${mod.label}»: ${cableMat === 'al' ? 'алюминиевый' : 'медный'} кабель ${cableMm2} мм² перегрет до ${nextTemp}°C (${currentA}А > нормы ${maxSafeA}А)! Изоляция плавится раньше срабатывания автомата ${tpl.shortName}!`
        );
      }

      // 1b. Breaker B/C/D thermal & magnetic trip curve (ГОСТ Р 50345)
      const ratedA = tpl.ratedA ?? 16;
      const ratio = currentA / Math.max(1, ratedA);
      const magThreshold = tpl.curve === 'B' ? 3.5 : tpl.curve === 'D' ? 12 : 6.5;
      const prevHeat = thermalTripPct[mod.id] ?? 0;

      if (isLive && ratio >= magThreshold) {
        thermalTripPct[mod.id] = 100;
        trippedModuleIds.push(mod.id);
        tripReason[mod.id] = `Э/м отсечка кривой ${tpl.curve ?? 'C'} (${currentA}А ≥ ${magThreshold}×${ratedA}А)`;
        logs = appendLog(
          logs,
          'trip',
          `Отщёлкнулся «${mod.label}» (${tpl.shortName}): мгновенная отсечка ${currentA}А.`
        );
      } else if (isLive && ratio > 1.13) {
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
        thermalTripPct[mod.id] = Number(Math.max(0, prevHeat - 18 * dtSec).toFixed(1));
      }
    } else if (
      isTarget &&
      (tpl.kind === 'rcd' ||
        tpl.kind === 'load-switch' ||
        tpl.kind === 'contactor' ||
        tpl.kind === 'voltage-relay')
    ) {
      // Direct overload test on an RCD / Load-Switch / Contactor / RKN (no built-in thermal breaker!)
      const currentA = calcDirectTestCurrentA(mod, tpl.poles, false);
      if (currentA > 0 || (isSingleScope && mod.id === targetId)) {
        if (tpl.kind === 'rcd') {
          rcdCurrentAccum.set(mod.id, (rcdCurrentAccum.get(mod.id) ?? 0) + currentA);
        }
        if (mod.id === masterSwitch?.id) {
          masterCurrentA += currentA;
        }
        addToPhaseTotals(mod, tpl.poles, currentA);
        liveCurrentA[mod.id] = currentA;

        const ratedDev = tpl.ratedA ?? 40;
        const ratioDev = currentA / Math.max(1, ratedDev);
        const targetTemp = 24 + 28 * ratioDev * ratioDev;
        const prevTemp = cableTempC[mod.id] ?? 24;
        const nextTemp = Number(
          (prevTemp + (targetTemp - prevTemp) * Math.min(1, dtSec * (targetTemp > prevTemp ? 0.55 : 0.45))).toFixed(1)
        );
        cableTempC[mod.id] = nextTemp;

        if (prevTemp < 70 && nextTemp >= 70) {
          logs = appendLog(
            logs,
            'fire',
            `ПЕРЕГРЕВ «${mod.label}» (${tpl.shortName}): ток ${currentA}А > номинала ${ratedDev}А! Этот аппарат не имеет защиты от перегрузки — срабатывание зависит от вводного автомата!`
          );
        }
      }
    }
  }

  // 2. Upstream aggregates: RCDs, Master Switch, RKN, Input Breaker
  // If the Input Breaker itself is the selected target, add its direct test current
  if (firstInput && (!isSingleScope || firstInput.id === targetId)) {
    const inTpl = resolveDinTemplate(firstInput.templateId);
    const directInA = calcDirectTestCurrentA(firstInput, inTpl?.poles ?? 2, false);
    if (directInA > 0) {
      addToPhaseTotals(firstInput, inTpl?.poles ?? 2, directInA);
    }
  }

  for (const mod of modules) {
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) continue;
    if (tpl.kind === 'rcd') {
      const rcdA = Number((rcdCurrentAccum.get(mod.id) ?? 0).toFixed(1));
      liveCurrentA[mod.id] = rcdA;
      // Check contact heating if RCD is overloaded by downstream lines
      if (!isSingleScope || mod.id !== targetId) {
        const ratedRcd = tpl.ratedA ?? 40;
        const ratioRcd = rcdA / Math.max(1, ratedRcd);
        const targetTemp = 24 + 28 * ratioRcd * ratioRcd;
        const prevTemp = cableTempC[mod.id] ?? 24;
        const nextTemp = Number(
          (prevTemp + (targetTemp - prevTemp) * Math.min(1, dtSec * (targetTemp > prevTemp ? 0.5 : 0.45))).toFixed(1)
        );
        cableTempC[mod.id] = nextTemp;
        if (prevTemp < 70 && nextTemp >= 70) {
          logs = appendLog(
            logs,
            'fire',
            `ПЕРЕГРЕВ УЗО «${mod.label}» (${rcdA}А > ${ratedRcd}А): контакты УЗО под угрозой! Номинал УЗО должен быть ≥ вводного автомата.`
          );
        }
      }
    } else if (mod.id === masterSwitch?.id) {
      liveCurrentA[mod.id] =
        energized.get(mod.id) ?? false ? Number(masterCurrentA.toFixed(1)) : 0;
    } else if (mod.id === rknModule?.id) {
      const peakPhase = Math.max(totalPhaseCurrentA.L1, totalPhaseCurrentA.L2, totalPhaseCurrentA.L3);
      liveCurrentA[mod.id] =
        energized.get(mod.id) ?? false ? Number(peakPhase.toFixed(1)) : 0;
    } else if (mod.id === firstInput?.id) {
      const peakPhase = Math.max(totalPhaseCurrentA.L1, totalPhaseCurrentA.L2, totalPhaseCurrentA.L3);
      // Input 1 breaker carries current ONLY when closed AND energized AND (no ATS or ATS is on Input 1)
      const input1CarriesLoad =
        mod.isOn &&
        (energized.get(mod.id) ?? false) &&
        (!atsMod || nextAts.activeSource === 1);
      const inputCurrentA = input1CarriesLoad ? peakPhase : 0;
      liveCurrentA[mod.id] = Number(inputCurrentA.toFixed(1));

      // Incoming cable thermal check
      const inMat: ConductorMaterial = enclosure.incomingCableMaterial ?? 'cu';
      const inMaxA = maxBreakerForCable(enclosure.incomingCableMm2, inMat);
      const inRatioCab = inputCurrentA / Math.max(1, inMaxA);
      const prevInTemp = cableTempC[mod.id] ?? 24;
      const targetInTemp = 24 + 28 * inRatioCab * inRatioCab;
      const nextInTemp = Number(
        (prevInTemp + (targetInTemp - prevInTemp) * Math.min(1, dtSec * (targetInTemp > prevInTemp ? 0.55 : 0.45))).toFixed(1)
      );
      cableTempC[mod.id] = nextInTemp;
      if (prevInTemp < 70 && nextInTemp >= 70) {
        logs = appendLog(
          logs,
          'fire',
          `ПЕРЕГРЕВ ВВОДНОГО КАБЕЛЯ (${inMat === 'al' ? 'Al' : 'Cu'} ${enclosure.incomingCableMm2} мм²): ${nextInTemp}°C при ${inputCurrentA.toFixed(1)}А (норма ≤${inMaxA}А)!`
        );
      }

      const ratedIn = tpl.ratedA ?? enclosure.incomingBreakerA;
      const ratioIn = inputCurrentA / Math.max(1, ratedIn);
      const prevHeat = thermalTripPct[mod.id] ?? 0;

      if (tpl.kind === 'mcb') {
        const magIn = tpl.curve === 'B' ? 3.5 : tpl.curve === 'D' ? 12 : 6.5;
        if (input1CarriesLoad && ratioIn >= magIn) {
          thermalTripPct[mod.id] = 100;
          trippedModuleIds.push(mod.id);
          tripReason[mod.id] = `Э/м отсечка вводного (${inputCurrentA.toFixed(1)}А ≥ ${magIn}×${ratedIn}А)`;
          logs = appendLog(
            logs,
            'trip',
            `ОТКЛЮЧИЛСЯ ВВОДНОЙ АВТОМАТ «${mod.label}»: мгновенная э/м отсечка ${inputCurrentA.toFixed(1)}А!`
          );
        } else if (input1CarriesLoad && ratioIn > 1.13) {
          const nextHeat = Math.min(100, prevHeat + Math.pow(ratioIn - 1.1, 1.85) * 42 * dtSec);
          thermalTripPct[mod.id] = Number(nextHeat.toFixed(1));
          if (nextHeat >= 100) {
            trippedModuleIds.push(mod.id);
            tripReason[mod.id] = `Вводная перегрузка ${inputCurrentA.toFixed(1)}А > ${ratedIn}А`;
            logs = appendLog(
              logs,
              'trip',
              `ОТКЛЮЧИЛСЯ ВВОДНОЙ АВТОМАТ «${mod.label}» (${inputCurrentA.toFixed(1)}А > ${ratedIn}А) — обесточен весь щит!`
            );
          }
        } else {
          thermalTripPct[mod.id] = Number(Math.max(0, prevHeat - 16 * dtSec).toFixed(1));
        }
      } else {
        // Input is a manual load-switch (ВН-32) — no overcurrent release!
        thermalTripPct[mod.id] = 0;
      }
    }
  }

  const fireAlarmModuleIds = Object.entries(cableTempC)
    .filter(([, temp]) => temp >= 70)
    .map(([id]) => id);

  return {
    nextSim: {
      ...sim,
      scope: normalizedScope,
      targetModuleId: targetId,
      manualTestCurrentA: manualMap,
      ats: nextAts,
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
  const energized = computeEnergizedModules(modules, sim.rknTripped, sim.ats);
  if (!energized.get(mod.id)) {
    return {
      nextSim: {
        ...sim,
        logs: appendLog(sim.logs, 'warn', `Аппарат «${mod.label}» уже обесточен — КЗ не произошло.`),
      },
      trippedModuleIds: [],
    };
  }

  const firstInput = findInputBreakerModule(modules);
  const firstInputTpl = firstInput ? resolveDinTemplate(firstInput.templateId) : null;
  const inputCanTrip = Boolean(firstInput && firstInputTpl?.kind === 'mcb');

  // Case A: Target itself is the Input Breaker / Input Load-Switch
  if (firstInput && mod.id === firstInput.id) {
    if (inputCanTrip) {
      return {
        nextSim: {
          ...sim,
          tripReason: {
            ...sim.tripReason,
            [mod.id]: 'КЗ на вводе (~180А) — э/м отсечка вводного',
          },
          logs: appendLog(
            sim.logs,
            'trip',
            `КЗ на вводном «${mod.label}» (~180А): сработала мгновенная э/м отсечка вводного автомата.`
          ),
        },
        trippedModuleIds: [mod.id],
      };
    }
    return {
      nextSim: {
        ...sim,
        logs: appendLog(
          sim.logs,
          'fire',
          `АВАРИЯ КЗ (~180А) на «${mod.label}»: на вводе стоит рубильник без расцепителя — защита не сработала!`
        ),
      },
      trippedModuleIds: [],
    };
  }

  // Case B: Target has NO overcurrent / SC protection (RCD, load-switch, contactor, RKN) -> escalates to Input Breaker!
  if (tpl && tpl.kind !== 'mcb' && tpl.kind !== 'rcbo') {
    if (inputCanTrip && firstInput) {
      return {
        nextSim: {
          ...sim,
          tripReason: {
            ...sim.tripReason,
            [firstInput.id]: `Резервная отсечка КЗ (~180А) за «${mod.label}»`,
          },
          logs: appendLog(
            sim.logs,
            'trip',
            `КЗ на «${mod.label}» (${tpl.shortName}, ~180А): этот аппарат не защищает от КЗ — сработал вводной автомат «${firstInput.label}»!`
          ),
        },
        trippedModuleIds: [firstInput.id],
      };
    }
    return {
      nextSim: {
        ...sim,
        logs: appendLog(
          sim.logs,
          'fire',
          `ПОЖАРНАЯ АВАРИЯ КЗ на «${mod.label}» (~180А): ни аппарат, ни ввод не имеют защиты от сверхтока!`
        ),
      },
      trippedModuleIds: [],
    };
  }

  // Case C: Target is an outgoing MCB or RCBO
  const tripped: string[] = [mod.id];
  const tripReason = {
    ...sim.tripReason,
    [mod.id]: 'Короткое замыкание (~180А) — э/м отсечка',
  };

  // Check selectivity: if group breaker rating is too close to input breaker (or input is weaker), input also trips!
  const groupA = tpl?.ratedA ?? 16;
  const inputA = firstInputTpl?.ratedA ?? 40;
  const nonSelective = inputCanTrip && firstInput && firstInput.id !== mod.id && groupA >= inputA * 0.75;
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
  const energized = computeEnergizedModules(modules, sim.rknTripped, sim.ats);
  if (!energized.get(mod.id)) {
    return {
      nextSim: {
        ...sim,
        logs: appendLog(sim.logs, 'warn', `Аппарат «${mod.label}» обесточен — утечки нет.`),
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

  // Case 2: Target itself is an RCD (УЗО) OR circuit is under a group RCD
  const parentRcd =
    tpl?.kind === 'rcd'
      ? mod
      : mod.rcdGroupId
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
        `СМЕРТЕЛЬНАЯ ОПАСНОСТЬ на «${mod.label}»: утечка 30 мА НЕ отключена! Аппарат ${tpl?.shortName ?? ''} не чувствует утечку — требуется УЗО или АВДТ!`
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
