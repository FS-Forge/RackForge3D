import { createDatacenter2x2Preset } from '../../data/presetDatacenter';
import { DatacenterRackEntry } from '../../types/rack';
import { DEFAULT_GOST, DEMO_RACK } from '../presets';
import { pushHistory } from '../rackPlacement';
import { RackStoreState, StoreGet, StoreSet } from '../storeTypes';

export type DatacenterSlice = Pick<
  RackStoreState,
  | 'enterDatacenterMode'
  | 'loadDatacenter2x2Preset'
  | 'updateDcConfig'
  | 'selectDcRack'
  | 'enterDcRackEdit'
  | 'exitDcRackEdit'
  | 'setDcEditViewMode'
  | 'addDcRack'
  | 'addDcSpecialUnit'
  | 'removeDcRack'
  | 'moveDcRackRow'
  | 'addDcLink'
  | 'removeDcLink'
  | 'selectDcLink'
  | 'updateDcRackNote'
>;

export const createDatacenterSlice = (set: StoreSet, get: StoreGet): DatacenterSlice => ({
  enterDatacenterMode: () =>
    set((state) => {
      if (state.dcRacks.length === 0) {
        // NEVER discard the user's current cabinet! Place it as R1-A in the Datacenter Hall.
        const userRackId = 'dc-r1a';
        const userEntry: DatacenterRackEntry = {
          id: userRackId,
          code: 'R1-A',
          row: 'A',
          unitKind: 'rack',
          rack: { ...state.rack },
          devices: state.devices.map((d) => ({
            ...d,
            ...(d.serverConfig
              ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
              : {}),
          })),
          cables: state.cables.map((c) => ({ ...c })),
          gost: { ...state.gost },
        };
        return {
          mode: 'dc',
          dcSubMode: 'hall',
          dcConfig: {
            ...state.dcConfig,
            name: state.rack.name || 'Машинный зал ЦОД',
          },
          dcRacks: [userEntry],
          dcLinks: [],
          activeRackId: userRackId,
          selectedDeviceId: null,
          selectedCableId: null,
          selectedDcLinkId: null,
          placingTemplateId: null,
          movingDeviceId: null,
          pendingPort: null,
          statusToast: `Ваш шкаф «${state.rack.name}» открыт в Зале ЦОД как R1-A — добавляйте соседние стойки справа`,
        };
      }
      // Sync active rack back into dcRacks before showing hall
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      return {
        mode: 'dc',
        dcSubMode: 'hall',
        dcRacks: synced,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
      };
    }),

  loadDatacenter2x2Preset: () =>
    set((state) => {
      const preset = createDatacenter2x2Preset();
      const first = preset.racks[0];
      return {
        ...pushHistory(state),
        mode: 'dc',
        dcSubMode: 'hall',
        dcConfig: preset.config,
        dcRacks: preset.racks,
        dcLinks: preset.links,
        activeRackId: first.id,
        rack: { ...first.rack },
        devices: first.devices.map((d) => ({ ...d })),
        cables: first.cables.map((c) => ({ ...c })),
        gost: { ...first.gost },
        selectedDeviceId: null,
        selectedCableId: null,
        selectedDcLinkId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        statusToast: 'Загружен пресет ЦОД 2×2 (4 стойки, 2 ряда, 9 межшкафных магистралей)',
      };
    }),

  updateDcConfig: (patch) =>
    set((state) => ({
      dcConfig: { ...state.dcConfig, ...patch },
    })),

  selectDcRack: (rackId) =>
    set((state) => {
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      const target = synced.find((r) => r.id === rackId);
      if (!target) return state;
      if (target.unitKind && target.unitKind !== 'rack') {
        return {
          dcRacks: synced,
          activeRackId: target.id,
          selectedDcLinkId: null,
        };
      }
      return {
        dcRacks: synced,
        activeRackId: target.id,
        rack: { ...target.rack },
        devices: target.devices.map((d) => ({ ...d })),
        cables: target.cables.map((c) => ({ ...c })),
        gost: { ...target.gost },
        selectedDeviceId: null,
        selectedCableId: null,
        selectedDcLinkId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
      };
    }),

  enterDcRackEdit: (rackId, viewMode) => {
    const targetId = rackId ?? get().activeRackId ?? get().dcRacks[0]?.id;
    if (targetId && targetId !== get().activeRackId) {
      get().selectDcRack(targetId);
    }
    set((state) => {
      const activeEntry = state.dcRacks.find((r) => r.id === (targetId ?? state.activeRackId));
      return {
        mode: 'dc',
        dcSubMode: 'edit-rack',
        dcEditViewMode: viewMode ?? state.dcEditViewMode,
        selectedDcLinkId: null,
        statusToast: activeEntry
          ? `Редактирование шкафа ${activeEntry.code} (${activeEntry.rack.name})`
          : 'Режим редактирования шкафа',
      };
    });
  },

  exitDcRackEdit: () =>
    set((state) => {
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      return {
        mode: 'dc',
        dcSubMode: 'hall',
        dcRacks: synced,
        placingTemplateId: null,
        movingDeviceId: null,
        pendingPort: null,
        statusToast: 'Возврат в обзор зала ЦОД — изменения шкафа сохранены',
      };
    }),

  setDcEditViewMode: (viewMode) =>
    set({
      dcEditViewMode: viewMode,
      placingTemplateId: null,
      movingDeviceId: null,
      pendingPort: null,
    }),

  addDcRack: (row, duplicateFromId) =>
    set((state) => {
      if (state.dcRacks.length >= 10) {
        return { statusToast: 'Максимум 10 стоек в машинном зале' };
      }
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;

      const rowCount = synced.filter((r) => r.row === row).length + 1;
      const code = `R${rowCount}-${row}`;
      const newId = `dc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const source = duplicateFromId ? synced.find((r) => r.id === duplicateFromId) : null;
      let newEntry: DatacenterRackEntry;

      if (source) {
        const idMap = new Map<string, string>();
        const clonedDevices = source.devices.map((d, idx) => {
          const nid = `${newId}-d${idx}`;
          idMap.set(d.instanceId, nid);
          return {
            ...d,
            instanceId: nid,
            ...(d.serverConfig
              ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
              : {}),
          };
        });
        const remappedDevices = clonedDevices.map((d) =>
          d.shelfId && idMap.has(d.shelfId) ? { ...d, shelfId: idMap.get(d.shelfId) } : d
        );
        const clonedCables = source.cables.map((c, idx) => ({
          ...c,
          id: `${newId}-c${idx}`,
          fromDeviceId: idMap.get(c.fromDeviceId) ?? c.fromDeviceId,
          toDeviceId: idMap.get(c.toDeviceId) ?? c.toDeviceId,
        }));
        newEntry = {
          id: newId,
          code,
          row,
          rack: { ...source.rack, name: `${code} · Копия` },
          devices: remappedDevices,
          cables: clonedCables,
          gost: { ...source.gost, drawingTitle: `Компоновка шкафа ${code}` },
        };
      } else {
        newEntry = {
          id: newId,
          code,
          row,
          rack: {
            ...DEMO_RACK,
            name: `${code} · Новый шкаф`,
            units: 42,
            widthMm: 800,
            depthMm: 1000,
            color: '#262b33',
            frontDoorType: 'mesh',
            rearDoorType: 'mesh',
            showSidePanels: true,
          },
          devices: [],
          cables: [],
          gost: { ...DEFAULT_GOST, drawingTitle: `Компоновка шкафа ${code}` },
        };
      }

      const nextRacks = [...synced, newEntry];
      return {
        dcRacks: nextRacks,
        activeRackId: newEntry.id,
        rack: { ...newEntry.rack },
        devices: newEntry.devices,
        cables: newEntry.cables,
        gost: { ...newEntry.gost },
        statusToast: `Добавлен шкаф ${code} в Ряд ${row}`,
      };
    }),

  addDcSpecialUnit: (row, unitKind) =>
    set((state) => {
      if (state.dcRacks.length >= 10) {
        return { statusToast: 'Максимум 10 объектов в машинном зале' };
      }
      const synced = state.activeRackId
        ? state.dcRacks.map((r) =>
            r.id === state.activeRackId && (!r.unitKind || r.unitKind === 'rack')
              ? { ...r, rack: state.rack, devices: state.devices, cables: state.cables, gost: state.gost }
              : r
          )
        : state.dcRacks;
      const isCooler = unitKind === 'inrow-cooler';
      const idx = synced.filter((r) => r.unitKind === unitKind).length + 1;
      const code = isCooler ? `AC-${idx}${row}` : `UPS-${idx}${row}`;
      const newId = `dc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const newEntry: DatacenterRackEntry = {
        id: newId,
        code,
        row,
        unitKind,
        coolingKw: isCooler ? 12 : undefined,
        upsRatedVa: isCooler ? undefined : 10000,
        rack: {
          ...DEMO_RACK,
          name: isCooler
            ? `Кондиционер InRow ${idx} (12 кВт холода)`
            : `Напольный ИБП на колёсах ${idx} (10 кВА)`,
          units: isCooler ? 42 : 28,
          widthMm: 600,
          depthMm: isCooler ? 1000 : 800,
          color: isCooler ? '#1e3a5f' : '#1b2028',
          frontDoorType: 'mesh',
          rearDoorType: 'mesh',
          showSidePanels: true,
        },
        devices: [],
        cables: [],
        gost: { ...DEFAULT_GOST, drawingTitle: code },
      };

      return {
        dcRacks: [...synced, newEntry],
        activeRackId: newEntry.id,
        statusToast: isCooler
          ? `Добавлен рядный кондиционер ${code} (12 кВт холода) в Ряд ${row}`
          : `Добавлен передвижной ИБП на колёсах ${code} (10 кВА) в Ряд ${row}`,
      };
    }),

  removeDcRack: (rackId) =>
    set((state) => {
      if (state.dcRacks.length <= 1) {
        return { statusToast: 'В зале должна оставаться хотя бы одна стойка' };
      }
      const nextRacks = state.dcRacks.filter((r) => r.id !== rackId);
      const nextLinks = state.dcLinks.filter(
        (l) => l.fromRackId !== rackId && l.toRackId !== rackId
      );
      const nextActive =
        state.activeRackId === rackId ? nextRacks[0] : nextRacks.find((r) => r.id === state.activeRackId) ?? nextRacks[0];
      return {
        dcRacks: nextRacks,
        dcLinks: nextLinks,
        activeRackId: nextActive.id,
        rack: { ...nextActive.rack },
        devices: nextActive.devices,
        cables: nextActive.cables,
        gost: { ...nextActive.gost },
        statusToast: 'Стойка удалена из зала ЦОД',
      };
    }),

  moveDcRackRow: (rackId, row) =>
    set((state) => ({
      dcRacks: state.dcRacks.map((r) => (r.id === rackId ? { ...r, row } : r)),
      statusToast: `Стойка перенесена в Ряд ${row}`,
    })),

  addDcLink: (link) =>
    set((state) => {
      const id = `dclnk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      return {
        dcLinks: [...state.dcLinks, { ...link, id }],
        selectedDcLinkId: id,
        statusToast: `Проложена межшкафная магистраль: ${link.label}`,
      };
    }),

  removeDcLink: (linkId) =>
    set((state) => ({
      dcLinks: state.dcLinks.filter((l) => l.id !== linkId),
      selectedDcLinkId: state.selectedDcLinkId === linkId ? null : state.selectedDcLinkId,
      statusToast: 'Межшкафная магистраль удалена',
    })),

  selectDcLink: (linkId) => set({ selectedDcLinkId: linkId }),

  updateDcRackNote: (rackId, notes, noteColor) =>
    set((state) => {
      const trimmed = notes.trim();
      return {
        dcRacks: state.dcRacks.map((r) =>
          r.id === rackId
            ? {
                ...r,
                notes: trimmed || undefined,
                noteColor: trimmed ? noteColor ?? r.noteColor ?? 'amber' : undefined,
              }
            : r
        ),
        statusToast: trimmed ? 'Заметка к шкафу сохранена' : 'Заметка к шкафу удалена',
      };
    }),

});
