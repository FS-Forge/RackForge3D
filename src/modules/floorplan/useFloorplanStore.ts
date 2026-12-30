import { create } from 'zustand';
import { DEFAULT_WIZARD_INPUT, generatePanelFromWizard } from '../electrical/wizardGenerator';
import { ElectricalProjectData } from '../electrical/types';
import { resolveFloorplanTemplate } from './catalog';
import { autoDetectRoomPolygon, computePolygonAreaM2 } from './geometryAndPhysics';
import {
  createEmptyFloorplan,
  createSampleBuildingFloorplan,
  FLOORPLAN_BASE_GOST,
  FLOORPLAN_BASE_RACK,
} from './presets';
import {
  BASE_ARCHITECTURAL_LAYERS,
  buildAutoFloorplanRoutes,
  buildOrthogonalBetween,
  enforceStrictOrthogonalWaypoints,
  ensureLayersForItems,
  getAutoLayerPresetForKind,
  snapWaypointOrthogonal,
} from './routing';
import {
  ColumnMaterial,
  ColumnShape,
  DoorMaterial,
  FloorplanColumn,
  FloorplanDisplayMode,
  FloorplanItem,
  FloorplanLayer,
  FloorplanOpening,
  FloorplanPoint,
  FloorplanProjectData,
  FloorplanRoomLabel,
  FloorplanRoute,
  FloorplanTool,
  FloorplanUnderlay,
  FloorplanWall,
  NestedRackPayload,
  WallMaterial,
  WifiBand,
} from './types';

interface FloorplanHistorySnap {
  walls: FloorplanWall[];
  columns: FloorplanColumn[];
  openings: FloorplanOpening[];
  rooms: FloorplanRoomLabel[];
  items: FloorplanItem[];
  routes: FloorplanRoute[];
  underlay: FloorplanUnderlay | null;
}

