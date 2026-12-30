import { create } from 'zustand';
import { ENCLOSURE_PRESETS, resolveDinTemplate } from './catalog';
import { minInternalWireForBreaker } from './pueEngine';
import {
  DinTerminalRef,
  DinWire,
  ElectricalPanelEntry,
  ElectricalProjectData,
  EnclosureConfig,
  OutgoingCable,
  PhaseId,
  PlacedDinModule,
  WireGroup,
  WireRole,
  WizardInput,
} from './types';
import { mapOutgoingCablesToGlands } from './glandLayout';
import { autoBuildPanelFromCables, AutoBuildVendor } from './panelAutoBuilder';
import {
  autoGeneratePanelWires,
  buildDefaultOutgoingCables,
  checkTerminalCompatibility,
  makeOutgoingCableModuleId,
  panelHasReserveFeed,
  resolveTerminalRole,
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
  outgoingCables: OutgoingCable[];
  wireGroups: WireGroup[];
}

export interface ElectricalStoreState {
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
  outgoingCables: OutgoingCable[];
  wireGroups: WireGroup[];
  editingCableId: string | null;
  overflowPromptOpen: boolean;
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
  updateWire: (wireId: string, patch: Partial<DinWire>) => void;
  removeWire: (wireId: string) => void;
  autoRouteWires: () => void;
  clearWires: () => void;
  addWireGroup: (name: string, color?: string) => string;
  renameWireGroup: (groupId: string, name: string) => void;
  removeWireGroup: (groupId: string) => void;
  assignWireToGroup: (wireId: string, groupId: string | undefined) => void;
  resetWireGroupsToAuto: () => void;
  autoBuildFromOutgoingCables: (vendor?: AutoBuildVendor) => void;
  clearPanel: () => void;
  testRcdTrip: (moduleId: string, isEnergized: boolean) => boolean;

  openCableDialog: (cableId: string | null) => void;
  setOverflowPromptOpen: (open: boolean) => void;
  addOutgoingCable: (partial?: Partial<Omit<OutgoingCable, 'id'>>) => string | null;
  updateOutgoingCable: (cableId: string, patch: Partial<OutgoingCable>) => void;
  removeOutgoingCable: (cableId: string) => void;
  transferOutgoingCableToPanel: (cableId: string, targetPanelId: string) => boolean;
  setIncomingEntrySide: (side: 'top' | 'bottom') => void;
  moveAllCablesToSide: (side: 'top' | 'bottom') => void;

  selectPanel: (panelId: string) => void;
  addSecondaryPanel: (opts?: { feedFromActive?: boolean; copySupply?: boolean }) => string;
  removePanel: (panelId: string) => void;
  renamePanelCode: (panelId: string, code: string) => void;
  setPanelFeedSource: (panelId: string, feedFromPanelId?: string) => void;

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
  wires: DinWire[],
  outgoingCables: OutgoingCable[],
  wireGroups: WireGroup[] = []
): ElectricalSnapshot {
  return {
    enclosure: { ...enclosure },
    modules: modules.map((m) => ({ ...m })),
    wires: wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    outgoingCables: outgoingCables.map((c) => ({
      ...c,
      appliances: c.appliances.map((a) => ({ ...a })),
    })),
    wireGroups: wireGroups.map((g) => ({ ...g })),
  };
}

