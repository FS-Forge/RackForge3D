import { create } from 'zustand';
import { ENCLOSURE_PRESETS, resolveDinTemplate } from './catalog';
import { minInternalWireForBreaker } from './pueEngine';
import {
  DinTerminalRef,
  DinWire,
  ElectricalProjectData,
  EnclosureConfig,
  PhaseId,
  PlacedDinModule,
  WireRole,
  WizardInput,
} from './types';
import {
  autoGeneratePanelWires,
  BUS_PE_ID,
  WIRE_ROLE_COLORS,
} from './wireRouting';
import {
  createHouse3PhaseWizardInput,
  createOldFundWizardInput,
  DEFAULT_WIZARD_INPUT,
  generatePanelFromWizard,
} from './wizardGenerator';

interface ElectricalSnapshot {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
}

export interface ElectricalStoreState {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
  wizardInput: WizardInput;
  selectedModuleId: string | null;
  selectedWireId: string | null;
  wiringMode: boolean;
  pendingTerminal: DinTerminalRef | null;
  activeWireRole: WireRole;
  activeWireKind: 'wire' | 'comb';
  activeWireGaugeMm2: number;
  workMode: 'wizard' | 'engineer';
  showHumanHints: boolean;
  disclaimerAccepted: boolean;
  statusToast: string | null;

  historyPast: ElectricalSnapshot[];
  historyFuture: ElectricalSnapshot[];

  // Actions
  setWorkMode: (mode: 'wizard' | 'engineer') => void;
  setShowHumanHints: (show: boolean) => void;
  acceptDisclaimer: () => void;
  setToast: (msg: string | null) => void;
  selectModule: (id: string | null) => void;
  selectWire: (id: string | null) => void;

  setWiringMode: (active: boolean) => void;
  setActiveWireRole: (role: WireRole) => void;
  setActiveWireKind: (kind: 'wire' | 'comb') => void;
  setActiveWireGaugeMm2: (mm2: number) => void;
  clickTerminal: (ref: DinTerminalRef) => void;
  cancelPendingTerminal: () => void;
  removeWire: (wireId: string) => void;
  autoRouteWires: () => void;
  clearWires: () => void;
  clearPanel: () => void;
  testRcdTrip: (moduleId: string, isEnergized: boolean) => boolean;

  undo: () => void;
  redo: () => void;

  updateEnclosure: (patch: Partial<EnclosureConfig>) => void;
  applyEnclosurePreset: (presetId: string) => void;
  applyWizard: (input: WizardInput) => void;
  loadPresetOldFund: () => void;
  loadPresetHouse3P: () => void;

  addModuleAt: (templateId: string, railIndex?: number, slotM?: number) => boolean;
  moveModule: (moduleId: string, railIndex: number, slotM: number) => boolean;
  updateModule: (moduleId: string, patch: Partial<PlacedDinModule>) => void;
  toggleModuleSwitch: (moduleId: string) => void;
  removeModule: (moduleId: string) => void;
  duplicateModule: (moduleId: string) => boolean;
  autoBalancePhases: () => void;

  loadElectricalProject: (data: ElectricalProjectData) => void;
  exportElectricalProject: () => ElectricalProjectData;
}

const MAX_HISTORY = 30;

function cloneSnap(
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  wires: DinWire[]
): ElectricalSnapshot {
  return {
    enclosure: { ...enclosure },
    modules: modules.map((m) => ({ ...m })),
    wires: wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
  };
}

function pushHist(state: ElectricalStoreState) {
  return {
    historyPast: [
      ...state.historyPast,
      cloneSnap(state.enclosure, state.modules, state.wires),
    ].slice(-MAX_HISTORY),
    historyFuture: [],
  };
}

export function canPlaceDinModule(
  modules: PlacedDinModule[],
  enclosure: EnclosureConfig,
  railIndex: number,
  slotM: number,
  widthM: number,
  excludeId?: string
): boolean {
  if (railIndex < 0 || railIndex >= enclosure.railsCount) return false;
  if (slotM < 0 || slotM + widthM > enclosure.modulesPerRail) return false;
  const newEnd = slotM + widthM;
  for (const m of modules) {
    if (m.id === excludeId || m.railIndex !== railIndex) continue;
    const w = resolveDinTemplate(m.templateId)?.widthM ?? 1;
    const end = m.slotM + w;
    if (slotM < end && newEnd > m.slotM) return false;
  }
  return true;
}

