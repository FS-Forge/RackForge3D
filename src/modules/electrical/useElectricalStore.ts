import { create } from 'zustand';
import { ENCLOSURE_PRESETS, resolveDinTemplate } from './catalog';
import { minInternalWireForBreaker } from './pueEngine';
import {
  EnclosureConfig,
  ElectricalProjectData,
  PhaseId,
  PlacedDinModule,
  WizardInput,
} from './types';
import {
  createHouse3PhaseWizardInput,
  createOldFundWizardInput,
  DEFAULT_WIZARD_INPUT,
  generatePanelFromWizard,
} from './wizardGenerator';

interface ElectricalSnapshot {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
}

export interface ElectricalStoreState {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wizardInput: WizardInput;
  selectedModuleId: string | null;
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

function cloneSnap(enclosure: EnclosureConfig, modules: PlacedDinModule[]): ElectricalSnapshot {
  return {
    enclosure: { ...enclosure },
    modules: modules.map((m) => ({ ...m })),
  };
}

function pushHist(state: ElectricalStoreState) {
  return {
    historyPast: [...state.historyPast, cloneSnap(state.enclosure, state.modules)].slice(
      -MAX_HISTORY
    ),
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

export const useElectricalStore = create<ElectricalStoreState>((set, get) => ({
  enclosure: initialPanel.enclosure,
  modules: initialPanel.modules,
  wizardInput: DEFAULT_WIZARD_INPUT,
  selectedModuleId: null,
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
  selectModule: (selectedModuleId) => set({ selectedModuleId }),

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const prev = state.historyPast[state.historyPast.length - 1];
      return {
        enclosure: prev.enclosure,
        modules: prev.modules,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [
          cloneSnap(state.enclosure, state.modules),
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
        historyPast: [...state.historyPast, cloneSnap(state.enclosure, state.modules)].slice(
          -MAX_HISTORY
        ),
        historyFuture: state.historyFuture.slice(1),
        statusToast: 'Возвращено (Ctrl+Y)',
      };
    }),

  updateEnclosure: (patch) =>
    set((state) => {
      const next: EnclosureConfig = { ...state.enclosure, ...patch };
      next.totalModules = next.railsCount * next.modulesPerRail;
      // Auto-sync cable cores mode when switching earthing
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
      // Reflow any modules that now fall outside rail bounds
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
        statusToast: `Выбран корпус: ${preset.name}`,
      };
    });
  },

  applyWizard: (input) => {
    const generated = generatePanelFromWizard(input);
    set((state) => ({
      ...pushHist(state),
      wizardInput: input,
      enclosure: generated.enclosure,
      modules: generated.modules,
      selectedModuleId: null,
      workMode: 'engineer',
      statusToast: `Щит собран по ПУЭ (${generated.modules.length} модулей, корпус ${generated.enclosure.totalModules}М)`,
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

      return {
        ...pushHist(state),
        modules: state.modules.map((m) =>
          assigned.has(m.id) ? { ...m, phase: assigned.get(m.id)! } : m
        ),
        statusToast: `Фазы сбалансированы: L1 ${(phaseSums.L1 / 1000).toFixed(1)} / L2 ${(phaseSums.L2 / 1000).toFixed(1)} / L3 ${(phaseSums.L3 / 1000).toFixed(1)} кВт`,
      };
    }),

  loadElectricalProject: (data) =>
    set({
      enclosure: { ...data.enclosure },
      modules: Array.isArray(data.modules) ? data.modules.map((m) => ({ ...m })) : [],
      wizardInput: data.wizardInput ?? DEFAULT_WIZARD_INPUT,
      selectedModuleId: null,
      historyPast: [],
      historyFuture: [],
      statusToast: `Открыт электрощит: ${data.enclosure.name}`,
    }),

  exportElectricalProject: () => {
    const state = get();
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      enclosure: { ...state.enclosure },
      modules: state.modules.map((m) => ({ ...m })),
      wizardInput: state.wizardInput,
      disclaimerAccepted: state.disclaimerAccepted,
    };
  },
}));
