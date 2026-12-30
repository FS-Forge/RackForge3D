import { create } from 'zustand';
import {
  getCustomTemplates,
  mergeCustomTemplates,
  registerCustomTemplate,
  resolveDeviceTemplate,
  unregisterCustomTemplate,
} from '../data/catalog';
import { FULL_47U_CABLES, FULL_47U_DEVICES, FULL_47U_RACK } from '../data/preset47u';
import { useElectricalStore } from '../modules/electrical/useElectricalStore';
import { useFloorplanStore } from '../modules/floorplan/useFloorplanStore';
import { RackConfig } from '../types/rack';
import {
  buildTowerUpsData,
  DEFAULT_GOST,
  DEMO_CABLES,
  DEMO_DEVICES,
  DEMO_RACK,
} from './presets';
import { cloneSnapshot, MAX_HISTORY, pushHistory } from './rackPlacement';
import { createCableSlice } from './slices/cableSlice';
import { createDatacenterSlice } from './slices/datacenterSlice';
import { createDeviceSlice } from './slices/deviceSlice';
import { RackStoreState } from './storeTypes';

export type { DeviceContextMenuState, PendingPort, RackStoreState } from './storeTypes';
export {
  canPlaceDevice,
  canPlaceOnShelf,
  findFreeShelfPosition,
  SHELF_HALF_USABLE_W,
  SHELF_MIN_Z,
  SHELF_REAR_MARGIN,
} from './rackPlacement';
export type { ProjectTemplateId } from './presets';
export {
  CANVAS_BG_PRESETS,
  createTemplateProjectFile,
  isLightHexColor,
  resolveCanvasBgColor,
} from './presets';