function cloneSnap(s: FloorplanHistorySnap): FloorplanHistorySnap {
  return {
    walls: s.walls.map((w) => ({ ...w })),
    columns: s.columns.map((c) => ({ ...c })),
    openings: s.openings.map((o) => ({ ...o })),
    rooms: s.rooms.map((r) => ({
      ...r,
      ...(r.polygon ? { polygon: r.polygon.map((p) => ({ ...p })) } : {}),
    })),
    items: s.items.map((it) => ({ ...it })),
    routes: s.routes.map((rt) => ({
      ...rt,
      waypoints: rt.waypoints.map((p) => ({ ...p })),
    })),
    underlay: s.underlay ? { ...s.underlay } : null,
  };
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const MAX_HISTORY = 40;

export interface FloorplanStoreState {
  name: string;
  ceilingHeightMm: number;
  gridMm: number;
  displayMode: FloorplanDisplayMode;
  allowDirectRoutes: boolean;
  economySplit100M: boolean;
  routeStrokeMm: number;
  autoLayersEnabled: boolean;
  layers: FloorplanLayer[];
  activeLayerId: string;
  showWifiCoverage: boolean;
  showWifiHeatmap: boolean;
  wifiBand: WifiBand;
  showCamFov: boolean;
  showDimensions: boolean;
  walls: FloorplanWall[];
  columns: FloorplanColumn[];
  openings: FloorplanOpening[];
  rooms: FloorplanRoomLabel[];
  items: FloorplanItem[];
  routes: FloorplanRoute[];
  underlay: FloorplanUnderlay | null;

  activeTool: FloorplanTool;
  placingTemplateId: string | null;
  wallThicknessMm: number;
  wallMaterial: WallMaterial;
  columnShape: ColumnShape;
  columnWidthMm: number;
  columnDepthMm: number;
  columnMaterial: ColumnMaterial;
  selectedId: string | null;
  selectedKind: 'wall' | 'column' | 'opening' | 'room' | 'item' | 'route' | null;
  pendingRouteFromId: string | null;
  statusToast: string | null;

  historyPast: FloorplanHistorySnap[];
  historyFuture: FloorplanHistorySnap[];

  // Actions
  loadFloorplanProject: (data: FloorplanProjectData) => void;
  exportFloorplanProject: () => FloorplanProjectData;
  resetEmptyPlan: (name?: string) => void;
  loadSampleBuilding: (name?: string) => void;
  setName: (name: string) => void;
  setCeilingHeightMm: (h: number) => void;
  setGridMm: (mm: number) => void;
  setDisplayMode: (mode: FloorplanDisplayMode) => void;
  setAllowDirectRoutes: (allow: boolean) => void;
  setEconomySplit100M: (enabled: boolean) => void;
  toggleItemSplit100M: (itemId: string) => void;
  toggleRouteSplit100M: (routeId: string) => void;
  pairRoutesIntoSplitCable: (routeIdA: string, routeIdB: string) => void;
  unpairSplitCableRoute: (routeId: string) => void;
  setRouteStrokeMm: (mm: number) => void;
  setAutoLayersEnabled: (enabled: boolean) => void;
  setShowWifiCoverage: (v: boolean) => void;
  setShowWifiHeatmap: (v: boolean) => void;
  setWifiBand: (band: WifiBand) => void;
  setShowCamFov: (v: boolean) => void;
  setShowDimensions: (v: boolean) => void;
  setTool: (tool: FloorplanTool, templateId?: string | null) => void;
  setWallSettings: (thicknessMm: number, material: WallMaterial) => void;
  setColumnSettings: (
    shape: ColumnShape,
    widthMm: number,
    depthMm: number,
    material: ColumnMaterial
  ) => void;
  selectEntity: (kind: FloorplanStoreState['selectedKind'], id: string | null) => void;
  setToast: (msg: string | null) => void;

  // AutoCAD Layer Editor actions
  setActiveLayer: (layerId: string) => void;
  addCustomLayer: (name: string, color: string) => string;
  toggleLayerVisible: (layerId: string) => void;
  toggleLayerLocked: (layerId: string) => void;
  renameLayer: (layerId: string, name: string) => void;
  setLayerColor: (layerId: string, color: string) => void;
  removeLayer: (layerId: string) => void;

  undo: () => void;
  redo: () => void;
  commitHistory: () => void;

  addWall: (x1: number, y1: number, x2: number, y2: number, curveOffsetMm?: number) => string;
  updateWall: (id: string, patch: Partial<FloorplanWall>) => void;
  setWallCurveLive: (id: string, curveOffsetMm: number) => void;
  moveWallEndpointLive: (
    id: string,
    end: 'start' | 'end',
    x: number,
    y: number,
    moveConnectedCorner?: boolean
  ) => void;
  duplicateWall: (sourceWallId: string, offsetX: number, offsetY: number) => string | null;
  removeWall: (id: string) => void;

  addColumn: (x: number, y: number, rotationDeg?: number) => string;
  updateColumn: (id: string, patch: Partial<FloorplanColumn>) => void;
  moveColumnLive: (id: string, x: number, y: number) => void;
  rotateColumnLive: (id: string, rotationDeg: number) => void;
  duplicateColumn: (sourceColumnId: string, offsetX: number, offsetY: number) => string | null;
  removeColumn: (id: string) => void;

  addOpening: (
    wallId: string,
    kind: 'door' | 'glass-door' | 'window' | 'arch',
    offsetMm: number,
    opts?: {
      widthMm?: number;
      heightMm?: number;
      doubleLeaf?: boolean;
      doorMaterial?: DoorMaterial;
    }
  ) => string;
  updateOpening: (id: string, patch: Partial<FloorplanOpening>) => void;
  updateOpeningLive: (id: string, patch: Partial<FloorplanOpening>) => void;
  removeOpening: (id: string) => void;

  addRoomLabel: (name: string, x: number, y: number, areaM2?: number) => string;
  updateRoomLabel: (id: string, patch: Partial<FloorplanRoomLabel>) => void;
  updateRoomVertexLive: (roomId: string, vertexIdx: number, pt: FloorplanPoint) => void;
  insertRoomVertex: (roomId: string, afterIdx: number, pt: FloorplanPoint) => void;
  removeRoomVertex: (roomId: string, vertexIdx: number) => void;
  redetectRoomPolygon: (roomId: string) => void;
  removeRoomLabel: (id: string) => void;

  addItem: (
    templateId: string,
    x: number,
    y: number,
    rotationDeg?: number,
    snappedWallId?: string,
    blockGroupId?: string
  ) => string | null;
  duplicateItem: (
    sourceItemId: string,
    x: number,
    y: number,
    rotationDeg?: number,
    snappedWallId?: string,
    blockGroupId?: string
  ) => string | null;
  addSocketBlockNeighbor: (baseItemId: string, templateId: string) => string | null;
  moveItem: (
    id: string,
    x: number,
    y: number,
    rotationDeg?: number,
    snappedWallId?: string,
    blockGroupId?: string
  ) => void;
  rotateItemLive: (id: string, rotationDeg: number) => void;
  updateItem: (id: string, patch: Partial<FloorplanItem>) => void;
  removeItem: (id: string) => void;
  updateItemNestedRack: (id: string, nestedRack: NestedRackPayload) => void;
  updateItemNestedElectrical: (id: string, nestedElectrical: ElectricalProjectData) => void;

  startOrFinishRoute: (itemId: string) => void;
  cancelPendingRoute: () => void;
  autoRouteAll: () => void;
  clearRoutes: () => void;
  updateRoute: (id: string, patch: Partial<FloorplanRoute>) => void;
  reassignPowerRoutePanel: (routeId: string, targetPanelId: string) => void;
  updateRouteWaypoint: (routeId: string, wpIdx: number, pt: FloorplanPoint) => void;
  addRouteWaypoint: (routeId: string, insertIdx: number, pt: FloorplanPoint) => void;
  removeRoute: (id: string) => void;

  setUnderlay: (underlay: FloorplanUnderlay | null) => void;
  updateUnderlay: (patch: Partial<FloorplanUnderlay>) => void;
  applyImportedPlan: (payload: {
    walls: FloorplanWall[];
    rooms: FloorplanRoomLabel[];
    underlay: FloorplanUnderlay | null;
    replaceExisting: boolean;
    fileName?: string;
  }) => void;
  deleteSelected: () => void;
}

const initialEmpty = createEmptyFloorplan();

export const useFloorplanStore = create<FloorplanStoreState>((set, get) => {
  const pushHist = (st: FloorplanStoreState) => {
    const snap = cloneSnap(st);
    return {
      historyPast: [...st.historyPast.slice(-(MAX_HISTORY - 1)), snap],
      historyFuture: [],
    };
  };

  return {
    name: initialEmpty.name,
    ceilingHeightMm: initialEmpty.ceilingHeightMm,
    gridMm: initialEmpty.gridMm,
    displayMode: initialEmpty.displayMode,
    allowDirectRoutes: false,
    economySplit100M: false,
    routeStrokeMm: 14,
    autoLayersEnabled: true,
    layers: initialEmpty.layers ?? BASE_ARCHITECTURAL_LAYERS.map((l) => ({ ...l })),
    activeLayerId: 'layer-walls',
    showWifiCoverage: false,
    showWifiHeatmap: true,
    wifiBand: '5ghz',
    showCamFov: true,
    showDimensions: initialEmpty.showDimensions,
    walls: initialEmpty.walls,
    columns: initialEmpty.columns ?? [],
    openings: initialEmpty.openings,
    rooms: initialEmpty.rooms,
    items: initialEmpty.items,
    routes: initialEmpty.routes,
    underlay: initialEmpty.underlay ?? null,

    activeTool: 'wall',
    placingTemplateId: null,
    wallThicknessMm: 150,
    wallMaterial: 'concrete',
    columnShape: 'rect',
    columnWidthMm: 500,
    columnDepthMm: 500,
    columnMaterial: 'concrete',
    selectedId: null,
    selectedKind: null,
    pendingRouteFromId: null,
    statusToast: null,

    historyPast: [],
    historyFuture: [],

    loadFloorplanProject: (data) => {
      const normalizedMode: FloorplanDisplayMode = data.displayMode === '2d' ? '2d' : 'ugo';
      const items = Array.isArray(data.items)
        ? data.items.map((i) => ({
            ...i,
            layerId: i.layerId || getAutoLayerPresetForKind(i.kind).id,
          }))
        : [];
      const layers = ensureLayersForItems(data.layers ?? BASE_ARCHITECTURAL_LAYERS, items);
      const routes = Array.isArray(data.routes)
        ? data.routes.map((rt) => {
            const dst = items.find((x) => x.id === rt.toItemId);
            return {
              ...rt,
              layerId: rt.layerId || dst?.layerId || 'layer-power',
              waypoints: rt.waypoints.map((p) => ({ ...p })),
            };
          })
        : [];

      const loadedWalls = Array.isArray(data.walls) ? data.walls.map((w) => ({ ...w })) : [];
      const loadedRooms = Array.isArray(data.rooms)
        ? data.rooms.map((r) => {
            const poly =
              r.polygon && r.polygon.length >= 3
                ? r.polygon.map((p) => ({ ...p }))
                : autoDetectRoomPolygon(r.x, r.y, loadedWalls);
            return {
              ...r,
              polygon: poly,
              areaM2: r.areaM2 ?? computePolygonAreaM2(poly),
            };
          })
        : [];

      set({
        name: data.name || 'План помещения',
        ceilingHeightMm: data.ceilingHeightMm || 2800,
        gridMm: Math.max(1, Math.min(2000, data.gridMm || 100)),
        displayMode: normalizedMode,
        allowDirectRoutes: Boolean(data.allowDirectRoutes),
        economySplit100M: Boolean(data.economySplit100M),
        routeStrokeMm: Math.max(6, Math.min(40, data.routeStrokeMm ?? 14)),
        autoLayersEnabled: data.autoLayersEnabled ?? true,
        layers,
        activeLayerId: data.activeLayerId || 'layer-walls',
        showWifiCoverage: data.showWifiCoverage ?? false,
        showWifiHeatmap: data.showWifiHeatmap ?? true,
        wifiBand: data.wifiBand ?? '5ghz',
        showCamFov: data.showCamFov ?? true,
        showDimensions: data.showDimensions ?? true,
        walls: loadedWalls,
        columns: Array.isArray(data.columns) ? data.columns.map((c) => ({ ...c })) : [],
        openings: Array.isArray(data.openings) ? data.openings.map((o) => ({ ...o })) : [],
        rooms: loadedRooms,
        items,
        routes,
        underlay: data.underlay ? { ...data.underlay } : null,
        activeTool: data.walls.length === 0 ? 'wall' : 'select',
        placingTemplateId: null,
        selectedId: null,
        selectedKind: null,
        pendingRouteFromId: null,
        historyPast: [],
        historyFuture: [],
      });
    },

    exportFloorplanProject: () => {
      const s = get();
      return {
        version: 1,
        name: s.name,
        ceilingHeightMm: s.ceilingHeightMm,
        gridMm: s.gridMm,
        displayMode: s.displayMode,
        allowDirectRoutes: s.allowDirectRoutes,
        economySplit100M: s.economySplit100M,
        routeStrokeMm: s.routeStrokeMm,
        autoLayersEnabled: s.autoLayersEnabled,
        layers: s.layers.map((l) => ({ ...l })),
        activeLayerId: s.activeLayerId,
        showWifiCoverage: s.showWifiCoverage,
        showWifiHeatmap: s.showWifiHeatmap,
        wifiBand: s.wifiBand,
        showCamFov: s.showCamFov,
        showDimensions: s.showDimensions,
        walls: s.walls.map((w) => ({ ...w })),
        columns: s.columns.map((c) => ({ ...c })),
        openings: s.openings.map((o) => ({ ...o })),
        rooms: s.rooms.map((r) => ({ ...r })),
        items: s.items.map((i) => ({ ...i })),
        routes: s.routes.map((rt) => ({
          ...rt,
          waypoints: rt.waypoints.map((p) => ({ ...p })),
        })),
        underlay: s.underlay ? { ...s.underlay } : null,
      };
    },

    resetEmptyPlan: (name) => {
      const fresh = createEmptyFloorplan(name || get().name);
      get().loadFloorplanProject(fresh);
      set({ statusToast: 'Создан чистый план помещения — инструмент «Стена» активен' });
    },

    loadSampleBuilding: (name) => {
      const sample = createSampleBuildingFloorplan(name || 'Условное здание (Офис 78 м²)');
      get().loadFloorplanProject(sample);
      set({ statusToast: 'Загружен шаблон «Условное здание» с автослоями и СНиП-трассами' });
    },

    setName: (name) => set({ name }),
    setCeilingHeightMm: (h) => set({ ceilingHeightMm: Math.max(2000, Math.min(10000, h)) }),
    setGridMm: (mm) => set({ gridMm: Math.max(1, Math.min(2000, Math.round(mm) || 1)) }),
    setDisplayMode: (displayMode) => set({ displayMode }),
    setAllowDirectRoutes: (allowDirectRoutes) =>
      set({
        allowDirectRoutes,
        statusToast: allowDirectRoutes
          ? 'Включены прямые линии трасс (под любым углом)'
          : 'Включена строгая прокладка трасс под 90° (СНиП / ГОСТ)',
      }),
    setEconomySplit100M: (enabled) =>
      set((s) => {
        const rj2Ids = new Set(s.items.filter((i) => i.kind === 'rj45-2').map((i) => i.id));
        const nextItems = s.items.map((it) =>
          it.kind === 'rj45-2'
            ? {
                ...it,
                splitPairs100M: enabled,
                cableSpec: enabled ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
              }
            : it
        );
        const nextRoutes = s.routes.map((rt) => {
          if (rt.cableType !== 'utp-cat6') return rt;
          if (!rj2Ids.has(rt.fromItemId) && !rj2Ids.has(rt.toItemId)) return rt;
          return {
            ...rt,
            splitPairs100M: enabled,
            cableSpec: enabled ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
          };
        });
        return {
          ...pushHist(s),
          economySplit100M: enabled,
          items: nextItems,
          routes: nextRoutes,
          statusToast: enabled
            ? `Эконом-монтаж 2×100 Мбит/с включён для всех розеток 2×RJ-45 (${rj2Ids.size} шт.)`
            : 'Возвращён стандартный монтаж 2×UTP (1 Гбит/с) для розеток 2×RJ-45',
        };
      }),
    toggleItemSplit100M: (itemId) =>
      set((s) => {
        const it = s.items.find((x) => x.id === itemId);
        if (!it) return s;
        const nextVal = !it.splitPairs100M;
        return {
          ...pushHist(s),
          items: s.items.map((x) =>
            x.id === itemId
              ? {
                  ...x,
                  splitPairs100M: nextVal,
                  cableSpec: nextVal ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
                }
              : x
          ),
          routes: s.routes.map((rt) =>
            rt.cableType === 'utp-cat6' && (rt.fromItemId === itemId || rt.toItemId === itemId)
              ? {
                  ...rt,
                  splitPairs100M: nextVal,
                  cableSpec: nextVal ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
                }
              : rt
          ),
          statusToast: nextVal
            ? `${it.label}: 1 кабель UTP на 2 порта (2×100 Мбит/с · 4+4 жилы)`
            : `${it.label}: 2 отдельных кабеля UTP (1 Гбит/с)`,
        };
      }),
    toggleRouteSplit100M: (routeId) =>
      set((s) => {
        const rt = s.routes.find((r) => r.id === routeId);
        if (!rt || rt.cableType !== 'utp-cat6') return s;
        const nextVal = !rt.splitPairs100M;
        return {
          ...pushHist(s),
          routes: s.routes.map((r) =>
            r.id === routeId
              ? {
                  ...r,
                  splitPairs100M: nextVal,
                  cableSpec: nextVal ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
                }
              : r
          ),
          items: s.items.map((it) =>
            it.kind === 'rj45-2' && (it.id === rt.fromItemId || it.id === rt.toItemId)
              ? {
                  ...it,
                  splitPairs100M: nextVal,
                  cableSpec: nextVal ? '1×UTP Cat6 (2×100М)' : '2×UTP Cat6',
                }
              : it
          ),
          statusToast: nextVal
            ? 'Трасса переведена в сплит 2×100 Мбит/с (1 кабель · 4+4 жилы)'
            : 'Трасса переведена в стандартный режим (8 жил · 1 Гбит/с)',
        };
      }),
    pairRoutesIntoSplitCable: (routeIdA, routeIdB) =>
      set((s) => {
        if (!routeIdA || !routeIdB || routeIdA === routeIdB) return s;
        const rA = s.routes.find((r) => r.id === routeIdA);
        const rB = s.routes.find((r) => r.id === routeIdB);
        if (!rA || !rB || rA.cableType !== 'utp-cat6' || rB.cableType !== 'utp-cat6') return s;
        const grpId = makeId('spg');
        return {
          ...pushHist(s),
          routes: s.routes.map((r) => {
            if (r.id === routeIdA) {
              return {
                ...r,
                splitPairs100M: false,
                sharedCableGroupId: grpId,
                sharedCableChannel: 'A',
                cableSpec: '1×UTP (Сплит A: ор+зел · 100М)',
              };
            }
            if (r.id === routeIdB) {
              return {
                ...r,
                splitPairs100M: false,
                sharedCableGroupId: grpId,
                sharedCableChannel: 'B',
                cableSpec: '1×UTP (Сплит B: син+кор · 100М)',
              };
            }
            // Clear any stale links to these two routes
            if (
              (rA.sharedCableGroupId && r.sharedCableGroupId === rA.sharedCableGroupId) ||
              (rB.sharedCableGroupId && r.sharedCableGroupId === rB.sharedCableGroupId)
            ) {
              return {
                ...r,
                sharedCableGroupId: undefined,
                sharedCableChannel: undefined,
                cableSpec: 'UTP Cat6',
              };
            }
            return r;
          }),
          statusToast: `Объединены в 1 физический кабель UTP (4+4 жилы): «${rA.label}» (A) + «${rB.label}» (B)`,
        };
      }),
    unpairSplitCableRoute: (routeId) =>
      set((s) => {
        const rt = s.routes.find((r) => r.id === routeId);
        if (!rt?.sharedCableGroupId) return s;
        const grp = rt.sharedCableGroupId;
        return {
          ...pushHist(s),
          routes: s.routes.map((r) =>
            r.sharedCableGroupId === grp
              ? {
                  ...r,
                  sharedCableGroupId: undefined,
                  sharedCableChannel: undefined,
                  cableSpec: 'UTP Cat6',
                }
              : r
          ),
          statusToast: 'Линии разъединены обратно на 2 отдельных кабеля UTP (1 Гбит/с)',
        };
      }),
    setRouteStrokeMm: (mm) => set({ routeStrokeMm: Math.max(6, Math.min(40, Math.round(mm) || 14)) }),
    setAutoLayersEnabled: (autoLayersEnabled) => set({ autoLayersEnabled }),
    setShowWifiCoverage: (showWifiCoverage) => set({ showWifiCoverage }),
    setShowWifiHeatmap: (showWifiHeatmap) => set({ showWifiHeatmap }),
    setWifiBand: (wifiBand) => set({ wifiBand }),
    setShowCamFov: (showCamFov) => set({ showCamFov }),
    setShowDimensions: (showDimensions) => set({ showDimensions }),
    setTool: (tool, templateId = null) =>
      set({
        activeTool: tool,
        placingTemplateId: tool === 'place' ? templateId : null,
        pendingRouteFromId: tool === 'route' ? get().pendingRouteFromId : null,
      }),
    setWallSettings: (wallThicknessMm, wallMaterial) => set({ wallThicknessMm, wallMaterial }),
    setColumnSettings: (columnShape, columnWidthMm, columnDepthMm, columnMaterial) =>
      set({
        columnShape,
        columnWidthMm: Math.max(150, Math.min(3000, Math.round(columnWidthMm) || 500)),
        columnDepthMm: Math.max(150, Math.min(3000, Math.round(columnDepthMm) || 500)),
        columnMaterial,
      }),
    selectEntity: (selectedKind, selectedId) => set({ selectedKind, selectedId }),
    setToast: (statusToast) => set({ statusToast }),

    // ==================== AutoCAD Layer Editor ====================
    setActiveLayer: (activeLayerId) => set({ activeLayerId }),

    addCustomLayer: (name, color) => {
      const id = makeId('layer');
      set((s) => ({
        layers: [
          ...s.layers,
          { id, name: name.trim() || `Слой ${s.layers.length + 1}`, color, visible: true, locked: false },
        ],
        activeLayerId: id,
      }));
      return id;
    },

    toggleLayerVisible: (layerId) =>
      set((s) => ({
        layers: s.layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l)),
      })),

    toggleLayerLocked: (layerId) =>
      set((s) => ({
        layers: s.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
      })),

    renameLayer: (layerId, name) =>
      set((s) => ({
        layers: s.layers.map((l) => (l.id === layerId ? { ...l, name } : l)),
      })),

    setLayerColor: (layerId, color) =>
      set((s) => ({
        layers: s.layers.map((l) => (l.id === layerId ? { ...l, color } : l)),
      })),

    removeLayer: (layerId) =>
      set((s) => {
        if (layerId === 'layer-walls' || layerId === 'layer-rooms' || layerId === 'layer-underlay') {
          return s;
        }
        return {
          layers: s.layers.filter((l) => l.id !== layerId),
          items: s.items.map((it) => (it.layerId === layerId ? { ...it, layerId: 'layer-walls' } : it)),
          routes: s.routes.map((rt) => (rt.layerId === layerId ? { ...rt, layerId: 'layer-walls' } : rt)),
          activeLayerId: s.activeLayerId === layerId ? 'layer-walls' : s.activeLayerId,
        };
      }),

    undo: () =>
      set((s) => {
        if (s.historyPast.length === 0) return s;
        const prev = s.historyPast[s.historyPast.length - 1];
        const cur = cloneSnap(s);
        return {
          ...prev,
          historyPast: s.historyPast.slice(0, -1),
          historyFuture: [cur, ...s.historyFuture.slice(0, MAX_HISTORY - 1)],
          selectedId: null,
          selectedKind: null,
        };
      }),

    redo: () =>
      set((s) => {
        if (s.historyFuture.length === 0) return s;
        const next = s.historyFuture[0];
        const cur = cloneSnap(s);
        return {
          ...next,
          historyPast: [...s.historyPast.slice(-(MAX_HISTORY - 1)), cur],
          historyFuture: s.historyFuture.slice(1),
          selectedId: null,
          selectedKind: null,
        };
      }),

    commitHistory: () => set((s) => ({ ...pushHist(s) })),

    addWall: (x1, y1, x2, y2, curveOffsetMm = 0) => {
      const id = makeId('w');
      set((s) => ({
        ...pushHist(s),
        walls: [
          ...s.walls,
          {
            id,
            x1: Math.round(x1),
            y1: Math.round(y1),
            x2: Math.round(x2),
            y2: Math.round(y2),
            thicknessMm: s.wallMaterial === 'glass' ? Math.min(s.wallThicknessMm, 40) : s.wallThicknessMm,
            material: s.wallMaterial,
            ...(Math.abs(curveOffsetMm) >= 5 ? { curveOffsetMm: Math.round(curveOffsetMm) } : {}),
          },
        ],
        selectedKind: 'wall',
        selectedId: id,
      }));
      return id;
    },

    updateWall: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        walls: s.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
      })),

    setWallCurveLive: (id, curveOffsetMm) =>
      set((s) => ({
        walls: s.walls.map((w) =>
          w.id === id
            ? { ...w, curveOffsetMm: Math.abs(curveOffsetMm) < 35 ? 0 : Math.round(curveOffsetMm) }
            : w
        ),
      })),

    moveWallEndpointLive: (id, end, x, y, moveConnectedCorner = false) =>
      set((s) => {
        const target = s.walls.find((w) => w.id === id);
        if (!target) return s;
        const rx = Math.round(x);
        const ry = Math.round(y);
        const origX = end === 'start' ? target.x1 : target.x2;
        const origY = end === 'start' ? target.y1 : target.y2;

        return {
          walls: s.walls.map((w) => {
            if (w.id === id) {
              return end === 'start' ? { ...w, x1: rx, y1: ry } : { ...w, x2: rx, y2: ry };
            }
            if (moveConnectedCorner) {
              const matchStart = Math.hypot(w.x1 - origX, w.y1 - origY) <= 25;
              const matchEnd = Math.hypot(w.x2 - origX, w.y2 - origY) <= 25;
              if (matchStart || matchEnd) {
                return {
                  ...w,
                  ...(matchStart ? { x1: rx, y1: ry } : {}),
                  ...(matchEnd ? { x2: rx, y2: ry } : {}),
                };
              }
            }
            return w;
          }),
        };
      }),

    duplicateWall: (sourceWallId, offsetX, offsetY) => {
      const s = get();
      const src = s.walls.find((w) => w.id === sourceWallId);
      if (!src) return null;
      const id = makeId('w');
      set((st) => ({
        ...pushHist(st),
        walls: [
          ...st.walls,
          {
            ...src,
            id,
            x1: Math.round(src.x1 + offsetX),
            y1: Math.round(src.y1 + offsetY),
            x2: Math.round(src.x2 + offsetX),
            y2: Math.round(src.y2 + offsetY),
          },
        ],
        selectedKind: 'wall',
        selectedId: id,
        statusToast: 'Стена скопирована',
      }));
      return id;
    },

    removeWall: (id) =>
      set((s) => ({
        ...pushHist(s),
        walls: s.walls.filter((w) => w.id !== id),
        openings: s.openings.filter((o) => o.wallId !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    addColumn: (x, y, rotationDeg = 0) => {
      const id = makeId('col');
      const s = get();
      const w = Math.max(150, Math.min(3000, Math.round(s.columnWidthMm) || 500));
      const d =
        s.columnShape === 'round'
          ? w
          : Math.max(150, Math.min(3000, Math.round(s.columnDepthMm) || 500));
      set((st) => ({
        ...pushHist(st),
        columns: [
          ...st.columns,
          {
            id,
            shape: st.columnShape,
            x: Math.round(x),
            y: Math.round(y),
            widthMm: w,
            depthMm: d,
            rotationDeg: Math.round(((rotationDeg % 360) + 360) % 360),
            material: st.columnMaterial,
            reinforced: st.columnMaterial === 'concrete',
          },
        ],
        selectedId: id,
        selectedKind: 'column',
      }));
      return id;
    },

    updateColumn: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        columns: s.columns.map((c) => {
          if (c.id !== id) return c;
          const next: FloorplanColumn = { ...c, ...patch };
          next.widthMm = Math.max(150, Math.min(3000, Math.round(next.widthMm) || 500));
          next.depthMm =
            next.shape === 'round'
              ? next.widthMm
              : Math.max(150, Math.min(3000, Math.round(next.depthMm) || 500));
          next.rotationDeg = Math.round(((next.rotationDeg % 360) + 360) % 360);
          return next;
        }),
      })),

    moveColumnLive: (id, x, y) =>
      set((s) => ({
        columns: s.columns.map((c) =>
          c.id === id ? { ...c, x: Math.round(x), y: Math.round(y) } : c
        ),
      })),

    rotateColumnLive: (id, rotationDeg) =>
      set((s) => ({
        columns: s.columns.map((c) =>
          c.id === id
            ? { ...c, rotationDeg: Math.round(((rotationDeg % 360) + 360) % 360) }
            : c
        ),
      })),

    duplicateColumn: (sourceColumnId, offsetX, offsetY) => {
      const s = get();
      const src = s.columns.find((c) => c.id === sourceColumnId);
      if (!src) return null;
      const id = makeId('col');
      set((st) => ({
        ...pushHist(st),
        columns: [
          ...st.columns,
          {
            ...src,
            id,
            x: Math.round(src.x + offsetX),
            y: Math.round(src.y + offsetY),
          },
        ],
        selectedId: id,
        selectedKind: 'column',
      }));
      return id;
    },

    removeColumn: (id) =>
      set((s) => ({
        ...pushHist(s),
        columns: s.columns.filter((c) => c.id !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    addOpening: (wallId, kind, offsetMm, opts) => {
      const id = makeId('op');
      const isDoor = kind === 'door' || kind === 'glass-door';
      const doubleLeaf = isDoor ? Boolean(opts?.doubleLeaf) : false;
      const defaultW =
        kind === 'window' ? 1500 : kind === 'arch' ? 1200 : doubleLeaf ? 1400 : 900;
      const defaultH = kind === 'window' ? 1500 : kind === 'arch' ? 2200 : 2100;
      const doorMat: DoorMaterial | undefined = isDoor
        ? opts?.doorMaterial ?? (kind === 'glass-door' ? 'glass' : 'wood')
        : undefined;
      set((s) => ({
        ...pushHist(s),
        openings: [
          ...s.openings,
          {
            id,
            wallId,
            kind: doorMat === 'glass' ? 'glass-door' : kind,
            offsetMm: Math.round(offsetMm),
            widthMm: Math.max(500, Math.min(4000, Math.round(opts?.widthMm ?? defaultW))),
            heightMm: Math.max(600, Math.min(3800, Math.round(opts?.heightMm ?? defaultH))),
            swingSide: 1,
            ...(isDoor
              ? {
                  hingeSide: 'left' as const,
                  doubleLeaf,
                  doorMaterial: doorMat,
                }
              : {}),
          },
        ],
        selectedKind: 'opening',
        selectedId: id,
      }));
      return id;
    },

    updateOpening: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        openings: s.openings.map((o) => {
          if (o.id !== id) return o;
          const next: FloorplanOpening = { ...o, ...patch };
          if (patch.widthMm !== undefined) {
            next.widthMm = Math.max(500, Math.min(4000, Math.round(patch.widthMm) || 900));
          }
          if (patch.heightMm !== undefined) {
            next.heightMm = Math.max(600, Math.min(3800, Math.round(patch.heightMm) || 2100));
          }
          if (patch.offsetMm !== undefined) {
            next.offsetMm = Math.round(patch.offsetMm);
          }
          if (patch.doorMaterial !== undefined && next.kind !== 'window' && next.kind !== 'arch') {
            next.kind = patch.doorMaterial === 'glass' ? 'glass-door' : 'door';
          }
          return next;
        }),
      })),

    updateOpeningLive: (id, patch) =>
      set((s) => ({
        openings: s.openings.map((o) => {
          if (o.id !== id) return o;
          const next: FloorplanOpening = { ...o, ...patch };
          if (patch.widthMm !== undefined) {
            next.widthMm = Math.max(500, Math.min(4000, Math.round(patch.widthMm) || 900));
          }
          if (patch.offsetMm !== undefined) {
            next.offsetMm = Math.round(patch.offsetMm);
          }
          return next;
        }),
      })),

    removeOpening: (id) =>
      set((s) => ({
        ...pushHist(s),
        openings: s.openings.filter((o) => o.id !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    addRoomLabel: (name, x, y, areaM2) => {
      const id = makeId('rm');
      set((s) => {
        const rx = Math.round(x);
        const ry = Math.round(y);
        const polygon = autoDetectRoomPolygon(rx, ry, s.walls);
        const calcArea = areaM2 ?? computePolygonAreaM2(polygon);
        return {
          ...pushHist(s),
          rooms: [...s.rooms, { id, name, x: rx, y: ry, areaM2: calcArea, polygon }],
          selectedKind: 'room',
          selectedId: id,
          statusToast: `Добавлено помещение «${name}» (${calcArea} м²)`,
        };
      });
      return id;
    },

    updateRoomLabel: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        rooms: s.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      })),

    updateRoomVertexLive: (roomId, vertexIdx, pt) =>
      set((s) => ({
        rooms: s.rooms.map((r) => {
          if (r.id !== roomId) return r;
          const basePoly =
            r.polygon && r.polygon.length >= 3
              ? r.polygon
              : autoDetectRoomPolygon(r.x, r.y, s.walls);
          const nextPoly = basePoly.map((v, i) =>
            i === vertexIdx ? { x: Math.round(pt.x), y: Math.round(pt.y) } : v
          );
          return {
            ...r,
            polygon: nextPoly,
            areaM2: computePolygonAreaM2(nextPoly),
          };
        }),
      })),

    insertRoomVertex: (roomId, afterIdx, pt) =>
      set((s) => ({
        ...pushHist(s),
        rooms: s.rooms.map((r) => {
          if (r.id !== roomId) return r;
          const basePoly =
            r.polygon && r.polygon.length >= 3
              ? [...r.polygon]
              : autoDetectRoomPolygon(r.x, r.y, s.walls);
          basePoly.splice(afterIdx + 1, 0, { x: Math.round(pt.x), y: Math.round(pt.y) });
          return {
            ...r,
            polygon: basePoly,
            areaM2: computePolygonAreaM2(basePoly),
          };
        }),
      })),

    removeRoomVertex: (roomId, vertexIdx) =>
      set((s) => ({
        ...pushHist(s),
        rooms: s.rooms.map((r) => {
          if (r.id !== roomId || !r.polygon || r.polygon.length <= 3) return r;
          const nextPoly = r.polygon.filter((_, i) => i !== vertexIdx);
          return {
            ...r,
            polygon: nextPoly,
            areaM2: computePolygonAreaM2(nextPoly),
          };
        }),
      })),

    redetectRoomPolygon: (roomId) =>
      set((s) => ({
        ...pushHist(s),
        rooms: s.rooms.map((r) => {
          if (r.id !== roomId) return r;
          const polygon = autoDetectRoomPolygon(r.x, r.y, s.walls);
          return {
            ...r,
            polygon,
            areaM2: computePolygonAreaM2(polygon),
          };
        }),
        statusToast: 'Границы помещения и площадь пересчитаны по стенам',
      })),

    removeRoomLabel: (id) =>
      set((s) => ({
        ...pushHist(s),
        rooms: s.rooms.filter((r) => r.id !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    addItem: (templateId, x, y, rotationDeg = 0, snappedWallId, blockGroupId) => {
      const tpl = resolveFloorplanTemplate(templateId);
      if (!tpl) return null;
      const st = get();
      const samePrefixCount = st.items.filter((i) => i.label.startsWith(`${tpl.codePrefix}-`)).length;
      const label = `${tpl.codePrefix}-${String(samePrefixCount + 1).padStart(2, '0')}`;
      const id = makeId('it');

      // Auto-layer assignment (creates layer automatically if missing!)
      let nextLayers = st.layers;
      let assignedLayerId = st.activeLayerId || 'layer-walls';
      let createdLayerName: string | null = null;
      if (st.autoLayersEnabled) {
        const autoPreset = getAutoLayerPresetForKind(tpl.kind);
        assignedLayerId = autoPreset.id;
        if (!st.layers.some((l) => l.id === autoPreset.id)) {
          nextLayers = [...st.layers, { ...autoPreset, visible: true, locked: false }];
          createdLayerName = autoPreset.name;
        }
      }

      let nestedRack: NestedRackPayload | undefined;
      let nestedElectrical: ElectricalProjectData | undefined;
      if (tpl.isContainer === 'rack') {
        const isWall = tpl.kind === 'rack-wall';
        nestedRack = {
          rack: {
            ...FLOORPLAN_BASE_RACK,
            name: label,
            units: isWall ? 12 : 42,
            widthMm: tpl.widthMm >= 800 ? 800 : 600,
            depthMm: tpl.depthMm,
            structure: isWall ? 'wall-cabinet' : 'cabinet',
            frontDoorType: isWall ? 'glass' : 'none',
            rearDoorType: isWall ? 'solid' : 'none',
            showSidePanels: false,
          },
          devices: [],
          cables: [],
          gost: { ...FLOORPLAN_BASE_GOST, drawingTitle: `Компоновка шкафа ${label}` },
        };
      } else if (tpl.isContainer === 'electrical') {
        const generated = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
        // New electrical panel placed on a 2D floorplan starts EMPTY so incoming plan cables can be auto-built on demand
        nestedElectrical = {
          version: 1,
          savedAt: new Date().toISOString(),
          enclosure: {
            ...generated.enclosure,
            name: label,
            railsCount: 3,
            modulesPerRail: 12,
            totalModules: 36,
          },
          modules: [],
          wires: [],
          outgoingCables: [],
          wizardInput: DEFAULT_WIZARD_INPUT,
        };
      }

      const item: FloorplanItem = {
        id,
        templateId: tpl.id,
        kind: tpl.kind,
        label,
        x: Math.round(x),
        y: Math.round(y),
        rotationDeg: Math.round(rotationDeg),
        heightMm: tpl.defaultHeightMm,
        widthMm: tpl.widthMm,
        depthMm: tpl.depthMm,
        powerW: tpl.defaultPowerW,
        poeW: tpl.defaultPoeW,
        cableType: tpl.cableType,
        cableSpec: tpl.cableSpec,
        wifiRadiusM: tpl.defaultWifiRadiusM,
        camRangeM: tpl.defaultCamRangeM,
        camFovDeg: tpl.defaultCamFovDeg,
        layerId: assignedLayerId,
        snappedWallId,
        blockGroupId,
        splitPairs100M: tpl.kind === 'rj45-2' && st.economySplit100M ? true : undefined,
        customDeviceId: tpl.kind === 'custom-device' ? tpl.id : undefined,
        customColor: tpl.kind === 'custom-device' ? tpl.accentColor : undefined,
        nestedRack,
        nestedElectrical,
      };

      set((s) => ({
        ...pushHist(s),
        layers: nextLayers,
        items: [...s.items, item],
        selectedKind: 'item',
        selectedId: id,
        statusToast: createdLayerName
          ? `Установлен ${label} · создан автослой «${createdLayerName}»`
          : tpl.isContainer
            ? `Установлен ${label} — 2×ЛКМ откроет 2D/3D редактор`
            : `Установлен элемент ${label}`,
      }));
      return id;
    },

    duplicateItem: (sourceItemId, x, y, rotationDeg, snappedWallId, blockGroupId) => {
      const st = get();
      const src = st.items.find((i) => i.id === sourceItemId);
      if (!src) return null;
      const tpl = resolveFloorplanTemplate(src.templateId);
      const prefix = tpl?.codePrefix || src.label.replace(/-\d+.*$/, '') || 'ЭЛ';
      // Pick next free numeric suffix for this prefix
      const existingNums = st.items
        .map((i) => {
          const m = i.label.match(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)`));
          return m ? Number(m[1]) : 0;
        })
        .filter((n) => n > 0);
      const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1;
      const suffixMatch = src.label.match(/\s*\([^)]+\)\s*$/);
      const label = `${prefix}-${String(nextNum).padStart(2, '0')}${suffixMatch ? suffixMatch[0] : ''}`;
      const id = makeId('it');

      const copy: FloorplanItem = {
        ...src,
        id,
        label,
        x: Math.round(x),
        y: Math.round(y),
        rotationDeg: rotationDeg !== undefined ? Math.round(rotationDeg) : src.rotationDeg,
        snappedWallId: snappedWallId !== undefined ? snappedWallId : undefined,
        blockGroupId: blockGroupId !== undefined ? blockGroupId : undefined,
        nestedRack: src.nestedRack
          ? JSON.parse(
              JSON.stringify({
                ...src.nestedRack,
                rack: { ...src.nestedRack.rack, name: label },
              })
            )
          : undefined,
        nestedElectrical: src.nestedElectrical
          ? JSON.parse(
              JSON.stringify({
                ...src.nestedElectrical,
                enclosure: { ...src.nestedElectrical.enclosure, name: label },
              })
            )
          : undefined,
      };

      set((s) => ({
        ...pushHist(s),
        items: [...s.items, copy],
        selectedKind: 'item',
        selectedId: id,
        statusToast: `Создана копия: ${label}`,
      }));
      return id;
    },

    addSocketBlockNeighbor: (baseItemId, templateId) => {
      const s = get();
      const base = s.items.find((i) => i.id === baseItemId);
      const tpl = resolveFloorplanTemplate(templateId);
      if (!base || !tpl) return null;

      const groupId = base.blockGroupId || makeId('blk');
      // Find all items already in this block to step cleanly past the rightmost post
      const rad = (base.rotationDeg * Math.PI) / 180;
      const tx = Math.cos(rad);
      const ty = Math.sin(rad);
      const stepMm = s.displayMode === '2d' ? 92 : 215;

      const members = s.items.filter(
        (i) => i.id === base.id || (base.blockGroupId && i.blockGroupId === base.blockGroupId)
      );
      let maxProj = 0;
      let anchor = base;
      for (const m of members) {
        const proj = (m.x - base.x) * tx + (m.y - base.y) * ty;
        if (proj >= maxProj) {
          maxProj = proj;
          anchor = m;
        }
      }

      // Ensure base item carries blockGroupId
      if (!base.blockGroupId) {
        set((st) => ({
          items: st.items.map((i) => (i.id === base.id ? { ...i, blockGroupId: groupId } : i)),
        }));
      }

      const nx = Math.round(anchor.x + tx * stepMm);
      const ny = Math.round(anchor.y + ty * stepMm);
      const newId = get().addItem(templateId, nx, ny, base.rotationDeg, base.snappedWallId, groupId);
      if (newId) {
        set((st) => ({
          items: st.items.map((i) => (i.id === newId ? { ...i, heightMm: base.heightMm } : i)),
          statusToast: `Добавлен пост «${tpl.shortName}» в блок к ${base.label} (h=${base.heightMm} мм)`,
        }));
      }
      return newId;
    },

    moveItem: (id, x, y, rotationDeg, snappedWallId, blockGroupId) =>
      set((s) => {
        const rx = Math.round(x);
        const ry = Math.round(y);
        const nextItems = s.items.map((it) =>
          it.id === id
            ? {
                ...it,
                x: rx,
                y: ry,
                ...(rotationDeg !== undefined ? { rotationDeg: Math.round(rotationDeg) } : {}),
                snappedWallId,
                ...(blockGroupId !== undefined ? { blockGroupId } : {}),
              }
            : it
        );
        // Strictly re-orthogonalize EVERY connected route so ZERO diagonal segments or spikes ever appear!
        const nextRoutes = s.allowDirectRoutes
          ? s.routes
          : s.routes.map((rt) => {
              if (rt.isDirect || (rt.fromItemId !== id && rt.toItemId !== id)) return rt;
              const from = nextItems.find((i) => i.id === rt.fromItemId);
              const to = nextItems.find((i) => i.id === rt.toItemId);
              if (!from || !to) return rt;
              const wps = rt.waypoints.map((p) => ({ ...p }));
              if (wps.length > 0) {
                if (rt.fromItemId === id) {
                  const first = wps[0];
                  const horiz = Math.abs(first.y - from.y) <= Math.abs(first.x - from.x);
                  wps[0] = horiz ? { ...first, y: from.y } : { ...first, x: from.x };
                }
                if (rt.toItemId === id) {
                  const last = wps[wps.length - 1];
                  const horiz = Math.abs(last.y - to.y) <= Math.abs(last.x - to.x);
                  wps[wps.length - 1] = horiz ? { ...last, y: to.y } : { ...last, x: to.x };
                }
              }
              return {
                ...rt,
                waypoints: enforceStrictOrthogonalWaypoints(from, wps, to),
              };
            });

        return { items: nextItems, routes: nextRoutes };
      }),

    rotateItemLive: (id, rotationDeg) =>
      set((s) => ({
        items: s.items.map((it) =>
          it.id === id
            ? { ...it, rotationDeg: ((Math.round(rotationDeg) % 360) + 360) % 360 }
            : it
        ),
      })),

    updateItem: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        items: s.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
      })),

    removeItem: (id) =>
      set((s) => ({
        ...pushHist(s),
        items: s.items.filter((it) => it.id !== id),
        routes: s.routes.filter((rt) => rt.fromItemId !== id && rt.toItemId !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    updateItemNestedRack: (id, nestedRack) =>
      set((s) => ({
        items: s.items.map((it) =>
          it.id === id
            ? {
                ...it,
                label: nestedRack.rack.name || it.label,
                widthMm: nestedRack.rack.widthMm,
                depthMm: nestedRack.rack.depthMm,
                nestedRack,
              }
            : it
        ),
      })),

    updateItemNestedElectrical: (id, nestedElectrical) =>
      set((s) => ({
        items: s.items.map((it) =>
          it.id === id
            ? {
                ...it,
                label: nestedElectrical.enclosure.name || it.label,
                nestedElectrical,
              }
            : it
        ),
      })),

    startOrFinishRoute: (itemId) => {
      const s = get();
      if (!s.pendingRouteFromId) {
        const it = s.items.find((x) => x.id === itemId);
        set({
          pendingRouteFromId: itemId,
          statusToast: `Старт трассы от УГО «${it?.label ?? itemId}» — кликните целевой элемент`,
        });
        return;
      }
      if (s.pendingRouteFromId === itemId) {
        set({ pendingRouteFromId: null });
        return;
      }
      const from = s.items.find((x) => x.id === s.pendingRouteFromId);
      const to = s.items.find((x) => x.id === itemId);
      if (!from || !to) {
        set({ pendingRouteFromId: null });
        return;
      }
      const cableType =
        to.cableType === 'power-vvg' || from.kind === 'elec-panel'
          ? 'power-vvg'
          : to.cableType || 'utp-cat6';
      const cableSpec =
        to.cableSpec || (cableType === 'power-vvg' ? 'ВВГнг(А)-LS 3×2.5' : 'UTP Cat6');
      const waypoints: FloorplanPoint[] = s.allowDirectRoutes
        ? []
        : buildOrthogonalBetween(from, to, false);
      const routeId = makeId('fpr');
      set((st) => ({
        ...pushHist(st),
        routes: [
          ...st.routes,
          {
            id: routeId,
            fromItemId: from.id,
            toItemId: to.id,
            cableType,
            cableSpec,
            label: `${from.label} → ${to.label}`,
            waypoints,
            layerId: to.layerId || getAutoLayerPresetForKind(to.kind).id,
            isDirect: st.allowDirectRoutes,
          },
        ],
        pendingRouteFromId: null,
        selectedKind: 'route',
        selectedId: routeId,
        statusToast: `Трасса проложена (${s.allowDirectRoutes ? 'прямая' : '90°'}): ${from.label} → ${to.label}`,
      }));
    },

    cancelPendingRoute: () => set({ pendingRouteFromId: null }),

    autoRouteAll: () => {
      const s = get();
      const manual = s.routes.filter((r) => !r.autoGenerated);
      const auto = buildAutoFloorplanRoutes(s.items, s.walls, s.allowDirectRoutes);
      if (auto.length === 0) {
        set({
          statusToast:
            'Для автотрассировки разместите на плане электрощит (ЩР) или шкаф (ШК) и хотя бы одну точку',
        });
        return;
      }
      set((st) => ({
        ...pushHist(st),
        routes: [...manual, ...auto],
        statusToast: `Автотрассировка (СП 256 / ПУЭ): проложено ${auto.length} линий (${st.allowDirectRoutes ? 'напрямую' : 'строго 90° с разнесением сила/СКС'})`,
      }));
    },

    clearRoutes: () =>
      set((s) => ({
        ...pushHist(s),
        routes: [],
        selectedId: s.selectedKind === 'route' ? null : s.selectedId,
        selectedKind: s.selectedKind === 'route' ? null : s.selectedKind,
        statusToast: 'Все кабельные трассы на плане очищены',
      })),

    updateRoute: (id, patch) =>
      set((s) => ({
        ...pushHist(s),
        routes: s.routes.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      })),

    reassignPowerRoutePanel: (routeId, targetPanelId) =>
      set((s) => {
        const route = s.routes.find((r) => r.id === routeId);
        const targetPanel = s.items.find(
          (i) => i.id === targetPanelId && i.kind === 'elec-panel'
        );
        if (!route || !targetPanel) return s;

        const fromItem = s.items.find((i) => i.id === route.fromItemId);
        const toItem = s.items.find((i) => i.id === route.toItemId);
        const oldPanel =
          fromItem?.kind === 'elec-panel'
            ? fromItem
            : toItem?.kind === 'elec-panel'
              ? toItem
              : null;
        if (!oldPanel || oldPanel.id === targetPanel.id) return s;

        const endItem = oldPanel.id === route.fromItemId ? toItem : fromItem;
        if (!endItem) return s;

        const nextFromId = oldPanel.id === route.fromItemId ? targetPanel.id : route.fromItemId;
        const nextToId = oldPanel.id === route.toItemId ? targetPanel.id : route.toItemId;
        const fromPos = nextFromId === targetPanel.id ? targetPanel : endItem;
        const toPos = nextToId === targetPanel.id ? targetPanel : endItem;
        const nextWaypoints =
          s.allowDirectRoutes || route.isDirect
            ? []
            : buildOrthogonalBetween(fromPos, toPos, false);
        const nextLabel = `${targetPanel.label} → ${endItem.label}`;

        const fpCableId = `fp-ecab-${route.id}`;
        let movedCable:
          | NonNullable<ElectricalProjectData['outgoingCables']>[number]
          | undefined;

        const nextItems = s.items.map((it) => {
          if (it.id === oldPanel.id && it.nestedElectrical) {
            const existing = it.nestedElectrical.outgoingCables ?? [];
            const found = existing.find((c) => c.id === fpCableId);
            if (found) {
              movedCable = {
                ...found,
                linkedModuleId: undefined,
                glandSlotId: undefined,
              };
            }
            const cabModRef = `__out_cable_${fpCableId}__`;
            return {
              ...it,
              nestedElectrical: {
                ...it.nestedElectrical,
                outgoingCables: existing.filter((c) => c.id !== fpCableId),
                wires: (it.nestedElectrical.wires ?? []).filter(
                  (w) => w.from.moduleId !== cabModRef && w.to.moduleId !== cabModRef
                ),
              },
            };
          }
          return it;
        });

        const finalItems = movedCable
          ? nextItems.map((it) => {
              if (it.id !== targetPanel.id || !it.nestedElectrical) return it;
              const prevCabs = it.nestedElectrical.outgoingCables ?? [];
              return {
                ...it,
                nestedElectrical: {
                  ...it.nestedElectrical,
                  outgoingCables: [
                    ...prevCabs.filter((c) => c.id !== fpCableId),
                    movedCable!,
                  ],
                },
              };
            })
          : nextItems;

        return {
          ...pushHist(s),
          items: finalItems,
          routes: s.routes.map((r) =>
            r.id === routeId
              ? {
                  ...r,
                  fromItemId: nextFromId,
                  toItemId: nextToId,
                  label: nextLabel,
                  waypoints: nextWaypoints,
                  autoGenerated: false,
                }
              : r
          ),
          statusToast: `Линия «${endItem.label}» перенесена из ${oldPanel.label} в ${targetPanel.label}`,
        };
      }),

    updateRouteWaypoint: (routeId, wpIdx, pt) =>
      set((s) => ({
        routes: s.routes.map((r) => {
          if (r.id !== routeId) return r;
          const from = s.items.find((i) => i.id === r.fromItemId);
          const to = s.items.find((i) => i.id === r.toItemId);
          if (!s.allowDirectRoutes && !r.isDirect && from && to) {
            return {
              ...r,
              autoGenerated: false,
              waypoints: snapWaypointOrthogonal(r.waypoints, wpIdx, pt, from, to),
            };
          }
          return {
            ...r,
            autoGenerated: false,
            waypoints: r.waypoints.map((w, i) =>
              i === wpIdx ? { x: Math.round(pt.x), y: Math.round(pt.y) } : w
            ),
          };
        }),
      })),

    addRouteWaypoint: (routeId, insertIdx, pt) =>
      set((s) => ({
        ...pushHist(s),
        routes: s.routes.map((r) => {
          if (r.id !== routeId) return r;
          const next = [...r.waypoints];
          next.splice(insertIdx, 0, { x: Math.round(pt.x), y: Math.round(pt.y) });
          return { ...r, autoGenerated: false, waypoints: next };
        }),
      })),

    removeRoute: (id) =>
      set((s) => ({
        ...pushHist(s),
        routes: s.routes.filter((r) => r.id !== id),
        selectedId: s.selectedId === id ? null : s.selectedId,
        selectedKind: s.selectedId === id ? null : s.selectedKind,
      })),

    setUnderlay: (underlay) => set({ underlay }),
    updateUnderlay: (patch) =>
      set((s) => ({
        underlay: s.underlay ? { ...s.underlay, ...patch } : null,
      })),

    applyImportedPlan: ({ walls: newWalls, rooms: rawRooms, underlay, replaceExisting, fileName }) =>
      set((s) => {
        const nextWalls = replaceExisting ? newWalls : [...s.walls, ...newWalls];
        const enrichedRooms: FloorplanRoomLabel[] = rawRooms.map((rm) => {
          const poly = autoDetectRoomPolygon(rm.x, rm.y, nextWalls);
          if (poly && poly.length >= 3) {
            return {
              ...rm,
              polygon: poly,
              areaM2: Number(computePolygonAreaM2(poly).toFixed(1)),
            };
          }
          return rm;
        });

        const nextRooms = replaceExisting ? enrichedRooms : [...s.rooms, ...enrichedRooms];
        const nextUnderlay = replaceExisting
          ? underlay
          : underlay !== null
            ? underlay
            : s.underlay;

        const shortTitle = fileName ? fileName.replace(/\.[^.]+$/, '') : '';
        const toastParts = [`стен: ${newWalls.length}`];
        if (enrichedRooms.length > 0) toastParts.push(`помещений: ${enrichedRooms.length}`);
        if (underlay) toastParts.push('подложка прикреплена');

        return {
          ...pushHist(s),
          walls: nextWalls,
          columns: replaceExisting ? [] : s.columns,
          openings: replaceExisting ? [] : s.openings,
          rooms: nextRooms,
          items: replaceExisting ? [] : s.items,
          routes: replaceExisting ? [] : s.routes,
          underlay: nextUnderlay,
          selectedId: null,
          selectedKind: null,
          pendingRouteFromId: null,
          activeTool: 'select',
          statusToast: `Импорт${shortTitle ? ` «${shortTitle}»` : ''} выполнен (${toastParts.join(', ')}) · отмена: Ctrl+Z`,
        };
      }),

    deleteSelected: () => {
      const s = get();
      if (!s.selectedId || !s.selectedKind) return;
      if (s.selectedKind === 'wall') s.removeWall(s.selectedId);
      else if (s.selectedKind === 'column') s.removeColumn(s.selectedId);
      else if (s.selectedKind === 'opening') s.removeOpening(s.selectedId);
      else if (s.selectedKind === 'room') s.removeRoomLabel(s.selectedId);
      else if (s.selectedKind === 'item') s.removeItem(s.selectedId);
      else if (s.selectedKind === 'route') s.removeRoute(s.selectedId);
    },
  };
});