export function findFreeDinSlot(
  modules: PlacedDinModule[],
  enclosure: EnclosureConfig,
  widthM: number,
  preferredRail?: number
): { railIndex: number; slotM: number } | null {
  const railOrder: number[] = [];
  if (
    preferredRail !== undefined &&
    preferredRail >= 0 &&
    preferredRail < enclosure.railsCount
  ) {
    railOrder.push(preferredRail);
  }
  for (let r = 0; r < enclosure.railsCount; r++) {
    if (!railOrder.includes(r)) railOrder.push(r);
  }

  for (const r of railOrder) {
    for (let s = 0; s <= enclosure.modulesPerRail - widthM; s++) {
      if (canPlaceDinModule(modules, enclosure, r, s, widthM)) {
        return { railIndex: r, slotM: s };
      }
    }
  }
  return null;
}

const initialPanel = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
const initialWires = autoGeneratePanelWires(initialPanel.enclosure, initialPanel.modules);

export const useElectricalStore = create<ElectricalStoreState>((set, get) => ({
  enclosure: initialPanel.enclosure,
  modules: initialPanel.modules,
  wires: initialWires,
  wizardInput: DEFAULT_WIZARD_INPUT,
  selectedModuleId: null,
  selectedWireId: null,
  wiringMode: false,
  pendingTerminal: null,
  activeWireRole: 'L1',
  activeWireKind: 'wire',
  activeWireGaugeMm2: initialPanel.enclosure.internalWireMm2 || 6,
  workMode: 'engineer',
  showHumanHints: true,
  disclaimerAccepted:
    typeof window !== 'undefined' &&
    window.localStorage.getItem('rackforge-elec-disclaimer-v1') === '1',
  statusToast: null,
  historyPast: [],
  historyFuture: [],

  setWorkMode: (workMode) => set({ workMode }),
  setShowHumanHints: (showHumanHints) => set({ showHumanHints }),
  acceptDisclaimer: () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('rackforge-elec-disclaimer-v1', '1');
    }
    set({ disclaimerAccepted: true });
  },
  setToast: (statusToast) => set({ statusToast }),
  selectModule: (selectedModuleId) => set({ selectedModuleId, selectedWireId: null }),
  selectWire: (selectedWireId) => set({ selectedWireId, selectedModuleId: null }),

  setWiringMode: (wiringMode) =>
    set({
      wiringMode,
      pendingTerminal: null,
      statusToast: wiringMode
        ? 'Режим прокладки ПуГВ: кликните по клемме А, затем по клемме Б (Esc — отмена)'
        : 'Режим прокладки ПуГВ выключен',
    }),
  setActiveWireRole: (activeWireRole) => set({ activeWireRole }),
  setActiveWireKind: (activeWireKind) => set({ activeWireKind }),
  setActiveWireGaugeMm2: (activeWireGaugeMm2) => set({ activeWireGaugeMm2 }),
  cancelPendingTerminal: () => set({ pendingTerminal: null }),

  clickTerminal: (ref) =>
    set((state) => {
      if (!state.pendingTerminal) {
        return {
          pendingTerminal: ref,
          wiringMode: true,
          statusToast: 'Выбрана начальная клемма — кликните по целевой клемме',
        };
      }
      if (
        state.pendingTerminal.moduleId === ref.moduleId &&
        state.pendingTerminal.terminalId === ref.terminalId
      ) {
        return { pendingTerminal: null };
      }

      // Block PE wiring into breaker/RCD in Anti-Avos mode (warn loudly & mark!)
      const isPeWire =
        state.activeWireRole === 'PE' ||
        state.pendingTerminal.moduleId === BUS_PE_ID ||
        ref.moduleId === BUS_PE_ID;
      if (isPeWire) {
        const targetMod = state.modules.find(
          (m) => m.id === ref.moduleId || m.id === state.pendingTerminal!.moduleId
        );
        const tpl = targetMod ? resolveDinTemplate(targetMod.templateId) : null;
        if (tpl && (tpl.kind === 'mcb' || tpl.kind === 'rcd' || tpl.kind === 'rcbo' || tpl.kind === 'load-switch')) {
          return {
            pendingTerminal: null,
            statusToast:
              'ЗАПРЕЩЕНО ПУЭ 1.7.145: защитный проводник PE нельзя заводить в автомат, УЗО или рубильник!',
          };
        }
      }

      const role = state.activeWireRole;
      const newWire: DinWire = {
        id: `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        from: state.pendingTerminal,
        to: ref,
        kind: state.activeWireKind,
        role,
        gaugeMm2: state.activeWireGaugeMm2,
        color: WIRE_ROLE_COLORS[role],
        label:
          state.activeWireKind === 'comb'
            ? `Гребёнка ${role}`
            : `ПуГВ ${state.activeWireGaugeMm2} мм² (${role})`,
        autoGenerated: false,
      };

      return {
        ...pushHist(state),
        wires: [...state.wires, newWire],
        pendingTerminal: null,
        selectedWireId: newWire.id,
        statusToast: `Проложен провод: ${newWire.label}`,
      };
    }),

  removeWire: (wireId) =>
    set((state) => ({
      ...pushHist(state),
      wires: state.wires.filter((w) => w.id !== wireId),
      selectedWireId: state.selectedWireId === wireId ? null : state.selectedWireId,
      statusToast: 'Провод удалён',
    })),

  autoRouteWires: () =>
    set((state) => {
      const nextWires = autoGeneratePanelWires(state.enclosure, state.modules);
      return {
        ...pushHist(state),
        wires: nextWires,
        selectedWireId: null,
        pendingTerminal: null,
        statusToast: `Авторазводка ПуГВ и гребёнок выполнена (${nextWires.length} соед.)`,
      };
    }),

  clearWires: () =>
    set((state) => ({
      ...pushHist(state),
      wires: [],
      selectedWireId: null,
      pendingTerminal: null,
      statusToast: 'Все внутренние провода очищены',
    })),

  clearPanel: () =>
    set((state) => ({
      ...pushHist(state),
      modules: [],
      wires: [],
      selectedModuleId: null,
      selectedWireId: null,
      pendingTerminal: null,
      statusToast: 'Щиток очищен — корпус и DIN-рейки свободны (отмена — Ctrl+Z)',
    })),

  testRcdTrip: (moduleId, isEnergized) => {
    const state = get();
    const mod = state.modules.find((m) => m.id === moduleId);
    if (!mod) return false;
    if (!mod.isOn) {
      set({ statusToast: `«${mod.label}» уже отключён — взведите тумблер вверх для проверки кнопкой T` });
      return false;
    }
    if (!isEnergized) {
      set({
        statusToast: `Кнопка ТЕСТ («T») на «${mod.label}» не сработала: нет напряжения на вводе УЗО`,
      });
      return false;
    }
    set({
      modules: state.modules.map((m) => (m.id === moduleId ? { ...m, isOn: false } : m)),
      statusToast: `ТЕСТ УЗО «${mod.label}» (кнопка T): отщёлкнулся исправно!`,
    });
    return true;
  },

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const prev = state.historyPast[state.historyPast.length - 1];
      return {
        enclosure: prev.enclosure,
        modules: prev.modules,
        wires: prev.wires,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [
          cloneSnap(state.enclosure, state.modules, state.wires),
          ...state.historyFuture,
        ].slice(0, MAX_HISTORY),
        statusToast: 'Отменено (Ctrl+Z)',
      };
    }),

  redo: () =>
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      return {
        enclosure: next.enclosure,
        modules: next.modules,
        wires: next.wires,
        historyPast: [
          ...state.historyPast,
          cloneSnap(state.enclosure, state.modules, state.wires),
        ].slice(-MAX_HISTORY),
        historyFuture: state.historyFuture.slice(1),
        statusToast: 'Возвращено (Ctrl+Y)',
      };
    }),

  updateEnclosure: (patch) =>
    set((state) => {
      const next: EnclosureConfig = { ...state.enclosure, ...patch };
      next.totalModules = next.railsCount * next.modulesPerRail;
      if (patch.earthing === 'tn-c' && next.cableCoresMode === '3-wire') {
        next.cableCoresMode = '2-wire';
      } else if (
        patch.earthing &&
        patch.earthing !== 'tn-c' &&
        next.cableCoresMode !== '3-wire'
      ) {
        next.cableCoresMode = '3-wire';
        next.hasPeJumperViolation = false;
        next.groundedToPipesViolation = false;
      }
      if (patch.incomingBreakerA && patch.internalWireMm2 === undefined) {
        next.internalWireMm2 = Math.max(
          next.internalWireMm2,
          minInternalWireForBreaker(patch.incomingBreakerA)
        );
      }
      return {
        ...pushHist(state),
        enclosure: next,
      };
    }),

  applyEnclosurePreset: (presetId) => {
    const preset = ENCLOSURE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    set((state) => {
      const nextEnc: EnclosureConfig = {
        ...state.enclosure,
        kind: preset.kind,
        railsCount: preset.railsCount,
        modulesPerRail: preset.modulesPerRail,
        totalModules: preset.totalModules,
        ipRating: preset.ipRating,
        mountType: preset.mountType,
      };
      const placed: PlacedDinModule[] = [];
      for (const m of state.modules) {
        const w = resolveDinTemplate(m.templateId)?.widthM ?? 1;
        if (canPlaceDinModule(placed, nextEnc, m.railIndex, m.slotM, w)) {
          placed.push(m);
        } else {
          const spot = findFreeDinSlot(placed, nextEnc, w);
          if (spot) {
            placed.push({ ...m, railIndex: spot.railIndex, slotM: spot.slotM });
          } else {
            placed.push(m);
          }
        }
      }
      return {
        ...pushHist(state),
        enclosure: nextEnc,
        modules: placed,
        wires: autoGeneratePanelWires(nextEnc, placed),
        statusToast: `Выбран корпус: ${preset.name}`,
      };
    });
  },

  applyWizard: (input) => {
    const generated = generatePanelFromWizard(input);
    const wires = autoGeneratePanelWires(generated.enclosure, generated.modules);
    set((state) => ({
      ...pushHist(state),
      wizardInput: input,
      enclosure: generated.enclosure,
      modules: generated.modules,
      wires,
      selectedModuleId: null,
      selectedWireId: null,
      pendingTerminal: null,
      workMode: 'engineer',
      statusToast: `Щит собран по ПУЭ (${generated.modules.length} апп., ${wires.length} проводов ПуГВ)`,
    }));
  },

  loadPresetOldFund: () => {
    get().applyWizard(createOldFundWizardInput());
  },

  loadPresetHouse3P: () => {
    get().applyWizard(createHouse3PhaseWizardInput());
  },

  addModuleAt: (templateId, railIndex, slotM) => {
    const state = get();
    const tpl = resolveDinTemplate(templateId);
    if (!tpl) return false;

    let targetRail = railIndex;
    let targetSlot = slotM;
    if (
      targetRail === undefined ||
      targetSlot === undefined ||
      !canPlaceDinModule(state.modules, state.enclosure, targetRail, targetSlot, tpl.widthM)
    ) {
      const free = findFreeDinSlot(state.modules, state.enclosure, tpl.widthM, targetRail);
      if (!free) {
        set({
          statusToast: `Нет свободных ${tpl.widthM}М на DIN-рейках — выберите корпус большего размера`,
        });
        return false;
      }
      targetRail = free.railIndex;
      targetSlot = free.slotM;
    }

    const sameCount = state.modules.filter((m) => m.templateId === templateId).length + 1;
    const defaultCable =
      tpl.kind === 'mcb' || tpl.kind === 'rcbo'
        ? (tpl.ratedA ?? 16) <= 10
          ? 1.5
          : (tpl.ratedA ?? 16) <= 16
            ? 2.5
            : (tpl.ratedA ?? 16) <= 25
              ? 4
              : 6
        : undefined;
    const defaultLoad =
      tpl.kind === 'mcb' || tpl.kind === 'rcbo'
        ? (tpl.ratedA ?? 16) <= 10
          ? 500
          : (tpl.ratedA ?? 16) <= 16
            ? 2000
            : 3500
        : undefined;

    const rcdCount = state.modules.filter(
      (m) => resolveDinTemplate(m.templateId)?.kind === 'rcd'
    ).length;

    const newMod: PlacedDinModule = {
      id: `din-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      templateId,
      railIndex: targetRail,
      slotM: targetSlot,
      label: `${tpl.shortName} #${sameCount}`,
      zone: tpl.kind === 'rcd' ? `Группа ${rcdCount + 1}` : 'Линия',
      phase: tpl.poles >= 3 ? '3P' : 'L1',
      cableMm2: defaultCable,
      loadW: defaultLoad,
      neutralBusId: tpl.kind === 'rcd' ? `N${rcdCount + 1}` : undefined,
      isOn: true,
      humanNote: tpl.humanExplain,
    };

    set({
      ...pushHist(state),
      modules: [...state.modules, newMod],
      selectedModuleId: newMod.id,
      statusToast: `Установлено: ${newMod.label} (Рейка ${targetRail + 1}, слот ${targetSlot + 1})`,
    });
    return true;
  },

  moveModule: (moduleId, railIndex, slotM) => {
    const state = get();
    const mod = state.modules.find((m) => m.id === moduleId);
    if (!mod) return false;
    const w = resolveDinTemplate(mod.templateId)?.widthM ?? 1;
    if (!canPlaceDinModule(state.modules, state.enclosure, railIndex, slotM, w, moduleId)) {
      set({ statusToast: 'Слот на DIN-рейке занят или не хватает ширины' });
      return false;
    }
    set({
      ...pushHist(state),
      modules: state.modules.map((m) =>
        m.id === moduleId ? { ...m, railIndex, slotM } : m
      ),
    });
    return true;
  },

  updateModule: (moduleId, patch) =>
    set((state) => ({
      ...pushHist(state),
      modules: state.modules.map((m) => (m.id === moduleId ? { ...m, ...patch } : m)),
    })),

  toggleModuleSwitch: (moduleId) =>
    set((state) => ({
      modules: state.modules.map((m) => (m.id === moduleId ? { ...m, isOn: !m.isOn } : m)),
    })),

  removeModule: (moduleId) =>
    set((state) => ({
      ...pushHist(state),
      modules: state.modules
        .filter((m) => m.id !== moduleId)
        .map((m) => (m.rcdGroupId === moduleId ? { ...m, rcdGroupId: undefined } : m)),
      wires: state.wires.filter(
        (w) => w.from.moduleId !== moduleId && w.to.moduleId !== moduleId
      ),
      selectedModuleId: state.selectedModuleId === moduleId ? null : state.selectedModuleId,
      statusToast: 'Модуль снят с DIN-рейки',
    })),

  duplicateModule: (moduleId) => {
    const state = get();
    const src = state.modules.find((m) => m.id === moduleId);
    if (!src) return false;
    const w = resolveDinTemplate(src.templateId)?.widthM ?? 1;
    const free = findFreeDinSlot(state.modules, state.enclosure, w, src.railIndex);
    if (!free) {
      set({ statusToast: 'Нет свободного места для копии модуля' });
      return false;
    }
    const copy: PlacedDinModule = {
      ...src,
      id: `din-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      railIndex: free.railIndex,
      slotM: free.slotM,
      label: `${src.label} (2)`,
    };
    set({
      ...pushHist(state),
      modules: [...state.modules, copy],
      selectedModuleId: copy.id,
      statusToast: `Скопировано: ${copy.label}`,
    });
    return true;
  },

  autoBalancePhases: () =>
    set((state) => {
      if (state.enclosure.supplyType !== '3p-400') {
        return { statusToast: 'Балансировка фаз L1/L2/L3 доступна для 3-фазного ввода 380В' };
      }
      const singleLineMods = state.modules.filter((m) => {
        const tpl = resolveDinTemplate(m.templateId);
        return (
          tpl &&
          (tpl.kind === 'mcb' || tpl.kind === 'rcbo') &&
          tpl.poles < 3 &&
          (m.loadW ?? 0) > 0
        );
      });
      if (singleLineMods.length === 0) return state;

      const phaseSums: Record<'L1' | 'L2' | 'L3', number> = { L1: 0, L2: 0, L3: 0 };
      const assigned = new Map<string, PhaseId>();
      for (const m of [...singleLineMods].sort((a, b) => (b.loadW ?? 0) - (a.loadW ?? 0))) {
        const best = (['L1', 'L2', 'L3'] as const).reduce((acc, ph) =>
          phaseSums[ph] < phaseSums[acc] ? ph : acc
        );
        assigned.set(m.id, best);
        phaseSums[best] += m.loadW ?? 0;
      }

      const nextModules = state.modules.map((m) =>
        assigned.has(m.id) ? { ...m, phase: assigned.get(m.id)! } : m
      );
      return {
        ...pushHist(state),
        modules: nextModules,
        wires: autoGeneratePanelWires(state.enclosure, nextModules),
        statusToast: `Фазы сбалансированы: L1 ${(phaseSums.L1 / 1000).toFixed(1)} / L2 ${(phaseSums.L2 / 1000).toFixed(1)} / L3 ${(phaseSums.L3 / 1000).toFixed(1)} кВт`,
      };
    }),

  loadElectricalProject: (data) => {
    const mods = Array.isArray(data.modules) ? data.modules.map((m) => ({ ...m })) : [];
    const wires =
      Array.isArray(data.wires) && data.wires.length > 0
        ? data.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } }))
        : autoGeneratePanelWires(data.enclosure, mods);
    set({
      enclosure: { ...data.enclosure },
      modules: mods,
      wires,
      wizardInput: data.wizardInput ?? DEFAULT_WIZARD_INPUT,
      selectedModuleId: null,
      selectedWireId: null,
      pendingTerminal: null,
      historyPast: [],
      historyFuture: [],
      statusToast: `Открыт электрощит: ${data.enclosure.name}`,
    });
  },

  exportElectricalProject: () => {
    const state = get();
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      enclosure: { ...state.enclosure },
      modules: state.modules.map((m) => ({ ...m })),
      wires: state.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
      wizardInput: state.wizardInput,
      disclaimerAccepted: state.disclaimerAccepted,
    };
  },
}));