export const useRackStore = create<RackStoreState>((set, get) => ({
  rack: { ...DEMO_RACK },
  devices: DEMO_DEVICES.map((d) => ({ ...d })),
  cables: DEMO_CABLES.map((c) => ({ ...c })),
  incomingLines: [],
  customTemplates: getCustomTemplates(),

  historyPast: [],
  historyFuture: [],

  mode: 'build',
  activeLeftTab: 'catalog',
  selectedDeviceId: null,
  selectedCableId: null,
  selectedIncomingLineId: null,
  editingIncomingLineId: null,
  pendingIncomingLineId: null,
  placingTemplateId: null,
  movingDeviceId: null,
  pendingPort: null,
  batchPorts: [],
  batchTargetPorts: [],
  hoveredUnit: null,
  cameraPreset: 'iso',
  cameraTrigger: 0,

  activeCableType: 'utp',
  activeCableColor: '#38bdf8',
  activeCableSag: 0.1,

  theme:
    (typeof window !== 'undefined' &&
      (window.localStorage.getItem('rackforge-theme') as 'dark' | 'light')) ||
    'dark',
  canvasBgColor:
    (typeof window !== 'undefined' &&
      window.localStorage.getItem('rackforge-bg-color')) ||
    null,
  thermalMode: false,
  ambientTempC: 22,
  roofFansEnabled: true,
  readOnly: false,
  showNotes: true,
  specsDeviceId: null,
  contextMenu: null,
  dcContextMenu: null,
  noteModalTarget: null,
  gost: { ...DEFAULT_GOST },
  statusToast: null,

  dcSubMode: 'hall',
  dcEditViewMode: '2d',
  dcConfig: {
    name: 'Машинный зал ЦОД (2×2)',
    layout: 'cold-aisle',
    aisleWidthMm: 1200,
    rackGapMm: 40,
    showOverheadTrays: true,
    showRaisedFloor: true,
  },
  dcRacks: [],
  dcLinks: [],
  activeRackId: null,
  selectedDcLinkId: null,

  currentProjectId: null,
  currentProjectName: DEMO_RACK.name,
  projectManagerOpen: true,
  lastSavedAt: null,
  projectSaveStatus: 'saved',

  setProjectManagerOpen: (open) => set({ projectManagerOpen: open }),

  setCurrentProjectMeta: (id, name) =>
    set({
      currentProjectId: id,
      currentProjectName: name,
    }),

  setProjectSaveStatus: (status, savedAt) =>
    set((state) => ({
      projectSaveStatus: status,
      lastSavedAt: savedAt ?? state.lastSavedAt,
    })),

  openStoredProject: (id, name, data) => {
    if (data.floorplan) {
      useFloorplanStore.getState().loadFloorplanProject(data.floorplan);
      set({
        currentProjectId: id,
        currentProjectName: name,
        projectManagerOpen: false,
        mode: 'floorplan',
        historyPast: [],
        historyFuture: [],
        projectSaveStatus: 'saved',
        lastSavedAt: data.savedAt || new Date().toISOString(),
        statusToast: `Открыт 2D-план: ${name}`,
      });
      return;
    }
    if (data.electrical) {
      useElectricalStore.getState().loadElectricalProject(data.electrical);
      set({
        currentProjectId: id,
        currentProjectName: name,
        projectManagerOpen: false,
        mode: 'electrical',
        historyPast: [],
        historyFuture: [],
        projectSaveStatus: 'saved',
        lastSavedAt: data.savedAt || new Date().toISOString(),
        statusToast: `Открыт электрощит: ${name}`,
      });
      return;
    }
    get().importProject(data);
    const hasDc = Boolean(data.datacenter && Array.isArray(data.datacenter.racks) && data.datacenter.racks.length > 0);
    set({
      currentProjectId: id,
      currentProjectName: name,
      projectManagerOpen: false,
      mode: hasDc ? 'dc' : 'build',
      dcSubMode: 'hall',
      historyPast: [],
      historyFuture: [],
      projectSaveStatus: 'saved',
      lastSavedAt: data.savedAt || new Date().toISOString(),
      statusToast: `Открыт проект: ${name}`,
    });
  },

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const previous = state.historyPast[state.historyPast.length - 1];
      const nextPast = state.historyPast.slice(0, -1);
      const current = cloneSnapshot(state.rack, state.devices, state.cables, state.incomingLines);
      const nextFuture = [current, ...state.historyFuture].slice(0, MAX_HISTORY);

      const validIds = new Set(previous.devices.map((d) => d.instanceId));
      const validCables = new Set(previous.cables.map((c) => c.id));
      return {
        rack: previous.rack,
        devices: previous.devices,
        cables: previous.cables,
        incomingLines: previous.incomingLines ?? state.incomingLines,
        historyPast: nextPast,
        historyFuture: nextFuture,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId)
            ? state.selectedDeviceId
            : null,
        selectedCableId:
          state.selectedCableId && validCables.has(state.selectedCableId)
            ? state.selectedCableId
            : null,
        pendingPort: null,
        pendingIncomingLineId: null,
        placingTemplateId: null,
        statusToast: 'Отменено (Ctrl+Z)',
      };
    }),

  redo: () =>
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      const nextFuture = state.historyFuture.slice(1);
      const current = cloneSnapshot(state.rack, state.devices, state.cables, state.incomingLines);
      const nextPast = [...state.historyPast, current].slice(-MAX_HISTORY);

      const validIds = new Set(next.devices.map((d) => d.instanceId));
      const validCables = new Set(next.cables.map((c) => c.id));
      return {
        rack: next.rack,
        devices: next.devices,
        cables: next.cables,
        incomingLines: next.incomingLines ?? state.incomingLines,
        historyPast: nextPast,
        historyFuture: nextFuture,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId)
            ? state.selectedDeviceId
            : null,
        selectedCableId:
          state.selectedCableId && validCables.has(state.selectedCableId)
            ? state.selectedCableId
            : null,
        pendingPort: null,
        pendingIncomingLineId: null,
        placingTemplateId: null,
        statusToast: 'Возвращено (Ctrl+Y)',
      };
    }),

  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('rackforge-theme', next);
      }
      return { theme: next };
    }),

  setCanvasBgColor: (color) =>
    set(() => {
      if (typeof window !== 'undefined') {
        if (color) {
          window.localStorage.setItem('rackforge-bg-color', color);
        } else {
          window.localStorage.removeItem('rackforge-bg-color');
        }
      }
      return { canvasBgColor: color };
    }),

  setReadOnly: (readOnly) => set({ readOnly }),

  toggleShowNotes: () =>
    set((state) => ({
      showNotes: !state.showNotes,
      statusToast: !state.showNotes ? 'Стикеры и заметки показаны' : 'Стикеры и заметки скрыты',
    })),

  toggleThermalMode: () =>
    set((state) => {
      const next = !state.thermalMode;
      const is3D = state.mode === 'build' || state.mode === 'cable' || state.mode === 'dc';
      const nextMode = next && !is3D ? 'build' : state.mode;
      return {
        thermalMode: next,
        mode: nextMode,
        statusToast: next
          ? state.mode === 'dc' && state.dcSubMode === 'hall'
            ? '3D-теплокарта зала ЦОД включена — показан нагрев стоек и коридоры'
            : '3D-теплокарта включена — показаны зоны нагрева и потоки воздуха'
          : '3D-теплокарта отключена',
      };
    }),

  setThermalMode: (active) => set({ thermalMode: active }),

  setAmbientTempC: (tempC) =>
    set({ ambientTempC: Math.max(15, Math.min(35, Math.round(tempC))) }),

  setRoofFansEnabled: (enabled) => set({ roofFansEnabled: enabled }),

  openDeviceSpecs: (deviceId) =>
    set({
      specsDeviceId: deviceId,
      contextMenu: null,
    }),

  openDeviceContextMenu: (deviceId, x, y) =>
    set({
      selectedDeviceId: deviceId,
      selectedCableId: null,
      contextMenu: { deviceId, x, y },
      dcContextMenu: null,
    }),

  closeDeviceContextMenu: () => set({ contextMenu: null }),

  openDcRackContextMenu: (rackId, x, y) =>
    set({
      dcContextMenu: { rackId, x, y },
      contextMenu: null,
    }),

  closeDcRackContextMenu: () => set({ dcContextMenu: null }),

  openNoteModal: (target) =>
    set({
      noteModalTarget: target,
      contextMenu: null,
      dcContextMenu: null,
    }),

  updateGost: (patch) =>
    set((state) => ({
      gost: { ...state.gost, ...patch },
    })),

  setMode: (mode) => {
    if (mode === 'dc') {
      get().enterDatacenterMode();
      return;
    }
    set((state) => {
      // Sync active rack changes back into dcRacks when leaving dc edit mode
      const syncedDcRacks =
        state.activeRackId && state.dcRacks.length > 0
          ? state.dcRacks.map((r) =>
              r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
                ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
                : r
            )
          : state.dcRacks;
      // If user only previewed their single cabinet in DC hall without adding extra racks/links,
      // keep the project as a single cabinet when returning to 2D/3D/X-Ray/GOST
      const keepDc = syncedDcRacks.length > 1 || state.dcLinks.length > 0;
      return {
        mode,
        dcRacks: keepDc ? syncedDcRacks : [],
        activeRackId: keepDc ? state.activeRackId : null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        hoveredUnit: null,
        activeLeftTab: mode === 'cable' ? 'cables' : state.activeLeftTab,
      };
    });
  },


  ...createDatacenterSlice(set, get),

  setActiveLeftTab: (tab) => set({ activeLeftTab: tab }),

  updateRack: (patch) =>
    set((state) => {
      const nextUnits =
        patch.units !== undefined ? Math.max(6, Math.min(47, Math.round(patch.units))) : state.rack.units;
      const mergedRack: RackConfig = { ...state.rack, ...patch, units: nextUnits };
      const nextRack: RackConfig =
        mergedRack.structure === 'wall-cabinet' && mergedRack.rearDoorType === 'mesh'
          ? { ...mergedRack, rearDoorType: 'solid' }
          : mergedRack;

      // If rack height shrank below some installed devices, keep devices clamped only if valid or remove overflow
      const validDevices = state.devices.filter((dev) => {
        const tpl = resolveDeviceTemplate(dev);
        return tpl && dev.startUnit + tpl.uHeight - 1 <= nextUnits;
      });
      const validIds = new Set(validDevices.map((d) => d.instanceId));
      const validCables = state.cables.filter(
        (c) => validIds.has(c.fromDeviceId) && validIds.has(c.toDeviceId)
      );

      const removedCount = state.devices.length - validDevices.length;
      return {
        ...pushHistory(state),
        rack: nextRack,
        devices: validDevices,
        cables: validCables,
        selectedDeviceId:
          state.selectedDeviceId && validIds.has(state.selectedDeviceId) ? state.selectedDeviceId : null,
        statusToast:
          removedCount > 0
            ? `Высота уменьшена до ${nextUnits}U — снято устройств вне диапазона: ${removedCount}`
            : state.statusToast,
      };
    }),

  triggerCamera: (preset) =>
    set((state) => ({ cameraPreset: preset, cameraTrigger: state.cameraTrigger + 1 })),


  ...createDeviceSlice(set, get),

  ...createCableSlice(set, get),

  saveCustomTemplate: (tpl) => {
    const updated = registerCustomTemplate(tpl);
    set({
      customTemplates: updated,
      statusToast: `Пользовательская модель сохранена: ${tpl.name}`,
    });
  },

  removeCustomTemplate: (templateId) => {
    const updated = unregisterCustomTemplate(templateId);
    set((state) => ({
      customTemplates: updated,
      placingTemplateId: state.placingTemplateId === templateId ? null : state.placingTemplateId,
      statusToast: 'Пользовательская модель удалена из библиотеки',
    }));
  },

  importCustomTemplatesList: (list) => {
    const before = getCustomTemplates().length;
    const updated = mergeCustomTemplates(list);
    const added = Math.max(0, updated.length - before);
    set({
      customTemplates: updated,
      statusToast: `Импортировано пользовательских моделей: ${list.length} (новых: ${added})`,
    });
    return list.length;
  },


  clearRack: () =>
    set((state) => ({
      ...pushHistory(state),
      devices: [],
      cables: [],
      incomingLines: state.incomingLines.map((ln) => ({
        ...ln,
        patchPanelId: undefined,
        patchPortId: undefined,
      })),
      selectedDeviceId: null,
      selectedCableId: null,
      selectedIncomingLineId: null,
      pendingPort: null,
      pendingIncomingLineId: null,
      placingTemplateId: null,
      statusToast: 'Стойка очищена',
    })),

  loadDemoRack: () =>
    set((state) => ({
      ...pushHistory(state),
      rack: { ...DEMO_RACK },
      devices: DEMO_DEVICES.map((d) => ({ ...d })),
      cables: DEMO_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${DEMO_RACK.name}` },
      dcRacks: [],
      dcLinks: [],
      activeRackId: null,
      selectedDeviceId: null,
      selectedCableId: null,
      pendingPort: null,
      placingTemplateId: null,
      statusToast: 'Загружен демо-проект (24U)',
    })),


  loadFull47URack: () =>
    set((state) => ({
      ...pushHistory(state),
      rack: { ...FULL_47U_RACK },
      devices: FULL_47U_DEVICES.map((d) => ({
        ...d,
        ...(d.serverConfig
          ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
          : {}),
      })),
      cables: FULL_47U_CABLES.map((c) => ({ ...c })),
      gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${FULL_47U_RACK.name}` },
      dcRacks: [],
      dcLinks: [],
      activeRackId: null,
      selectedDeviceId: null,
      selectedCableId: null,
      pendingPort: null,
      placingTemplateId: null,
      statusToast: `Загружена полная стойка 47U ЦОД (${FULL_47U_DEVICES.length} устр., ${FULL_47U_CABLES.length} кабелей)`,
    })),

  loadTowerUpsDemoRack: () =>
    set((state) => {
      const tw = buildTowerUpsData();
      return {
        ...pushHistory(state),
        mode: 'build',
        rack: tw.rack,
        devices: tw.devices,
        cables: tw.cables,
        gost: { ...DEFAULT_GOST, drawingTitle: 'Шкаф 32U + Башенный ИБП' },
        dcRacks: [],
        dcLinks: [],
        activeRackId: null,
        selectedDeviceId: 'tw-ups-tower',
        selectedCableId: null,
        pendingPort: null,
        placingTemplateId: null,
        statusToast: 'Загружен шаблон: Шкаф 32U + Башенный ИБП на колёсах + устройство на крыше и на сервере',
      };
    }),

  importProject: (data) =>
    set((state) => {
      const mergedCustom =
        Array.isArray(data.customTemplates) && data.customTemplates.length > 0
          ? mergeCustomTemplates(data.customTemplates)
          : state.customTemplates;
      const legacy = data.rack as Partial<RackConfig> & {
        showFrontDoor?: boolean;
        showRearDoor?: boolean;
      };
      const migratedFront =
        legacy?.frontDoorType ?? (legacy?.showFrontDoor ? 'glass' : 'none');
      const migratedRear =
        legacy?.rearDoorType ?? (legacy?.showRearDoor ? 'mesh' : 'none');
      const hasDc = Boolean(
        data.datacenter && Array.isArray(data.datacenter.racks) && data.datacenter.racks.length > 0
      );
      return {
        rack: {
          ...DEMO_RACK,
          ...data.rack,
          frontDoorType: migratedFront,
          rearDoorType: migratedRear,
        },
        gost: data.gost ? { ...DEFAULT_GOST, ...data.gost } : DEFAULT_GOST,
        devices: Array.isArray(data.devices) ? data.devices : [],
        cables: Array.isArray(data.cables) ? data.cables : [],
        incomingLines: Array.isArray(data.incomingLines) ? data.incomingLines : [],
        customTemplates: mergedCustom,
        ...(hasDc && data.datacenter
          ? {
              dcConfig: data.datacenter.config,
              dcRacks: data.datacenter.racks,
              dcLinks: Array.isArray(data.datacenter.links) ? data.datacenter.links : [],
              activeRackId: data.datacenter.activeRackId ?? data.datacenter.racks[0].id,
              dcSubMode: 'hall' as const,
            }
          : {
              dcRacks: [],
              dcLinks: [],
              activeRackId: null,
              dcSubMode: 'hall' as const,
              mode: state.mode === 'dc' ? ('build' as const) : state.mode,
            }),
        selectedDeviceId: null,
        selectedCableId: null,
        selectedIncomingLineId: null,
        pendingPort: null,
        pendingIncomingLineId: null,
        placingTemplateId: null,
        statusToast: `Проект загружен: ${data.rack?.name ?? 'Без названия'}`,
      };
    }),

  exportProject: () => {
    const state = get();
    if (state.mode === 'floorplan') {
      const fpData = useFloorplanStore.getState().exportFloorplanProject();
      return {
        version: 1,
        savedAt: new Date().toISOString(),
        rack: { ...state.rack, name: fpData.name || state.currentProjectName },
        devices: [],
        cables: [],
        floorplan: fpData,
      };
    }
    if (state.mode === 'electrical') {
      const elecData = useElectricalStore.getState().exportElectricalProject();
      return {
        version: 1,
        savedAt: new Date().toISOString(),
        rack: { ...state.rack, name: elecData.enclosure.name },
        devices: [],
        cables: [],
        electrical: elecData,
      };
    }
    const syncedDcRacks =
      state.activeRackId && state.dcRacks.length > 0
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;

    const usedIds = new Set<string>(state.devices.map((d) => d.templateId));
    for (const entry of syncedDcRacks) {
      for (const d of entry.devices) usedIds.add(d.templateId);
    }
    const usedCustom = state.customTemplates.filter((t) => usedIds.has(t.id));
    const isMultiRackHall =
      syncedDcRacks.length > 1 ||
      state.dcLinks.length > 0 ||
      (syncedDcRacks.length === 1 && state.mode === 'dc');

    return {
      version: 1,
      savedAt: new Date().toISOString(),
      rack: state.rack,
      devices: state.devices,
      cables: state.cables,
      ...(state.incomingLines.length > 0 ? { incomingLines: state.incomingLines } : {}),
      gost: state.gost,
      ...(usedCustom.length > 0 ? { customTemplates: usedCustom } : {}),
      ...(isMultiRackHall
        ? {
            datacenter: {
              config: state.dcConfig,
              racks: syncedDcRacks,
              links: state.dcLinks,
              activeRackId: state.activeRackId ?? syncedDcRacks[0].id,
            },
          }
        : {}),
    };
  },

  setToast: (msg) => set({ statusToast: msg }),
}));