function pushHist(state: ElectricalStoreState) {
  return {
    historyPast: [
      ...state.historyPast,
      cloneSnap(state.enclosure, state.modules, state.wires, state.outgoingCables, state.wireGroups),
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
const initialOutgoing = buildDefaultOutgoingCables(initialPanel.modules);
const initialWires = autoGeneratePanelWires(
  initialPanel.enclosure,
  initialPanel.modules,
  initialOutgoing
);
const INITIAL_PANEL_ID = 'panel-1';
const initialPanels: ElectricalPanelEntry[] = [
  {
    id: INITIAL_PANEL_ID,
    code: 'ЩР-1',
    enclosure: initialPanel.enclosure,
    modules: initialPanel.modules,
    wires: initialWires,
    outgoingCables: initialOutgoing,
  },
];

function syncActivePanelIntoList(state: {
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
  outgoingCables: OutgoingCable[];
  wireGroups?: WireGroup[];
}): ElectricalPanelEntry[] {
  return state.panels.map((p) =>
    p.id === state.activePanelId
      ? {
          ...p,
          enclosure: state.enclosure,
          modules: state.modules,
          wires: state.wires,
          outgoingCables: state.outgoingCables,
          wireGroups: state.wireGroups ?? p.wireGroups ?? [],
        }
      : p
  );
}

export const useElectricalStore = create<ElectricalStoreState>((set, get) => ({
  panels: initialPanels,
  activePanelId: INITIAL_PANEL_ID,
  enclosure: initialPanel.enclosure,
  modules: initialPanel.modules,
  wires: initialWires,
  outgoingCables: initialOutgoing,
  wireGroups: [],
  editingCableId: null,
  overflowPromptOpen: false,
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
        const autoRole = resolveTerminalRole(ref, state.modules);
        return {
          pendingTerminal: ref,
          activeWireRole: autoRole,
          wiringMode: true,
          statusToast: `Клемма А (${autoRole}) выбрана — кликните по совместимой клемме ${autoRole}`,
        };
      }
      if (
        state.pendingTerminal.moduleId === ref.moduleId &&
        state.pendingTerminal.terminalId === ref.terminalId
      ) {
        return { pendingTerminal: null };
      }

      const compat = checkTerminalCompatibility(state.pendingTerminal, ref, state.modules);
      if (!compat.ok) {
        return {
          pendingTerminal: null,
          statusToast: compat.reason,
        };
      }

      // Automatically color & tag the wire by the verified terminal role (ГОСТ 33542)
      const role = compat.role;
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
        activeWireRole: role,
        pendingTerminal: null,
        selectedWireId: newWire.id,
        statusToast: `Проложен провод: ${newWire.label}`,
      };
    }),

  updateWire: (wireId, patch) =>
    set((state) => ({
      ...pushHist(state),
      wires: state.wires.map((w) =>
        w.id === wireId ? { ...w, ...patch, autoGenerated: false } : w
      ),
    })),

  removeWire: (wireId) =>
    set((state) => ({
      ...pushHist(state),
      wires: state.wires.filter((w) => w.id !== wireId),
      selectedWireId: state.selectedWireId === wireId ? null : state.selectedWireId,
      statusToast: 'Провод удалён',
    })),

  autoRouteWires: () =>
    set((state) => {
      const nextWires = autoGeneratePanelWires(
        state.enclosure,
        state.modules,
        state.outgoingCables
      );
      return {
        ...pushHist(state),
        wires: nextWires,
        selectedWireId: null,
        pendingTerminal: null,
        statusToast: `Авторазводка ПуГВ, гребёнок и кабелей выполнена (${nextWires.length} соед.)`,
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

  addWireGroup: (name, color = '#8b5cf6') => {
    const clean = name.trim() || `Группа ${get().wireGroups.length + 1}`;
    const id = `wg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    set((state) => ({
      ...pushHist(state),
      wireGroups: [...state.wireGroups, { id, name: clean, color }],
      statusToast: `Создана группа проводов: «${clean}»`,
    }));
    return id;
  },

  renameWireGroup: (groupId, name) =>
    set((state) => ({
      wireGroups: state.wireGroups.map((g) =>
        g.id === groupId ? { ...g, name: name.trim() || g.name } : g
      ),
    })),

  removeWireGroup: (groupId) =>
    set((state) => ({
      ...pushHist(state),
      wireGroups: state.wireGroups.filter((g) => g.id !== groupId),
      wires: state.wires.map((w) => (w.groupId === groupId ? { ...w, groupId: undefined } : w)),
      statusToast: 'Пользовательская группа удалена (провода возвращены в автогруппы)',
    })),

  assignWireToGroup: (wireId, groupId) =>
    set((state) => ({
      ...pushHist(state),
      wires: state.wires.map((w) => (w.id === wireId ? { ...w, groupId } : w)),
    })),

  resetWireGroupsToAuto: () =>
    set((state) => ({
      ...pushHist(state),
      wires: state.wires.map((w) => (w.groupId ? { ...w, groupId: undefined } : w)),
      statusToast: 'Все провода распределены по автогруппам отключений',
    })),

  autoBuildFromOutgoingCables: (vendor = 'Systeme Electric') =>
    set((state) => {
      if (state.outgoingCables.length === 0) {
        return {
          statusToast:
            'Нет приходящих кабелей для автосборки — добавьте кабели вручную или подтяните с 2D-плана',
        };
      }
      const built = autoBuildPanelFromCables(state.enclosure, state.outgoingCables, vendor);
      return {
        ...pushHist(state),
        enclosure: built.enclosure,
        modules: built.modules,
        outgoingCables: built.outgoingCables,
        wires: built.wires,
        wireGroups: [],
        selectedModuleId: null,
        selectedWireId: null,
        pendingTerminal: null,
        statusToast: built.summaryText,
      };
    }),

  clearPanel: () =>
    set((state) => ({
      ...pushHist(state),
      modules: [],
      wires: [],
      outgoingCables: [],
      editingCableId: null,
      selectedModuleId: null,
      selectedWireId: null,
      pendingTerminal: null,
      statusToast: 'Щиток очищен — корпус и DIN-рейки свободны (отмена — Ctrl+Z)',
    })),

  openCableDialog: (editingCableId) => set({ editingCableId }),
  setOverflowPromptOpen: (overflowPromptOpen) => set({ overflowPromptOpen }),

  addOutgoingCable: (partial) => {
    const state = get();
    const desiredSide = partial?.exitSide ?? state.enclosure.defaultOutgoingSide ?? 'top';
    const hasReserve = panelHasReserveFeed(state.modules);
    const layout = mapOutgoingCablesToGlands(state.enclosure, state.outgoingCables, hasReserve);
    const hasFreeOnSide =
      desiredSide === 'bottom'
        ? layout.freeBottomSlots.length > 0
        : layout.freeTopSlots.length > 0;

    // If requested side has no free staggered gland slots left -> prompt user to expand enclosure or add 2nd panel!
    if (!partial?.glandSlotId && !hasFreeOnSide) {
      set({
        overflowPromptOpen: true,
        statusToast:
          desiredSide === 'top'
            ? 'Все верхние кабельные вводы заняты — увеличьте корпус, используйте нижний ввод или добавьте второй щит'
            : 'Все нижние кабельные вводы заняты — добавьте второй щит или увеличьте корпус',
      });
      return null;
    }

    const id = `out-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const idx = state.outgoingCables.length + 1;
    const assignedSlotId =
      partial?.glandSlotId ??
      (desiredSide === 'bottom' ? layout.freeBottomSlots[0]?.id : layout.freeTopSlots[0]?.id);

    const newCable: OutgoingCable = {
      id,
      name: partial?.name ?? `Линия #${idx}`,
      exitSide: desiredSide,
      glandSlotId: assignedSlotId,
      phases: partial?.phases ?? 1,
      gaugeMm2: partial?.gaugeMm2 ?? 2.5,
      material: partial?.material ?? 'cu',
      cableType: partial?.cableType ?? 'VVGng-LS',
      hasCuAlAdapter: partial?.hasCuAlAdapter ?? false,
      isWetZone: partial?.isWetZone ?? false,
      linkedModuleId: partial?.linkedModuleId,
      appliances: partial?.appliances ?? [],
    };
    const nextCables = [...state.outgoingCables, newCable];
    const nextWires = newCable.linkedModuleId
      ? autoGeneratePanelWires(state.enclosure, state.modules, nextCables)
      : state.wires;
    set({
      ...pushHist(state),
      outgoingCables: nextCables,
      wires: nextWires,
      editingCableId: id,
      overflowPromptOpen: false,
      statusToast: `Добавлен отходящий кабель: ${newCable.name}`,
    });
    return id;
  },

  setIncomingEntrySide: (side) =>
    set((state) => {
      const nextEnc: EnclosureConfig = {
        ...state.enclosure,
        incomingEntrySide: side,
      };
      // Clear any glandSlotId colliding with newly reserved feed slot on target side
      const nextCables = state.outgoingCables.map((c) =>
        c.exitSide === side &&
        (c.glandSlotId === `${side}-r0-0` || c.glandSlotId === `${side}-r0-1`)
          ? { ...c, glandSlotId: undefined }
          : c
      );
      return {
        ...pushHist(state),
        enclosure: nextEnc,
        outgoingCables: nextCables,
        wires: autoGeneratePanelWires(nextEnc, state.modules, nextCables),
        statusToast:
          side === 'bottom'
            ? 'Вводной кабель перенесён на нижний ввод'
            : 'Вводной кабель перенесён на верхний ввод',
      };
    }),

  moveAllCablesToSide: (side) =>
    set((state) => {
      const nextEnc: EnclosureConfig = {
        ...state.enclosure,
        incomingEntrySide: side,
        defaultOutgoingSide: side,
      };
      const nextCables = state.outgoingCables.map((c) => ({
        ...c,
        exitSide: side,
        glandSlotId: undefined,
      }));
      return {
        ...pushHist(state),
        enclosure: nextEnc,
        outgoingCables: nextCables,
        wires: autoGeneratePanelWires(nextEnc, state.modules, nextCables),
        statusToast:
          side === 'bottom'
            ? `Все кабели (ввод + ${nextCables.length} отходящих) перенесены на нижние вводы`
            : `Все кабели (ввод + ${nextCables.length} отходящих) перенесены на верхние вводы`,
      };
    }),

  selectPanel: (panelId) =>
    set((state) => {
      if (panelId === state.activePanelId) return state;
      const synced = syncActivePanelIntoList(state);
      const target = synced.find((p) => p.id === panelId);
      if (!target) return state;
      return {
        panels: synced,
        activePanelId: target.id,
        enclosure: { ...target.enclosure },
        modules: target.modules.map((m) => ({ ...m })),
        wires: target.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
        outgoingCables: target.outgoingCables.map((c) => ({
          ...c,
          appliances: c.appliances.map((a) => ({ ...a })),
        })),
        wireGroups: Array.isArray(target.wireGroups) ? target.wireGroups.map((g) => ({ ...g })) : [],
        selectedModuleId: null,
        selectedWireId: null,
        editingCableId: null,
        pendingTerminal: null,
        historyPast: [],
        historyFuture: [],
        statusToast: `Выбран щит ${target.code} (${target.enclosure.name})`,
      };
    }),

  addSecondaryPanel: (opts) => {
    const state = get();
    if (state.panels.length >= 6) {
      set({ statusToast: 'Максимум 6 щитов в одном проекте' });
      return state.activePanelId;
    }
    const synced = syncActivePanelIntoList(state);
    const nextIdx = synced.length + 1;
    const newId = `panel-${Date.now().toString(36)}-${nextIdx}`;
    const code = `ЩР-${nextIdx}`;
    const feedFrom = opts?.feedFromActive === false ? undefined : state.activePanelId;

    const newEnc: EnclosureConfig = {
      ...state.enclosure,
      name: `${code} · Дополнительный щит`,
      railsCount: 2,
      modulesPerRail: 12,
      totalModules: 24,
      incomingBreakerA: Math.min(state.enclosure.incomingBreakerA, 32),
      hasPeJumperViolation: false,
      groundedToPipesViolation: false,
    };

    const starterMods: PlacedDinModule[] = [
      {
        id: `${newId}-in`,
        templateId:
          newEnc.supplyType === '3p-400' ? 'mcb-3p-c25' : 'mcb-2p-c32',
        railIndex: 0,
        slotM: 0,
        label: `Ввод ${code}`,
        zone: 'Ввод',
        phase: newEnc.supplyType === '3p-400' ? '3P' : 'L1',
        cableMm2: 6,
        isOn: true,
        humanNote: feedFrom
          ? 'Вводной автомат дополнительного щита — питается перемычкой от основного щита.'
          : 'Вводной автомат независимого щита.',
      },
      {
        id: `${newId}-rcd`,
        templateId: 'rcd-2p-40-30a',
        railIndex: 0,
        slotM: newEnc.supplyType === '3p-400' ? 4 : 3,
        label: 'УЗО 30мА',
        zone: 'Группа 1',
        phase: 'L1',
        neutralBusId: 'N1',
        isOn: true,
      },
      {
        id: `${newId}-mcb1`,
        templateId: 'mcb-1p-c16',
        railIndex: 0,
        slotM: newEnc.supplyType === '3p-400' ? 6 : 5,
        label: 'Розетки доп.',
        zone: 'Линия 1',
        phase: 'L1',
        cableMm2: 2.5,
        loadW: 2000,
        rcdGroupId: `${newId}-rcd`,
        neutralBusId: 'N1',
        isOn: true,
      },
    ];
    const starterOutgoing = buildDefaultOutgoingCables(starterMods);
    const starterWires = autoGeneratePanelWires(newEnc, starterMods, starterOutgoing);

    const newEntry: ElectricalPanelEntry = {
      id: newId,
      code,
      enclosure: newEnc,
      modules: starterMods,
      wires: starterWires,
      outgoingCables: starterOutgoing,
      feedFromPanelId: feedFrom,
    };

    set({
      panels: [...synced, newEntry],
      activePanelId: newId,
      enclosure: newEnc,
      modules: starterMods,
      wires: starterWires,
      outgoingCables: starterOutgoing,
      selectedModuleId: null,
      selectedWireId: null,
      editingCableId: null,
      overflowPromptOpen: false,
      pendingTerminal: null,
      historyPast: [],
      historyFuture: [],
      statusToast: `Добавлен второй щит ${code}${feedFrom ? ' (с питанием от предыдущего)' : ''}`,
    });
    return newId;
  },

  removePanel: (panelId) =>
    set((state) => {
      if (state.panels.length <= 1) {
        return { statusToast: 'В проекте должен оставаться хотя бы один щит' };
      }
      const synced = syncActivePanelIntoList(state);
      const nextPanels = synced
        .filter((p) => p.id !== panelId)
        .map((p) => (p.feedFromPanelId === panelId ? { ...p, feedFromPanelId: undefined } : p));
      const target =
        state.activePanelId === panelId
          ? nextPanels[0]
          : nextPanels.find((p) => p.id === state.activePanelId) ?? nextPanels[0];
      return {
        panels: nextPanels,
        activePanelId: target.id,
        enclosure: { ...target.enclosure },
        modules: target.modules.map((m) => ({ ...m })),
        wires: target.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
        outgoingCables: target.outgoingCables.map((c) => ({
          ...c,
          appliances: c.appliances.map((a) => ({ ...a })),
        })),
        wireGroups: Array.isArray(target.wireGroups) ? target.wireGroups.map((g) => ({ ...g })) : [],
        selectedModuleId: null,
        selectedWireId: null,
        editingCableId: null,
        statusToast: 'Щит удалён из проекта',
      };
    }),

  renamePanelCode: (panelId, code) =>
    set((state) => ({
      panels: syncActivePanelIntoList(state).map((p) =>
        p.id === panelId ? { ...p, code: code.trim() || p.code } : p
      ),
    })),

  setPanelFeedSource: (panelId, feedFromPanelId) =>
    set((state) => ({
      panels: syncActivePanelIntoList(state).map((p) =>
        p.id === panelId ? { ...p, feedFromPanelId } : p
      ),
      statusToast: feedFromPanelId
        ? 'Настроен межщитовой питающий кабель'
        : 'Щит переведён на независимый внешний ввод',
    })),

  updateOutgoingCable: (cableId, patch) =>
    set((state) => {
      const nextCables = state.outgoingCables.map((c) =>
        c.id === cableId ? { ...c, ...patch } : c
      );
      const updated = nextCables.find((c) => c.id === cableId);
      // Sync cable cross-section & loadW back onto the linked breaker so PUE engine validates it immediately!
      let nextModules = state.modules;
      if (updated?.linkedModuleId) {
        const totalActiveW = updated.appliances
          .filter((a) => a.active)
          .reduce((sum, a) => sum + a.powerW, 0);
        nextModules = state.modules.map((m) =>
          m.id === updated.linkedModuleId
            ? {
                ...m,
                cableMm2: updated.gaugeMm2,
                cableMaterial: updated.material ?? m.cableMaterial ?? 'cu',
                cableType: updated.cableType ?? m.cableType ?? 'VVGng-LS',
                hasCuAlAdapter: updated.hasCuAlAdapter ?? m.hasCuAlAdapter,
                isWetZone: updated.isWetZone ?? m.isWetZone,
                loadW: totalActiveW > 0 ? totalActiveW : m.loadW,
              }
            : m
        );
      }
      const needReroute =
        patch.linkedModuleId !== undefined ||
        patch.phases !== undefined ||
        patch.exitSide !== undefined;
      return {
        ...pushHist(state),
        outgoingCables: nextCables,
        modules: nextModules,
        wires: needReroute
          ? autoGeneratePanelWires(state.enclosure, nextModules, nextCables)
          : state.wires,
      };
    }),

  removeOutgoingCable: (cableId) =>
    set((state) => {
      const cabModId = makeOutgoingCableModuleId(cableId);
      return {
        ...pushHist(state),
        outgoingCables: state.outgoingCables.filter((c) => c.id !== cableId),
        wires: state.wires.filter(
          (w) => w.from.moduleId !== cabModId && w.to.moduleId !== cabModId
        ),
        editingCableId: state.editingCableId === cableId ? null : state.editingCableId,
        statusToast: 'Отходящий кабель удалён',
      };
    }),

  transferOutgoingCableToPanel: (cableId, targetPanelId) => {
    const state = get();
    if (!targetPanelId || targetPanelId === state.activePanelId) return false;
    const cable = state.outgoingCables.find((c) => c.id === cableId);
    if (!cable) return false;
    const synced = syncActivePanelIntoList(state);
    const targetPanel = synced.find((p) => p.id === targetPanelId);
    if (!targetPanel) return false;

    const cabModId = makeOutgoingCableModuleId(cableId);
    const nextSourceCables = state.outgoingCables.filter((c) => c.id !== cableId);
    const nextSourceWires = state.wires.filter(
      (w) => w.from.moduleId !== cabModId && w.to.moduleId !== cabModId
    );
    const movedCable: OutgoingCable = {
      ...cable,
      linkedModuleId: undefined,
      glandSlotId: undefined,
      exitSide: targetPanel.enclosure.defaultOutgoingSide ?? cable.exitSide,
      appliances: cable.appliances.map((a) => ({ ...a })),
    };

    const nextPanels = synced.map((p) => {
      if (p.id === state.activePanelId) {
        return {
          ...p,
          outgoingCables: nextSourceCables,
          wires: nextSourceWires,
        };
      }
      if (p.id === targetPanelId) {
        return {
          ...p,
          outgoingCables: [...p.outgoingCables.filter((c) => c.id !== cableId), movedCable],
        };
      }
      return p;
    });

    set({
      ...pushHist(state),
      panels: nextPanels,
      outgoingCables: nextSourceCables,
      wires: nextSourceWires,
      editingCableId: state.editingCableId === cableId ? null : state.editingCableId,
      statusToast: `Кабель «${cable.name}» перенесён в щит ${targetPanel.code}`,
    });
    return true;
  },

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
        outgoingCables: prev.outgoingCables,
        wireGroups: prev.wireGroups ?? state.wireGroups,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [
          cloneSnap(state.enclosure, state.modules, state.wires, state.outgoingCables, state.wireGroups),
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
        outgoingCables: next.outgoingCables,
        wireGroups: next.wireGroups ?? state.wireGroups,
        historyPast: [
          ...state.historyPast,
          cloneSnap(state.enclosure, state.modules, state.wires, state.outgoingCables, state.wireGroups),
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
        ...(preset.bodyColorStyle ? { bodyColorStyle: preset.bodyColorStyle } : {}),
        ...(preset.doorType ? { doorType: preset.doorType } : {}),
        ...(preset.plastronStyle !== undefined ? { plastronStyle: preset.plastronStyle } : {}),
        ...(preset.ledBacklightEnabled !== undefined
          ? { ledBacklightEnabled: preset.ledBacklightEnabled }
          : {}),
        ...(preset.ledBacklightColor ? { ledBacklightColor: preset.ledBacklightColor } : {}),
        ...(preset.showHexDecor !== undefined ? { showHexDecor: preset.showHexDecor } : {}),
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
        wires: autoGeneratePanelWires(nextEnc, placed, state.outgoingCables),
        statusToast: `Выбран корпус: ${preset.name}`,
      };
    });
  },

  applyWizard: (input) => {
    const generated = generatePanelFromWizard(input);
    const outgoing = buildDefaultOutgoingCables(generated.modules);
    const wires = autoGeneratePanelWires(generated.enclosure, generated.modules, outgoing);
    set((state) => ({
      ...pushHist(state),
      wizardInput: input,
      enclosure: generated.enclosure,
      modules: generated.modules,
      outgoingCables: outgoing,
      wires,
      wireGroups: [],
      editingCableId: null,
      selectedModuleId: null,
      selectedWireId: null,
      pendingTerminal: null,
      workMode: 'engineer',
      statusToast: `Щит собран по ПУЭ (${generated.modules.length} апп., ${outgoing.length} отходящих кабелей)`,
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

    const sysPrefix =
      tpl.kind === 'mcb'
        ? 'QF'
        : tpl.kind === 'rcd'
          ? 'QFD'
          : tpl.kind === 'rcbo'
            ? 'QD'
            : tpl.kind === 'load-switch' || tpl.kind === 'transfer-switch'
              ? 'QS'
              : tpl.kind === 'contactor'
                ? 'KM'
                : tpl.kind === 'ats' || tpl.kind === 'ats-controller'
                  ? 'ATS'
                  : tpl.kind === 'voltage-relay'
                    ? 'KV'
                    : tpl.kind === 'smart-controller' || tpl.kind === 'smart-relay'
                      ? 'A'
                      : tpl.kind === 'din-psu'
                        ? 'G'
                        : tpl.kind === 'din-terminal'
                          ? 'XT'
                          : '';
    const prefixCount =
      sysPrefix
        ? state.modules.filter((m) => m.sysCode?.startsWith(sysPrefix)).length + 1
        : 0;

    const initSmartChannels =
      templateId === 'wb-mr6c-v3'
        ? [true, true, false, true, false, false]
        : templateId === 'wb-mdm3'
          ? [true, true, false]
          : templateId === 'wb-led'
            ? [true, true, true, false]
            : templateId === 'wb-mcm8'
              ? [true, false, true, false, false, false, false, false]
              : undefined;

    const newMod: PlacedDinModule = {
      id: `din-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      templateId,
      railIndex: targetRail,
      slotM: targetSlot,
      label: `${tpl.shortName} #${sameCount}`,
      zone: tpl.kind === 'rcd' ? `Группа ${rcdCount + 1}` : 'Линия',
      phase: tpl.poles >= 3 ? '3P' : 'L1',
      cableMm2: defaultCable,
      cableMaterial: defaultCable ? 'cu' : undefined,
      cableType: defaultCable ? 'VVGng-LS' : undefined,
      loadW: defaultLoad,
      neutralBusId: tpl.kind === 'rcd' ? `N${rcdCount + 1}` : undefined,
      sysCode: sysPrefix ? `${sysPrefix}${prefixCount}` : undefined,
      atsManualPosition: tpl.kind === 'ats' || tpl.kind === 'transfer-switch' ? 1 : undefined,
      smartChannelsOn: initSmartChannels,
      isOn: true,
      humanNote: tpl.humanExplain,
    };

    const nextModules = [...state.modules, newMod];
    const shouldAutoWireAts = tpl.kind === 'ats' || tpl.kind === 'transfer-switch';

    set({
      ...pushHist(state),
      modules: nextModules,
      wires: shouldAutoWireAts
        ? autoGeneratePanelWires(state.enclosure, nextModules, state.outgoingCables)
        : state.wires,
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
        wires: autoGeneratePanelWires(state.enclosure, nextModules, state.outgoingCables),
        statusToast: `Фазы сбалансированы: L1 ${(phaseSums.L1 / 1000).toFixed(1)} / L2 ${(phaseSums.L2 / 1000).toFixed(1)} / L3 ${(phaseSums.L3 / 1000).toFixed(1)} кВт`,
      };
    }),

  loadElectricalProject: (data) => {
    if (Array.isArray(data.panels) && data.panels.length > 0) {
      const normalized = data.panels.map((p) => ({
        ...p,
        enclosure: { ...p.enclosure },
        modules: Array.isArray(p.modules) ? p.modules.map((m) => ({ ...m })) : [],
        outgoingCables: Array.isArray(p.outgoingCables)
          ? p.outgoingCables.map((c) => ({
              ...c,
              appliances: Array.isArray(c.appliances) ? c.appliances.map((a) => ({ ...a })) : [],
            }))
          : buildDefaultOutgoingCables(p.modules ?? []),
        wires:
          Array.isArray(p.wires) && p.wires.length > 0
            ? p.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } }))
            : autoGeneratePanelWires(p.enclosure, p.modules ?? [], p.outgoingCables ?? []),
      }));
      const active =
        normalized.find((p) => p.id === data.activePanelId) ?? normalized[0];
      set({
        panels: normalized,
        activePanelId: active.id,
        enclosure: { ...active.enclosure },
        modules: active.modules,
        wires: active.wires,
        outgoingCables: active.outgoingCables,
        wireGroups: Array.isArray(active.wireGroups) ? active.wireGroups.map((g) => ({ ...g })) : [],
        editingCableId: null,
        overflowPromptOpen: false,
        wizardInput: data.wizardInput ?? DEFAULT_WIZARD_INPUT,
        selectedModuleId: null,
        selectedWireId: null,
        pendingTerminal: null,
        historyPast: [],
        historyFuture: [],
        statusToast: `Открыт проект (${normalized.length} щит.): ${active.enclosure.name}`,
      });
      return;
    }

    const mods = Array.isArray(data.modules) ? data.modules.map((m) => ({ ...m })) : [];
    const outgoing = Array.isArray(data.outgoingCables)
      ? data.outgoingCables.map((c) => ({
          ...c,
          appliances: Array.isArray(c.appliances) ? c.appliances.map((a) => ({ ...a })) : [],
        }))
      : buildDefaultOutgoingCables(mods);
    const wires =
      Array.isArray(data.wires) && data.wires.length > 0
        ? data.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } }))
        : autoGeneratePanelWires(data.enclosure, mods, outgoing);
    const singlePanel: ElectricalPanelEntry = {
      id: INITIAL_PANEL_ID,
      code: 'ЩР-1',
      enclosure: { ...data.enclosure },
      modules: mods,
      wires,
      outgoingCables: outgoing,
    };
    set({
      panels: [singlePanel],
      activePanelId: INITIAL_PANEL_ID,
      enclosure: singlePanel.enclosure,
      modules: mods,
      outgoingCables: outgoing,
      wires,
      wireGroups: Array.isArray(data.wireGroups) ? data.wireGroups.map((g) => ({ ...g })) : [],
      editingCableId: null,
      overflowPromptOpen: false,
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
    const syncedPanels = syncActivePanelIntoList(state);
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      enclosure: { ...state.enclosure },
      modules: state.modules.map((m) => ({ ...m })),
      wires: state.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
      outgoingCables: state.outgoingCables.map((c) => ({
        ...c,
        appliances: c.appliances.map((a) => ({ ...a })),
      })),
      wireGroups: state.wireGroups.map((g) => ({ ...g })),
      panels: syncedPanels,
      activePanelId: state.activePanelId,
      wizardInput: state.wizardInput,
      disclaimerAccepted: state.disclaimerAccepted,
    };
  },
}));
