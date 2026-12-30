import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Box,
  Cable,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Compass,
  Copy,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileUp,
  FolderKanban,
  GitBranch,
  Grid2X2,
  Image as ImageIcon,
  Layers,
  Lock,
  Maximize2,
  Moon,
  MousePointer2,
  Palette,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Search,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Wifi,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CascadeContextMenu, type ContextMenuNode } from '../../components/CascadeContextMenu';
import {
  buildOpenSettingsAction,
  buildWorkspacePanelsSubmenu,
  DockWorkspaceLayout,
  useDockLayoutStore,
  WorkspaceLayoutButton,
} from '../../components/DockWorkspaceLayout';
import { LONG_PRESS_DRAG_MS, LongPressRing } from '../../components/LongPressRing';
import {
  CANVAS_BG_PRESETS,
  isLightHexColor,
  resolveCanvasBgColor,
  useRackStore,
} from '../../store/useRackStore';
import {
  buildViewportMouseHint,
  getHotkeyLabel,
  matchesHotkey,
  useWorkspacePrefsStore,
} from '../../store/useWorkspacePrefsStore';
import { shouldStartMarquee2D, shouldStartPan2D } from '../../utils/mouseControls';
import { resolveFloorplanLineRackStatus } from '../../utils/patchPanelLogic';
import { exportFloorplanXlsx } from '../../utils/xlsxExport';
import {
  buildCustomFloorplanTemplates,
  FLOORPLAN_CATEGORY_LABELS,
  resolveFloorplanTemplate,
  VISIBLE_FLOORPLAN_CATALOG,
} from './catalog';
import './floorplan.css';
import { FloorplanImportModal } from './FloorplanImportModal';
import { FloorplanNormsModal } from './FloorplanNormsModal';
import {
  autoDetectRoomPolygon,
  buildAllWallsRenderCache,
  buildWallPolygonPath,
  computeCameraVisibilityPath,
  computeWallRfLossDb,
  computeWifiRssiAtPoint,
  DOOR_MATERIAL_META,
  extractCabinetObstacleSegmentsForCamera,
  extractCameraOpaqueSegments,
  extractRfWallSegments,
  extractWifiRadios,
  findRoomForPoint,
  getColumnRectCorners,
  getContainerVerticalSpanMm,
  getWallLengthMm,
  getWallMidpoint,
  isColumnReinforced,
  isWallReinforced,
  projectPointOnColumn,
  projectPointOnWall,
  renderWifiHeatmapDataUrl,
  resolveOpeningDoorMaterial,
  sampleWallAtOffset,
} from './geometryAndPhysics';
import {
  CABLE_TYPE_META,
  computeCableSummary,
  computeEconomySavingsMeters,
  computeRouteLengthMeters,
  getRouteFullPoints,
  resolveFloorplanRouteStroke,
} from './routing';
import {
  ColumnMaterial,
  ColumnShape,
  DoorMaterial,
  FloorplanColumn,
  FloorplanDisplayMode,
  FloorplanItem,
  FloorplanItemCategory,
  FloorplanPoint,
  FloorplanWall,
  WallMaterial,
  WifiBand,
} from './types';
import { FloorplanCatalogThumb, FloorplanItemVisual } from './ugoSymbols';
import { useFloorplanStore } from './useFloorplanStore';

interface FloorplanWorkspaceProps {
  projectName: string;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenProjectManager: () => void;
  onManualSave: () => void;
  onOpenNestedContainer: (item: FloorplanItem) => void;
}

const CAT_ORDER: FloorplanItemCategory[] = ['containers', 'network', 'electrical'];
const GRID_PRESETS_MM = [1000, 500, 250, 100, 50, 10, 1];
const WALL_SNAP_HOLD_MS = 200;
const WALL_SNAP_RADIUS_MM = 290;
const WALL_UNSNAP_RADIUS_MM = 380;

function snapToGrid(v: number, step: number): number {
  return Math.round(v / step) * step;
}

type WallSnapKind = 'corner' | 'tee' | 'col-center' | 'col-face';

/**
 * CAD-style wall endpoint magnetic snap:
 * 1) Corner snap to endpoints of other walls (L-joint), column centers (axial snap),
 *    and rectangular column corners / face midpoints
 * 2) T-junction snap to centerline of another wall or outer face of a column (with 90° ortho alignment)
 */
function findWallEndpointSnap(
  raw: FloorplanPoint,
  walls: FloorplanWall[],
  excludeWallId?: string,
  anchor?: FloorplanPoint | null,
  columns: FloorplanColumn[] = []
): { kind: WallSnapKind; x: number; y: number; wallId: string } | null {
  let bestPoint: { dist: number; kind: WallSnapKind; x: number; y: number; wallId: string } | null =
    null;

  for (const w of walls) {
    if (w.id === excludeWallId) continue;
    for (const [vx, vy] of [
      [w.x1, w.y1],
      [w.x2, w.y2],
    ]) {
      const d = Math.hypot(raw.x - vx, raw.y - vy);
      if (d <= 230 && (!bestPoint || d < bestPoint.dist)) {
        bestPoint = { dist: d, kind: 'corner', x: vx, y: vy, wallId: w.id };
      }
    }
  }

  for (const col of columns) {
    // 1a. Column center (axial snap — cleanest way to run walls through a structural column grid)
    const dCenter = Math.hypot(raw.x - col.x, raw.y - col.y);
    const centerRadius = Math.max(190, Math.min(col.widthMm, col.depthMm) * 0.42);
    if (dCenter <= centerRadius) {
      const weighted = dCenter * 0.88;
      if (!bestPoint || weighted < bestPoint.dist) {
        bestPoint = { dist: weighted, kind: 'col-center', x: col.x, y: col.y, wallId: col.id };
      }
    }

    // 1b. Rectangular column corners and face midpoints
    if (col.shape === 'rect') {
      const corners = getColumnRectCorners(col);
      for (let i = 0; i < 4; i++) {
        const cA = corners[i];
        const cB = corners[(i + 1) % 4];
        const dCorner = Math.hypot(raw.x - cA.x, raw.y - cA.y);
        if (dCorner <= 170 && (!bestPoint || dCorner < bestPoint.dist)) {
          bestPoint = {
            dist: dCorner,
            kind: 'corner',
            x: Math.round(cA.x),
            y: Math.round(cA.y),
            wallId: col.id,
          };
        }
        const mx = (cA.x + cB.x) * 0.5;
        const my = (cA.y + cB.y) * 0.5;
        const dMid = Math.hypot(raw.x - mx, raw.y - my);
        if (dMid <= 165 && (!bestPoint || dMid < bestPoint.dist)) {
          bestPoint = {
            dist: dMid,
            kind: 'col-face',
            x: Math.round(mx),
            y: Math.round(my),
            wallId: col.id,
          };
        }
      }
    }
  }

  if (bestPoint) {
    return { kind: bestPoint.kind, x: bestPoint.x, y: bestPoint.y, wallId: bestPoint.wallId };
  }

  let bestTee: { dist: number; kind: WallSnapKind; x: number; y: number; wallId: string } | null =
    null;

  for (const w of walls) {
    if (w.id === excludeWallId) continue;
    const pr = projectPointOnWall(raw.x, raw.y, w);
    if (pr.dist <= 220 && (!bestTee || pr.dist < bestTee.dist)) {
      let sx = Math.round(pr.x);
      let sy = Math.round(pr.y);

      // If straight wall and we have an anchor, prefer crisp 90° T-intersection along X or Y
      if (anchor && Math.abs(w.curveOffsetMm ?? 0) < 2) {
        const isVertWall = Math.abs(w.x2 - w.x1) < 20;
        const isHorizWall = Math.abs(w.y2 - w.y1) < 20;
        if (isVertWall && Math.abs(sy - anchor.y) <= 220) {
          const minY = Math.min(w.y1, w.y2);
          const maxY = Math.max(w.y1, w.y2);
          if (anchor.y >= minY && anchor.y <= maxY) sy = Math.round(anchor.y);
        } else if (isHorizWall && Math.abs(sx - anchor.x) <= 220) {
          const minX = Math.min(w.x1, w.x2);
          const maxX = Math.max(w.x1, w.x2);
          if (anchor.x >= minX && anchor.x <= maxX) sx = Math.round(anchor.x);
        }
      }

      bestTee = { dist: pr.dist, kind: 'tee', x: sx, y: sy, wallId: w.id };
    }
  }

  for (const col of columns) {
    const pr = projectPointOnColumn(raw.x, raw.y, col);
    if (pr.dist <= 200 && (!bestTee || pr.dist < bestTee.dist)) {
      let sx = Math.round(pr.x);
      let sy = Math.round(pr.y);

      // If rectangular axis-aligned column face and we have an anchor, align 90° along X or Y
      if (anchor && col.shape === 'rect') {
        const isVertFace = Math.abs(pr.nx) > 0.98;
        const isHorizFace = Math.abs(pr.ny) > 0.98;
        if (isVertFace && Math.abs(sy - anchor.y) <= 200) {
          const halfSpan = Math.abs(col.rotationDeg % 180) === 90 ? col.widthMm * 0.5 : col.depthMm * 0.5;
          if (anchor.y >= col.y - halfSpan && anchor.y <= col.y + halfSpan) {
            sy = Math.round(anchor.y);
          }
        } else if (isHorizFace && Math.abs(sx - anchor.x) <= 200) {
          const halfSpan = Math.abs(col.rotationDeg % 180) === 90 ? col.depthMm * 0.5 : col.widthMm * 0.5;
          if (anchor.x >= col.x - halfSpan && anchor.x <= col.x + halfSpan) {
            sx = Math.round(anchor.x);
          }
        }
      }

      bestTee = { dist: pr.dist, kind: 'col-face', x: sx, y: sy, wallId: col.id };
    }
  }

  if (bestTee) {
    return { kind: bestTee.kind, x: bestTee.x, y: bestTee.y, wallId: bestTee.wallId };
  }
  return null;
}

/** Finds nearest wall (straight/curved) or column face for magnetic snapping so UGO sits flush on face */
function findNearestWallSnap(
  px: number,
  py: number,
  walls: FloorplanWall[],
  standoffExtraMm: number,
  maxDistMm: number,
  columns: FloorplanColumn[] = []
): {
  wallId: string;
  x: number;
  y: number;
  rotationDeg: number;
  projX: number;
  projY: number;
} | null {
  let best: {
    dist: number;
    wallId: string;
    x: number;
    y: number;
    rotationDeg: number;
    projX: number;
    projY: number;
  } | null = null;

  for (const w of walls) {
    const pr = projectPointOnWall(px, py, w);
    if (pr.dist <= maxDistMm && (!best || pr.dist < best.dist)) {
      const standoff = w.thicknessMm / 2 + standoffExtraMm;
      best = {
        dist: pr.dist,
        wallId: w.id,
        x: Math.round(pr.x + pr.nx * standoff),
        y: Math.round(pr.y + pr.ny * standoff),
        rotationDeg: pr.faceRotationDeg,
        projX: pr.x,
        projY: pr.y,
      };
    }
  }

  for (const col of columns) {
    const pr = projectPointOnColumn(px, py, col);
    if (pr.dist <= maxDistMm && (!best || pr.dist < best.dist)) {
      best = {
        dist: pr.dist,
        wallId: col.id,
        x: Math.round(pr.x + pr.nx * standoffExtraMm),
        y: Math.round(pr.y + pr.ny * standoffExtraMm),
        rotationDeg: pr.faceRotationDeg,
        projX: pr.x,
        projY: pr.y,
      };
    }
  }
  return best;
}

/** Finds a nearby blockable outlet/switch to snap magnetically side-by-side into a multi-gang socket block */
function findSocketBlockSnap(
  px: number,
  py: number,
  items: FloorplanItem[],
  displayMode: FloorplanDisplayMode,
  excludeItemId?: string
): {
  anchorId: string;
  x: number;
  y: number;
  rotationDeg: number;
  snappedWallId?: string;
  blockGroupId: string;
} | null {
  const stepMm = displayMode === '2d' ? 92 : 215;
  let best: {
    dist: number;
    anchorId: string;
    x: number;
    y: number;
    rotationDeg: number;
    snappedWallId?: string;
    blockGroupId: string;
  } | null = null;

  for (const other of items) {
    if (other.id === excludeItemId) continue;
    const otherTpl = resolveFloorplanTemplate(other.templateId);
    if (!otherTpl?.isSocketBlockable) continue;

    const d = Math.hypot(px - other.x, py - other.y);
    if (d > 290 || d < 20) continue;

    const rad = (other.rotationDeg * Math.PI) / 180;
    const tx = Math.cos(rad);
    const ty = Math.sin(rad);
    const along = (px - other.x) * tx + (py - other.y) * ty;
    const side = along >= 0 ? 1 : -1;
    const candX = Math.round(other.x + tx * stepMm * side);
    const candY = Math.round(other.y + ty * stepMm * side);

    // Skip if another item already occupies that exact slot
    const occupied = items.some(
      (it) => it.id !== excludeItemId && Math.hypot(it.x - candX, it.y - candY) < stepMm * 0.55
    );
    if (occupied) continue;

    const snapDist = Math.hypot(px - candX, py - candY);
    if (snapDist <= 185 && (!best || snapDist < best.dist)) {
      best = {
        dist: snapDist,
        anchorId: other.id,
        x: candX,
        y: candY,
        rotationDeg: other.rotationDeg,
        snappedWallId: other.snappedWallId,
        blockGroupId: other.blockGroupId || `blk-${other.id}`,
      };
    }
  }
  return best;
}

export const FloorplanWorkspace: React.FC<FloorplanWorkspaceProps> = ({
  projectName,
  saveStatus,
  theme,
  onToggleTheme,
  onOpenProjectManager,
  onManualSave,
  onOpenNestedContainer,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const bgPopoverRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const underlayInputRef = useRef<HTMLInputElement | null>(null);

  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const setCanvasBgColor = useRackStore((s) => s.setCanvasBgColor);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const isLight = isLightHexColor(effectiveBgColor);

  const ceilingHeightMm = useFloorplanStore((s) => s.ceilingHeightMm);
  const gridMm = useFloorplanStore((s) => s.gridMm);
  const displayMode = useFloorplanStore((s) => s.displayMode);
  const allowDirectRoutes = useFloorplanStore((s) => s.allowDirectRoutes);
  const economySplit100M = useFloorplanStore((s) => s.economySplit100M);
  const routeStrokeMm = useFloorplanStore((s) => s.routeStrokeMm);
  const autoLayersEnabled = useFloorplanStore((s) => s.autoLayersEnabled);
  const layers = useFloorplanStore((s) => s.layers);
  const activeLayerId = useFloorplanStore((s) => s.activeLayerId);
  const showWifiCoverage = useFloorplanStore((s) => s.showWifiCoverage);
  const showWifiHeatmap = useFloorplanStore((s) => s.showWifiHeatmap);
  const wifiBand = useFloorplanStore((s) => s.wifiBand);
  const showCamFov = useFloorplanStore((s) => s.showCamFov);
  const showDimensions = useFloorplanStore((s) => s.showDimensions);
  const walls = useFloorplanStore((s) => s.walls);
  const columns = useFloorplanStore((s) => s.columns);
  const openings = useFloorplanStore((s) => s.openings);
  const rooms = useFloorplanStore((s) => s.rooms);
  const items = useFloorplanStore((s) => s.items);
  const routes = useFloorplanStore((s) => s.routes);
  const underlay = useFloorplanStore((s) => s.underlay);
  const activeTool = useFloorplanStore((s) => s.activeTool);
  const placingTemplateId = useFloorplanStore((s) => s.placingTemplateId);
  const wallThicknessMm = useFloorplanStore((s) => s.wallThicknessMm);
  const wallMaterial = useFloorplanStore((s) => s.wallMaterial);
  const columnShape = useFloorplanStore((s) => s.columnShape);
  const columnWidthMm = useFloorplanStore((s) => s.columnWidthMm);
  const columnDepthMm = useFloorplanStore((s) => s.columnDepthMm);
  const columnMaterial = useFloorplanStore((s) => s.columnMaterial);
  const selectedId = useFloorplanStore((s) => s.selectedId);
  const selectedKind = useFloorplanStore((s) => s.selectedKind);
  const pendingRouteFromId = useFloorplanStore((s) => s.pendingRouteFromId);
  const statusToast = useFloorplanStore((s) => s.statusToast);
  const canUndo = useFloorplanStore((s) => s.historyPast.length > 0);
  const canRedo = useFloorplanStore((s) => s.historyFuture.length > 0);

  const setCeilingHeightMm = useFloorplanStore((s) => s.setCeilingHeightMm);
  const setGridMm = useFloorplanStore((s) => s.setGridMm);
  const setDisplayMode = useFloorplanStore((s) => s.setDisplayMode);
  const setAllowDirectRoutes = useFloorplanStore((s) => s.setAllowDirectRoutes);
  const setEconomySplit100M = useFloorplanStore((s) => s.setEconomySplit100M);
  const toggleItemSplit100M = useFloorplanStore((s) => s.toggleItemSplit100M);
  const toggleRouteSplit100M = useFloorplanStore((s) => s.toggleRouteSplit100M);
  const pairRoutesIntoSplitCable = useFloorplanStore((s) => s.pairRoutesIntoSplitCable);
  const unpairSplitCableRoute = useFloorplanStore((s) => s.unpairSplitCableRoute);
  const setRouteStrokeMm = useFloorplanStore((s) => s.setRouteStrokeMm);
  const setAutoLayersEnabled = useFloorplanStore((s) => s.setAutoLayersEnabled);
  const setShowWifiCoverage = useFloorplanStore((s) => s.setShowWifiCoverage);
  const setShowWifiHeatmap = useFloorplanStore((s) => s.setShowWifiHeatmap);
  const setWifiBand = useFloorplanStore((s) => s.setWifiBand);
  const setShowCamFov = useFloorplanStore((s) => s.setShowCamFov);
  const setShowDimensions = useFloorplanStore((s) => s.setShowDimensions);
  const setTool = useFloorplanStore((s) => s.setTool);
  const setWallSettings = useFloorplanStore((s) => s.setWallSettings);
  const setColumnSettings = useFloorplanStore((s) => s.setColumnSettings);
  const selectEntity = useFloorplanStore((s) => s.selectEntity);
  const setToast = useFloorplanStore((s) => s.setToast);
  const setActiveLayer = useFloorplanStore((s) => s.setActiveLayer);
  const addCustomLayer = useFloorplanStore((s) => s.addCustomLayer);
  const toggleLayerVisible = useFloorplanStore((s) => s.toggleLayerVisible);
  const toggleLayerLocked = useFloorplanStore((s) => s.toggleLayerLocked);
  const setLayerColor = useFloorplanStore((s) => s.setLayerColor);
  const removeLayer = useFloorplanStore((s) => s.removeLayer);
  const undo = useFloorplanStore((s) => s.undo);
  const redo = useFloorplanStore((s) => s.redo);
  const commitHistory = useFloorplanStore((s) => s.commitHistory);
  const addWall = useFloorplanStore((s) => s.addWall);
  const updateWall = useFloorplanStore((s) => s.updateWall);
  const setWallCurveLive = useFloorplanStore((s) => s.setWallCurveLive);
  const moveWallEndpointLive = useFloorplanStore((s) => s.moveWallEndpointLive);
  const duplicateWall = useFloorplanStore((s) => s.duplicateWall);
  const removeWall = useFloorplanStore((s) => s.removeWall);
  const addColumn = useFloorplanStore((s) => s.addColumn);
  const updateColumn = useFloorplanStore((s) => s.updateColumn);
  const moveColumnLive = useFloorplanStore((s) => s.moveColumnLive);
  const rotateColumnLive = useFloorplanStore((s) => s.rotateColumnLive);
  const duplicateColumn = useFloorplanStore((s) => s.duplicateColumn);
  const removeColumn = useFloorplanStore((s) => s.removeColumn);
  const addOpening = useFloorplanStore((s) => s.addOpening);
  const updateOpening = useFloorplanStore((s) => s.updateOpening);
  const updateOpeningLive = useFloorplanStore((s) => s.updateOpeningLive);
  const removeOpening = useFloorplanStore((s) => s.removeOpening);
  const addRoomLabel = useFloorplanStore((s) => s.addRoomLabel);
  const updateRoomLabel = useFloorplanStore((s) => s.updateRoomLabel);
  const updateRoomVertexLive = useFloorplanStore((s) => s.updateRoomVertexLive);
  const insertRoomVertex = useFloorplanStore((s) => s.insertRoomVertex);
  const removeRoomVertex = useFloorplanStore((s) => s.removeRoomVertex);
  const redetectRoomPolygon = useFloorplanStore((s) => s.redetectRoomPolygon);
  const removeRoomLabel = useFloorplanStore((s) => s.removeRoomLabel);
  const addItem = useFloorplanStore((s) => s.addItem);
  const duplicateItem = useFloorplanStore((s) => s.duplicateItem);
  const addSocketBlockNeighbor = useFloorplanStore((s) => s.addSocketBlockNeighbor);
  const moveItem = useFloorplanStore((s) => s.moveItem);
  const rotateItemLive = useFloorplanStore((s) => s.rotateItemLive);
  const updateItem = useFloorplanStore((s) => s.updateItem);
  const removeItem = useFloorplanStore((s) => s.removeItem);
  const startOrFinishRoute = useFloorplanStore((s) => s.startOrFinishRoute);
  const cancelPendingRoute = useFloorplanStore((s) => s.cancelPendingRoute);
  const autoRouteAll = useFloorplanStore((s) => s.autoRouteAll);
  const clearRoutes = useFloorplanStore((s) => s.clearRoutes);
  const updateRoute = useFloorplanStore((s) => s.updateRoute);
  const reassignPowerRoutePanel = useFloorplanStore((s) => s.reassignPowerRoutePanel);
  const updateRouteWaypoint = useFloorplanStore((s) => s.updateRouteWaypoint);
  const addRouteWaypoint = useFloorplanStore((s) => s.addRouteWaypoint);
  const removeRoute = useFloorplanStore((s) => s.removeRoute);
  const setUnderlay = useFloorplanStore((s) => s.setUnderlay);
  const updateUnderlay = useFloorplanStore((s) => s.updateUnderlay);
  const applyImportedPlan = useFloorplanStore((s) => s.applyImportedPlan);
  const resetEmptyPlan = useFloorplanStore((s) => s.resetEmptyPlan);
  const deleteSelected = useFloorplanStore((s) => s.deleteSelected);

  // Panels, Docking & Cascade Context Menus (object-aware RMB + background RMB)
  const [panelCtxMenu, setPanelCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [entityCtxMenu, setEntityCtxMenu] = useState<{
    x: number;
    y: number;
    worldPt: FloorplanPoint;
    kind: 'item' | 'wall' | 'column' | 'opening' | 'route' | 'room';
    id: string;
  } | null>(null);
  const rmbStartRef = useRef<{ x: number; y: number } | null>(null);

  const [catalogSearch, setCatalogSearch] = useState('');
  const [openCats, setOpenCats] = useState<Record<FloorplanItemCategory, boolean>>({
    containers: true,
    network: true,
    electrical: true,
  });
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerColor, setNewLayerColor] = useState('#38bdf8');
  const [expandedLayers, setExpandedLayers] = useState<Record<string, boolean>>({});
  const [openRouteGroups, setOpenRouteGroups] = useState<Record<string, boolean>>({
    'dom-elec': true,
    'dom-lv': true,
  });
  const [openSummaryGroups, setOpenSummaryGroups] = useState<Record<string, boolean>>({
    elec: false,
    lv: false,
  });
  const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null);
  const layerDragItemRef = useRef<{ kind: 'item' | 'route'; id: string; label: string } | null>(
    null
  );
  const [normsModalOpen, setNormsModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);

  // Viewport camera in world mm
  const [cam, setCam] = useState({ x: -1600, y: -1200, w: 15200, h: 9200 });
  const [cursorWorld, setCursorWorld] = useState<FloorplanPoint>({ x: 0, y: 0 });
  const [placeRotation, setPlaceRotation] = useState(0);
  const [wallStart, setWallStart] = useState<FloorplanPoint | null>(null);
  const [wallEndSnapHint, setWallEndSnapHint] = useState<{
    kind: WallSnapKind;
    x: number;
    y: number;
  } | null>(null);
  const clipboardRef = useRef<{ items: string[]; walls: string[]; columns?: string[] } | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  const cursorWorldRef = useRef<FloorplanPoint>({ x: 0, y: 0 });
  const cursorRafRef = useRef<number | null>(null);
  const hudCoordSpanRef = useRef<HTMLSpanElement | null>(null);
  const hudWifiStrongRef = useRef<HTMLElement | null>(null);
  const hudWifiApRef = useRef<HTMLSpanElement | null>(null);
  const hudWifiIconWrapRef = useRef<HTMLSpanElement | null>(null);
  const lastWifiHudTsRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (cursorRafRef.current !== null) {
        window.cancelAnimationFrame(cursorRafRef.current);
      }
    };
  }, []);

  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);
  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);
  const openSettingsModal = useWorkspacePrefsStore((s) => s.openSettingsModal);

  // 2D Marquee box selection & group drag state
  const [multiSel, setMultiSel] = useState<{
    itemIds: string[];
    wallIds: string[];
    routeIds: string[];
    roomIds: string[];
  }>({ itemIds: [], wallIds: [], routeIds: [], roomIds: [] });
  const multiSelTotal =
    multiSel.itemIds.length +
    multiSel.wallIds.length +
    multiSel.routeIds.length +
    multiSel.roomIds.length;
  const clearMultiSel = useCallback(
    () => setMultiSel({ itemIds: [], wallIds: [], routeIds: [], roomIds: [] }),
    []
  );
  const [marqueeRect, setMarqueeRect] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const marqueeRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const groupDragRef = useRef<{
    startWorld: FloorplanPoint;
    origItems: Array<{ id: string; x: number; y: number }>;
    origWalls: Array<{ id: string; x1: number; y1: number; x2: number; y2: number }>;
    origRooms: Array<{ id: string; x: number; y: number; polygon?: FloorplanPoint[] }>;
  } | null>(null);

  // Magnetic 200ms wall-snap state (shows animated 200ms ring on wall face, then locks item onto wall!)
  const [wallSnapRing, setWallSnapRing] = useState<{ x: number; y: number; key: string } | null>(
    null
  );
  const [wallSnapLocked, setWallSnapLocked] = useState<{
    wallId: string;
    x: number;
    y: number;
    rotationDeg: number;
  } | null>(null);
  const wallSnapTimerRef = useRef<number | null>(null);
  const wallSnapCandidateRef = useRef<{
    wallId: string;
    x: number;
    y: number;
    rotationDeg: number;
    projX: number;
    projY: number;
  } | null>(null);

  const clearWallSnap = useCallback(() => {
    if (wallSnapTimerRef.current !== null) {
      window.clearTimeout(wallSnapTimerRef.current);
      wallSnapTimerRef.current = null;
    }
    wallSnapCandidateRef.current = null;
    setWallSnapRing(null);
    setWallSnapLocked(null);
  }, []);

  // Panning, Long-Press Item Drag (220ms), On-canvas Rotation Handle Drag, and Waypoint Drag
  const panRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    camX: number;
    camY: number;
  } | null>(null);

  const [holdRing, setHoldRing] = useState<{ x: number; y: number; label: string } | null>(null);
  const itemHoldTimerRef = useRef<number | null>(null);
  const itemDragRef = useRef<{
    itemId: string;
    label: string;
    wallAttached: boolean;
    isSocketBlockable: boolean;
    depthMm: number;
    ugoBackMm: number;
    originX: number;
    originY: number;
    originRotationDeg: number;
    originSnappedWallId?: string;
    originBlockGroupId?: string;
    duplicatedMidDrag: boolean;
    startClientX: number;
    startClientY: number;
    active: boolean;
  } | null>(null);

  const rotateDragRef = useRef<{ itemId: string; cx: number; cy: number } | null>(null);
  const columnDragRef = useRef<{ columnId: string; offsetX: number; offsetY: number } | null>(null);
  const columnRotateDragRef = useRef<{ columnId: string; cx: number; cy: number } | null>(null);
  const openingDragRef = useRef<{
    openingId: string;
    wallId: string;
    mode: 'move' | 'left' | 'right';
    origOffsetMm: number;
    origWidthMm: number;
    startWallOffsetMm: number;
  } | null>(null);
  const wallCurveDragRef = useRef<{ wallId: string; x1: number; y1: number; x2: number; y2: number } | null>(
    null
  );
  const wallEndDragRef = useRef<{
    wallId: string;
    end: 'start' | 'end';
    anchorX: number;
    anchorY: number;
  } | null>(null);
  const roomVertexDragRef = useRef<{ roomId: string; vertexIdx: number } | null>(null);
  const wpDragRef = useRef<{ routeId: string; wpIdx: number } | null>(null);

  // Layer lookup map for fast visibility & lock checks
  const layerMap = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  const isLayerVisible = useCallback(
    (layerId?: string) => {
      if (!layerId) return true;
      const l = layerMap.get(layerId);
      return l ? l.visible : true;
    },
    [layerMap]
  );
  const isLayerLocked = useCallback(
    (layerId?: string) => {
      if (!layerId) return false;
      const l = layerMap.get(layerId);
      return l ? l.locked : false;
    },
    [layerMap]
  );

  const focusWorldPoint = useCallback((x: number, y: number) => {
    setCam((c) => ({
      ...c,
      x: x - c.w / 2,
      y: y - c.h / 2,
    }));
  }, []);

  // Fit plan contents into viewport using live store state
  const fitView = useCallback(() => {
    const live = useFloorplanStore.getState();
    const pts: FloorplanPoint[] = [];
    for (const w of live.walls) {
      pts.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    }
    for (const c of live.columns) {
      const r = Math.max(c.widthMm, c.depthMm) * 0.5;
      pts.push({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r });
    }
    for (const it of live.items) {
      pts.push({ x: it.x, y: it.y });
    }
    if (pts.length === 0) {
      setCam({ x: -1500, y: -1000, w: 13000, h: 8000 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 1400;
    const spanW = Math.max(4000, maxX - minX + pad * 2);
    const spanH = Math.max(3000, maxY - minY + pad * 2);
    const rect = svgRef.current?.getBoundingClientRect();
    const aspect = rect && rect.height > 0 ? rect.width / rect.height : 1.65;
    let vw = spanW;
    let vh = spanW / aspect;
    if (vh < spanH) {
      vh = spanH;
      vw = spanH * aspect;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setCam({ x: cx - vw / 2, y: cy - vh / 2, w: vw, h: vh });
  }, []);

  const didInitialFitRef = useRef(false);
  useEffect(() => {
    if (!didInitialFitRef.current) {
      didInitialFitRef.current = true;
      window.setTimeout(() => fitView(), 40);
    }
  }, [fitView]);

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [statusToast, setToast]);

  useEffect(() => {
    if (!bgMenuOpen && !fileMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bgMenuOpen && bgPopoverRef.current && !bgPopoverRef.current.contains(target)) {
        setBgMenuOpen(false);
      }
      if (fileMenuOpen && fileMenuRef.current && !fileMenuRef.current.contains(target)) {
        setFileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [bgMenuOpen, fileMenuOpen]);

  /** Converts an active drag into a copy-drag when Alt is pressed mid-drag (restores original to start point) */
  const triggerMidDragAltDuplicate = useCallback(() => {
    const g = itemDragRef.current;
    if (!g || !g.active || g.duplicatedMidDrag) return;
    const liveItems = useFloorplanStore.getState().items;
    const cur = liveItems.find((i) => i.id === g.itemId);
    if (!cur) return;
    const curX = cur.x;
    const curY = cur.y;
    const curRot = cur.rotationDeg;
    const curWall = cur.snappedWallId;
    const curBlk = cur.blockGroupId;
    // Restore original item to where drag began, then continue dragging the fresh copy under the cursor
    moveItem(
      g.itemId,
      g.originX,
      g.originY,
      g.originRotationDeg,
      g.originSnappedWallId,
      g.originBlockGroupId
    );
    const newId = duplicateItem(g.itemId, curX, curY, curRot, curWall, curBlk);
    if (newId) {
      g.itemId = newId;
      g.duplicatedMidDrag = true;
      document.body.style.cursor = 'copy';
    }
  }, [moveItem, duplicateItem]);

  const copyCurrentSelection = useCallback(() => {
    if (multiSelTotal > 0) {
      if (multiSel.itemIds.length === 0 && multiSel.wallIds.length === 0) return;
      clipboardRef.current = { items: [...multiSel.itemIds], walls: [...multiSel.wallIds] };
      setHasClipboard(true);
      setToast(
        `Скопировано объектов: ${multiSel.itemIds.length + multiSel.wallIds.length} (${getHotkeyLabel('paste')} — вставить)`
      );
      return;
    }
    if (selectedKind === 'item' && selectedId) {
      const it = items.find((x) => x.id === selectedId);
      if (it) {
        clipboardRef.current = { items: [it.id], walls: [] };
        setHasClipboard(true);
        setToast(`Скопировано: ${it.label} (${getHotkeyLabel('paste')} — вставить)`);
      }
    } else if (selectedKind === 'wall' && selectedId) {
      clipboardRef.current = { items: [], walls: [selectedId], columns: [] };
      setHasClipboard(true);
      setToast(`Стена скопирована (${getHotkeyLabel('paste')} — вставить)`);
    } else if (selectedKind === 'column' && selectedId) {
      clipboardRef.current = { items: [], walls: [], columns: [selectedId] };
      setHasClipboard(true);
      setToast(`Колонна скопирована (${getHotkeyLabel('paste')} — вставить)`);
    }
  }, [multiSel, multiSelTotal, selectedKind, selectedId, items, setToast]);

  const pasteClipboardAt = useCallback(
    (targetPt?: FloorplanPoint) => {
      const clip = clipboardRef.current;
      const clipCols = clip?.columns ?? [];
      if (!clip || (clip.items.length === 0 && clip.walls.length === 0 && clipCols.length === 0)) return;
      const pt = targetPt ?? cursorWorldRef.current;

      // Single column paste directly at target point (or +450 mm offset if same spot)
      if (clipCols.length === 1 && clip.items.length === 0 && clip.walls.length === 0) {
        const src = columns.find((c) => c.id === clipCols[0]);
        if (!src) return;
        const nearSame = Math.hypot(pt.x - src.x, pt.y - src.y) < 40;
        const dx = nearSame ? src.widthMm + 300 : pt.x - src.x;
        const dy = nearSame ? 0 : pt.y - src.y;
        duplicateColumn(src.id, dx, dy);
        return;
      }

      // Single item paste with magnetic wall/column/socket-block snapping
      if (clip.items.length === 1 && clip.walls.length === 0 && clipCols.length === 0) {
        const src = items.find((x) => x.id === clip.items[0]);
        if (!src) return;
        const tpl = resolveFloorplanTemplate(src.templateId);
        const pasteX = Math.hypot(pt.x - src.x, pt.y - src.y) < 40 ? src.x + 300 : pt.x;
        const pasteY = Math.hypot(pt.x - src.x, pt.y - src.y) < 40 ? src.y + 300 : pt.y;
        if (tpl?.isSocketBlockable) {
          const blkSnap = findSocketBlockSnap(pasteX, pasteY, items, displayMode);
          if (blkSnap) {
            const anchor = items.find((i) => i.id === blkSnap.anchorId);
            if (anchor && !anchor.blockGroupId) {
              updateItem(anchor.id, { blockGroupId: blkSnap.blockGroupId });
            }
            duplicateItem(
              src.id,
              blkSnap.x,
              blkSnap.y,
              blkSnap.rotationDeg,
              blkSnap.snappedWallId,
              blkSnap.blockGroupId
            );
            return;
          }
        }
        if (tpl?.wallAttached) {
          const standoffExtra = displayMode === '2d' ? tpl.depthMm / 2 : tpl.ugoBackMm;
          const snap = findNearestWallSnap(
            pasteX,
            pasteY,
            walls,
            standoffExtra,
            WALL_SNAP_RADIUS_MM,
            columns
          );
          if (snap) {
            duplicateItem(src.id, snap.x, snap.y, snap.rotationDeg, snap.wallId);
            return;
          }
        }
        duplicateItem(src.id, pasteX, pasteY, src.rotationDeg);
        return;
      }

      // Group or wall paste with consistent offset
      const dx = 350;
      const dy = 350;
      for (const wid of clip.walls) {
        duplicateWall(wid, dx, dy);
      }
      for (const cid of clipCols) {
        duplicateColumn(cid, dx, dy);
      }
      for (const iid of clip.items) {
        const src = items.find((x) => x.id === iid);
        if (src) duplicateItem(src.id, src.x + dx, src.y + dy, src.rotationDeg);
      }
      setToast(`Вставлено объектов: ${clip.items.length + clip.walls.length + clipCols.length}`);
    },
    [items, walls, columns, displayMode, updateItem, duplicateItem, duplicateWall, duplicateColumn, setToast]
  );

  const deleteMultiSelection = useCallback(() => {
    if (multiSelTotal === 0) return;
    for (const id of multiSel.routeIds) removeRoute(id);
    for (const id of multiSel.itemIds) removeItem(id);
    for (const id of multiSel.wallIds) removeWall(id);
    for (const id of multiSel.roomIds) removeRoomLabel(id);
    clearMultiSel();
    setToast(`Удалено объектов: ${multiSelTotal}`);
  }, [multiSel, multiSelTotal, removeRoute, removeItem, removeWall, removeRoomLabel, clearMultiSel, setToast]);

  // Customizable keyboard shortcuts (RU/EN layout-independent)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useWorkspacePrefsStore.getState().settingsModalOpen) return;
      if (e.key === 'Alt' && itemDragRef.current?.active && !itemDragRef.current.duplicatedMidDrag) {
        e.preventDefault();
        triggerMidDragAltDuplicate();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (matchesHotkey(e, 'undo')) {
        e.preventDefault();
        undo();
        return;
      }
      if (matchesHotkey(e, 'redo')) {
        e.preventDefault();
        redo();
        return;
      }
      if (matchesHotkey(e, 'save')) {
        e.preventDefault();
        onManualSave();
        return;
      }
      if (matchesHotkey(e, 'copy')) {
        if (
          multiSelTotal > 0 ||
          (selectedId && (selectedKind === 'item' || selectedKind === 'wall' || selectedKind === 'column'))
        ) {
          e.preventDefault();
          copyCurrentSelection();
        }
        return;
      }
      if (matchesHotkey(e, 'paste')) {
        if (clipboardRef.current) {
          e.preventDefault();
          pasteClipboardAt();
        }
        return;
      }
      if (matchesHotkey(e, 'duplicate')) {
        if (selectedKind === 'item' && selectedId) {
          const src = items.find((x) => x.id === selectedId);
          if (src) {
            e.preventDefault();
            duplicateItem(src.id, src.x + 300, src.y + 300, src.rotationDeg);
          }
        } else if (selectedKind === 'wall' && selectedId) {
          e.preventDefault();
          duplicateWall(selectedId, 400, 400);
        } else if (selectedKind === 'column' && selectedId) {
          e.preventDefault();
          duplicateColumn(selectedId, 600, 0);
        }
        return;
      }
      if (matchesHotkey(e, 'rotate90')) {
        e.preventDefault();
        if (activeTool === 'place') {
          setPlaceRotation((r) => (r + 90) % 360);
        } else if (activeTool === 'column') {
          setPlaceRotation((r) => (r + 45) % 360);
        } else if (selectedKind === 'item' && selectedId) {
          const it = items.find((x) => x.id === selectedId);
          if (it && !isLayerLocked(it.layerId)) {
            updateItem(it.id, { rotationDeg: (it.rotationDeg + 90) % 360 });
          }
        } else if (selectedKind === 'column' && selectedId) {
          const col = columns.find((x) => x.id === selectedId);
          if (col && !isLayerLocked('layer-walls')) {
            updateColumn(col.id, { rotationDeg: (col.rotationDeg + 45) % 360 });
          }
        }
        return;
      }
      if (matchesHotkey(e, 'fitView')) {
        e.preventDefault();
        fitView();
        return;
      }
      if (matchesHotkey(e, 'toggleCleanScreen')) {
        e.preventDefault();
        const dStore = useDockLayoutStore.getState();
        const curLayout = dStore.layouts.floorplan;
        const allCollapsed = Boolean(
          curLayout && curLayout.groups.every((g) => g.dock === 'collapsed')
        );
        dStore.applyPreset('floorplan', allCollapsed ? 'default' : 'clean');
        return;
      }
      if (matchesHotkey(e, 'fpSelect')) {
        e.preventDefault();
        setWallStart(null);
        clearWallSnap();
        setTool('select');
        return;
      }
      if (matchesHotkey(e, 'fpWall')) {
        e.preventDefault();
        clearWallSnap();
        setTool('wall');
        return;
      }
      if (matchesHotkey(e, 'fpArcWall')) {
        e.preventDefault();
        clearWallSnap();
        setTool('arc-wall');
        return;
      }
      if (matchesHotkey(e, 'fpDoor')) {
        e.preventDefault();
        setWallStart(null);
        setTool('door');
        return;
      }
      if (matchesHotkey(e, 'fpWindow')) {
        e.preventDefault();
        setWallStart(null);
        setTool('window');
        return;
      }
      if (matchesHotkey(e, 'fpRoom')) {
        e.preventDefault();
        setWallStart(null);
        setTool('room');
        return;
      }
      if (matchesHotkey(e, 'fpRoute')) {
        e.preventDefault();
        setWallStart(null);
        setTool('route');
        return;
      }
      if (matchesHotkey(e, 'fpWifiRf')) {
        e.preventDefault();
        setShowWifiHeatmap(!useFloorplanStore.getState().showWifiHeatmap);
        return;
      }
      if (matchesHotkey(e, 'fpToggleUgo')) {
        e.preventDefault();
        setDisplayMode(displayMode === 'ugo' ? '2d' : 'ugo');
        return;
      }
      if (matchesHotkey(e, 'escape')) {
        setWallStart(null);
        clearWallSnap();
        cancelPendingRoute();
        clearMultiSel();
        if (activeTool !== 'select') setTool('select');
        else selectEntity(null, null);
        return;
      }
      if (matchesHotkey(e, 'delete')) {
        e.preventDefault();
        if (multiSelTotal > 0) {
          deleteMultiSelection();
        } else {
          deleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    undo,
    redo,
    onManualSave,
    activeTool,
    selectedKind,
    selectedId,
    items,
    displayMode,
    multiSelTotal,
    copyCurrentSelection,
    pasteClipboardAt,
    deleteMultiSelection,
    clearMultiSel,
    fitView,
    setDisplayMode,
    setShowWifiHeatmap,
    selectedId,
    items,
    walls,
    displayMode,
    isLayerLocked,
    updateItem,
    duplicateItem,
    duplicateWall,
    triggerMidDragAltDuplicate,
    setToast,
    clearWallSnap,
    cancelPendingRoute,
    setTool,
    selectEntity,
    deleteSelected,
  ]);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): FloorplanPoint => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      return {
        x: cam.x + nx * cam.w,
        y: cam.y + ny * cam.h,
      };
    },
    [cam]
  );

  const snapWorldPoint = useCallback(
    (raw: FloorplanPoint, fine: boolean, orthoFrom?: FloorplanPoint | null): FloorplanPoint => {
      // Snap to existing wall vertices for clean CAD corners
      if (!fine && gridMm >= 10) {
        for (const w of walls) {
          if (Math.hypot(raw.x - w.x1, raw.y - w.y1) < 180) return { x: w.x1, y: w.y1 };
          if (Math.hypot(raw.x - w.x2, raw.y - w.y2) < 180) return { x: w.x2, y: w.y2 };
        }
      }
      const step = fine ? Math.max(1, Math.min(10, gridMm)) : gridMm;
      let x = snapToGrid(raw.x, step);
      let y = snapToGrid(raw.y, step);

      if (orthoFrom && !fine) {
        const dx = x - orthoFrom.x;
        const dy = y - orthoFrom.y;
        const angle = Math.atan2(dy, dx);
        const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
        const len = snapToGrid(Math.hypot(dx, dy), Math.max(1, Math.min(100, gridMm)));
        x = Math.round(orthoFrom.x + Math.cos(snappedAngle) * len);
        y = Math.round(orthoFrom.y + Math.sin(snappedAngle) * len);
      }
      return { x, y };
    },
    [walls, gridMm]
  );

  /** Evaluates magnetic 200ms wall-snapping so UGO back bar sits flush on wall edge (0 wall intrusion) */
  const evaluateWallSnapHold = useCallback(
    (
      raw: FloorplanPoint,
      standoffExtraMm: number,
      onLocked?: (snap: { wallId: string; x: number; y: number; rotationDeg: number }) => void
    ) => {
      // If already locked to a wall, keep sliding along that wall until dragged beyond WALL_UNSNAP_RADIUS_MM
      if (wallSnapLocked) {
        const lockedWall = walls.find((w) => w.id === wallSnapLocked.wallId);
        if (lockedWall) {
          const pr = projectPointOnWall(raw.x, raw.y, lockedWall);
          if (pr.dist <= WALL_UNSNAP_RADIUS_MM) {
            const standoff = lockedWall.thicknessMm / 2 + standoffExtraMm;
            const nextLock = {
              wallId: lockedWall.id,
              x: Math.round(pr.x + pr.nx * standoff),
              y: Math.round(pr.y + pr.ny * standoff),
              rotationDeg: pr.faceRotationDeg,
            };
            setWallSnapLocked(nextLock);
            onLocked?.(nextLock);
            return nextLock;
          }
        }
        const lockedCol = columns.find((c) => c.id === wallSnapLocked.wallId);
        if (lockedCol) {
          const pr = projectPointOnColumn(raw.x, raw.y, lockedCol);
          if (pr.dist <= WALL_UNSNAP_RADIUS_MM) {
            const nextLock = {
              wallId: lockedCol.id,
              x: Math.round(pr.x + pr.nx * standoffExtraMm),
              y: Math.round(pr.y + pr.ny * standoffExtraMm),
              rotationDeg: pr.faceRotationDeg,
            };
            setWallSnapLocked(nextLock);
            onLocked?.(nextLock);
            return nextLock;
          }
        }
        clearWallSnap();
        return null;
      }

      const cand = findNearestWallSnap(
        raw.x,
        raw.y,
        walls,
        standoffExtraMm,
        WALL_SNAP_RADIUS_MM,
        columns
      );
      if (!cand) {
        clearWallSnap();
        return null;
      }

      const prevCand = wallSnapCandidateRef.current;
      wallSnapCandidateRef.current = cand;

      // Start 200ms magnetic circle timer when approaching a wall
      if (!prevCand || prevCand.wallId !== cand.wallId) {
        if (wallSnapTimerRef.current !== null) {
          window.clearTimeout(wallSnapTimerRef.current);
        }
        setWallSnapRing({ x: cand.projX, y: cand.projY, key: `${cand.wallId}-${Date.now()}` });
        wallSnapTimerRef.current = window.setTimeout(() => {
          const latest = wallSnapCandidateRef.current;
          if (!latest) return;
          const locked = {
            wallId: latest.wallId,
            x: latest.x,
            y: latest.y,
            rotationDeg: latest.rotationDeg,
          };
          setWallSnapRing(null);
          setWallSnapLocked(locked);
          onLocked?.(locked);
        }, WALL_SNAP_HOLD_MS);
      } else {
        setWallSnapRing((prev) => (prev ? { ...prev, x: cand.projX, y: cand.projY } : prev));
      }
      return null;
    },
    [walls, columns, wallSnapLocked, clearWallSnap]
  );

  const handleWheelRef = useRef<(e: WheelEvent) => void>(() => { });
  handleWheelRef.current = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.14 : 1 / 1.14;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    setCam((c) => {
      const nextW = Math.max(80, Math.min(70000, c.w * factor));
      const nextH = nextW * (c.h / c.w);
      const wx = c.x + nx * c.w;
      const wy = c.y + ny * c.h;
      return {
        x: wx - nx * nextW,
        y: wy - ny * nextH,
        w: nextW,
        h: nextH,
      };
    });
  };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const listener = (e: WheelEvent) => handleWheelRef.current(e);
    el.addEventListener('wheel', listener, { passive: false });
    return () => el.removeEventListener('wheel', listener);
  }, []);

  const cancelItemHold = () => {
    if (itemHoldTimerRef.current !== null) {
      window.clearTimeout(itemHoldTimerRef.current);
      itemHoldTimerRef.current = null;
    }
    setHoldRing(null);
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    const mCfg = useWorkspacePrefsStore.getState().mouseConfig;
    if (e.button === 2) {
      rmbStartRef.current = { x: e.clientX, y: e.clientY };
      if (!mCfg.rmbStrictMenu && mCfg.pan2d === 'lmb-or-rmb') {
        panRef.current = {
          active: true,
          startClientX: e.clientX,
          startClientY: e.clientY,
          camX: cam.x,
          camY: cam.y,
        };
      }
      return;
    }
    if (e.button === 1 || (e.button === 0 && e.shiftKey && shouldStartPan2D(e, mCfg))) {
      e.preventDefault();
      panRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        camX: cam.x,
        camY: cam.y,
      };
      return;
    }
    if (e.button !== 0) return;

    const raw = clientToWorld(e.clientX, e.clientY);
    const isWallDrawing = activeTool === 'wall' || activeTool === 'arc-wall';
    const wallSnap =
      isWallDrawing && !e.shiftKey
        ? findWallEndpointSnap(raw, walls, undefined, wallStart, columns)
        : null;
    const snapped = wallSnap
      ? { x: wallSnap.x, y: wallSnap.y }
      : snapWorldPoint(raw, e.shiftKey, isWallDrawing ? wallStart : null);

    if (isWallDrawing) {
      if (isLayerLocked('layer-walls')) {
        setToast('Слой «0 — Стены и проёмы» заблокирован');
        return;
      }
      if (!wallStart) {
        setWallStart(snapped);
      } else {
        const len = Math.hypot(snapped.x - wallStart.x, snapped.y - wallStart.y);
        if (len >= 100) {
          const initialCurve =
            activeTool === 'arc-wall'
              ? Math.round(Math.max(350, len * 0.22))
              : 0;
          addWall(wallStart.x, wallStart.y, snapped.x, snapped.y, initialCurve);
          // Finish chain cleanly when snapping into a T-junction or existing corner, or continue chain in open space
          setWallStart(activeTool === 'arc-wall' || wallSnap ? null : snapped);
          setWallEndSnapHint(null);
          if (activeTool === 'arc-wall') {
            setToast('Радиальная стена создана — тяните голубую ручку по центру дуги для регулировки выгиба');
          }
        }
      }
      return;
    }

    if (activeTool === 'column') {
      if (isLayerLocked('layer-walls')) {
        setToast('Слой «Стены и архитектура» заблокирован');
        return;
      }
      addColumn(snapped.x, snapped.y, placeRotation);
      return;
    }

    if (
      activeTool === 'door' ||
      activeTool === 'glass-door' ||
      activeTool === 'window' ||
      activeTool === 'arch'
    ) {
      let bestWall: FloorplanWall | null = null;
      let bestProj: ReturnType<typeof projectPointOnWall> | null = null;
      for (const w of walls) {
        const pr = projectPointOnWall(raw.x, raw.y, w);
        if (pr.dist < 420 && (!bestProj || pr.dist < bestProj.dist)) {
          bestWall = w;
          bestProj = pr;
        }
      }
      if (bestWall && bestProj) {
        addOpening(bestWall.id, activeTool, bestProj.offsetMm);
      } else {
        setToast('Кликните по нарисованной стене, чтобы вставить дверь, окно или проём');
      }
      return;
    }

    if (activeTool === 'room') {
      addRoomLabel(`Помещение ${rooms.length + 1}`, snapped.x, snapped.y);
      return;
    }

    if (activeTool === 'place' && placingTemplateId) {
      if (placingTpl?.isSocketBlockable) {
        const blkSnap = findSocketBlockSnap(raw.x, raw.y, items, displayMode);
        if (blkSnap) {
          const anchor = items.find((i) => i.id === blkSnap.anchorId);
          if (anchor && !anchor.blockGroupId) {
            updateItem(anchor.id, { blockGroupId: blkSnap.blockGroupId });
          }
          addItem(
            placingTemplateId,
            blkSnap.x,
            blkSnap.y,
            blkSnap.rotationDeg,
            blkSnap.snappedWallId,
            blkSnap.blockGroupId
          );
          clearWallSnap();
          return;
        }
      }
      if (wallSnapLocked) {
        addItem(
          placingTemplateId,
          wallSnapLocked.x,
          wallSnapLocked.y,
          wallSnapLocked.rotationDeg,
          wallSnapLocked.wallId
        );
        clearWallSnap();
      } else {
        addItem(placingTemplateId, snapped.x, snapped.y, placeRotation);
      }
      return;
    }

    selectEntity(null, null);
    clearMultiSel();
    if (activeTool === 'select' && shouldStartMarquee2D(e, mCfg)) {
      marqueeRef.current = { x1: raw.x, y1: raw.y, x2: raw.x, y2: raw.y };
      setMarqueeRect({ x1: raw.x, y1: raw.y, x2: raw.x, y2: raw.y });
      return;
    }
    if (shouldStartPan2D(e, mCfg)) {
      panRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        camX: cam.x,
        camY: cam.y,
      };
    }
  };

  const placingTpl = placingTemplateId ? resolveFloorplanTemplate(placingTemplateId) ?? null : null;

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const raw = clientToWorld(e.clientX, e.clientY);
    const isWallDrawing = activeTool === 'wall' || activeTool === 'arc-wall';
    const drawWallSnap =
      isWallDrawing && !e.shiftKey
        ? findWallEndpointSnap(raw, walls, undefined, wallStart, columns)
        : null;
    const snapped = drawWallSnap
      ? { x: drawWallSnap.x, y: drawWallSnap.y }
      : snapWorldPoint(raw, e.shiftKey, isWallDrawing ? wallStart : null);
    cursorWorldRef.current = snapped;

    // Direct DOM update for coordinate HUD (0 React re-renders on plain mousemove!)
    if (hudCoordSpanRef.current) {
      hudCoordSpanRef.current.textContent = `X: ${Math.round(snapped.x)} мм · Y: ${Math.round(snapped.y)} мм · Шаг: `;
    }
    if (wifiRadios.length > 0 && hudWifiStrongRef.current) {
      const nowTs = performance.now();
      if (nowTs - lastWifiHudTsRef.current >= 55) {
        lastWifiHudTsRef.current = nowTs;
        const sample = computeWifiRssiAtPoint(snapped.x, snapped.y, wifiRadios, rfWallSegments, wifiBand);
        if (sample) {
          const col =
            sample.rssiDbm >= -60 ? '#10b981' : sample.rssiDbm >= -72 ? '#f59e0b' : '#ef4444';
          hudWifiStrongRef.current.textContent = `${sample.rssiDbm} дБм`;
          hudWifiStrongRef.current.style.color = col;
          if (hudWifiApRef.current) hudWifiApRef.current.textContent = ` (${sample.bestApLabel})`;
          if (hudWifiIconWrapRef.current) hudWifiIconWrapRef.current.style.color = col;
        }
      }
    }

    // Only trigger React preview state in active drawing/placement tools (throttled to 1× per animation frame)
    const needsLiveCursorPreview =
      isWallDrawing || activeTool === 'column' || activeTool === 'place';
    if (needsLiveCursorPreview && cursorRafRef.current === null) {
      cursorRafRef.current = window.requestAnimationFrame(() => {
        cursorRafRef.current = null;
        setCursorWorld(cursorWorldRef.current);
      });
    }

    if (isWallDrawing) {
      setWallEndSnapHint(
        drawWallSnap ? { kind: drawWallSnap.kind, x: drawWallSnap.x, y: drawWallSnap.y } : null
      );
    } else if (!wallEndDragRef.current && wallEndSnapHint) {
      setWallEndSnapHint(null);
    }

    const pan = panRef.current;
    if (pan?.active) {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const dxMm = ((e.clientX - pan.startClientX) / rect.width) * cam.w;
      const dyMm = ((e.clientY - pan.startClientY) / rect.height) * cam.h;
      const nextX = pan.camX - dxMm;
      const nextY = pan.camY - dyMm;
      setCam((c) => ({ ...c, x: nextX, y: nextY }));
      return;
    }

    if (marqueeRef.current) {
      marqueeRef.current = { ...marqueeRef.current, x2: raw.x, y2: raw.y };
      setMarqueeRect({ ...marqueeRef.current });
      return;
    }

    if (groupDragRef.current) {
      const gd = groupDragRef.current;
      const step = e.shiftKey ? Math.max(1, Math.min(10, gridMm)) : gridMm;
      const dx = snapToGrid(raw.x - gd.startWorld.x, step);
      const dy = snapToGrid(raw.y - gd.startWorld.y, step);
      const itemMap = new Map(gd.origItems.map((o) => [o.id, o]));
      const wallMap = new Map(gd.origWalls.map((o) => [o.id, o]));
      const roomMap = new Map(gd.origRooms.map((o) => [o.id, o]));
      useFloorplanStore.setState((s) => ({
        items: s.items.map((it) => {
          const orig = itemMap.get(it.id);
          return orig ? { ...it, x: orig.x + dx, y: orig.y + dy, snappedWallId: undefined } : it;
        }),
        walls: s.walls.map((w) => {
          const orig = wallMap.get(w.id);
          return orig
            ? { ...w, x1: orig.x1 + dx, y1: orig.y1 + dy, x2: orig.x2 + dx, y2: orig.y2 + dy }
            : w;
        }),
        rooms: s.rooms.map((rm) => {
          const orig = roomMap.get(rm.id);
          return orig
            ? {
                ...rm,
                x: orig.x + dx,
                y: orig.y + dy,
                polygon: orig.polygon?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              }
            : rm;
        }),
      }));
      return;
    }

    if (wallEndDragRef.current) {
      const wd = wallEndDragRef.current;
      const anchor = { x: wd.anchorX, y: wd.anchorY };
      const snap = !e.shiftKey
        ? findWallEndpointSnap(raw, walls, wd.wallId, anchor, columns)
        : null;
      const targetPt = snap
        ? { x: snap.x, y: snap.y }
        : snapWorldPoint(raw, e.shiftKey, anchor);
      setWallEndSnapHint(snap ? { kind: snap.kind, x: snap.x, y: snap.y } : null);
      moveWallEndpointLive(wd.wallId, wd.end, targetPt.x, targetPt.y, e.ctrlKey);
      return;
    }

    if (wallCurveDragRef.current) {
      const wc = wallCurveDragRef.current;
      const mx = (wc.x1 + wc.x2) / 2;
      const my = (wc.y1 + wc.y2) / 2;
      const dx = wc.x2 - wc.x1;
      const dy = wc.y2 - wc.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const bulge = (raw.x - mx) * nx + (raw.y - my) * ny;
      setWallCurveLive(wc.wallId, bulge);
      return;
    }

    if (columnDragRef.current) {
      const cd = columnDragRef.current;
      const pt = snapWorldPoint(
        { x: raw.x - cd.offsetX, y: raw.y - cd.offsetY },
        e.shiftKey
      );
      moveColumnLive(cd.columnId, pt.x, pt.y);
      return;
    }

    if (columnRotateDragRef.current) {
      const cr = columnRotateDragRef.current;
      const rawDeg = (Math.atan2(raw.y - cr.cy, raw.x - cr.cx) * 180) / Math.PI + 90;
      const snappedDeg = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
      rotateColumnLive(cr.columnId, snappedDeg);
      return;
    }

    if (openingDragRef.current) {
      const od = openingDragRef.current;
      const hostWall = walls.find((w) => w.id === od.wallId);
      if (hostWall) {
        const pr = projectPointOnWall(raw.x, raw.y, hostWall);
        const step = e.shiftKey ? 10 : 50;
        const snappedOff = Math.round(pr.offsetMm / step) * step;
        const wLen = Math.max(600, pr.lengthMm);
        if (od.mode === 'move') {
          const halfW = od.origWidthMm * 0.5;
          const delta = snappedOff - Math.round(od.startWallOffsetMm / step) * step;
          const nextOff = Math.max(
            halfW + 30,
            Math.min(wLen - halfW - 30, od.origOffsetMm + delta)
          );
          updateOpeningLive(od.openingId, { offsetMm: nextOff });
        } else if (od.mode === 'left') {
          const rightEdge = od.origOffsetMm + od.origWidthMm * 0.5;
          const minLeft = Math.max(30, rightEdge - 4000);
          const maxLeft = rightEdge - 500;
          const leftEdge = Math.max(minLeft, Math.min(maxLeft, snappedOff));
          const nextW = Math.max(500, Math.min(4000, Math.round(rightEdge - leftEdge)));
          updateOpeningLive(od.openingId, {
            widthMm: nextW,
            offsetMm: Math.round((leftEdge + rightEdge) * 0.5),
          });
        } else if (od.mode === 'right') {
          const leftEdge = od.origOffsetMm - od.origWidthMm * 0.5;
          const minRight = leftEdge + 500;
          const maxRight = Math.min(wLen - 30, leftEdge + 4000);
          const rightEdge = Math.max(minRight, Math.min(maxRight, snappedOff));
          const nextW = Math.max(500, Math.min(4000, Math.round(rightEdge - leftEdge)));
          updateOpeningLive(od.openingId, {
            widthMm: nextW,
            offsetMm: Math.round((leftEdge + rightEdge) * 0.5),
          });
        }
      }
      return;
    }

    if (rotateDragRef.current) {
      const rd = rotateDragRef.current;
      const rawDeg = (Math.atan2(raw.y - rd.cy, raw.x - rd.cx) * 180) / Math.PI + 90;
      const snappedDeg = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
      rotateItemLive(rd.itemId, snappedDeg);
      return;
    }

    if (roomVertexDragRef.current) {
      const rv = roomVertexDragRef.current;
      const wallSnap = !e.shiftKey
        ? findWallEndpointSnap(raw, walls, undefined, null, columns)
        : null;
      const pt = wallSnap ? { x: wallSnap.x, y: wallSnap.y } : snapWorldPoint(raw, e.shiftKey);
      updateRoomVertexLive(rv.roomId, rv.vertexIdx, pt);
      return;
    }

    if (wpDragRef.current) {
      const pt = snapWorldPoint(raw, e.shiftKey);
      updateRouteWaypoint(wpDragRef.current.routeId, wpDragRef.current.wpIdx, pt);
      return;
    }

    if (itemDragRef.current) {
      const g = itemDragRef.current;
      if (!g.active && Math.hypot(e.clientX - g.startClientX, e.clientY - g.startClientY) > 7) {
        cancelItemHold();
        itemDragRef.current = null;
        return;
      }
      if (g.active) {
        if (e.altKey && !g.duplicatedMidDrag) {
          triggerMidDragAltDuplicate();
        }
        if (g.isSocketBlockable) {
          const blkSnap = findSocketBlockSnap(raw.x, raw.y, items, displayMode, g.itemId);
          if (blkSnap) {
            const anchor = items.find((i) => i.id === blkSnap.anchorId);
            if (anchor && !anchor.blockGroupId) {
              updateItem(anchor.id, { blockGroupId: blkSnap.blockGroupId });
            }
            moveItem(
              g.itemId,
              blkSnap.x,
              blkSnap.y,
              blkSnap.rotationDeg,
              blkSnap.snappedWallId,
              blkSnap.blockGroupId
            );
            return;
          }
        }
        if (g.wallAttached) {
          const standoffExtra = displayMode === '2d' ? g.depthMm / 2 : g.ugoBackMm;
          const locked = evaluateWallSnapHold(raw, standoffExtra, (snap) => {
            moveItem(g.itemId, snap.x, snap.y, snap.rotationDeg, snap.wallId);
          });
          if (locked) return;
        }
        const pt = snapWorldPoint(raw, e.shiftKey);
        moveItem(g.itemId, pt.x, pt.y, undefined, undefined);
      }
      return;
    }

    // Wall magnetic 200ms hover-snap while placing a wall-attached item (outlets, switches, wall racks, panels)
    if (activeTool === 'place' && placingTpl?.wallAttached) {
      const standoffExtra = displayMode === '2d' ? placingTpl.depthMm / 2 : placingTpl.ugoBackMm;
      evaluateWallSnapHold(raw, standoffExtra);
    } else if (wallSnapRing || wallSnapLocked) {
      clearWallSnap();
    }
  };

  const handleSvgMouseUp = useCallback(() => {
    panRef.current = null;
    wpDragRef.current = null;
    rotateDragRef.current = null;
    columnDragRef.current = null;
    columnRotateDragRef.current = null;
    openingDragRef.current = null;
    wallCurveDragRef.current = null;
    if (groupDragRef.current) {
      groupDragRef.current = null;
      document.body.style.cursor = 'auto';
    }
    if (marqueeRef.current) {
      const mq = marqueeRef.current;
      marqueeRef.current = null;
      setMarqueeRect(null);
      const minX = Math.min(mq.x1, mq.x2);
      const maxX = Math.max(mq.x1, mq.x2);
      const minY = Math.min(mq.y1, mq.y2);
      const maxY = Math.max(mq.y1, mq.y2);
      if (maxX - minX > 30 || maxY - minY > 30) {
        const st = useFloorplanStore.getState();
        const inBox = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
        const hitItems = st.items
          .filter((it) => isLayerVisible(it.layerId) && !isLayerLocked(it.layerId) && inBox(it.x, it.y))
          .map((it) => it.id);
        const hitWalls = isLayerVisible('layer-walls') && !isLayerLocked('layer-walls')
          ? st.walls
              .filter((w) => {
                const mid = getWallMidpoint(w);
                return inBox(mid.x, mid.y) || (inBox(w.x1, w.y1) && inBox(w.x2, w.y2));
              })
              .map((w) => w.id)
          : [];
        const hitRooms = isLayerVisible('layer-rooms') && !isLayerLocked('layer-rooms')
          ? st.rooms.filter((rm) => inBox(rm.x, rm.y)).map((rm) => rm.id)
          : [];
        const hitRoutes = st.routes
          .filter((rt) => {
            const dst = st.items.find((i) => i.id === rt.toItemId);
            if (!isLayerVisible(rt.layerId || dst?.layerId)) return false;
            const pts = getRouteFullPoints(rt, st.items);
            return pts.some((p) => inBox(p.x, p.y));
          })
          .map((rt) => rt.id);

        const total = hitItems.length + hitWalls.length + hitRooms.length + hitRoutes.length;
        if (total === 1) {
          clearMultiSel();
          if (hitItems.length === 1) selectEntity('item', hitItems[0]);
          else if (hitWalls.length === 1) selectEntity('wall', hitWalls[0]);
          else if (hitRooms.length === 1) selectEntity('room', hitRooms[0]);
          else if (hitRoutes.length === 1) selectEntity('route', hitRoutes[0]);
        } else if (total > 1) {
          selectEntity(null, null);
          setMultiSel({
            itemIds: hitItems,
            wallIds: hitWalls,
            routeIds: hitRoutes,
            roomIds: hitRooms,
          });
          setToast(`Выделено рамкой объектов: ${total}`);
        }
      }
    }
    if (roomVertexDragRef.current) {
      roomVertexDragRef.current = null;
      document.body.style.cursor = 'auto';
    }
    if (wallEndDragRef.current) {
      wallEndDragRef.current = null;
      setWallEndSnapHint(null);
      document.body.style.cursor = 'auto';
    }
    if (itemDragRef.current) {
      cancelItemHold();
      clearWallSnap();
      itemDragRef.current = null;
      document.body.style.cursor = 'auto';
    }
  }, [clearWallSnap]);

  useEffect(() => {
    window.addEventListener('mouseup', handleSvgMouseUp);
    return () => window.removeEventListener('mouseup', handleSvgMouseUp);
  }, [handleSvgMouseUp]);

  const handleItemMouseDown = (e: React.MouseEvent, item: FloorplanItem) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    if (isLayerLocked(item.layerId)) {
      setToast('Слой этого элемента заблокирован (снимите замок во вкладке «Слои»)');
      return;
    }

    if (activeTool === 'route') {
      startOrFinishRoute(item.id);
      return;
    }

    // Group drag when grabbing any item inside an active marquee multi-selection
    if (activeTool === 'select' && multiSelTotal > 1 && multiSel.itemIds.includes(item.id)) {
      commitHistory();
      groupDragRef.current = {
        startWorld: clientToWorld(e.clientX, e.clientY),
        origItems: items
          .filter((x) => multiSel.itemIds.includes(x.id))
          .map((x) => ({ id: x.id, x: x.x, y: x.y })),
        origWalls: walls
          .filter((w) => multiSel.wallIds.includes(w.id))
          .map((w) => ({ id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
        origRooms: rooms
          .filter((r) => multiSel.roomIds.includes(r.id))
          .map((r) => ({ id: r.id, x: r.x, y: r.y, polygon: r.polygon?.map((p) => ({ ...p })) })),
      };
      document.body.style.cursor = 'grabbing';
      return;
    }

    clearMultiSel();
    selectEntity('item', item.id);
    if (activeTool !== 'select') return;

    const tpl = resolveFloorplanTemplate(item.templateId);
    cancelItemHold();

    // Instant Alt + Drag duplication (Visio / Illustrator / CAD style)
    if (e.altKey) {
      const newId = duplicateItem(item.id, item.x, item.y, item.rotationDeg, item.snappedWallId);
      if (newId) {
        itemDragRef.current = {
          itemId: newId,
          label: item.label,
          wallAttached: Boolean(tpl?.wallAttached),
          isSocketBlockable: Boolean(tpl?.isSocketBlockable),
          depthMm: item.depthMm,
          ugoBackMm: tpl?.ugoBackMm ?? 95,
          originX: item.x,
          originY: item.y,
          originRotationDeg: item.rotationDeg,
          originSnappedWallId: item.snappedWallId,
          originBlockGroupId: item.blockGroupId,
          duplicatedMidDrag: true,
          startClientX: e.clientX,
          startClientY: e.clientY,
          active: true,
        };
        document.body.style.cursor = 'copy';
      }
      return;
    }

    itemDragRef.current = {
      itemId: item.id,
      label: item.label,
      wallAttached: Boolean(tpl?.wallAttached),
      isSocketBlockable: Boolean(tpl?.isSocketBlockable),
      depthMm: item.depthMm,
      ugoBackMm: tpl?.ugoBackMm ?? 95,
      originX: item.x,
      originY: item.y,
      originRotationDeg: item.rotationDeg,
      originSnappedWallId: item.snappedWallId,
      originBlockGroupId: item.blockGroupId,
      duplicatedMidDrag: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      active: false,
    };
    setHoldRing({ x: e.clientX, y: e.clientY, label: item.label });
    itemHoldTimerRef.current = window.setTimeout(() => {
      const g = itemDragRef.current;
      if (!g || g.itemId !== item.id) return;
      g.active = true;
      setHoldRing(null);
      document.body.style.cursor = 'grabbing';
    }, LONG_PRESS_DRAG_MS);
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const tplId = e.dataTransfer.getData('application/rackforge-fp-tpl');
    if (!tplId) return;
    const tpl = resolveFloorplanTemplate(tplId);
    const raw = clientToWorld(e.clientX, e.clientY);
    if (tpl?.isSocketBlockable) {
      const blkSnap = findSocketBlockSnap(raw.x, raw.y, items, displayMode);
      if (blkSnap) {
        const anchor = items.find((i) => i.id === blkSnap.anchorId);
        if (anchor && !anchor.blockGroupId) {
          updateItem(anchor.id, { blockGroupId: blkSnap.blockGroupId });
        }
        addItem(tplId, blkSnap.x, blkSnap.y, blkSnap.rotationDeg, blkSnap.snappedWallId, blkSnap.blockGroupId);
        return;
      }
    }
    if (tpl?.wallAttached) {
      const standoffExtra = displayMode === '2d' ? tpl.depthMm / 2 : tpl.ugoBackMm;
      const snap = findNearestWallSnap(raw.x, raw.y, walls, standoffExtra, WALL_SNAP_RADIUS_MM, columns);
      if (snap) {
        addItem(tplId, snap.x, snap.y, snap.rotationDeg, snap.wallId);
        return;
      }
    }
    const pt = snapWorldPoint(raw, e.shiftKey);
    addItem(tplId, pt.x, pt.y, 0);
  };

  const handleUnderlayUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const aspect = img.width > 0 ? img.height / img.width : 0.7;
        const widthMm = 12000;
        setUnderlay({
          dataUrl,
          fileName: file.name,
          widthMm,
          heightMm: Math.round(widthMm * aspect),
          offsetX: 0,
          offsetY: 0,
          opacity: 0.45,
          visible: true,
        });
        setToast(`Подложка загружена: ${file.name}`);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportXlsx = () => {
    setFileMenuOpen(false);
    const plan = useFloorplanStore.getState().exportFloorplanProject();
    const fname = exportFloorplanXlsx(plan);
    setToast(`Смета по 2D-плану выгружена: ${fname}`);
  };

  const handleExportSvg = () => {
    setFileMenuOpen(false);
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const txt = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
    const blob = new Blob([txt], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${new Date().toISOString().slice(0, 10)}_Floorplan_GOST.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setToast('2D-план ГОСТ экспортирован в SVG');
  };

  const handleExportPng = () => {
    setFileMenuOpen(false);
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const txt = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
    const blob = new Blob([txt], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 2400;
      c.height = 1500;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = effectiveBgColor;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((pb) => {
          if (!pb) return;
          const pu = URL.createObjectURL(pb);
          const a = document.createElement('a');
          a.href = pu;
          a.download = `${new Date().toISOString().slice(0, 10)}_Floorplan_GOST.png`;
          a.click();
          URL.revokeObjectURL(pu);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
    setToast('2D-план ГОСТ экспортирован в PNG');
  };

  // Filtered catalog (built-in + custom devices from Cable Palette settings)
  const filteredCatalog = useMemo(() => {
    const all = [
      ...VISIBLE_FLOORPLAN_CATALOG,
      ...buildCustomFloorplanTemplates(customFloorplanDevices),
    ];
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.shortName.toLowerCase().includes(q) ||
        t.subCategory.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }, [catalogSearch, customFloorplanDevices]);

  const economySavings = useMemo(
    () => computeEconomySavingsMeters(routes, items, ceilingHeightMm),
    [routes, items, ceilingHeightMm]
  );

  // Visible items filtered by active CAD layers
  const visibleItems = useMemo(
    () => items.filter((it) => isLayerVisible(it.layerId)),
    [items, isLayerVisible]
  );

  // Opaque wall & column segments for procedural IP camera obstacle raycasting (sees cleanly through glass & windows!)
  const opaqueCameraSegments = useMemo(
    () => extractCameraOpaqueSegments(walls, openings, columns),
    [walls, openings, columns]
  );

  // Physical Wi-Fi RF engine (FSPL + wall/column attenuation for 5 GHz / 2.4 GHz)
  const wifiRadios = useMemo(
    () => extractWifiRadios(visibleItems, wifiBand),
    [visibleItems, wifiBand]
  );
  const rfWallSegments = useMemo(
    () => extractRfWallSegments(walls, openings, columns),
    [walls, openings, columns]
  );
  const wifiHeatmap = useMemo(
    () =>
      showWifiHeatmap
        ? renderWifiHeatmapDataUrl(visibleItems, walls, openings, wifiBand, columns)
        : null,
    [showWifiHeatmap, visibleItems, walls, openings, wifiBand, columns]
  );

  // Single-pass wall geometry cache & batched SVG paths with real geometric opening cutouts
  const wallsRenderCache = useMemo(
    () => buildAllWallsRenderCache(walls, openings),
    [walls, openings]
  );

  // Cached IP camera FOV visibility polygons (raycasts run ONLY when cameras/walls/columns change)
  const cameraFovPaths = useMemo(() => {
    if (!showCamFov) return [];
    const list: Array<{ id: string; d: string }> = [];
    for (const camItem of visibleItems) {
      if (camItem.kind !== 'cam-dome' && camItem.kind !== 'cam-bullet') continue;
      const cabSegs = extractCabinetObstacleSegmentsForCamera(camItem, visibleItems);
      const allObs =
        cabSegs.length > 0 ? [...opaqueCameraSegments, ...cabSegs] : opaqueCameraSegments;
      const polyPath = computeCameraVisibilityPath(
        camItem.x,
        camItem.y,
        camItem.rotationDeg,
        camItem.camFovDeg ?? 85,
        (camItem.camRangeM ?? 6) * 1000,
        allObs
      );
      list.push({ id: camItem.id, d: polyPath });
    }
    return list;
  }, [showCamFov, visibleItems, opaqueCameraSegments]);

  // Precomputed cable routes (O(1) endpoint lookup + cached polyline strings & palette colors)
  const preparedRoutes = useMemo(() => {
    const itemById = new Map(items.map((i) => [i.id, i]));
    const out: Array<{
      route: (typeof routes)[number];
      polyStr: string;
      color: string;
      outlineColor?: string;
      dash?: string;
    }> = [];
    for (const rt of routes) {
      const dst = itemById.get(rt.toItemId);
      const effLayerId = rt.layerId || dst?.layerId;
      if (!isLayerVisible(effLayerId)) continue;
      const pts = getRouteFullPoints(rt, items);
      if (pts.length < 2) continue;
      const rStroke = resolveFloorplanRouteStroke(
        rt,
        items,
        isLight,
        cablePalette,
        customFloorplanDevices
      );
      out.push({
        route: rt,
        polyStr: pts.map((p) => `${p.x},${p.y}`).join(' '),
        color: rStroke.color,
        outlineColor: rStroke.outlineColor,
        dash: rStroke.dash,
      });
    }
    return out;
  }, [routes, items, isLayerVisible, isLight, cablePalette, customFloorplanDevices]);

  // Ref-bridges so memoized SVG layers always invoke latest handlers without breaking memoization
  const handleItemMouseDownRef = useRef(handleItemMouseDown);
  handleItemMouseDownRef.current = handleItemMouseDown;
  const clientToWorldRef = useRef(clientToWorld);
  clientToWorldRef.current = clientToWorld;
  const snapWorldPointRef = useRef(snapWorldPoint);
  snapWorldPointRef.current = snapWorldPoint;
  const onOpenNestedContainerRef = useRef(onOpenNestedContainer);
  onOpenNestedContainerRef.current = onOpenNestedContainer;

  // Multi-gang socket block groups (for rendering outer frame in 2D mode)
  const socketBlockFrames = useMemo(() => {
    const byGroup = new Map<string, FloorplanItem[]>();
    for (const it of visibleItems) {
      if (!it.blockGroupId) continue;
      const arr = byGroup.get(it.blockGroupId) ?? [];
      arr.push(it);
      byGroup.set(it.blockGroupId, arr);
    }
    const frames: Array<{
      id: string;
      cx: number;
      cy: number;
      w: number;
      h: number;
      rot: number;
    }> = [];
    for (const [gid, arr] of byGroup.entries()) {
      if (arr.length < 2) continue;
      const base = arr[0];
      const rad = (base.rotationDeg * Math.PI) / 180;
      const tx = Math.cos(rad);
      const ty = Math.sin(rad);
      let minP = Infinity;
      let maxP = -Infinity;
      for (const m of arr) {
        const p = (m.x - base.x) * tx + (m.y - base.y) * ty;
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
      const midP = (minP + maxP) / 2;
      frames.push({
        id: gid,
        cx: base.x + tx * midP,
        cy: base.y + ty * midP,
        w: maxP - minP + 94,
        h: 56,
        rot: base.rotationDeg,
      });
    }
    return frames;
  }, [visibleItems]);

  const cableSummary = useMemo(
    () => computeCableSummary(routes, items, ceilingHeightMm),
    [routes, items, ceilingHeightMm]
  );

  const powerSummary = useMemo(
    () => cableSummary.filter((r) => r.cableType === 'power-vvg'),
    [cableSummary]
  );
  const lowVoltSummary = useMemo(
    () => cableSummary.filter((r) => r.cableType !== 'power-vvg'),
    [cableSummary]
  );

  // Auto-grouped routes: Domain (Электрика / Слаботочка) -> Room Subgroups (via room polygons / walls)
  const routeDomainGroups = useMemo(() => {
    type RouteEntry = {
      route: (typeof routes)[number];
      lenM: number;
      midX?: number;
      midY?: number;
    };
    type RoomSubGroup = {
      roomKey: string;
      roomName: string;
      roomId?: string;
      totalM: number;
      entries: RouteEntry[];
    };
    type DomainGroup = {
      key: 'dom-elec' | 'dom-lv';
      title: string;
      accent: string;
      totalCount: number;
      totalM: number;
      subgroups: RoomSubGroup[];
    };

    const roomOrder = new Map(rooms.map((r, idx) => [r.id, idx]));

    const buildDomain = (
      key: 'dom-elec' | 'dom-lv',
      title: string,
      accent: string,
      domRoutes: typeof routes
    ): DomainGroup => {
      const byRoom = new Map<string, RoomSubGroup>();
      let totalM = 0;

      for (const rt of domRoutes) {
        const lenM = computeRouteLengthMeters(rt, items, ceilingHeightMm);
        totalM = Number((totalM + lenM).toFixed(1));
        const from = items.find((i) => i.id === rt.fromItemId);
        const to = items.find((i) => i.id === rt.toItemId);
        const anchor = to ?? from;
        const foundRoom = anchor ? findRoomForPoint(anchor.x, anchor.y, rooms, walls) : null;
        const roomKey = foundRoom ? foundRoom.id : '__no-room__';
        const roomName = foundRoom ? foundRoom.name : 'Без помещения';

        let grp = byRoom.get(roomKey);
        if (!grp) {
          grp = {
            roomKey,
            roomName,
            roomId: foundRoom?.id,
            totalM: 0,
            entries: [],
          };
          byRoom.set(roomKey, grp);
        }
        grp.totalM = Number((grp.totalM + lenM).toFixed(1));
        grp.entries.push({
          route: rt,
          lenM,
          midX: from && to ? (from.x + to.x) / 2 : anchor?.x,
          midY: from && to ? (from.y + to.y) / 2 : anchor?.y,
        });
      }

      const subgroups = Array.from(byRoom.values()).sort((a, b) => {
        if (a.roomKey === '__no-room__') return 1;
        if (b.roomKey === '__no-room__') return -1;
        return (roomOrder.get(a.roomKey) ?? 999) - (roomOrder.get(b.roomKey) ?? 999);
      });

      return {
        key,
        title,
        accent,
        totalCount: domRoutes.length,
        totalM,
        subgroups,
      };
    };

    const elecRoutes = routes.filter((r) => r.cableType === 'power-vvg');
    const lvRoutes = routes.filter((r) => r.cableType !== 'power-vvg');

    return [
      buildDomain('dom-elec', 'Электрика', '#dc2626', elecRoutes),
      buildDomain('dom-lv', 'Слаботочка', '#0284c7', lvRoutes),
    ];
  }, [routes, items, rooms, walls, ceilingHeightMm]);

  const layerCounts = useMemo(() => {
    const map = new Map<string, number>();
    map.set('layer-walls', walls.length + columns.length + openings.length);
    map.set('layer-rooms', rooms.length);
    map.set('layer-underlay', underlay ? 1 : 0);
    for (const it of items) {
      const lid = it.layerId || 'layer-walls';
      map.set(lid, (map.get(lid) ?? 0) + 1);
    }
    return map;
  }, [walls, columns, openings, rooms, underlay, items]);

  const selectedWall =
    selectedKind === 'wall' ? walls.find((w) => w.id === selectedId) ?? null : null;
  const selectedColumn =
    selectedKind === 'column' ? columns.find((c) => c.id === selectedId) ?? null : null;
  const selectedOpening =
    selectedKind === 'opening' ? openings.find((o) => o.id === selectedId) ?? null : null;
  const selectedRoom =
    selectedKind === 'room' ? rooms.find((r) => r.id === selectedId) ?? null : null;
  const selectedItem =
    selectedKind === 'item' ? items.find((i) => i.id === selectedId) ?? null : null;
  const selectedRoute =
    selectedKind === 'route' ? routes.find((r) => r.id === selectedId) ?? null : null;

  const selectedItemTpl = selectedItem
    ? resolveFloorplanTemplate(selectedItem.templateId) ?? null
    : null;

  const gridStrokeMinor = isLight ? 'rgba(15,23,42,0.06)' : 'rgba(148,163,184,0.07)';
  const gridStrokeMajor = isLight ? 'rgba(15,23,42,0.16)' : 'rgba(148,163,184,0.18)';
  const wallOutlineStroke = isLight ? '#0f172a' : '#e2e8f0';
  const dimStroke = isLight ? '#475569' : '#94a3b8';
  /** World mm per ~1 screen px so CAD selection handles stay crisp ~9 px at any zoom level */
  const pxMm = cam.w / 1100;

  const wallsVisible = isLayerVisible('layer-walls');
  const roomsVisible = isLayerVisible('layer-rooms');
  const underlayVisible = isLayerVisible('layer-underlay');

  // LOD threshold: hide tiny illegible wall dimensions when zoomed far out (< ~34 screen px)
  const minDimChordMm = Math.max(400, Math.round((cam.w / 1100) * 34));

  // Memoized Pass 1 + Pass 2 + Pass 2.5 batched wall geometry (6-10 <path> total instead of 1000+!)
  const wallsBatchedVisualLayer = useMemo(() => {
    if (!wallsVisible || wallsRenderCache.entries.length === 0) return null;
    const matOrder: WallMaterial[] = ['glass', 'drywall', 'brick', 'concrete'];
    const hatchByMat: Record<WallMaterial, string> = {
      glass: 'url(#gost-hatch-glass)',
      drywall: 'url(#gost-hatch-drywall)',
      brick: 'url(#gost-hatch-brick)',
      concrete: 'url(#gost-hatch-concrete)',
    };
    return (
      <g pointerEvents="none">
        {matOrder.map((mat) => {
          const d = wallsRenderCache.outlineByMat[mat];
          if (!d) return null;
          const outlineColor = mat === 'glass' ? '#0ea5e9' : wallOutlineStroke;
          const outerStrokeW = mat === 'glass' ? 34 : 44;
          return (
            <path
              key={`w-out-batch-${mat}`}
              d={d}
              fill="none"
              stroke={outlineColor}
              strokeWidth={outerStrokeW}
              strokeLinecap="butt"
              strokeLinejoin="miter"
              strokeMiterlimit={10}
            />
          );
        })}
        {matOrder.map((mat) => {
          const d = wallsRenderCache.fillByMat[mat];
          if (!d) return null;
          return (
            <path
              key={`w-fill-batch-${mat}`}
              d={d}
              fill={hatchByMat[mat]}
              fillRule="nonzero"
              stroke="none"
            />
          );
        })}
        {wallsRenderCache.seamNormalD && (
          <path
            d={wallsRenderCache.seamNormalD}
            fill="none"
            stroke={wallOutlineStroke}
            strokeWidth={22}
            strokeLinecap="butt"
          />
        )}
        {wallsRenderCache.seamGlassD && (
          <path
            d={wallsRenderCache.seamGlassD}
            fill="none"
            stroke="#0ea5e9"
            strokeWidth={17}
            strokeLinecap="butt"
          />
        )}
      </g>
    );
  }, [wallsVisible, wallsRenderCache, wallOutlineStroke]);

  // Memoized static cable routes layer (zero React reconciliation during pan/zoom/hover!)
  const staticRoutesLayer = useMemo(() => {
    if (preparedRoutes.length === 0) return null;
    const outlineStrokeW = routeStrokeMm + Math.max(3, Math.round(routeStrokeMm * 0.25));
    const hitStrokeW = Math.max(46, routeStrokeMm * 3);
    return (
      <g>
        {preparedRoutes.map(({ route: rt, polyStr, color, outlineColor, dash }) => {
          const isSel = selectedKind === 'route' && selectedId === rt.id;
          const strokeW = isSel ? Math.max(16, Math.round(routeStrokeMm * 1.35)) : routeStrokeMm;
          return (
            <g key={rt.id}>
              <polyline
                points={polyStr}
                fill="none"
                stroke="transparent"
                strokeWidth={hitStrokeW}
                style={{ cursor: 'pointer' }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  selectEntity('route', rt.id);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  const raw = clientToWorldRef.current(e.clientX, e.clientY);
                  const snapped = snapWorldPointRef.current(raw, e.shiftKey);
                  addRouteWaypoint(rt.id, rt.waypoints.length, snapped);
                }}
              />
              {!isSel && outlineColor && (
                <polyline
                  points={polyStr}
                  fill="none"
                  stroke={outlineColor}
                  strokeOpacity={0.5}
                  strokeWidth={outlineStrokeW}
                  strokeDasharray={dash}
                  strokeLinejoin="miter"
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )}
              <polyline
                points={polyStr}
                fill="none"
                stroke={isSel ? '#3b82f6' : color}
                strokeWidth={strokeW}
                strokeDasharray={dash}
                strokeLinejoin="miter"
                strokeLinecap="round"
                pointerEvents="none"
              />
            </g>
          );
        })}
      </g>
    );
  }, [preparedRoutes, routeStrokeMm, selectedKind, selectedId, selectEntity, addRouteWaypoint]);

  // Memoized items layer (450+ UGO/2D symbols stay completely frozen during zoom/pan/cursor movement!)
  const itemsVisualLayer = useMemo(() => {
    return (
      <g>
        {items.map((item) => {
          if (!isLayerVisible(item.layerId)) return null;
          const tpl = resolveFloorplanTemplate(item.templateId);
          const layerObj = item.layerId ? layerMap.get(item.layerId) : null;
          const accent = layerObj?.color || tpl?.accentColor || '#3b82f6';
          const isSel = selectedKind === 'item' && selectedId === item.id;
          const isPendingSrc = pendingRouteFromId === item.id;
          const isContainer = Boolean(tpl?.isContainer);
          const locked = isLayerLocked(item.layerId);

          const rotRad = ((item.rotationDeg - 90) * Math.PI) / 180;
          const handleDist = Math.max(360, Math.max(item.widthMm, item.depthMm) * 0.55 + 160);
          const hx = item.x + Math.cos(rotRad) * handleDist;
          const hy = item.y + Math.sin(rotRad) * handleDist;

          return (
            <g key={item.id}>
              <g
                role="button"
                aria-label={item.label}
                style={{
                  cursor: locked
                    ? 'not-allowed'
                    : activeTool === 'route'
                      ? 'crosshair'
                      : 'pointer',
                }}
                onMouseDown={(e) => handleItemMouseDownRef.current(e, item)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (isContainer) {
                    onOpenNestedContainerRef.current(item);
                  }
                }}
              >
                <FloorplanItemVisual
                  item={item}
                  accentColor={accent}
                  displayMode={displayMode}
                  showWifiCoverage={showWifiCoverage}
                  isLight={isLight}
                  selected={isSel || isPendingSrc}
                />
                <text
                  x={item.x}
                  y={item.y + (isContainer ? 340 : 235)}
                  textAnchor="middle"
                  fontSize={isContainer ? 175 : 140}
                  fontWeight={700}
                  fill={isSel ? '#3b82f6' : isLight ? '#0f172a' : '#f1f5f9'}
                  pointerEvents="none"
                >
                  {item.label}
                </text>
              </g>

              {isSel && !locked && activeTool === 'select' && (
                <g>
                  <line
                    x1={item.x}
                    y1={item.y}
                    x2={hx}
                    y2={hy}
                    stroke="#3b82f6"
                    strokeWidth={18}
                    strokeDasharray="45 35"
                    pointerEvents="none"
                  />
                  <circle
                    cx={hx}
                    cy={hy}
                    r={92}
                    fill="#2563eb"
                    stroke="#ffffff"
                    strokeWidth={24}
                    style={{ cursor: 'grab' }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      rotateDragRef.current = { itemId: item.id, cx: item.x, cy: item.y };
                    }}
                  >
                    <title>Потяните, чтобы повернуть (шаг 15°, Shift — плавно 1°)</title>
                  </circle>
                  <text
                    x={hx}
                    y={hy - 135}
                    textAnchor="middle"
                    fontSize={125}
                    fontWeight={700}
                    fill="#3b82f6"
                    pointerEvents="none"
                  >
                    {item.rotationDeg}°
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </g>
    );
  }, [
    items,
    layerMap,
    isLayerVisible,
    isLayerLocked,
    displayMode,
    showWifiCoverage,
    isLight,
    selectedKind,
    selectedId,
    pendingRouteFromId,
    activeTool,
  ]);

  return (
    <div className="fp-shell">
      {/* Unified TopBar */}
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-projects-btn"
            onClick={onOpenProjectManager}
            title="Открыть Менеджер проектов"
          >
            <FolderKanban size={14} />
            Проекты
          </button>
          <div className="brand">
            <Compass size={18} className="brand-icon" style={{ color: '#10b981' }} />
            <span className="brand-title">RackForge Plan</span>
          </div>
          <button
            type="button"
            className="topbar-project-save-pill"
            onClick={onManualSave}
            title={`Сохранить проект «${projectName}» (Ctrl+S)`}
          >
            <span className={`save-dot ${saveStatus === 'saving' ? 'saving' : ''}`} />
            <span className="proj-name">{projectName}</span>
            <Save size={12} />
          </button>
          <div className="divider-v" />
          <button
            type="button"
            className="icon-btn"
            disabled={!canUndo}
            style={!canUndo ? { opacity: 0.38, cursor: 'default' } : undefined}
            onClick={undo}
            title="Отменить (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!canRedo}
            style={!canRedo ? { opacity: 0.38, cursor: 'default' } : undefined}
            onClick={redo}
            title="Повторить (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>

        {/* Center CAD drawing tools */}
        <div className="topbar-center">
          <div className="segmented" role="tablist" aria-label="Инструменты 2D-плана">
            <button
              type="button"
              className={`seg-btn ${activeTool === 'select' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                clearWallSnap();
                setTool('select');
              }}
              title="Выбор, поворот ручкой и перетаскивание (удержание 0.22 с)"
            >
              <MousePointer2 size={14} />
              Выбор
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'wall' ? 'active' : ''}`}
              onClick={() => {
                clearWallSnap();
                setTool('wall');
              }}
              title="Рисовать прямые стены по ГОСТ (90°/45°, Esc — завершить)"
            >
              <PenTool size={13} />
              Стена
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'arc-wall' ? 'active' : ''}`}
              onClick={() => {
                clearWallSnap();
                setTool('arc-wall');
              }}
              title="Рисовать радиальную (изогнутую) стену — выгиб тянется ручкой по центру"
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M 2 12 Q 8 2 14 12" strokeLinecap="round" />
                <circle cx="8" cy="7" r="1.6" fill="currentColor" />
              </svg>
              Дуга
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'column' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                clearWallSnap();
                setTool('column');
              }}
              title="Поставить несущую колонну (прямоугольную или круглую, ЖБ / кирпич)"
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="3" y="3" width="10" height="10" />
                <line x1="3" y1="8" x2="8" y2="3" strokeWidth="1.1" />
                <line x1="3" y1="13" x2="13" y2="3" strokeWidth="1.1" />
                <line x1="8" y1="13" x2="13" y2="8" strokeWidth="1.1" />
              </svg>
              Колонна
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'door' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('door');
              }}
              title="Вставить дверь кликом по стене"
            >
              <DoorOpen size={13} />
              Дверь
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'glass-door' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('glass-door');
              }}
              title="Вставить стеклянную дверь (камеры видят сквозь неё)"
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="2.5" y="2" width="11" height="12" rx="1" />
                <line x1="6" y1="5" x2="10" y2="9" strokeOpacity="0.8" />
                <line x1="6" y1="9" x2="9" y2="12" strokeOpacity="0.6" />
              </svg>
              Ст.дверь
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'window' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('window');
              }}
              title="Вставить окно кликом по стене (камеры видят сквозь окно)"
            >
              <Square size={13} />
              Окно
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'arch' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('arch');
              }}
              title="Вставить пустой проём / арку (разрыв стены без дверного полотна, 0 дБ RF)"
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <line x1="2" y1="3" x2="2" y2="13" />
                <line x1="14" y1="3" x2="14" y2="13" />
                <line x1="4" y1="5" x2="12" y2="5" strokeDasharray="2 2" strokeWidth="1.2" />
                <line x1="4" y1="11" x2="12" y2="11" strokeDasharray="2 2" strokeWidth="1.2" />
              </svg>
              Проём
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'room' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('room');
              }}
              title="Подписать помещение на плане"
            >
              <Type size={14} />
              Комната
            </button>
            <button
              type="button"
              className={`seg-btn ${activeTool === 'route' ? 'active' : ''}`}
              onClick={() => {
                setWallStart(null);
                setTool('route');
              }}
              title="Проложить трассу от УГО до УГО (90° по умолчанию)"
            >
              <Cable size={14} />
              Трасса
            </button>
          </div>
        </div>

        {/* Right unified tools */}
        <div className="topbar-right">
          <button
            type="button"
            className="tool-btn"
            onClick={autoRouteAll}
            title="Автотрассировка по СП 256 / ПУЭ-7 / TIA-569 (разделение сила/СКС, строго 90°)"
          >
            <Sparkles size={13} />
            Авто
          </button>

          <button
            type="button"
            className="tool-btn"
            onClick={() => setImportModalOpen(true)}
            title="Импорт векторного или растрового плана (DXF, DWG, PDF, VSDX, SVG, PNG, JPG)"
          >
            <FileUp size={13} />
            Импорт
          </button>

          <button
            type="button"
            className="tool-btn"
            onClick={() => setNormsModalOpen(true)}
            title="Справочник норм прокладки кабелей (ПУЭ-7, СП 256, ГОСТ, TIA)"
          >
            <BookOpen size={13} />
            Нормы
          </button>

          <div className="bg-picker-wrap" ref={bgPopoverRef}>
            <button
              type="button"
              className={`tool-btn ${bgMenuOpen ? 'active' : ''}`}
              onClick={() => setBgMenuOpen((v) => !v)}
              title="Изменить цвет фона чертежа"
            >
              <Palette size={13} />
              <span className="bg-swatch-mini" style={{ backgroundColor: effectiveBgColor }} />
            </button>
            {bgMenuOpen && (
              <div className="bg-popover">
                <div className="bg-popover-head">
                  <span>Цвет фона плана</span>
                  <span className="mono-badge">{effectiveBgColor.toUpperCase()}</span>
                </div>
                <div className="bg-popover-swatches">
                  {CANVAS_BG_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      className={`swatch ${canvasBgColor?.toLowerCase() === preset.hex.toLowerCase() ? 'active' : ''
                        }`}
                      style={{ backgroundColor: preset.hex }}
                      title={preset.name}
                      onClick={() => setCanvasBgColor(preset.hex)}
                    />
                  ))}
                </div>
                <div className="bg-popover-actions">
                  <label className="color-picker-btn">
                    <input
                      type="color"
                      value={effectiveBgColor}
                      onChange={(e) => setCanvasBgColor(e.target.value)}
                    />
                    Свой цвет
                  </label>
                  <button
                    type="button"
                    className={`cam-btn ${canvasBgColor === null ? 'active' : ''}`}
                    onClick={() => setCanvasBgColor(null)}
                  >
                    По теме
                  </button>
                </div>
              </div>
            )}
          </div>

          <WorkspaceLayoutButton layoutKey="floorplan" />

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <div className="divider-v" />

          <input
            ref={underlayInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: 'none' }}
            onChange={handleUnderlayUpload}
          />

          <div className="bg-picker-wrap" ref={fileMenuRef}>
            <button
              type="button"
              className={`tool-btn primary ${fileMenuOpen ? 'active' : ''}`}
              onClick={() => setFileMenuOpen((v) => !v)}
            >
              <Download size={14} />
              Экспорт
              <ChevronDown size={13} />
            </button>
            {fileMenuOpen && (
              <div className="file-dropdown-menu" style={{ right: 0, minWidth: 278 }}>
                <button
                  type="button"
                  className="ctx-menu-item primary"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setImportModalOpen(true);
                  }}
                >
                  <FileUp size={14} />
                  <span>Импорт плана (DXF / DWG / PDF / VSDX / PNG)...</span>
                </button>
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    underlayInputRef.current?.click();
                  }}
                >
                  <Upload size={14} />
                  <span>Только подложка плана (PNG / JPG)</span>
                </button>
                <div className="ctx-menu-sep" />
                <button type="button" className="ctx-menu-item primary" onClick={handleExportXlsx}>
                  <FileSpreadsheet size={14} />
                  <span>Смета и кабельный журнал (.xlsx)</span>
                </button>
                <button type="button" className="ctx-menu-item" onClick={handleExportSvg}>
                  <FileCode2 size={14} />
                  <span>Экспорт чертежа ГОСТ (SVG)</span>
                </button>
                <button type="button" className="ctx-menu-item" onClick={handleExportPng}>
                  <ImageIcon size={14} />
                  <span>Экспорт чертежа ГОСТ (PNG)</span>
                </button>
                <div className="ctx-menu-sep" />
                <button
                  type="button"
                  className="ctx-menu-item danger"
                  onClick={() => {
                    setFileMenuOpen(false);
                    if (walls.length === 0 && items.length === 0) return;
                    if (window.confirm('Очистить весь план помещения?')) {
                      resetEmptyPlan();
                    }
                  }}
                >
                  <Trash2 size={14} />
                  <span>Очистить план</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main CAD Body with 3 Independent Dockable Panels (План + Слои + Инспектор) & Magnetic Docking */}
      {(() => {
        const fpLayersPanel = (
          <aside className="left-panel">
            <div className="panel-scroll">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <label
                  className="check-row"
                  style={{
                    padding: '5px 7px',
                    borderRadius: 6,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 11,
                  }}
                  title="Автоматически создавать и назначать слои при размещении оборудования (Свет, Розетки, СКС, Wi-Fi и т.д.)"
                >
                  <input
                    type="checkbox"
                    checked={autoLayersEnabled}
                    onChange={(e) => setAutoLayersEnabled(e.target.checked)}
                  />
                  <span>Автослои при размещении</span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {layers.map((layer) => {
                    const count = layerCounts.get(layer.id) ?? 0;
                    const isBuiltIn =
                      layer.id === 'layer-walls' ||
                      layer.id === 'layer-rooms' ||
                      layer.id === 'layer-underlay';
                    const isExpanded = Boolean(expandedLayers[layer.id]);

                    // Build list of child entities inside this layer when expanded
                    type LayerChildEntry = {
                      id: string;
                      kind: 'wall' | 'opening' | 'room' | 'item' | 'route' | 'underlay';
                      label: string;
                      sub?: string;
                      x?: number;
                      y?: number;
                    };
                    const children: LayerChildEntry[] = [];
                    if (isExpanded) {
                      if (layer.id === 'layer-walls') {
                        const matNames: Record<WallMaterial, string> = {
                          concrete: 'Бетон',
                          brick: 'Кирпич',
                          drywall: 'ГКЛ',
                          glass: 'Стекло',
                        };
                        walls.forEach((w, idx) => {
                          const mid = getWallMidpoint(w);
                          children.push({
                            id: w.id,
                            kind: 'wall',
                            label: `Стена ${idx + 1} · ${matNames[w.material]}`,
                            sub: `${Math.round(getWallLengthMm(w))} мм`,
                            x: mid.x,
                            y: mid.y,
                          });
                        });
                        openings.forEach((op, idx) => {
                          const w = walls.find((x) => x.id === op.wallId);
                          const pos = w ? sampleWallAtOffset(w, op.offsetMm) : undefined;
                          const nm =
                            op.kind === 'door'
                              ? 'Дверь'
                              : op.kind === 'glass-door'
                                ? 'Ст.дверь'
                                : 'Окно';
                          children.push({
                            id: op.id,
                            kind: 'opening',
                            label: `${nm} ${idx + 1}`,
                            sub: `${op.widthMm} мм`,
                            x: pos?.x,
                            y: pos?.y,
                          });
                        });
                      } else if (layer.id === 'layer-rooms') {
                        rooms.forEach((rm) => {
                          children.push({
                            id: rm.id,
                            kind: 'room',
                            label: rm.name,
                            sub: rm.areaM2 ? `${rm.areaM2} м²` : undefined,
                            x: rm.x,
                            y: rm.y,
                          });
                        });
                      } else if (layer.id === 'layer-underlay') {
                        if (underlay) {
                          children.push({
                            id: 'underlay',
                            kind: 'underlay',
                            label: underlay.fileName || 'Подложка плана',
                            sub: `${underlay.widthMm} мм`,
                            x: underlay.offsetX + underlay.widthMm / 2,
                            y: underlay.offsetY + underlay.heightMm / 2,
                          });
                        }
                      } else {
                        items
                          .filter((it) => (it.layerId || 'layer-walls') === layer.id)
                          .forEach((it) => {
                            const tpl = resolveFloorplanTemplate(it.templateId);
                            children.push({
                              id: it.id,
                              kind: 'item',
                              label: it.label,
                              sub: tpl?.shortName,
                              x: it.x,
                              y: it.y,
                            });
                          });
                        routes
                          .filter((rt) => {
                            const dst = items.find((i) => i.id === rt.toItemId);
                            return (rt.layerId || dst?.layerId) === layer.id;
                          })
                          .forEach((rt) => {
                            const from = items.find((i) => i.id === rt.fromItemId);
                            const to = items.find((i) => i.id === rt.toItemId);
                            children.push({
                              id: rt.id,
                              kind: 'route',
                              label: `— ${rt.label}`,
                              sub: `${computeRouteLengthMeters(rt, items, ceilingHeightMm)} м`,
                              x: from && to ? (from.x + to.x) / 2 : undefined,
                              y: from && to ? (from.y + to.y) / 2 : undefined,
                            });
                          });
                      }
                    }

                    const canAcceptDrop =
                      !layer.locked &&
                      layer.id !== 'layer-rooms' &&
                      layer.id !== 'layer-underlay';

                    return (
                      <div
                        key={layer.id}
                        style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                        onDragOver={(e) => {
                          if (!canAcceptDrop || !layerDragItemRef.current) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverLayerId !== layer.id) setDragOverLayerId(layer.id);
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            if (dragOverLayerId === layer.id) setDragOverLayerId(null);
                          }
                        }}
                        onDrop={(e) => {
                          if (!canAcceptDrop) return;
                          const dragged = layerDragItemRef.current;
                          layerDragItemRef.current = null;
                          setDragOverLayerId(null);
                          if (!dragged) return;
                          e.preventDefault();
                          if (dragged.kind === 'item') {
                            updateItem(dragged.id, { layerId: layer.id });
                          } else {
                            updateRoute(dragged.id, { layerId: layer.id });
                          }
                          setExpandedLayers((prev) => ({ ...prev, [layer.id]: true }));
                          setToast(`«${dragged.label}» перенесён в слой «${layer.name}»`);
                        }}
                      >
                        <div
                          className={`fp-layer-row ${activeLayerId === layer.id ? 'active' : ''} ${!layer.visible ? 'hidden-layer' : ''} ${dragOverLayerId === layer.id ? 'drop-target' : ''}`}
                          style={{ cursor: 'pointer' }}
                          onClick={(e) => {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, input')) return;
                            setActiveLayer(layer.id);
                            setExpandedLayers((prev) => ({ ...prev, [layer.id]: !prev[layer.id] }));
                          }}
                        >
                          <button
                            type="button"
                            className="fp-layer-chevron-btn"
                            style={{ opacity: count > 0 ? 1 : 0.3 }}
                            onClick={() =>
                              setExpandedLayers((prev) => ({ ...prev, [layer.id]: !prev[layer.id] }))
                            }
                            title={isExpanded ? 'Свернуть содержимое слоя' : 'Раскрыть элементы слоя'}
                          >
                            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          </button>
                          <button
                            type="button"
                            className="fp-layer-icon-btn"
                            onClick={() => toggleLayerVisible(layer.id)}
                            title={layer.visible ? 'Скрыть слой (вместе с его трассами)' : 'Показать слой'}
                          >
                            {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                          </button>
                          <button
                            type="button"
                            className="fp-layer-icon-btn"
                            onClick={() => toggleLayerLocked(layer.id)}
                            title={layer.locked ? 'Разблокировать слой' : 'Заблокировать слой'}
                          >
                            {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                          </button>
                          <input
                            type="color"
                            value={layer.color}
                            onChange={(e) => setLayerColor(layer.id, e.target.value)}
                            style={{
                              width: 14,
                              height: 14,
                              padding: 0,
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                            title="Цвет слоя"
                          />
                          <span
                            className="fp-layer-name"
                            title={`${layer.name} (${count} эл.) — клик раскрывает список`}
                          >
                            {layer.name}
                          </span>
                          <span className="mono-badge" style={{ fontSize: 9.5, padding: '1px 4px' }}>
                            {count}
                          </span>
                          {!isBuiltIn && (
                            <button
                              type="button"
                              className="fp-layer-icon-btn"
                              onClick={() => removeLayer(layer.id)}
                              title="Удалить слой"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="fp-layer-children">
                            {children.length === 0 ? (
                              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', padding: '2px 4px' }}>
                                Слой пуст
                              </div>
                            ) : (
                              children.map((ch) => {
                                const isSel =
                                  ch.kind !== 'underlay' &&
                                  selectedKind === ch.kind &&
                                  selectedId === ch.id;
                                const isDraggableBetweenLayers =
                                  !layer.locked && (ch.kind === 'item' || ch.kind === 'route');
                                return (
                                  <div
                                    key={`${ch.kind}-${ch.id}`}
                                    className={`fp-layer-child-row ${isSel ? 'selected' : ''}`}
                                    draggable={isDraggableBetweenLayers}
                                    style={
                                      isDraggableBetweenLayers ? { cursor: 'grab' } : undefined
                                    }
                                    onDragStart={(e) => {
                                      if (!isDraggableBetweenLayers) return;
                                      layerDragItemRef.current = {
                                        kind: ch.kind as 'item' | 'route',
                                        id: ch.id,
                                        label: ch.label.replace(/^—\s*/, ''),
                                      };
                                      e.dataTransfer.effectAllowed = 'move';
                                      e.dataTransfer.setData('text/plain', ch.id);
                                    }}
                                    onDragEnd={() => {
                                      layerDragItemRef.current = null;
                                      setDragOverLayerId(null);
                                    }}
                                    onClick={() => {
                                      if (ch.kind !== 'underlay') {
                                        selectEntity(ch.kind, ch.id);
                                      }
                                    }}
                                    onDoubleClick={() => {
                                      if (ch.x !== undefined && ch.y !== undefined) {
                                        focusWorldPoint(ch.x, ch.y);
                                      }
                                    }}
                                    title={
                                      isDraggableBetweenLayers
                                        ? 'Клик — выделить · 2×ЛКМ — центрировать · перетащите на другой слой для переноса'
                                        : 'Клик — выделить · 2×ЛКМ — центрировать на плане'
                                    }
                                  >
                                    <span className="fp-layer-child-label">{ch.label}</span>
                                    {ch.sub && (
                                      <span
                                        style={{
                                          fontSize: 9.5,
                                          color: 'var(--text-muted)',
                                          fontFamily: 'var(--font-mono)',
                                          flexShrink: 0,
                                        }}
                                      >
                                        {ch.sub}
                                      </span>
                                    )}
                                    {!layer.locked && (
                                      <button
                                        type="button"
                                        className="fp-layer-child-del"
                                        title="Удалить элемент"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (ch.kind === 'wall') removeWall(ch.id);
                                          else if (ch.kind === 'opening') removeOpening(ch.id);
                                          else if (ch.kind === 'room') removeRoomLabel(ch.id);
                                          else if (ch.kind === 'item') removeItem(ch.id);
                                          else if (ch.kind === 'route') removeRoute(ch.id);
                                          else if (ch.kind === 'underlay') setUnderlay(null);
                                        }}
                                      >
                                        <Trash2 size={11} />
                                      </button>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add custom CAD layer */}
                <form
                  style={{ display: 'flex', gap: 4, marginTop: 2 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newLayerName.trim()) return;
                    addCustomLayer(newLayerName, newLayerColor);
                    setNewLayerName('');
                  }}
                >
                  <input
                    type="color"
                    value={newLayerColor}
                    onChange={(e) => setNewLayerColor(e.target.value)}
                    style={{ width: 26, height: 28, padding: 0, border: 'none', background: 'transparent' }}
                  />
                  <input
                    className="text-input"
                    style={{ flex: 1, minWidth: 0, padding: '4px 6px', fontSize: 11.5 }}
                    placeholder="Новый слой..."
                    value={newLayerName}
                    onChange={(e) => setNewLayerName(e.target.value)}
                  />
                  <button type="submit" className="icon-btn" title="Добавить слой">
                    <Plus size={13} />
                  </button>
                </form>
              </div>
            </div>
          </aside>
        );

        const fpCatalogPanel = (
          <aside className="left-panel">
            <div className="panel-scroll">
              <div className="fp-search-wrap">
                <Search size={13} className="fp-search-icon" />
                <input
                  className="fp-search-input"
                  placeholder="Поиск УГО / точки..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                />
              </div>

              {CAT_ORDER.map((cat) => {
                const list = filteredCatalog.filter((t) => t.category === cat);
                if (list.length === 0) return null;
                const isOpen = openCats[cat] || Boolean(catalogSearch.trim());
                // Preserve exact subcategory order inside each accordion
                const subOrder: string[] = [];
                const bySub = new Map<string, typeof list>();
                for (const tpl of list) {
                  const sub = tpl.subCategory || 'Прочее';
                  if (!bySub.has(sub)) {
                    subOrder.push(sub);
                    bySub.set(sub, []);
                  }
                  bySub.get(sub)!.push(tpl);
                }
                return (
                  <div key={cat} className="fp-cat-group">
                    <button
                      type="button"
                      className="fp-cat-group-head"
                      onClick={() => setOpenCats((p) => ({ ...p, [cat]: !p[cat] }))}
                    >
                      {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <span className="fp-cat-group-title">{FLOORPLAN_CATEGORY_LABELS[cat]}</span>
                      <span className="mono-badge">{list.length}</span>
                    </button>
                    {isOpen && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                        {subOrder.map((subName) => (
                          <div key={subName} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div className="fp-subcat-label">{subName}</div>
                            {bySub.get(subName)!.map((tpl) => {
                              const active =
                                activeTool === 'place' && placingTemplateId === tpl.id;
                              const subMeta = tpl.wifiSpec
                                ? `5G ${tpl.wifiSpec.tx5Dbm} дБм / ${tpl.wifiSpec.gain5Dbi} дБи`
                                : `h=${tpl.defaultHeightMm} мм${tpl.wallAttached ? ' · стена' : ''}`;
                              return (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  className={`fp-cat-card ${active ? 'active' : ''}`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData('application/rackforge-fp-tpl', tpl.id);
                                  }}
                                  onClick={() => {
                                    setWallStart(null);
                                    clearWallSnap();
                                    setTool('place', tpl.id);
                                  }}
                                  title={tpl.description}
                                >
                                  <FloorplanCatalogThumb
                                    kind={tpl.kind}
                                    accentColor={tpl.accentColor}
                                  />
                                  <div className="fp-cat-info">
                                    <span className="fp-cat-name">{tpl.shortName}</span>
                                    <span className="fp-cat-sub">{subMeta}</span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        );

        const fpGridPanel = (
          <aside className="left-panel">
            <div className="panel-scroll">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="form-section">
                  <div className="section-label">Шаг сетки привязки (до 1 мм)</div>
                  <div className="fp-grid-pills">
                    {GRID_PRESETS_MM.map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        className={`fp-grid-pill ${gridMm === mm ? 'active' : ''}`}
                        onClick={() => setGridMm(mm)}
                      >
                        {mm} мм
                      </button>
                    ))}
                  </div>
                  <label className="field-label" style={{ marginTop: 4 }}>
                    Точный шаг (1–2000 мм)
                    <input
                      type="number"
                      className="text-input"
                      min={1}
                      max={2000}
                      step={1}
                      value={gridMm}
                      onChange={(e) => setGridMm(Number(e.target.value) || 1)}
                    />
                  </label>
                </div>

                <div className="form-section">
                  <div className="section-label">Трассировка и стены</div>
                  <label
                    className="check-row"
                    title="По умолчанию все трассы идут строго под 90° (ПУЭ / СП 256). Включите для прямых линий."
                  >
                    <input
                      type="checkbox"
                      checked={allowDirectRoutes}
                      onChange={(e) => setAllowDirectRoutes(e.target.checked)}
                    />
                    <span>Пускать линии напрямую</span>
                  </label>
                  <label className="field-label">
                    Толщина линий трасс ({routeStrokeMm} мм)
                    <input
                      type="range"
                      min={6}
                      max={36}
                      step={2}
                      value={routeStrokeMm}
                      onChange={(e) => setRouteStrokeMm(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-label">
                    Высота потолков (мм)
                    <input
                      type="number"
                      className="text-input"
                      min={2000}
                      max={8000}
                      step={100}
                      value={ceilingHeightMm}
                      onChange={(e) => setCeilingHeightMm(Number(e.target.value) || 2800)}
                    />
                  </label>
                  <label className="field-label">
                    Толщина стены (мм)
                    <input
                      type="number"
                      className="text-input"
                      min={10}
                      max={2000}
                      step={10}
                      value={wallThicknessMm}
                      onChange={(e) =>
                        setWallSettings(
                          Math.max(10, Math.min(2000, Number(e.target.value) || 150)),
                          wallMaterial
                        )
                      }
                    />
                  </label>
                  <label className="field-label">
                    Материал (ГОСТ 2.306)
                    <select
                      className="select-input"
                      value={wallMaterial}
                      onChange={(e) => {
                        const mat = e.target.value as WallMaterial;
                        const nextThick =
                          mat === 'glass'
                            ? 30
                            : wallThicknessMm < 60
                              ? 150
                              : wallThicknessMm;
                        setWallSettings(nextThick, mat);
                      }}
                    >
                      <option value="concrete">Бетон / ЖБ (несущая)</option>
                      <option value="brick">Кирпич (штриховка 45°)</option>
                      <option value="drywall">Гипсокартон (ГКЛ)</option>
                      <option value="glass">Стеклянная перегородка</option>
                    </select>
                  </label>
                </div>

                <div className="form-section">
                  <div className="section-label">Новая колонна</div>
                  <div className="segmented" style={{ marginBottom: 6 }}>
                    <button
                      type="button"
                      className={`seg-btn ${columnShape === 'rect' ? 'active' : ''}`}
                      onClick={() =>
                        setColumnSettings('rect', columnWidthMm, columnDepthMm, columnMaterial)
                      }
                    >
                      Прямоугольная
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${columnShape === 'round' ? 'active' : ''}`}
                      onClick={() =>
                        setColumnSettings('round', columnWidthMm, columnWidthMm, columnMaterial)
                      }
                    >
                      Круглая
                    </button>
                  </div>
                  {columnShape === 'round' ? (
                    <label className="field-label">
                      Диаметр (мм)
                      <input
                        type="number"
                        className="text-input"
                        min={150}
                        max={3000}
                        step={50}
                        value={columnWidthMm}
                        onChange={(e) => {
                          const d = Number(e.target.value) || 500;
                          setColumnSettings('round', d, d, columnMaterial);
                        }}
                      />
                    </label>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <label className="field-label">
                        Ширина (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={150}
                          max={3000}
                          step={50}
                          value={columnWidthMm}
                          onChange={(e) =>
                            setColumnSettings(
                              'rect',
                              Number(e.target.value) || 500,
                              columnDepthMm,
                              columnMaterial
                            )
                          }
                        />
                      </label>
                      <label className="field-label">
                        Глубина (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={150}
                          max={3000}
                          step={50}
                          value={columnDepthMm}
                          onChange={(e) =>
                            setColumnSettings(
                              'rect',
                              columnWidthMm,
                              Number(e.target.value) || 500,
                              columnMaterial
                            )
                          }
                        />
                      </label>
                    </div>
                  )}
                  <label className="field-label">
                    Материал колонны
                    <select
                      className="select-input"
                      value={columnMaterial}
                      onChange={(e) =>
                        setColumnSettings(
                          columnShape,
                          columnWidthMm,
                          columnDepthMm,
                          e.target.value as ColumnMaterial
                        )
                      }
                    >
                      <option value="concrete">Бетон / ЖБ (несущая)</option>
                      <option value="brick">Кирпич (кладка)</option>
                    </select>
                  </label>
                </div>

                <div className="form-section">
                  <div className="section-label">Физика Wi-Fi и камеры</div>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={showWifiHeatmap}
                      onChange={(e) => setShowWifiHeatmap(e.target.checked)}
                    />
                    <Wifi size={12} />
                    Теплокарта Wi-Fi (стены)
                  </label>
                  {showWifiHeatmap && (
                    <label className="field-label">
                      Диапазон эмуляции
                      <select
                        className="select-input"
                        value={wifiBand}
                        onChange={(e) => setWifiBand(e.target.value as WifiBand)}
                      >
                        <option value="5ghz">5 ГГц (высокая скорость)</option>
                        <option value="2.4ghz">2.4 ГГц (дальнее покрытие)</option>
                      </select>
                    </label>
                  )}
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={showWifiCoverage}
                      onChange={(e) => setShowWifiCoverage(e.target.checked)}
                    />
                    <Wifi size={12} />
                    Круги радиуса AP
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={showCamFov}
                      onChange={(e) => setShowCamFov(e.target.checked)}
                    />
                    <Eye size={12} />
                    Обзоры камер (учёт стен)
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={showDimensions}
                      onChange={(e) => setShowDimensions(e.target.checked)}
                    />
                    <Ruler size={12} />
                    Размеры СПДС (мм)
                  </label>
                </div>

                <div className="form-section">
                  <div className="section-label">Подложка (PNG / JPG)</div>
                  <button
                    type="button"
                    className="secondary-btn full"
                    onClick={() => underlayInputRef.current?.click()}
                  >
                    <Upload size={13} />
                    {underlay ? 'Заменить' : 'Загрузить план'}
                  </button>
                  {underlay && (
                    <>
                      <label className="field-label">
                        Ширина (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={1000}
                          max={60000}
                          step={500}
                          value={underlay.widthMm}
                          onChange={(e) => {
                            const w = Math.max(1000, Number(e.target.value) || 12000);
                            const ratio = underlay.heightMm / Math.max(1, underlay.widthMm);
                            updateUnderlay({ widthMm: w, heightMm: Math.round(w * ratio) });
                          }}
                        />
                      </label>
                      <label className="field-label">
                        Прозрачность ({Math.round(underlay.opacity * 100)}%)
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={underlay.opacity}
                          onChange={(e) => updateUnderlay({ opacity: Number(e.target.value) })}
                        />
                      </label>
                      <button
                        type="button"
                        className="danger-btn full"
                        onClick={() => setUnderlay(null)}
                      >
                        <Trash2 size={12} />
                        Убрать подложку
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </aside>
        );

        const fpCablesPanel = (
          <aside className="left-panel">
            <div className="panel-scroll">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="tool-btn primary" style={{ flex: 1 }} onClick={autoRouteAll}>
                    <Sparkles size={13} />
                    СНиП Авто
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setNormsModalOpen(true)}
                    title="Справочник норм ПУЭ / СП 256 / TIA"
                  >
                    <BookOpen size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={clearRoutes}
                    disabled={routes.length === 0}
                    title="Очистить трассы"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <label className="check-row" style={{ fontSize: 11 }}>
                  <input
                    type="checkbox"
                    checked={allowDirectRoutes}
                    onChange={(e) => setAllowDirectRoutes(e.target.checked)}
                  />
                  <span>Пускать линии напрямую</span>
                </label>

                <label
                  className="check-row"
                  style={{ fontSize: 11 }}
                  title="Эконом-монтаж: 1 кабель UTP (8 жил) расщепляется на 2 порта 2×RJ-45 по 100 Мбит/с (4+4 жилы T568B)"
                >
                  <input
                    type="checkbox"
                    checked={economySplit100M}
                    onChange={(e) => setEconomySplit100M(e.target.checked)}
                  />
                  <span>Эконом 2×100М (1 UTP на 2×RJ-45)</span>
                </label>

                {economySavings.splitCount > 0 && (
                  <div
                    style={{
                      fontSize: 10.5,
                      padding: '5px 7px',
                      borderRadius: 6,
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(16, 185, 129, 0.35)',
                      color: '#10b981',
                      lineHeight: 1.35,
                    }}
                  >
                    Сплит 4+4ж: <strong>{economySavings.splitCount}</strong> линий · экономия{' '}
                    <strong>~{economySavings.savedMeters} м</strong> UTP
                  </div>
                )}

                <button
                  type="button"
                  className="secondary-btn full"
                  onClick={() => openSettingsModal('cables', 'floorplan')}
                  title="Настроить цвета кабелей по типам устройств и добавить кастомные устройства"
                >
                  <Palette size={13} />
                  Палитра кабелей и свои устройства
                </button>

                <label className="field-label">
                  Толщина линий ({routeStrokeMm} мм)
                  <input
                    type="range"
                    min={6}
                    max={36}
                    step={2}
                    value={routeStrokeMm}
                    onChange={(e) => setRouteStrokeMm(Number(e.target.value))}
                  />
                </label>

                <div className="form-section">
                  <div className="section-label">Ведомость (+опуски +15%)</div>
                  {cableSummary.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Нет трасс. Нажмите «СНиП Авто» или рисуйте вручную от УГО до УГО.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {(
                        [
                          ['elec', 'Электрика', '#dc2626', powerSummary],
                          ['lv', 'Слаботочка', '#0284c7', lowVoltSummary],
                        ] as const
                      ).map(([secKey, secTitle, secColor, rows]) => {
                        if (rows.length === 0) return null;
                        const secTotal = Number(
                          rows.reduce((acc, r) => acc + r.totalMeters, 0).toFixed(1)
                        );
                        const secOpen = Boolean(openSummaryGroups[secKey]);
                        return (
                          <div key={secKey} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <button
                              type="button"
                              className="fp-cat-group-head"
                              onClick={() =>
                                setOpenSummaryGroups((p) => ({ ...p, [secKey]: !secOpen }))
                              }
                            >
                              {secOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              <span
                                className="fp-cat-group-dot"
                                style={{ background: secColor }}
                              />
                              <span className="fp-cat-group-title">{secTitle}</span>
                              <span className="mono-badge" style={{ fontSize: 9.5, whiteSpace: 'nowrap' }}>
                                {secTotal} м
                              </span>
                            </button>
                            {secOpen && (
                              <table className="fp-summary-table">
                                <tbody>
                                  {rows.map((row) => (
                                    <tr key={`${row.cableType}-${row.cableSpec}`}>
                                      <td>
                                        <span
                                          style={{
                                            display: 'inline-block',
                                            width: 7,
                                            height: 7,
                                            borderRadius: '50%',
                                            background: CABLE_TYPE_META[row.cableType].color,
                                            marginRight: 4,
                                          }}
                                        />
                                        {row.cableSpec} ({row.linesCount})
                                        {row.hasUtpOver90m && (
                                          <div style={{ color: '#ef4444', fontSize: 10, display: 'flex', alignItems: 'center', gap: 3 }}>
                                            <AlertTriangle size={10} /> &gt;90м (TIA-568!)
                                          </div>
                                        )}
                                      </td>
                                      <td
                                        style={{
                                          textAlign: 'right',
                                          fontFamily: 'var(--font-mono)',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        <strong>{row.totalMeters} м</strong>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="form-section">
                  <div className="section-label">Трассы по системам и комнатам ({routes.length})</div>
                  {routes.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Трасс пока нет</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {routeDomainGroups.map((dom) => {
                        const domOpen = openRouteGroups[dom.key] ?? true;
                        return (
                          <div key={dom.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <button
                              type="button"
                              className="fp-cat-group-head"
                              onClick={() =>
                                setOpenRouteGroups((p) => ({ ...p, [dom.key]: !domOpen }))
                              }
                            >
                              {domOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              <span
                                className="fp-cat-group-dot"
                                style={{ background: dom.accent }}
                              />
                              <span className="fp-cat-group-title">{dom.title}</span>
                              <span className="mono-badge" style={{ fontSize: 9.5, whiteSpace: 'nowrap' }}>
                                {dom.totalCount} · {dom.totalM}м
                              </span>
                            </button>

                            {domOpen && (
                              <div className="fp-layer-children" style={{ paddingLeft: 10, marginLeft: 6 }}>
                                {dom.subgroups.length === 0 ? (
                                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', padding: '2px 4px' }}>
                                    Нет линий
                                  </div>
                                ) : (
                                  dom.subgroups.map((sg) => {
                                    const sgKey = `${dom.key}:${sg.roomKey}`;
                                    const sgOpen = openRouteGroups[sgKey] ?? true;
                                    return (
                                      <div key={sgKey} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                        <button
                                          type="button"
                                          className="fp-layer-child-row"
                                          style={{
                                            fontWeight: 600,
                                            color: 'var(--text-primary)',
                                            padding: '4px 5px',
                                          }}
                                          onClick={() => {
                                            setOpenRouteGroups((p) => ({ ...p, [sgKey]: !sgOpen }));
                                            if (sg.roomId) selectEntity('room', sg.roomId);
                                          }}
                                          title="Клик — свернуть/раскрыть и подсветить помещение на плане"
                                        >
                                          {sgOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                                          <span className="fp-layer-child-label">{sg.roomName}</span>
                                          <span
                                            style={{
                                              fontSize: 9.5,
                                              fontFamily: 'var(--font-mono)',
                                              color: 'var(--text-muted)',
                                            }}
                                          >
                                            {sg.entries.length} · {sg.totalM}м
                                          </span>
                                        </button>

                                        {sgOpen && (
                                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 12 }}>
                                            {sg.entries.map(({ route: rt, lenM, midX, midY }) => {
                                              const isSel = selectedKind === 'route' && selectedId === rt.id;
                                              return (
                                                <button
                                                  key={rt.id}
                                                  type="button"
                                                  className={`fp-cat-card ${isSel ? 'active' : ''}`}
                                                  style={{ padding: '4px 6px' }}
                                                  onClick={() => selectEntity('route', rt.id)}
                                                  onDoubleClick={() => {
                                                    if (midX !== undefined && midY !== undefined) {
                                                      focusWorldPoint(midX, midY);
                                                    }
                                                  }}
                                                  title="Клик — выделить трассу · 2×ЛКМ — центрировать"
                                                >
                                                  <span
                                                    style={{
                                                      width: 6,
                                                      height: 6,
                                                      borderRadius: '50%',
                                                      background: CABLE_TYPE_META[rt.cableType].color,
                                                      flexShrink: 0,
                                                    }}
                                                  />
                                                  <div className="fp-cat-info">
                                                    <span className="fp-cat-name" style={{ fontSize: 10.5 }}>
                                                      {rt.label}
                                                    </span>
                                                  </div>
                                                  <span className="mono-badge" style={{ fontSize: 9.5 }}>
                                                    {lenM}м
                                                  </span>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </aside>
        );

        const fpCenterViewport = (
          <section
            className="fp-canvas-wrap"
            style={{ background: effectiveBgColor }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/rackforge-fp-tpl')) {
                e.preventDefault();
              }
            }}
            onDrop={handleCanvasDrop}
            onContextMenu={(e) => {
              e.preventDefault();
              const st = rmbStartRef.current;
              rmbStartRef.current = null;
              if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
              const worldPt = clientToWorld(e.clientX, e.clientY);

              // 1. Check visible equipment items
              let hitItem: FloorplanItem | null = null;
              let bestItemDist = Infinity;
              for (const it of visibleItems) {
                const rad = Math.max(190, Math.max(it.widthMm, it.depthMm) * 0.55);
                const d = Math.hypot(worldPt.x - it.x, worldPt.y - it.y);
                if (d <= rad && d < bestItemDist) {
                  bestItemDist = d;
                  hitItem = it;
                }
              }
              if (hitItem) {
                selectEntity('item', hitItem.id);
                setPanelCtxMenu(null);
                setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'item', id: hitItem.id });
                return;
              }

              // 2. Check visible cable routes (point-to-segment distance <= 140 mm)
              let hitRouteId: string | null = null;
              let bestRouteDist = 140;
              for (const rt of routes) {
                const dst = items.find((i) => i.id === rt.toItemId);
                if (!isLayerVisible(rt.layerId || dst?.layerId)) continue;
                const pts = getRouteFullPoints(rt, items);
                for (let i = 1; i < pts.length; i++) {
                  const a = pts[i - 1];
                  const b = pts[i];
                  const dx = b.x - a.x;
                  const dy = b.y - a.y;
                  const lenSq = dx * dx + dy * dy || 1;
                  const t = Math.max(0, Math.min(1, ((worldPt.x - a.x) * dx + (worldPt.y - a.y) * dy) / lenSq));
                  const d = Math.hypot(worldPt.x - (a.x + t * dx), worldPt.y - (a.y + t * dy));
                  if (d < bestRouteDist) {
                    bestRouteDist = d;
                    hitRouteId = rt.id;
                  }
                }
              }
              if (hitRouteId) {
                selectEntity('route', hitRouteId);
                setPanelCtxMenu(null);
                setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'route', id: hitRouteId });
                return;
              }

              // 3. Check room label anchor
              if (roomsVisible) {
                let hitRoomId: string | null = null;
                let bestRmDist = 380;
                for (const rm of rooms) {
                  const d = Math.hypot(worldPt.x - rm.x, worldPt.y - rm.y);
                  if (d < bestRmDist) {
                    bestRmDist = d;
                    hitRoomId = rm.id;
                  }
                }
                if (hitRoomId) {
                  selectEntity('room', hitRoomId);
                  setPanelCtxMenu(null);
                  setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'room', id: hitRoomId });
                  return;
                }
              }

              // 3.4 Check openings (doors & windows) before walls/columns
              if (wallsVisible) {
                let hitOpId: string | null = null;
                let bestOpDist = Infinity;
                for (const op of openings) {
                  const hostW = walls.find((w) => w.id === op.wallId);
                  if (!hostW) continue;
                  const sample = sampleWallAtOffset(hostW, op.offsetMm);
                  const d = Math.hypot(worldPt.x - sample.x, worldPt.y - sample.y);
                  if (d <= Math.max(op.widthMm * 0.55, 320) && d < bestOpDist) {
                    bestOpDist = d;
                    hitOpId = op.id;
                  }
                }
                if (hitOpId) {
                  selectEntity('opening', hitOpId);
                  setPanelCtxMenu(null);
                  setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'opening', id: hitOpId });
                  return;
                }
              }

              // 3.5 Check columns (before walls so columns overlapping wall joints are hit cleanly)
              if (wallsVisible) {
                let hitColId: string | null = null;
                let bestColDist = Infinity;
                for (const col of columns) {
                  let inside = false;
                  if (col.shape === 'round') {
                    inside = Math.hypot(worldPt.x - col.x, worldPt.y - col.y) <= col.widthMm * 0.5 + 45;
                  } else {
                    const rad = (-(col.rotationDeg || 0) * Math.PI) / 180;
                    const dx = worldPt.x - col.x;
                    const dy = worldPt.y - col.y;
                    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
                    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
                    inside = Math.abs(lx) <= col.widthMm * 0.5 + 45 && Math.abs(ly) <= col.depthMm * 0.5 + 45;
                  }
                  if (inside) {
                    const d = Math.hypot(worldPt.x - col.x, worldPt.y - col.y);
                    if (d < bestColDist) {
                      bestColDist = d;
                      hitColId = col.id;
                    }
                  }
                }
                if (hitColId) {
                  selectEntity('column', hitColId);
                  setPanelCtxMenu(null);
                  setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'column', id: hitColId });
                  return;
                }
              }

              // 4. Check walls
              if (wallsVisible) {
                let hitWallId: string | null = null;
                let bestWallDist = Infinity;
                for (const w of walls) {
                  const pr = projectPointOnWall(worldPt.x, worldPt.y, w);
                  const maxD = w.thicknessMm / 2 + 75;
                  if (pr.dist <= maxD && pr.dist < bestWallDist) {
                    bestWallDist = pr.dist;
                    hitWallId = w.id;
                  }
                }
                if (hitWallId) {
                  selectEntity('wall', hitWallId);
                  setPanelCtxMenu(null);
                  setEntityCtxMenu({ x: e.clientX, y: e.clientY, worldPt, kind: 'wall', id: hitWallId });
                  return;
                }
              }

              // 5. Empty canvas background -> workspace background context menu
              setEntityCtxMenu(null);
              setPanelCtxMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            {statusToast && <div className="fp-toast">{statusToast}</div>}

            <div className="fp-hud-top">
              {/* Strictly 2 buttons: УГО and 2D */}
              <div
                className="segmented"
                style={{
                  background: 'var(--bg-panel)',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.22)',
                  whiteSpace: 'nowrap',
                }}
                title="Режим отображения: УГО (ГОСТ по умолчанию) или 2D-силуэты в масштабе"
              >
                {(
                  [
                    ['ugo', 'УГО'],
                    ['2d', '2D'],
                  ] as [FloorplanDisplayMode, string][]
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    className={`seg-btn ${displayMode === m ? 'active' : ''}`}
                    style={{ padding: '4px 11px', fontSize: 11.5, whiteSpace: 'nowrap' }}
                    onClick={() => setDisplayMode(m)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Wi-Fi RF Heatmap Quick Toggle + Band Switch (5 GHz / 2.4 GHz) */}
              {wifiRadios.length > 0 && (
                <div
                  className="segmented"
                  style={{
                    background: 'var(--bg-panel)',
                    boxShadow: '0 4px 14px rgba(0,0,0,0.22)',
                    whiteSpace: 'nowrap',
                  }}
                  title="Эмуляция Wi-Fi покрытия с учётом затухания стен (бетон/кирпич/ГКЛ/стекло)"
                >
                  <button
                    type="button"
                    className={`seg-btn ${showWifiHeatmap ? 'active' : ''}`}
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={() => setShowWifiHeatmap(!showWifiHeatmap)}
                  >
                    <Wifi size={12} />
                    RF
                  </button>
                  {showWifiHeatmap && (
                    <>
                      <button
                        type="button"
                        className={`seg-btn ${wifiBand === '5ghz' ? 'active' : ''}`}
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        onClick={() => setWifiBand('5ghz')}
                      >
                        5 ГГц
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${wifiBand === '2.4ghz' ? 'active' : ''}`}
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        onClick={() => setWifiBand('2.4ghz')}
                      >
                        2.4 ГГц
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="fp-hud-pill">
                <Layers size={13} />
                <span>
                  {activeTool === 'wall'
                    ? wallStart
                      ? 'Стена: клик — угол · Esc — завершить'
                      : 'Стена: клик для старта (привязка 90°/45°)'
                    : activeTool === 'arc-wall'
                      ? wallStart
                        ? 'Дуга: клик второй точки стены'
                        : 'Радиальная стена: клик старта → клик конца → тяните ручку выгиба'
                      : activeTool === 'column'
                        ? `Колонна (${columnShape === 'round' ? `Ø${columnWidthMm}` : `${columnWidthMm}×${columnDepthMm}`} мм): клик — установить · ${getHotkeyLabel('rotate90', hotkeyOverrides)} — поворот 45°`
                        : activeTool === 'door'
                        ? 'Дверь: клик по стене'
                        : activeTool === 'glass-door'
                          ? 'Стеклянная дверь: клик по стене (прозрачна для камер)'
                          : activeTool === 'window'
                            ? 'Окно: клик по стене (прозрачно для камер)'
                            : activeTool === 'arch'
                              ? 'Пустой проём / арка: клик по стене (0 дБ RF, свободный обзор)'
                              : activeTool === 'room'
                              ? 'Комната: клик внутри помещения'
                              : activeTool === 'route'
                                ? pendingRouteFromId
                                  ? `Трасса (${allowDirectRoutes ? 'прямая' : '90°'}): клик целевого УГО`
                                  : `Трасса (${allowDirectRoutes ? 'прямая' : '90°'}): клик стартового УГО`
                                : activeTool === 'place' && placingTpl
                                  ? `${placingTpl.shortName} · ${getHotkeyLabel('rotate90', hotkeyOverrides)} — поворот · у стены 0.2с = привязка`
                                  : buildViewportMouseHint('2d-floorplan', mouseConfig, hotkeyOverrides)}
                </span>
              </div>
            </div>

            <svg
              ref={svgRef}
              className="fp-svg"
              viewBox={`${cam.x} ${cam.y} ${cam.w} ${cam.h}`}
              style={{
                cursor:
                  activeTool === 'wall' ||
                    activeTool === 'arc-wall' ||
                    activeTool === 'column' ||
                    activeTool === 'place' ||
                    activeTool === 'door' ||
                    activeTool === 'glass-door' ||
                    activeTool === 'window' ||
                    activeTool === 'arch'
                    ? 'crosshair'
                    : 'default',
              }}
              onMouseDown={handleSvgMouseDown}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={handleSvgMouseUp}
            >
              <defs>
                {/* Ultra-thin AutoCAD grid: ONLY 1000×1000 mm at normal zoom; 100 / 10 / 1 mm at high/max zoom */}
                <pattern id="fp-grid-1000" width={1000} height={1000} patternUnits="userSpaceOnUse">
                  <path
                    d="M 1000 0 L 0 0 0 1000"
                    fill="none"
                    stroke={gridStrokeMajor}
                    strokeWidth={0.75}
                    vectorEffect="non-scaling-stroke"
                  />
                </pattern>
                <pattern id="fp-grid-100" width={100} height={100} patternUnits="userSpaceOnUse">
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke={gridStrokeMinor}
                    strokeWidth={0.5}
                    vectorEffect="non-scaling-stroke"
                  />
                </pattern>
                <pattern id="fp-grid-10" width={10} height={10} patternUnits="userSpaceOnUse">
                  <path
                    d="M 10 0 L 0 0 0 10"
                    fill="none"
                    stroke={gridStrokeMinor}
                    strokeWidth={0.42}
                    vectorEffect="non-scaling-stroke"
                  />
                </pattern>
                <pattern id="fp-grid-1" width={1} height={1} patternUnits="userSpaceOnUse">
                  <path
                    d="M 1 0 L 0 0 0 1"
                    fill="none"
                    stroke={gridStrokeMinor}
                    strokeWidth={0.35}
                    vectorEffect="non-scaling-stroke"
                  />
                </pattern>

                {/* GOST 2.306 Architectural Wall Hatch Patterns (incl. Glass Partitions) */}
                <pattern id="gost-hatch-brick" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="120" height="120" fill={isLight ? '#f8fafc' : '#1e293b'} />
                  <line x1="0" y1="0" x2="0" y2="120" stroke={isLight ? '#9a5833' : '#d97706'} strokeWidth="18" strokeOpacity="0.65" />
                </pattern>
                <pattern id="gost-hatch-concrete" width="110" height="110" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="110" height="110" fill={isLight ? '#e2e8f0' : '#263244'} />
                  <line x1="0" y1="0" x2="0" y2="110" stroke={wallOutlineStroke} strokeWidth="14" strokeOpacity="0.45" />
                  <line x1="0" y1="0" x2="110" y2="0" stroke={wallOutlineStroke} strokeWidth="10" strokeOpacity="0.28" />
                </pattern>
                <pattern id="gost-hatch-drywall" width="80" height="80" patternUnits="userSpaceOnUse">
                  <rect width="80" height="80" fill={isLight ? '#f1f5f9' : '#1e293b'} />
                </pattern>
                <pattern id="gost-hatch-glass" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="120" height="120" fill="#38bdf8" fillOpacity={isLight ? 0.24 : 0.28} />
                  <line x1="0" y1="0" x2="0" y2="120" stroke="#7dd3fc" strokeWidth="10" strokeOpacity="0.6" />
                </pattern>
              </defs>

              {/* Ultra-thin progressive AutoCAD grid */}
              <rect
                x={cam.x - 4000}
                y={cam.y - 4000}
                width={cam.w + 8000}
                height={cam.h + 8000}
                fill="url(#fp-grid-1000)"
              />
              {cam.w <= 2400 && (
                <rect
                  x={cam.x - 500}
                  y={cam.y - 500}
                  width={cam.w + 1000}
                  height={cam.h + 1000}
                  fill="url(#fp-grid-100)"
                  pointerEvents="none"
                />
              )}
              {cam.w <= 560 && (
                <rect
                  x={cam.x - 100}
                  y={cam.y - 100}
                  width={cam.w + 200}
                  height={cam.h + 200}
                  fill="url(#fp-grid-10)"
                  pointerEvents="none"
                />
              )}
              {cam.w <= 150 && (
                <rect
                  x={cam.x - 20}
                  y={cam.y - 20}
                  width={cam.w + 40}
                  height={cam.h + 40}
                  fill="url(#fp-grid-1)"
                  pointerEvents="none"
                />
              )}

              {/* Physical Wi-Fi RF Heatmap Overlay (FSPL + real wall material attenuation) */}
              {wifiHeatmap && (
                <image
                  href={wifiHeatmap.dataUrl}
                  x={wifiHeatmap.x}
                  y={wifiHeatmap.y}
                  width={wifiHeatmap.width}
                  height={wifiHeatmap.height}
                  preserveAspectRatio="none"
                  pointerEvents="none"
                />
              )}

              {/* AutoCAD UCS Origin Axes (0,0) */}
              <g pointerEvents="none" opacity={0.65}>
                <line x1={0} y1={0} x2={750} y2={0} stroke="#ef4444" strokeWidth={Math.max(18, cam.w * 0.002)} />
                <line x1={0} y1={0} x2={0} y2={750} stroke="#22c55e" strokeWidth={Math.max(18, cam.w * 0.002)} />
                <rect x={-45} y={-45} width={90} height={90} fill="none" stroke={dimStroke} strokeWidth={18} />
                <text x={820} y={55} fontSize={160} fontWeight={700} fill="#ef4444">X</text>
                <text x={-40} y={920} fontSize={160} fontWeight={700} fill="#22c55e">Y</text>
              </g>

              {/* Optional raster underlay */}
              {underlay && underlay.visible && underlayVisible && (
                <image
                  href={underlay.dataUrl}
                  x={underlay.offsetX}
                  y={underlay.offsetY}
                  width={underlay.widthMm}
                  height={underlay.heightMm}
                  opacity={underlay.opacity}
                  preserveAspectRatio="none"
                  pointerEvents="none"
                />
              )}

              {/* Selected Room Soft Yellow Highlight Fill (under walls/items) */}
              {roomsVisible && selectedRoom && (() => {
                const poly =
                  selectedRoom.polygon && selectedRoom.polygon.length >= 3
                    ? selectedRoom.polygon
                    : autoDetectRoomPolygon(selectedRoom.x, selectedRoom.y, walls);
                const ptsStr = poly.map((p) => `${p.x},${p.y}`).join(' ');
                return (
                  <polygon
                    points={ptsStr}
                    fill="#facc15"
                    fillOpacity={0.22}
                    stroke="#eab308"
                    strokeWidth={2}
                    strokeDasharray="8 5"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                );
              })()}

              {/* Room labels */}
              {roomsVisible &&
                rooms.map((rm) => {
                  const isSel = selectedKind === 'room' && selectedId === rm.id;
                  return (
                    <g
                      key={rm.id}
                      transform={`translate(${rm.x}, ${rm.y})`}
                      style={{ cursor: isLayerLocked('layer-rooms') ? 'default' : 'pointer' }}
                      onMouseDown={(e) => {
                        if (isLayerLocked('layer-rooms')) return;
                        e.stopPropagation();
                        selectEntity('room', rm.id);
                      }}
                    >
                      <text
                        textAnchor="middle"
                        fontSize={220}
                        fontWeight={700}
                        fill={isSel ? '#3b82f6' : dimStroke}
                        fillOpacity={0.85}
                      >
                        {rm.name}
                      </text>
                      {rm.areaM2 !== undefined && rm.areaM2 > 0 && (
                        <g transform="translate(0, 220)">
                          <rect
                            x={-280}
                            y={-150}
                            width={560}
                            height={210}
                            rx={20}
                            fill={effectiveBgColor}
                            fillOpacity={0.75}
                            stroke={dimStroke}
                            strokeWidth={14}
                          />
                          <text y={8} textAnchor="middle" fontSize={155} fontWeight={600} fill={dimStroke}>
                            {rm.areaM2.toFixed(1)} м²
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

              {/* GOST 2.306 Monolithic Architectural Walls: memoized batched Pass 1 (outlines) -> Pass 2 (hatches) -> Pass 2.5 (seams) */}
              {wallsBatchedVisualLayer}

              {/* Pass 3: Interactive hit-targets & LOD SPDS dimensions (from O(1) cached wall geometry) */}
              {wallsVisible &&
                wallsRenderCache.entries.map((entry) => {
                  const w = entry.wall;
                  const isSel = selectedKind === 'wall' && selectedId === w.id;
                  const { chordLen, arcLenMm, isCurved, normAng, mid, polygonPath } = entry;
                  const dimOff = -(w.thicknessMm / 2 + 260);
                  const showThisDim =
                    showDimensions && roomsVisible && (isSel || chordLen >= minDimChordMm);

                  return (
                    <g
                      key={w.id}
                      style={{
                        cursor:
                          activeTool === 'select' && !isLayerLocked('layer-walls')
                            ? 'pointer'
                            : 'inherit',
                      }}
                      onMouseDown={(e) => {
                        if (activeTool !== 'select' || isLayerLocked('layer-walls')) return;
                        e.stopPropagation();
                        selectEntity('wall', w.id);
                      }}
                    >
                      {/* Transparent hit target (selection outline & handles render in top-most SVG priority layer!) */}
                      <path d={polygonPath} fill="transparent" stroke="none" />

                      {/* SPDS / GOST Dimension Line with 45° Architectural Ticks (LOD hides tiny illegible labels at far zoom) */}
                      {showThisDim && !isCurved && (
                        <g
                          transform={`translate(${(w.x1 + w.x2) / 2}, ${(w.y1 + w.y2) / 2}) rotate(${normAng})`}
                          stroke={isSel ? '#3b82f6' : dimStroke}
                          pointerEvents="none"
                        >
                          <line x1={-chordLen / 2} y1={-w.thicknessMm / 2 - 40} x2={-chordLen / 2} y2={dimOff - 65} strokeWidth={12} />
                          <line x1={chordLen / 2} y1={-w.thicknessMm / 2 - 40} x2={chordLen / 2} y2={dimOff - 65} strokeWidth={12} />
                          <line x1={-chordLen / 2 - 40} y1={dimOff} x2={chordLen / 2 + 40} y2={dimOff} strokeWidth={14} />
                          <line x1={-chordLen / 2 - 50} y1={dimOff + 50} x2={-chordLen / 2 + 50} y2={dimOff - 50} strokeWidth={24} />
                          <line x1={chordLen / 2 - 50} y1={dimOff + 50} x2={chordLen / 2 + 50} y2={dimOff - 50} strokeWidth={24} />
                          <text
                            y={dimOff - 50}
                            textAnchor="middle"
                            fontSize={150}
                            fontWeight={600}
                            stroke="none"
                            fill={isSel ? '#3b82f6' : dimStroke}
                          >
                            {Math.round(arcLenMm)}
                          </text>
                        </g>
                      )}

                      {showThisDim && isCurved && (
                        <text
                          x={mid.x}
                          y={mid.y - w.thicknessMm / 2 - 140}
                          textAnchor="middle"
                          fontSize={145}
                          fontWeight={600}
                          fill={isSel ? '#3b82f6' : dimStroke}
                          pointerEvents="none"
                        >
                          ⌒ {Math.round(arcLenMm)} мм
                        </text>
                      )}
                    </g>
                  );
                })}

              {/* Structural Columns (GOST 2.306 Concrete/Brick, Rect & Round — independent from wall miters) */}
              {wallsVisible &&
                columns.map((col) => {
                  const isSel = selectedKind === 'column' && selectedId === col.id;
                  const hatchId =
                    col.material === 'brick'
                      ? 'url(#gost-hatch-brick)'
                      : 'url(#gost-hatch-concrete)';
                  const locked = isLayerLocked('layer-walls');
                  const dimLabel =
                    col.shape === 'round'
                      ? `Ø${col.widthMm}`
                      : `${col.widthMm}×${col.depthMm}`;
                  return (
                    <g
                      key={col.id}
                      transform={`translate(${col.x}, ${col.y}) rotate(${col.shape === 'round' ? 0 : col.rotationDeg})`}
                      style={{
                        cursor: activeTool === 'select' && !locked ? 'move' : 'inherit',
                      }}
                      onMouseDown={(e) => {
                        if (e.button !== 0 || activeTool !== 'select' || locked) return;
                        e.stopPropagation();
                        clearMultiSel();
                        selectEntity('column', col.id);
                        const raw = clientToWorld(e.clientX, e.clientY);
                        if (e.altKey) {
                          const newId = duplicateColumn(col.id, 0, 0);
                          if (newId) {
                            columnDragRef.current = {
                              columnId: newId,
                              offsetX: raw.x - col.x,
                              offsetY: raw.y - col.y,
                            };
                          }
                          return;
                        }
                        commitHistory();
                        columnDragRef.current = {
                          columnId: col.id,
                          offsetX: raw.x - col.x,
                          offsetY: raw.y - col.y,
                        };
                      }}
                    >
                      {col.shape === 'round' ? (
                        <circle
                          cx={0}
                          cy={0}
                          r={col.widthMm * 0.5}
                          fill={hatchId}
                          stroke={wallOutlineStroke}
                          strokeWidth={44}
                        />
                      ) : (
                        <rect
                          x={-col.widthMm * 0.5}
                          y={-col.depthMm * 0.5}
                          width={col.widthMm}
                          height={col.depthMm}
                          fill={hatchId}
                          stroke={wallOutlineStroke}
                          strokeWidth={44}
                          strokeLinejoin="miter"
                        />
                      )}
                      {showDimensions && roomsVisible && (
                        <text
                          x={0}
                          y={col.depthMm * 0.5 + 165}
                          textAnchor="middle"
                          fontSize={120}
                          fontWeight={600}
                          fill={isSel ? '#3b82f6' : dimStroke}
                          pointerEvents="none"
                        >
                          {dimLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

              {/* Doors (single/double, left/right hinge, material-coded) & Windows with live resize/move handles */}
              {wallsVisible &&
                openings.map((op) => {
                  const w = walls.find((x) => x.id === op.wallId);
                  if (!w) return null;
                  const sample = sampleWallAtOffset(w, op.offsetMm);
                  const isSel = selectedKind === 'opening' && selectedId === op.id;
                  const hw = op.widthMm / 2;
                  const locked = isLayerLocked('layer-walls');
                  const isDoor = op.kind === 'door' || op.kind === 'glass-door';
                  const isArch = op.kind === 'arch';
                  const doorMat = resolveOpeningDoorMaterial(op);
                  const matMeta = DOOR_MATERIAL_META[doorMat];
                  const strokeCol = isSel ? '#3b82f6' : isArch ? dimStroke : matMeta.color;
                  const hingeSide = op.hingeSide ?? 'left';
                  const isDouble = Boolean(op.doubleLeaf);
                  const heightMm = op.heightMm ?? (isDoor ? 2100 : isArch ? 2200 : 1500);

                  const renderLeaf = (
                    hingeX: number,
                    latchX: number,
                    leafLen: number,
                    sweepFlag: 0 | 1,
                    keyPrefix: string
                  ) => {
                    const tipY = op.swingSide * leafLen;
                    const leafThick =
                      doorMat === 'metal' || doorMat === 'fire-steel'
                        ? 58
                        : doorMat === 'glass'
                          ? 34
                          : 44;
                    const leafFill =
                      doorMat === 'glass'
                        ? '#38bdf8'
                        : doorMat === 'metal'
                          ? '#475569'
                          : doorMat === 'fire-steel'
                            ? '#7f1d1d'
                            : doorMat === 'pvc'
                              ? '#365314'
                              : 'none';
                    const leafFillOp = doorMat === 'glass' ? 0.28 : leafFill === 'none' ? 0 : 0.72;
                    return (
                      <g key={keyPrefix} stroke={strokeCol} fill="none">
                        {leafFill !== 'none' ? (
                          <rect
                            x={hingeX - leafThick / 2}
                            y={Math.min(0, tipY)}
                            width={leafThick}
                            height={leafLen}
                            fill={leafFill}
                            fillOpacity={leafFillOp}
                            strokeWidth={doorMat === 'fire-steel' ? 28 : 22}
                          />
                        ) : (
                          <line x1={hingeX} y1={0} x2={hingeX} y2={tipY} strokeWidth={44} />
                        )}
                        <path
                          d={`M ${hingeX} ${tipY} A ${leafLen} ${leafLen} 0 0 ${sweepFlag} ${latchX} 0`}
                          strokeWidth={18}
                          strokeDasharray="60 42"
                        />
                      </g>
                    );
                  };

                  return (
                    <g
                      key={op.id}
                      transform={`translate(${sample.x}, ${sample.y}) rotate(${sample.deg})`}
                      style={{ cursor: locked ? 'default' : 'move' }}
                      onMouseDown={(e) => {
                        if (e.button !== 0 || locked) return;
                        e.stopPropagation();
                        selectEntity('opening', op.id);
                        if (activeTool === 'select') {
                          const raw = clientToWorld(e.clientX, e.clientY);
                          const pr = projectPointOnWall(raw.x, raw.y, w);
                          commitHistory();
                          openingDragRef.current = {
                            openingId: op.id,
                            wallId: w.id,
                            mode: 'move',
                            origOffsetMm: op.offsetMm,
                            origWidthMm: op.widthMm,
                            startWallOffsetMm: pr.offsetMm,
                          };
                        }
                      }}
                    >
                      {/* Transparent hit target over the real geometric wall gap (grid, underlay & Wi-Fi heatmap show through!) */}
                      <rect
                        x={-hw}
                        y={-w.thicknessMm / 2 - 24}
                        width={op.widthMm}
                        height={w.thicknessMm + 48}
                        fill="transparent"
                      />

                      {/* Subtle jamb accent lines on left and right edges (doors & windows) */}
                      {!isArch && (
                        <>
                          <line
                            x1={-hw}
                            y1={-w.thicknessMm / 2}
                            x2={-hw}
                            y2={w.thicknessMm / 2}
                            stroke={strokeCol}
                            strokeWidth={22}
                          />
                          <line
                            x1={hw}
                            y1={-w.thicknessMm / 2}
                            x2={hw}
                            y2={w.thicknessMm / 2}
                            stroke={strokeCol}
                            strokeWidth={22}
                          />
                        </>
                      )}

                      {isDoor ? (
                        isDouble ? (
                          <g>
                            {renderLeaf(-hw, 0, hw, op.swingSide > 0 ? 0 : 1, 'left-leaf')}
                            {renderLeaf(hw, 0, hw, op.swingSide > 0 ? 1 : 0, 'right-leaf')}
                            {doorMat === 'glass' && (
                              <line x1={-hw} y1={0} x2={hw} y2={0} stroke={strokeCol} strokeWidth={12} strokeOpacity={0.45} />
                            )}
                          </g>
                        ) : (
                          <g>
                            {renderLeaf(
                              hingeSide === 'right' ? hw : -hw,
                              hingeSide === 'right' ? -hw : hw,
                              op.widthMm,
                              hingeSide === 'right'
                                ? op.swingSide > 0
                                  ? 1
                                  : 0
                                : op.swingSide > 0
                                  ? 0
                                  : 1,
                              'single-leaf'
                            )}
                            {doorMat === 'glass' && (
                              <line x1={-hw} y1={0} x2={hw} y2={0} stroke={strokeCol} strokeWidth={12} strokeOpacity={0.45} />
                            )}
                          </g>
                        )
                      ) : isArch ? (
                        /* Empty wall passage / archway: dashed overhead lintel guides across the real gap */
                        <g stroke={isSel ? '#3b82f6' : dimStroke} fill="none" strokeOpacity={isSel ? 0.95 : 0.65}>
                          <line
                            x1={-hw}
                            y1={-w.thicknessMm / 2}
                            x2={hw}
                            y2={-w.thicknessMm / 2}
                            strokeWidth={14}
                            strokeDasharray="65 55"
                          />
                          <line
                            x1={-hw}
                            y1={w.thicknessMm / 2}
                            x2={hw}
                            y2={w.thicknessMm / 2}
                            strokeWidth={14}
                            strokeDasharray="65 55"
                          />
                        </g>
                      ) : (
                        <g stroke={isSel ? '#3b82f6' : '#38bdf8'} fill="none">
                          <rect
                            x={-hw}
                            y={-w.thicknessMm / 2}
                            width={op.widthMm}
                            height={w.thicknessMm}
                            strokeWidth={22}
                            fill="#38bdf8"
                            fillOpacity={0.18}
                          />
                          <line x1={-hw} y1={0} x2={hw} y2={0} strokeWidth={20} />
                        </g>
                      )}

                      {/* Selected opening: live dimension label + left/right resize handles along wall */}
                      {isSel && !locked && (
                        <g>
                          <text
                            x={0}
                            y={-w.thicknessMm / 2 - 90}
                            textAnchor="middle"
                            fontSize={125}
                            fontWeight={700}
                            fill="#3b82f6"
                            pointerEvents="none"
                          >
                            {op.widthMm}×{heightMm}
                            {isDoor ? ` · ${matMeta.shortLabel}` : isArch ? ' · Проём' : ''}
                          </text>
                          <rect
                            x={-hw - pxMm * 4.5}
                            y={-pxMm * 4.5}
                            width={pxMm * 9}
                            height={pxMm * 9}
                            rx={pxMm * 1.4}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                            style={{ cursor: 'ew-resize' }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              const raw = clientToWorld(e.clientX, e.clientY);
                              const pr = projectPointOnWall(raw.x, raw.y, w);
                              commitHistory();
                              openingDragRef.current = {
                                openingId: op.id,
                                wallId: w.id,
                                mode: 'left',
                                origOffsetMm: op.offsetMm,
                                origWidthMm: op.widthMm,
                                startWallOffsetMm: pr.offsetMm,
                              };
                            }}
                          >
                            <title>Потяните левый край, чтобы расширить/сузить проём (Shift — шаг 10 мм)</title>
                          </rect>
                          <rect
                            x={hw - pxMm * 4.5}
                            y={-pxMm * 4.5}
                            width={pxMm * 9}
                            height={pxMm * 9}
                            rx={pxMm * 1.4}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                            style={{ cursor: 'ew-resize' }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              const raw = clientToWorld(e.clientX, e.clientY);
                              const pr = projectPointOnWall(raw.x, raw.y, w);
                              commitHistory();
                              openingDragRef.current = {
                                openingId: op.id,
                                wallId: w.id,
                                mode: 'right',
                                origOffsetMm: op.offsetMm,
                                origWidthMm: op.widthMm,
                                startWallOffsetMm: pr.offsetMm,
                              };
                            }}
                          >
                            <title>Потяните правый край, чтобы расширить/сузить проём (Shift — шаг 10 мм)</title>
                          </rect>
                        </g>
                      )}
                    </g>
                  );
                })}

              {/* Procedural IP Camera Visibility Polygons (cached in useMemo — zero per-frame raycasting!) */}
              {showCamFov && cameraFovPaths.length > 0 && (
                <g pointerEvents="none">
                  {cameraFovPaths.map((entry) => {
                    const isSel = selectedKind === 'item' && selectedId === entry.id;
                    return (
                      <path
                        key={`fov-${entry.id}`}
                        d={entry.d}
                        fill="#8b5cf6"
                        fillOpacity={isSel ? 0.24 : 0.14}
                        stroke="#8b5cf6"
                        strokeOpacity={isSel ? 0.85 : 0.5}
                        strokeWidth={16}
                        strokeDasharray="65 45"
                      />
                    );
                  })}
                </g>
              )}

              {/* Multi-gang socket block outer frames (2D silhouette mode) */}
              {displayMode === '2d' && socketBlockFrames.length > 0 && (
                <g pointerEvents="none">
                  {socketBlockFrames.map((fr) => (
                    <g key={fr.id} transform={`translate(${fr.cx}, ${fr.cy}) rotate(${fr.rot})`}>
                      <rect
                        x={-fr.w / 2}
                        y={-fr.h / 2}
                        width={fr.w}
                        height={fr.h}
                        rx={10}
                        fill="none"
                        stroke={isLight ? '#334155' : '#94a3b8'}
                        strokeWidth={14}
                        strokeDasharray="35 20"
                      />
                    </g>
                  ))}
                </g>
              )}

              {/* Cable Routes (memoized layer + separate waypoint handles for the single selected route) */}
              {staticRoutesLayer}
              {selectedRoute &&
                selectedRoute.waypoints.map((wp, idx) => (
                  <circle
                    key={`wp-${selectedRoute.id}-${idx}`}
                    cx={wp.x}
                    cy={wp.y}
                    r={pxMm * 4.2}
                    fill="#ffffff"
                    stroke="#3b82f6"
                    strokeWidth={1.6}
                    vectorEffect="non-scaling-stroke"
                    style={{ cursor: 'move' }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      wpDragRef.current = { routeId: selectedRoute.id, wpIdx: idx };
                    }}
                  />
                ))}

              {/* Floorplan Items (memoized UGO / 2D silhouettes layer) */}
              {itemsVisualLayer}

              {/* 200ms Wall Magnetic Snap Circle Indicator */}
              {wallSnapRing && (
                <g key={wallSnapRing.key} transform={`translate(${wallSnapRing.x}, ${wallSnapRing.y})`} pointerEvents="none">
                  <circle cx={0} cy={0} r={100} fill="rgba(16,185,129,0.14)" stroke="rgba(16,185,129,0.35)" strokeWidth={24} />
                  <circle
                    cx={0}
                    cy={0}
                    r={100}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth={28}
                    strokeLinecap="round"
                    strokeDasharray={630}
                    strokeDashoffset={630}
                    transform="rotate(-90)"
                    style={{ animation: `fpWallSnapCircle ${WALL_SNAP_HOLD_MS}ms linear forwards` }}
                  />
                </g>
              )}

              {/* Visio-style wall corner / T-junction magnetic snap indicator */}
              {wallEndSnapHint && (
                <g
                  transform={`translate(${wallEndSnapHint.x}, ${wallEndSnapHint.y})`}
                  pointerEvents="none"
                >
                  {wallEndSnapHint.kind === 'corner' ? (
                    <>
                      <rect
                        x={-115}
                        y={-115}
                        width={230}
                        height={230}
                        rx={20}
                        fill="rgba(16,185,129,0.18)"
                        stroke="#10b981"
                        strokeWidth={30}
                      />
                      <text
                        y={-155}
                        textAnchor="middle"
                        fontSize={135}
                        fontWeight={700}
                        fill="#10b981"
                      >
                        Угол
                      </text>
                    </>
                  ) : wallEndSnapHint.kind === 'col-center' ? (
                    <>
                      <circle
                        cx={0}
                        cy={0}
                        r={125}
                        fill="rgba(245,158,11,0.18)"
                        stroke="#f59e0b"
                        strokeWidth={30}
                      />
                      <line x1={-175} y1={0} x2={175} y2={0} stroke="#f59e0b" strokeWidth={22} />
                      <line x1={0} y1={-175} x2={0} y2={175} stroke="#f59e0b" strokeWidth={22} />
                      <text
                        y={-175}
                        textAnchor="middle"
                        fontSize={135}
                        fontWeight={700}
                        fill="#f59e0b"
                      >
                        Ось колонны
                      </text>
                    </>
                  ) : (
                    <>
                      <circle
                        cx={0}
                        cy={0}
                        r={110}
                        fill={
                          wallEndSnapHint.kind === 'col-face'
                            ? 'rgba(56,189,248,0.18)'
                            : 'rgba(16,185,129,0.18)'
                        }
                        stroke={wallEndSnapHint.kind === 'col-face' ? '#38bdf8' : '#10b981'}
                        strokeWidth={28}
                      />
                      <line
                        x1={-150}
                        y1={0}
                        x2={150}
                        y2={0}
                        stroke={wallEndSnapHint.kind === 'col-face' ? '#38bdf8' : '#10b981'}
                        strokeWidth={20}
                      />
                      <line
                        x1={0}
                        y1={-150}
                        x2={0}
                        y2={150}
                        stroke={wallEndSnapHint.kind === 'col-face' ? '#38bdf8' : '#10b981'}
                        strokeWidth={20}
                      />
                      <text
                        y={-160}
                        textAnchor="middle"
                        fontSize={135}
                        fontWeight={700}
                        fill={wallEndSnapHint.kind === 'col-face' ? '#38bdf8' : '#10b981'}
                      >
                        {wallEndSnapHint.kind === 'col-face' ? 'Грань колонны' : 'Стык ⊥'}
                      </text>
                    </>
                  )}
                </g>
              )}

              {/* Locked wall-snap confirmation ring */}
              {wallSnapLocked && (
                <g transform={`translate(${wallSnapLocked.x}, ${wallSnapLocked.y})`} pointerEvents="none">
                  <circle cx={0} cy={0} r={120} fill="none" stroke="#10b981" strokeWidth={26} />
                </g>
              )}

              {/* Live Column Placement Ghost Preview */}
              {activeTool === 'column' && (
                <g
                  transform={`translate(${snapToGrid(cursorWorld.x, gridMm)}, ${snapToGrid(cursorWorld.y, gridMm)}) rotate(${columnShape === 'round' ? 0 : placeRotation})`}
                  pointerEvents="none"
                  opacity={0.68}
                >
                  {columnShape === 'round' ? (
                    <circle
                      cx={0}
                      cy={0}
                      r={columnWidthMm * 0.5}
                      fill={
                        columnMaterial === 'brick'
                          ? 'url(#gost-hatch-brick)'
                          : 'url(#gost-hatch-concrete)'
                      }
                      stroke="#3b82f6"
                      strokeWidth={36}
                      strokeDasharray="80 50"
                    />
                  ) : (
                    <rect
                      x={-columnWidthMm * 0.5}
                      y={-columnDepthMm * 0.5}
                      width={columnWidthMm}
                      height={columnDepthMm}
                      fill={
                        columnMaterial === 'brick'
                          ? 'url(#gost-hatch-brick)'
                          : 'url(#gost-hatch-concrete)'
                      }
                      stroke="#3b82f6"
                      strokeWidth={36}
                      strokeDasharray="80 50"
                    />
                  )}
                </g>
              )}

              {/* Live Wall / Radial Arc Wall Drawing Preview */}
              {(activeTool === 'wall' || activeTool === 'arc-wall') && wallStart && (
                <g pointerEvents="none">
                  {activeTool === 'arc-wall' ? (
                    (() => {
                      const len = Math.hypot(cursorWorld.x - wallStart.x, cursorWorld.y - wallStart.y);
                      const bulge = Math.round(Math.max(350, len * 0.22));
                      const previewWall: FloorplanWall = {
                        id: '__preview__',
                        x1: wallStart.x,
                        y1: wallStart.y,
                        x2: cursorWorld.x,
                        y2: cursorWorld.y,
                        thicknessMm: wallMaterial === 'glass' ? 30 : wallThicknessMm,
                        material: wallMaterial,
                        curveOffsetMm: bulge,
                      };
                      return (
                        <path
                          d={buildWallPolygonPath(previewWall)}
                          fill="#06b6d4"
                          fillOpacity={0.35}
                          stroke="#06b6d4"
                          strokeWidth={24}
                        />
                      );
                    })()
                  ) : (
                    <line
                      x1={wallStart.x}
                      y1={wallStart.y}
                      x2={cursorWorld.x}
                      y2={cursorWorld.y}
                      stroke="#3b82f6"
                      strokeWidth={wallThicknessMm}
                      strokeOpacity={0.5}
                      strokeLinecap="square"
                    />
                  )}
                  <circle cx={wallStart.x} cy={wallStart.y} r={85} fill="#3b82f6" />
                  <circle cx={cursorWorld.x} cy={cursorWorld.y} r={85} fill="#3b82f6" />
                  <text
                    x={(wallStart.x + cursorWorld.x) / 2}
                    y={(wallStart.y + cursorWorld.y) / 2 - 190}
                    textAnchor="middle"
                    fontSize={200}
                    fontWeight={700}
                    fill="#3b82f6"
                  >
                    {Math.round(Math.hypot(cursorWorld.x - wallStart.x, cursorWorld.y - wallStart.y))} мм
                  </text>
                </g>
              )}

              {/* Live Placement Ghost (snaps flush to wall face after 200ms hold!) */}
              {activeTool === 'place' && placingTpl && (
                <g opacity={0.68} pointerEvents="none">
                  <FloorplanItemVisual
                    item={{
                      id: '__ghost__',
                      templateId: placingTpl.id,
                      kind: placingTpl.kind,
                      label: placingTpl.shortName,
                      x: wallSnapLocked ? wallSnapLocked.x : cursorWorld.x,
                      y: wallSnapLocked ? wallSnapLocked.y : cursorWorld.y,
                      rotationDeg: wallSnapLocked ? wallSnapLocked.rotationDeg : placeRotation,
                      heightMm: placingTpl.defaultHeightMm,
                      widthMm: placingTpl.widthMm,
                      depthMm: placingTpl.depthMm,
                      powerW: placingTpl.defaultPowerW,
                      poeW: placingTpl.defaultPoeW,
                      cableType: placingTpl.cableType,
                      cableSpec: placingTpl.cableSpec,
                      wifiRadiusM: placingTpl.defaultWifiRadiusM,
                      camRangeM: placingTpl.defaultCamRangeM,
                      camFovDeg: placingTpl.defaultCamFovDeg,
                    }}
                    accentColor={wallSnapLocked ? '#10b981' : placingTpl.accentColor}
                    displayMode={displayMode}
                    showWifiCoverage={showWifiCoverage}
                    isLight={isLight}
                    selected={false}
                  />
                </g>
              )}

              {/* TOP-MOST SELECTION PRIORITY OVERLAY: selected wall outline & handles ALWAYS sit above cable routes & items! */}
              {wallsVisible && selectedWall && (
                <g>
                  <path
                    d={wallsRenderCache.byId.get(selectedWall.id)?.polygonPath ?? buildWallPolygonPath(selectedWall, walls)}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth={2.2}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="miter"
                    strokeMiterlimit={8}
                    pointerEvents="none"
                  />
                  {!isLayerLocked('layer-walls') && activeTool === 'select' && (() => {
                    const mid = getWallMidpoint(selectedWall);
                    const sqHalf = pxMm * 4.5;
                    const sqSize = sqHalf * 2;
                    const sqRx = pxMm * 1.4;
                    return (
                      <g>
                        {/* Start endpoint handle */}
                        <rect
                          x={selectedWall.x1 - sqHalf}
                          y={selectedWall.y1 - sqHalf}
                          width={sqSize}
                          height={sqSize}
                          rx={sqRx}
                          fill="#2563eb"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'move' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            commitHistory();
                            wallEndDragRef.current = {
                              wallId: selectedWall.id,
                              end: 'start',
                              anchorX: selectedWall.x2,
                              anchorY: selectedWall.y2,
                            };
                            document.body.style.cursor = 'grabbing';
                          }}
                        >
                          <title>Потяните конец стены к углу или другой стене (Ctrl — тянуть весь угол, Shift — без магнита)</title>
                        </rect>

                        {/* End endpoint handle */}
                        <rect
                          x={selectedWall.x2 - sqHalf}
                          y={selectedWall.y2 - sqHalf}
                          width={sqSize}
                          height={sqSize}
                          rx={sqRx}
                          fill="#2563eb"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'move' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            commitHistory();
                            wallEndDragRef.current = {
                              wallId: selectedWall.id,
                              end: 'end',
                              anchorX: selectedWall.x1,
                              anchorY: selectedWall.y1,
                            };
                            document.body.style.cursor = 'grabbing';
                          }}
                        >
                          <title>Потяните конец стены к углу или другой стене (Ctrl — тянуть весь угол, Shift — без магнита)</title>
                        </rect>

                        {/* Midpoint radial arc handle */}
                        <circle
                          cx={mid.x}
                          cy={mid.y}
                          r={pxMm * 4.8}
                          fill="#06b6d4"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'move' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            commitHistory();
                            wallCurveDragRef.current = {
                              wallId: selectedWall.id,
                              x1: selectedWall.x1,
                              y1: selectedWall.y1,
                              x2: selectedWall.x2,
                              y2: selectedWall.y2,
                            };
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            updateWall(selectedWall.id, { curveOffsetMm: 0 });
                          }}
                        >
                          <title>Потяните, чтобы изогнуть стену дугой (2×ЛКМ — выпрямить)</title>
                        </circle>
                      </g>
                    );
                  })()}
                </g>
              )}

              {/* TOP-MOST SELECTED COLUMN SELECTION OUTLINE & ROTATION HANDLE */}
              {wallsVisible && selectedColumn && !isLayerLocked('layer-walls') && activeTool === 'select' && (() => {
                const col = selectedColumn;
                const handleDist = col.depthMm * 0.5 + Math.max(240, pxMm * 22);
                const rad = ((col.rotationDeg || 0) * Math.PI) / 180;
                const hx = col.x + Math.sin(rad) * handleDist;
                const hy = col.y - Math.cos(rad) * handleDist;
                return (
                  <g>
                    <g transform={`translate(${col.x}, ${col.y}) rotate(${col.shape === 'round' ? 0 : col.rotationDeg})`}>
                      {col.shape === 'round' ? (
                        <circle
                          cx={0}
                          cy={0}
                          r={col.widthMm * 0.5 + 16}
                          fill="rgba(59,130,246,0.14)"
                          stroke="#3b82f6"
                          strokeWidth={2.2}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                      ) : (
                        <rect
                          x={-col.widthMm * 0.5 - 16}
                          y={-col.depthMm * 0.5 - 16}
                          width={col.widthMm + 32}
                          height={col.depthMm + 32}
                          fill="rgba(59,130,246,0.14)"
                          stroke="#3b82f6"
                          strokeWidth={2.2}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                      )}
                    </g>
                    {col.shape === 'rect' && (
                      <g>
                        <line
                          x1={col.x}
                          y1={col.y}
                          x2={hx}
                          y2={hy}
                          stroke="#3b82f6"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                        <circle
                          cx={hx}
                          cy={hy}
                          r={pxMm * 5.2}
                          fill="#3b82f6"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'grab' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            commitHistory();
                            columnRotateDragRef.current = {
                              columnId: col.id,
                              cx: col.x,
                              cy: col.y,
                            };
                          }}
                        >
                          <title>Потяните для поворота колонны (шаг 15°, с Shift — плавно)</title>
                        </circle>
                      </g>
                    )}
                  </g>
                );
              })()}

              {/* TOP-MOST SELECTED ROOM BOUNDARY EDITOR: amber outline, draggable corner vertices & '+' edge midpoints */}
              {roomsVisible && selectedRoom && !isLayerLocked('layer-rooms') && activeTool === 'select' && (() => {
                const poly =
                  selectedRoom.polygon && selectedRoom.polygon.length >= 3
                    ? selectedRoom.polygon
                    : autoDetectRoomPolygon(selectedRoom.x, selectedRoom.y, walls);
                const ptsStr = poly.map((p) => `${p.x},${p.y}`).join(' ');
                return (
                  <g>
                    <polygon
                      points={ptsStr}
                      fill="none"
                      stroke="#eab308"
                      strokeWidth={2.2}
                      strokeDasharray="8 5"
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                    {/* Midpoint '+' handles on each edge to insert a new corner (for L-shaped rooms / niches) */}
                    {poly.map((v, idx) => {
                      const next = poly[(idx + 1) % poly.length];
                      if (Math.hypot(next.x - v.x, next.y - v.y) < 350) return null;
                      const mx = Math.round((v.x + next.x) / 2);
                      const my = Math.round((v.y + next.y) / 2);
                      const plusArm = pxMm * 2.1;
                      return (
                        <g
                          key={`rm-mid-${idx}`}
                          transform={`translate(${mx}, ${my})`}
                          style={{ cursor: 'copy' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            insertRoomVertex(selectedRoom.id, idx, { x: mx, y: my });
                          }}
                        >
                          <circle
                            r={pxMm * 4.4}
                            fill="#fef9c3"
                            stroke="#ca8a04"
                            strokeWidth={1.4}
                            vectorEffect="non-scaling-stroke"
                          />
                          <line x1={-plusArm} y1={0} x2={plusArm} y2={0} stroke="#a16207" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                          <line x1={0} y1={-plusArm} x2={0} y2={plusArm} stroke="#a16207" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                          <title>Клик — добавить угол на границе помещения</title>
                        </g>
                      );
                    })}

                    {/* Draggable corner vertex handles */}
                    {poly.map((v, idx) => {
                      const rmHalf = pxMm * 4.2;
                      const rmSize = rmHalf * 2;
                      const rmRx = pxMm * 1.3;
                      return (
                        <rect
                          key={`rm-v-${idx}`}
                          x={v.x - rmHalf}
                          y={v.y - rmHalf}
                          width={rmSize}
                          height={rmSize}
                          rx={rmRx}
                          fill="#eab308"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'move' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            commitHistory();
                            roomVertexDragRef.current = { roomId: selectedRoom.id, vertexIdx: idx };
                            document.body.style.cursor = 'grabbing';
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (poly.length > 3) removeRoomVertex(selectedRoom.id, idx);
                          }}
                        >
                          <title>Потяните угол границы комнаты (Shift — без магнита · 2×ЛКМ — удалить угол)</title>
                        </rect>
                      );
                    })}
                  </g>
                );
              })()}

              {/* Multi-selection highlight outlines (walls & items inside marquee box) */}
              {multiSel.wallIds.map((wid) => {
                const cached = wallsRenderCache.byId.get(wid);
                if (!cached) return null;
                return (
                  <path
                    key={`ms-w-${wid}`}
                    d={cached.polygonPath}
                    fill="rgba(59,130,246,0.12)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                );
              })}
              {multiSel.itemIds.map((iid) => {
                const it = items.find((x) => x.id === iid);
                if (!it) return null;
                const r = Math.max(170, Math.max(it.widthMm, it.depthMm) * 0.56);
                return (
                  <circle
                    key={`ms-i-${iid}`}
                    cx={it.x}
                    cy={it.y}
                    r={r}
                    fill="rgba(59,130,246,0.12)"
                    stroke="#3b82f6"
                    strokeWidth={1.8}
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                );
              })}

              {/* Live 2D Marquee Box Selection Rectangle */}
              {marqueeRect && (
                <rect
                  x={Math.min(marqueeRect.x1, marqueeRect.x2)}
                  y={Math.min(marqueeRect.y1, marqueeRect.y2)}
                  width={Math.abs(marqueeRect.x2 - marqueeRect.x1)}
                  height={Math.abs(marqueeRect.y2 - marqueeRect.y1)}
                  fill="rgba(59, 130, 246, 0.14)"
                  stroke="#3b82f6"
                  strokeWidth={1.6}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}

              {/* AutoCAD full-span Crosshair guides during drawing/placement */}
              {(activeTool === 'wall' || activeTool === 'arc-wall' || activeTool === 'place') && (
                <g pointerEvents="none" stroke="#3b82f6" strokeOpacity={0.28} strokeWidth={Math.max(8, cam.w * 0.0009)} strokeDasharray="80 60">
                  <line x1={cam.x} y1={cursorWorld.y} x2={cam.x + cam.w} y2={cursorWorld.y} />
                  <line x1={cursorWorld.x} y1={cam.y} x2={cursorWorld.x} y2={cam.y + cam.h} />
                </g>
              )}
            </svg>

            {multiSelTotal > 1 && (
              <div className="marquee-count-pill">
                <span>Выделено: {multiSelTotal}</span>
                <button
                  type="button"
                  className="ws-ctx-promote-btn active"
                  onClick={copyCurrentSelection}
                >
                  Копировать
                </button>
                <button
                  type="button"
                  className="ws-ctx-promote-btn"
                  style={{ color: '#f87171', borderColor: 'rgba(239,68,68,0.5)' }}
                  onClick={deleteMultiSelection}
                >
                  Удалить
                </button>
                <button
                  type="button"
                  className="ws-ctx-promote-btn"
                  onClick={clearMultiSel}
                >
                  ×
                </button>
              </div>
            )}

            {/* Bottom HUD: CAD coordinates + live Wi-Fi dBm RSSI + RF Legend + Zoom */}
            <div className="fp-hud-bottom">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div className="fp-hud-pill" style={{ fontFamily: 'var(--font-mono)' }}>
                  <span ref={hudCoordSpanRef}>
                    X: {Math.round(cursorWorld.x)} мм · Y: {Math.round(cursorWorld.y)} мм · Шаг:{' '}
                  </span>
                  <select
                    value={GRID_PRESETS_MM.includes(gridMm) ? gridMm : 'custom'}
                    onChange={(e) => {
                      if (e.target.value !== 'custom') setGridMm(Number(e.target.value));
                    }}
                    style={{
                      background: 'transparent',
                      color: 'inherit',
                      border: 'none',
                      fontFamily: 'inherit',
                      fontSize: 'inherit',
                      fontWeight: 700,
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                    title="Быстрый выбор шага сетки (до 1 мм)"
                  >
                    {GRID_PRESETS_MM.map((m) => (
                      <option key={m} value={m} style={{ background: '#0f172a', color: '#f8fafc' }}>
                        {m} мм
                      </option>
                    ))}
                    {!GRID_PRESETS_MM.includes(gridMm) && (
                      <option value="custom" style={{ background: '#0f172a', color: '#f8fafc' }}>
                        {gridMm} мм
                      </option>
                    )}
                  </select>
                </div>

                {wifiRadios.length > 0 && (
                  <div className="fp-hud-pill" style={{ fontFamily: 'var(--font-mono)' }}>
                    <span ref={hudWifiIconWrapRef} style={{ display: 'inline-flex', color: '#10b981' }}>
                      <Wifi size={12} />
                    </span>
                    <span>
                      {wifiBand === '5ghz' ? '5 ГГц' : '2.4 ГГц'}:{' '}
                      <strong ref={hudWifiStrongRef} style={{ color: '#10b981' }}>
                        — дБм
                      </strong>
                      <span ref={hudWifiApRef} />
                    </span>
                  </div>
                )}

                {showWifiHeatmap && wifiHeatmap && (
                  <div className="fp-rf-legend" title="Шкала уровня сигнала Wi-Fi (дБм)">
                    <span>-50</span>
                    <span className="fp-rf-bar" />
                    <span>-85 дБм</span>
                  </div>
                )}
              </div>

              <div className="fp-zoom-bar">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() =>
                    setCam((c) => {
                      const nw = Math.max(80, c.w * 0.8);
                      const nh = nw * (c.h / c.w);
                      return { x: c.x + (c.w - nw) / 2, y: c.y + (c.h - nh) / 2, w: nw, h: nh };
                    })
                  }
                  title="Приблизить (на макс. зуме видна сетка 1 мм)"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() =>
                    setCam((c) => {
                      const nw = Math.min(70000, c.w * 1.25);
                      const nh = nw * (c.h / c.w);
                      return { x: c.x + (c.w - nw) / 2, y: c.y + (c.h - nh) / 2, w: nw, h: nh };
                    })
                  }
                  title="Отдалить"
                >
                  <ZoomOut size={14} />
                </button>
                <button type="button" className="icon-btn" onClick={fitView} title="Вписать план в экран">
                  <Maximize2 size={14} />
                </button>
              </div>
            </div>

            {holdRing && <LongPressRing x={holdRing.x} y={holdRing.y} label={holdRing.label} />}
          </section>
        );

        const fpInspectorPanel = (
          <aside className="right-panel">
            <div className="panel-scroll">
              {selectedItem && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {selectedItemTpl?.isContainer && (
                    <button
                      type="button"
                      className={`fp-open-3d-btn ${selectedItemTpl.isContainer === 'electrical' ? 'elec' : ''}`}
                      onClick={() => onOpenNestedContainer(selectedItem)}
                    >
                      <Layers size={14} />
                      {selectedItemTpl.isContainer === 'electrical'
                        ? 'Открыть 3D щит DIN'
                        : 'Открыть 3D шкаф 19"'}
                    </button>
                  )}

                  {selectedItemTpl?.category === 'network' && (() => {
                    const linkedRoute = routes.find(
                      (r) =>
                        r.cableType !== 'power-vvg' &&
                        (r.fromItemId === selectedItem.id || r.toItemId === selectedItem.id)
                    );
                    if (!linkedRoute) return null;
                    const rackPeerId =
                      linkedRoute.fromItemId === selectedItem.id
                        ? linkedRoute.toItemId
                        : linkedRoute.fromItemId;
                    const rackPeer = items.find(
                      (i) =>
                        i.id === rackPeerId &&
                        (i.kind === 'rack-floor' || i.kind === 'rack-wall')
                    );
                    if (!rackPeer) return null;
                    const st = resolveFloorplanLineRackStatus(
                      linkedRoute.id,
                      selectedItem.id,
                      rackPeer.nestedRack?.devices ?? [],
                      rackPeer.nestedRack?.cables ?? [],
                      rackPeer.nestedRack?.incomingLines ?? []
                    );
                    return (
                      <div
                        className="form-section"
                        style={{
                          borderColor: st.patchedToSwitch
                            ? 'rgba(34,197,94,0.45)'
                            : st.terminated
                              ? 'rgba(245,158,11,0.45)'
                              : 'rgba(56,189,248,0.4)',
                        }}
                      >
                        <div className="section-label">Статус в шкафу {rackPeer.label}</div>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: st.patchedToSwitch
                              ? '#22c55e'
                              : st.terminated
                                ? '#f59e0b'
                                : '#38bdf8',
                          }}
                        >
                          {st.summary}
                        </div>
                        <button
                          type="button"
                          className="secondary-btn full"
                          onClick={() => onOpenNestedContainer(rackPeer)}
                        >
                          <Layers size={13} />
                          Открыть {rackPeer.label} для расшивки
                        </button>
                      </div>
                    );
                  })()}

                  {selectedItemTpl?.category === 'electrical' && (() => {
                    const linkedRoute = routes.find(
                      (r) =>
                        r.cableType === 'power-vvg' &&
                        (r.fromItemId === selectedItem.id || r.toItemId === selectedItem.id)
                    );
                    if (!linkedRoute) return null;
                    const panelPeerId =
                      linkedRoute.fromItemId === selectedItem.id
                        ? linkedRoute.toItemId
                        : linkedRoute.fromItemId;
                    const panelPeer = items.find(
                      (i) => i.id === panelPeerId && i.kind === 'elec-panel'
                    );
                    if (!panelPeer) return null;
                    const cab = panelPeer.nestedElectrical?.outgoingCables?.find(
                      (c) => c.id === `fp-ecab-${linkedRoute.id}`
                    );
                    const mod = cab?.linkedModuleId
                      ? panelPeer.nestedElectrical?.modules?.find(
                          (m) => m.id === cab.linkedModuleId
                        )
                      : null;
                    return (
                      <div
                        className="form-section"
                        style={{
                          borderColor: mod
                            ? 'rgba(34,197,94,0.45)'
                            : 'rgba(245,158,11,0.45)',
                        }}
                      >
                        <div className="section-label">Статус в щите {panelPeer.label}</div>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: mod ? '#22c55e' : '#f59e0b',
                          }}
                        >
                          {mod
                            ? `Подключён к ${mod.sysCode ? `${mod.sysCode} · ` : ''}${mod.label}`
                            : cab
                              ? 'В сальнике щита (не привязан к автомату)'
                              : 'Линия передастся в сальник при открытии 3D-щита'}
                        </div>
                        <button
                          type="button"
                          className="secondary-btn full"
                          onClick={() => onOpenNestedContainer(panelPeer)}
                        >
                          <Layers size={13} />
                          Открыть {panelPeer.label} (3D-щит)
                        </button>
                      </div>
                    );
                  })()}

                  <div className="form-section">
                    <div className="section-label">
                      {selectedItemTpl?.shortName ?? selectedItem.kind}
                    </div>
                    <label className="field-label">
                      Маркировка
                      <input
                        className="text-input"
                        value={selectedItem.label}
                        onChange={(e) => updateItem(selectedItem.id, { label: e.target.value })}
                      />
                    </label>
                    <label className="field-label">
                      Слой CAD
                      <select
                        className="select-input"
                        value={selectedItem.layerId || 'layer-walls'}
                        onChange={(e) => updateItem(selectedItem.id, { layerId: e.target.value })}
                      >
                        {layers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <label className="field-label">
                        Высота h (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={0}
                          max={ceilingHeightMm}
                          step={50}
                          value={selectedItem.heightMm}
                          onChange={(e) =>
                            updateItem(selectedItem.id, { heightMm: Number(e.target.value) || 0 })
                          }
                        />
                      </label>
                      <label className="field-label">
                        Угол (°)
                        <div style={{ display: 'flex', gap: 3 }}>
                          <input
                            type="number"
                            className="text-input"
                            step={15}
                            value={selectedItem.rotationDeg}
                            onChange={(e) =>
                              updateItem(selectedItem.id, {
                                rotationDeg: ((Number(e.target.value) || 0) % 360 + 360) % 360,
                              })
                            }
                          />
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() =>
                              updateItem(selectedItem.id, {
                                rotationDeg: (selectedItem.rotationDeg + 90) % 360,
                              })
                            }
                            title="Повернуть на 90° (R)"
                          >
                            <RotateCw size={12} />
                          </button>
                        </div>
                      </label>
                    </div>

                    {selectedItemTpl?.isContainer && (() => {
                      const span = getContainerVerticalSpanMm(selectedItem);
                      if (!span) return null;
                      return (
                        <div
                          style={{
                            padding: '5px 7px',
                            borderRadius: 5,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: 10.5,
                            fontFamily: 'var(--font-mono)',
                          }}
                          title="Если высота IP-камеры попадает в этот диапазон (±200 мм), корпус перегораживает её обзор"
                        >
                          Отметка Z: <strong>{span.bottomMm}–{span.topMm} мм</strong> (H={span.bodyHeightMm})
                        </div>
                      );
                    })()}

                    {!selectedItemTpl?.isContainer && (
                      <>
                        <label className="field-label">
                          Кабель
                          <input
                            className="text-input"
                            value={selectedItem.cableSpec}
                            onChange={(e) =>
                              updateItem(selectedItem.id, { cableSpec: e.target.value })
                            }
                          />
                        </label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                          <label className="field-label">
                            Мощн. (Вт)
                            <input
                              type="number"
                              className="text-input"
                              min={0}
                              step={50}
                              value={selectedItem.powerW}
                              onChange={(e) =>
                                updateItem(selectedItem.id, { powerW: Number(e.target.value) || 0 })
                              }
                            />
                          </label>
                          <label className="field-label">
                            PoE (Вт)
                            <input
                              type="number"
                              className="text-input"
                              min={0}
                              step={1}
                              value={selectedItem.poeW}
                              onChange={(e) =>
                                updateItem(selectedItem.id, { poeW: Number(e.target.value) || 0 })
                              }
                            />
                          </label>
                        </div>
                      </>
                    )}

                    {selectedItemTpl?.isSocketBlockable && (
                      <div className="form-section" style={{ marginTop: 2 }}>
                        <div className="section-label">Блочность (добавить пост рядом)</div>
                        <div className="fp-block-btns">
                          <button
                            type="button"
                            className="fp-block-btn"
                            onClick={() => addSocketBlockNeighbor(selectedItem.id, 'fp-socket-220')}
                            title="Пристыковать розетку 220В вплотную в этот же блок"
                          >
                            + 220В
                          </button>
                          <button
                            type="button"
                            className="fp-block-btn"
                            onClick={() => addSocketBlockNeighbor(selectedItem.id, 'fp-rj45-2')}
                            title="Пристыковать розетку 2×RJ-45 вплотную в этот же блок"
                          >
                            + RJ-45
                          </button>
                          <button
                            type="button"
                            className="fp-block-btn"
                            onClick={() => addSocketBlockNeighbor(selectedItem.id, 'fp-switch-1g')}
                            title="Пристыковать выключатель вплотную в этот же блок"
                          >
                            + Выкл.
                          </button>
                        </div>
                      </div>
                    )}

                    {(selectedItem.kind === 'wifi-ceiling' || selectedItem.kind === 'wifi-wall') && (
                      <>
                        {selectedItemTpl?.wifiSpec && (
                          <div
                            style={{
                              padding: '6px 8px',
                              borderRadius: 6,
                              background: 'var(--bg-surface)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: 10.5,
                              lineHeight: 1.45,
                              fontFamily: 'var(--font-mono)',
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#06b6d4', marginBottom: 2 }}>
                              {selectedItemTpl.wifiSpec.vendor} {selectedItemTpl.wifiSpec.model}
                            </div>
                            <div>
                              2.4G: {selectedItemTpl.wifiSpec.tx24Dbm} дБм / {selectedItemTpl.wifiSpec.gain24Dbi} дБи
                            </div>
                            <div>
                              5G: {selectedItemTpl.wifiSpec.tx5Dbm} дБм / {selectedItemTpl.wifiSpec.gain5Dbi} дБи
                            </div>
                          </div>
                        )}
                        <label className="field-label">
                          Радиус круга Wi-Fi (м)
                          <input
                            type="number"
                            className="text-input"
                            min={1}
                            max={25}
                            step={0.5}
                            value={selectedItem.wifiRadiusM ?? 6}
                            onChange={(e) =>
                              updateItem(selectedItem.id, { wifiRadiusM: Number(e.target.value) || 6 })
                            }
                          />
                        </label>
                      </>
                    )}

                    {(selectedItem.kind === 'cam-dome' || selectedItem.kind === 'cam-bullet') && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <label className="field-label">
                          Дальн. (м)
                          <input
                            type="number"
                            className="text-input"
                            min={1}
                            max={30}
                            step={0.5}
                            value={selectedItem.camRangeM ?? 6}
                            onChange={(e) =>
                              updateItem(selectedItem.id, { camRangeM: Number(e.target.value) || 6 })
                            }
                          />
                        </label>
                        <label className="field-label">
                          Угол (°)
                          <input
                            type="number"
                            className="text-input"
                            min={20}
                            max={160}
                            step={5}
                            value={selectedItem.camFovDeg ?? 85}
                            onChange={(e) =>
                              updateItem(selectedItem.id, { camFovDeg: Number(e.target.value) || 85 })
                            }
                          />
                        </label>
                      </div>
                    )}

                    {selectedItem.kind === 'rj45-2' && (
                      <div
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <label className="check-row" style={{ fontSize: 11 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedItem.splitPairs100M)}
                            onChange={() => toggleItemSplit100M(selectedItem.id)}
                          />
                          <span>1 кабель UTP на 2 порта (2×100М)</span>
                        </label>
                        {selectedItem.splitPairs100M && (
                          <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.35 }}>
                            T568B 4+4ж: Порт A (1-2 Б-Ор/Ор, 3-6 Б-Зел/Зел) · Порт B (1-2 Б-Син/Син, 3-6 Б-Кор/Кор)
                          </div>
                        )}
                      </div>
                    )}

                    {selectedItem.kind !== 'elec-panel' && (() => {
                      const allElecPanels = items.filter((i) => i.kind === 'elec-panel');
                      if (allElecPanels.length <= 1) return null;
                      const powerRoutes = routes.filter((rt) => {
                        if (rt.cableType !== 'power-vvg') return false;
                        if (rt.fromItemId !== selectedItem.id && rt.toItemId !== selectedItem.id) {
                          return false;
                        }
                        const peerId =
                          rt.fromItemId === selectedItem.id ? rt.toItemId : rt.fromItemId;
                        return allElecPanels.some((p) => p.id === peerId);
                      });
                      if (powerRoutes.length === 0) return null;
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {powerRoutes.map((rt) => {
                            const curPanelId =
                              rt.fromItemId === selectedItem.id ? rt.toItemId : rt.fromItemId;
                            return (
                              <label key={rt.id} className="field-label">
                                Щит питания (перенести кабель)
                                <select
                                  className="select-input"
                                  value={curPanelId}
                                  onChange={(e) =>
                                    reassignPowerRoutePanel(rt.id, e.target.value)
                                  }
                                >
                                  {allElecPanels.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            );
                          })}
                        </div>
                      );
                    })()}

                    <button
                      type="button"
                      className="danger-btn full"
                      onClick={() => removeItem(selectedItem.id)}
                    >
                      <Trash2 size={13} />
                      Удалить
                    </button>
                  </div>
                </div>
              )}

              {selectedWall && (() => {
                const reinforced = isWallReinforced(selectedWall);
                const wallRf = computeWallRfLossDb(
                  selectedWall.material,
                  selectedWall.thicknessMm,
                  reinforced
                );
                return (
                  <div className="form-section">
                    <div className="section-label">Стена (ГОСТ 2.306)</div>
                    <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                      Длина:{' '}
                      <strong>{Math.round(getWallLengthMm(selectedWall))} мм</strong>
                    </div>
                    <label className="field-label">
                      Толщина (10–2000 мм)
                      <input
                        type="number"
                        className="text-input"
                        min={10}
                        max={2000}
                        step={10}
                        value={selectedWall.thicknessMm}
                        onChange={(e) =>
                          updateWall(selectedWall.id, {
                            thicknessMm: Math.max(10, Math.min(2000, Number(e.target.value) || 150)),
                          })
                        }
                      />
                    </label>
                    <label className="field-label">
                      Материал (RF и оптика)
                      <select
                        className="select-input"
                        value={selectedWall.material}
                        onChange={(e) => {
                          const mat = e.target.value as WallMaterial;
                          updateWall(selectedWall.id, {
                            material: mat,
                            reinforced: mat === 'concrete',
                            thicknessMm:
                              mat === 'glass'
                                ? Math.min(selectedWall.thicknessMm, 40)
                                : Math.max(selectedWall.thicknessMm, 100),
                          });
                        }}
                      >
                        <option value="concrete">Бетон / ЖБ (несущая)</option>
                        <option value="brick">Кирпич (кладка с пустотами)</option>
                        <option value="drywall">Гипсокартон (ГКЛ)</option>
                        <option value="glass">Стеклянная перегородка (прозр.)</option>
                      </select>
                    </label>
                    {(selectedWall.material === 'concrete' || selectedWall.material === 'brick') && (
                      <label
                        className="check-row"
                        style={{ fontSize: 11.5 }}
                        title="Арматурная сетка создаёт эффект клетки Фарадея (+6 дБ на 2.4 ГГц / +10 дБ на 5 ГГц)"
                      >
                        <input
                          type="checkbox"
                          checked={reinforced}
                          onChange={(e) =>
                            updateWall(selectedWall.id, { reinforced: e.target.checked })
                          }
                        />
                        <span>Армирование (+6 / +10 дБ)</span>
                      </label>
                    )}
                    <div
                      style={{
                        padding: '5px 7px',
                        borderRadius: 5,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 10.5,
                        fontFamily: 'var(--font-mono)',
                        lineHeight: 1.4,
                      }}
                    >
                      <div>
                        Затухание RF ({selectedWall.thicknessMm} мм
                        {selectedWall.material === 'brick' ? ', пустоты' : ''}
                        {reinforced && (selectedWall.material === 'concrete' || selectedWall.material === 'brick')
                          ? ', арм.'
                          : ''}
                        ):
                      </div>
                      <div>
                        2.4G: <strong>-{wallRf.g24} дБ</strong> · 5G: <strong>-{wallRf.g5} дБ</strong>
                      </div>
                    </div>
                    {(() => {
                      const chordMm = Math.hypot(
                        selectedWall.x2 - selectedWall.x1,
                        selectedWall.y2 - selectedWall.y1
                      );
                      const curBulge = selectedWall.curveOffsetMm ?? 0;
                      const sliderLimit = Math.max(
                        5000,
                        Math.ceil((chordMm * 0.85) / 500) * 500,
                        Math.ceil((Math.abs(curBulge) + 1000) / 500) * 500
                      );
                      return (
                        <div className="field-label" style={{ gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span>Радиальный выгиб (мм)</span>
                            <input
                              type="number"
                              step={50}
                              value={curBulge}
                              onChange={(e) =>
                                updateWall(selectedWall.id, {
                                  curveOffsetMm: Number(e.target.value) || 0,
                                })
                              }
                              style={{ width: 88, textAlign: 'right' }}
                            />
                          </div>
                          <input
                            type="range"
                            min={-sliderLimit}
                            max={sliderLimit}
                            step={50}
                            value={curBulge}
                            onChange={(e) =>
                              updateWall(selectedWall.id, {
                                curveOffsetMm: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>
                      );
                    })()}
                    {Math.abs(selectedWall.curveOffsetMm ?? 0) >= 5 && (
                      <button
                        type="button"
                        className="secondary-btn full"
                        onClick={() => updateWall(selectedWall.id, { curveOffsetMm: 0 })}
                      >
                        Выпрямить стену
                      </button>
                    )}
                    <button
                      type="button"
                      className="danger-btn full"
                      onClick={() => removeWall(selectedWall.id)}
                    >
                      <Trash2 size={13} />
                      Удалить стену
                    </button>
                  </div>
                );
              })()}

              {selectedColumn && (() => {
                const col = selectedColumn;
                const reinforced = isColumnReinforced(col);
                const refThick = col.shape === 'round' ? col.widthMm : Math.min(col.widthMm, col.depthMm);
                const colRf = computeWallRfLossDb(col.material, refThick, reinforced);
                return (
                  <div className="form-section">
                    <div className="section-label">Колонна (ГОСТ 2.306)</div>
                    <div className="fp-meta-line">
                      {col.shape === 'round'
                        ? `Диаметр: Ø${col.widthMm} мм`
                        : `Сечение: ${col.widthMm} × ${col.depthMm} мм · ${col.rotationDeg}°`}
                    </div>

                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${col.shape === 'rect' ? 'active' : ''}`}
                        onClick={() => updateColumn(col.id, { shape: 'rect' })}
                      >
                        Прямоугольная
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${col.shape === 'round' ? 'active' : ''}`}
                        onClick={() =>
                          updateColumn(col.id, { shape: 'round', depthMm: col.widthMm })
                        }
                      >
                        Круглая
                      </button>
                    </div>

                    {col.shape === 'round' ? (
                      <label className="field-label">
                        Диаметр (150–3000 мм)
                        <input
                          type="number"
                          className="text-input"
                          min={150}
                          max={3000}
                          step={50}
                          value={col.widthMm}
                          onChange={(e) => {
                            const d = Number(e.target.value) || 500;
                            updateColumn(col.id, { widthMm: d, depthMm: d });
                          }}
                        />
                      </label>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <label className="field-label">
                          Ширина (мм)
                          <input
                            type="number"
                            className="text-input"
                            min={150}
                            max={3000}
                            step={50}
                            value={col.widthMm}
                            onChange={(e) =>
                              updateColumn(col.id, { widthMm: Number(e.target.value) || 500 })
                            }
                          />
                        </label>
                        <label className="field-label">
                          Глубина (мм)
                          <input
                            type="number"
                            className="text-input"
                            min={150}
                            max={3000}
                            step={50}
                            value={col.depthMm}
                            onChange={(e) =>
                              updateColumn(col.id, { depthMm: Number(e.target.value) || 500 })
                            }
                          />
                        </label>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {[400, 500, 600, 800].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className="secondary-btn"
                          style={{ padding: '3px 7px', fontSize: 10.5 }}
                          onClick={() => updateColumn(col.id, { widthMm: sz, depthMm: sz })}
                        >
                          {col.shape === 'round' ? `Ø${sz}` : `${sz}×${sz}`}
                        </button>
                      ))}
                    </div>

                    {col.shape === 'rect' && (
                      <div className="field-label" style={{ gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Поворот (°)</span>
                          <input
                            type="number"
                            step={5}
                            value={col.rotationDeg}
                            onChange={(e) =>
                              updateColumn(col.id, { rotationDeg: Number(e.target.value) || 0 })
                            }
                            style={{ width: 72, textAlign: 'right' }}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {[0, 30, 45, 90].map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              className="secondary-btn"
                              style={{ flex: 1, padding: '3px 0', fontSize: 10.5 }}
                              onClick={() => updateColumn(col.id, { rotationDeg: deg })}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <label className="field-label">
                      Материал (RF и оптика)
                      <select
                        className="select-input"
                        value={col.material}
                        onChange={(e) => {
                          const mat = e.target.value as ColumnMaterial;
                          updateColumn(col.id, {
                            material: mat,
                            reinforced: mat === 'concrete',
                          });
                        }}
                      >
                        <option value="concrete">Бетон / ЖБ (несущая)</option>
                        <option value="brick">Кирпич (кладка)</option>
                      </select>
                    </label>

                    <label
                      className="check-row"
                      style={{ fontSize: 11.5 }}
                      title="Арматурный каркас создаёт эффект клетки Фарадея (+6 дБ на 2.4 ГГц / +10 дБ на 5 ГГц)"
                    >
                      <input
                        type="checkbox"
                        checked={reinforced}
                        onChange={(e) => updateColumn(col.id, { reinforced: e.target.checked })}
                      />
                      <span>Армирование (+6 / +10 дБ)</span>
                    </label>

                    <div
                      style={{
                        padding: '5px 7px',
                        borderRadius: 5,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 10.5,
                        fontFamily: 'var(--font-mono)',
                        lineHeight: 1.4,
                      }}
                    >
                      <div>
                        Затухание RF ({refThick} мм{col.material === 'brick' ? ', кладка' : ''}
                        {reinforced ? ', арм.' : ''}):
                      </div>
                      <div>
                        2.4G: <strong>-{colRf.g24} дБ</strong> · 5G: <strong>-{colRf.g5} дБ</strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="secondary-btn full"
                      onClick={() => duplicateColumn(col.id, col.widthMm + 300, 0)}
                    >
                      <Copy size={13} />
                      Дублировать колонну
                    </button>
                    <button
                      type="button"
                      className="danger-btn full"
                      onClick={() => removeColumn(col.id)}
                    >
                      <Trash2 size={13} />
                      Удалить колонну
                    </button>
                  </div>
                );
              })()}

              {selectedOpening && (() => {
                const op = selectedOpening;
                const isDoor = op.kind === 'door' || op.kind === 'glass-door';
                const isArch = op.kind === 'arch';
                const doorMat = resolveOpeningDoorMaterial(op);
                const matMeta = DOOR_MATERIAL_META[doorMat];
                const hingeSide = op.hingeSide ?? 'left';
                const isDouble = Boolean(op.doubleLeaf);
                const curH = op.heightMm ?? (isDoor ? 2100 : isArch ? 2200 : 1500);
                return (
                  <div className="form-section">
                    <div className="section-label">
                      {isArch
                        ? 'Пустой проём / арка'
                        : !isDoor
                          ? 'Окно'
                          : isDouble
                            ? 'Двойная дверь (2 створки)'
                            : 'Дверь (1 створка)'}
                    </div>
                    <div className="fp-meta-line">
                      Проём: <strong>{op.widthMm} × {curH} мм</strong>
                    </div>

                    {isArch && (
                      <>
                        <div
                          style={{
                            padding: '5px 7px',
                            borderRadius: 5,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: 10.5,
                            fontFamily: 'var(--font-mono)',
                            lineHeight: 1.4,
                          }}
                        >
                          <div>RF: <strong>0 дБ</strong> (свободный проход)</div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            Оптика: прозрачен для камер (FOV)
                          </div>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn full"
                          onClick={() =>
                            updateOpening(op.id, {
                              kind: 'door',
                              doorMaterial: 'wood',
                              hingeSide: 'left',
                              heightMm: 2100,
                            })
                          }
                        >
                          <DoorOpen size={12} />
                          Установить дверное полотно
                        </button>
                      </>
                    )}

                    {isDoor && (
                      <div className="segmented">
                        <button
                          type="button"
                          className={`seg-btn ${!isDouble ? 'active' : ''}`}
                          onClick={() =>
                            updateOpening(op.id, {
                              doubleLeaf: false,
                              widthMm: op.widthMm > 1200 ? 900 : op.widthMm,
                            })
                          }
                        >
                          Одинарная
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${isDouble ? 'active' : ''}`}
                          onClick={() =>
                            updateOpening(op.id, {
                              doubleLeaf: true,
                              widthMm: op.widthMm < 1200 ? 1400 : op.widthMm,
                            })
                          }
                        >
                          Двойная (2×)
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <label className="field-label">
                        Ширина (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={500}
                          max={4000}
                          step={50}
                          value={op.widthMm}
                          onChange={(e) =>
                            updateOpening(op.id, {
                              widthMm: Number(e.target.value) || 900,
                            })
                          }
                        />
                      </label>
                      <label className="field-label">
                        Высота (мм)
                        <input
                          type="number"
                          className="text-input"
                          min={600}
                          max={3800}
                          step={50}
                          value={curH}
                          onChange={(e) =>
                            updateOpening(op.id, {
                              heightMm: Number(e.target.value) || (isDoor ? 2100 : 1500),
                            })
                          }
                        />
                      </label>
                    </div>

                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {(isArch
                        ? [900, 1200, 1500, 2000, 2500]
                        : isDoor
                          ? [700, 800, 900, 1000, 1200, 1400, 1600]
                          : [900, 1200, 1500, 1800, 2400]
                      ).map(
                        (wPreset) => (
                          <button
                            key={wPreset}
                            type="button"
                            className="secondary-btn"
                            style={{ padding: '2px 6px', fontSize: 10.5 }}
                            onClick={() => updateOpening(op.id, { widthMm: wPreset })}
                          >
                            {wPreset}
                          </button>
                        )
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Высота:</span>
                      {(isArch ? [2100, 2200, 2500] : isDoor ? [2000, 2100, 2300] : [1200, 1500, 1800]).map((hPreset) => (
                        <button
                          key={hPreset}
                          type="button"
                          className="secondary-btn"
                          style={{ padding: '2px 6px', fontSize: 10.5 }}
                          onClick={() => updateOpening(op.id, { heightMm: hPreset })}
                        >
                          {hPreset}
                        </button>
                      ))}
                    </div>

                    {isDoor && (
                      <>
                        {!isDouble && (
                          <div className="field-label" style={{ gap: 4 }}>
                            <span>Петли (сторона открывания)</span>
                            <div className="segmented">
                              <button
                                type="button"
                                className={`seg-btn ${hingeSide === 'left' ? 'active' : ''}`}
                                onClick={() => updateOpening(op.id, { hingeSide: 'left' })}
                              >
                                Слева
                              </button>
                              <button
                                type="button"
                                className={`seg-btn ${hingeSide === 'right' ? 'active' : ''}`}
                                onClick={() => updateOpening(op.id, { hingeSide: 'right' })}
                              >
                                Справа
                              </button>
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          className="secondary-btn full"
                          onClick={() =>
                            updateOpening(op.id, {
                              swingSide: op.swingSide === 1 ? -1 : 1,
                            })
                          }
                        >
                          <RotateCw size={12} />
                          Открывание: внутрь / наружу
                        </button>

                        <label className="field-label">
                          Материал двери (RF и оптика)
                          <select
                            className="select-input"
                            value={doorMat}
                            onChange={(e) =>
                              updateOpening(op.id, {
                                doorMaterial: e.target.value as DoorMaterial,
                              })
                            }
                          >
                            {(Object.keys(DOOR_MATERIAL_META) as DoorMaterial[]).map((mk) => (
                              <option key={mk} value={mk}>
                                {DOOR_MATERIAL_META[mk].label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div
                          style={{
                            padding: '5px 7px',
                            borderRadius: 5,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: 10.5,
                            fontFamily: 'var(--font-mono)',
                            lineHeight: 1.4,
                          }}
                        >
                          <div>
                            RF ({matMeta.shortLabel}): 2.4G <strong>-{matMeta.g24} дБ</strong> · 5G{' '}
                            <strong>-{matMeta.g5} дБ</strong>
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {matMeta.transparent
                              ? 'Оптика: прозрачна для камер (FOV)'
                              : 'Оптика: перекрывает обзор камер'}
                          </div>
                        </div>
                      </>
                    )}

                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Тяните синие ручки на краях проёма, чтобы изменить ширину, или центр — для сдвига вдоль стены.
                    </div>

                    <button
                      type="button"
                      className="danger-btn full"
                      onClick={() => removeOpening(op.id)}
                    >
                      <Trash2 size={13} />
                      Удалить проём
                    </button>
                  </div>
                );
              })()}

              {selectedRoom && (
                <div className="form-section">
                  <div className="section-label">Помещение</div>
                  <label className="field-label">
                    Название
                    <input
                      className="text-input"
                      value={selectedRoom.name}
                      onChange={(e) => updateRoomLabel(selectedRoom.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    Площадь (м²)
                    <input
                      type="number"
                      className="text-input"
                      min={0}
                      step={0.5}
                      value={selectedRoom.areaM2 ?? ''}
                      onChange={(e) =>
                        updateRoomLabel(selectedRoom.id, {
                          areaM2: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary-btn full"
                    onClick={() => redetectRoomPolygon(selectedRoom.id)}
                  >
                    <Sparkles size={13} />
                    Автоопределить границы по стенам
                  </button>
                  <p className="hint-line" style={{ margin: 0 }}>
                    Тяните жёлтые углы на чертеже для правки контура, «+» на стороне добавляет угол, 2×ЛКМ по углу удаляет его.
                  </p>
                  <button
                    type="button"
                    className="danger-btn full"
                    onClick={() => removeRoomLabel(selectedRoom.id)}
                  >
                    <Trash2 size={13} />
                    Удалить
                  </button>
                </div>
              )}

              {selectedRoute && (
                <div className="form-section">
                  <div className="section-label">Кабельная трасса</div>
                  <label className="field-label">
                    Линия
                    <input
                      className="text-input"
                      value={selectedRoute.label}
                      onChange={(e) => updateRoute(selectedRoute.id, { label: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    Марка кабеля
                    <input
                      className="text-input"
                      value={selectedRoute.cableSpec}
                      onChange={(e) => updateRoute(selectedRoute.id, { cableSpec: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    Слой CAD
                    <select
                      className="select-input"
                      value={selectedRoute.layerId || 'layer-power'}
                      onChange={(e) => updateRoute(selectedRoute.id, { layerId: e.target.value })}
                    >
                      {layers.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                    Длина (+опуски +15%):{' '}
                    <strong>
                      {computeRouteLengthMeters(selectedRoute, items, ceilingHeightMm)} м
                    </strong>
                  </div>
                  {selectedRoute.cableType === 'power-vvg' && (() => {
                    const allElecPanels = items.filter((i) => i.kind === 'elec-panel');
                    if (allElecPanels.length <= 1) return null;
                    const a = items.find((i) => i.id === selectedRoute.fromItemId);
                    const b = items.find((i) => i.id === selectedRoute.toItemId);
                    const curPanel =
                      a?.kind === 'elec-panel' ? a : b?.kind === 'elec-panel' ? b : null;
                    if (!curPanel) return null;
                    return (
                      <label className="field-label">
                        Щит подключения (перенести кабель)
                        <select
                          className="select-input"
                          value={curPanel.id}
                          onChange={(e) =>
                            reassignPowerRoutePanel(selectedRoute.id, e.target.value)
                          }
                        >
                          {allElecPanels.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })()}
                  {selectedRoute.cableType === 'utp-cat6' && (() => {
                    const a = items.find((i) => i.id === selectedRoute.fromItemId);
                    const b = items.find((i) => i.id === selectedRoute.toItemId);
                    const rackPeer =
                      a && (a.kind === 'rack-floor' || a.kind === 'rack-wall')
                        ? a
                        : b && (b.kind === 'rack-floor' || b.kind === 'rack-wall')
                          ? b
                          : null;
                    const pairMate = selectedRoute.sharedCableGroupId
                      ? routes.find(
                          (r) =>
                            r.id !== selectedRoute.id &&
                            r.sharedCableGroupId === selectedRoute.sharedCableGroupId
                        )
                      : null;
                    const pairCandidates = rackPeer
                      ? routes.filter(
                          (r) =>
                            r.id !== selectedRoute.id &&
                            r.cableType === 'utp-cat6' &&
                            !r.splitPairs100M &&
                            !r.sharedCableGroupId &&
                            (r.fromItemId === rackPeer.id || r.toItemId === rackPeer.id)
                        )
                      : [];
                    return (
                      <div
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 600 }}>
                          Расщепление UTP (2×100 Мбит/с · 4+4 жилы)
                        </div>
                        {!selectedRoute.sharedCableGroupId && (
                          <label className="check-row" style={{ fontSize: 11 }}>
                            <input
                              type="checkbox"
                              checked={Boolean(selectedRoute.splitPairs100M)}
                              onChange={() => toggleRouteSplit100M(selectedRoute.id)}
                            />
                            <span>1 кабель на 2 порта (2×100М)</span>
                          </label>
                        )}
                        {selectedRoute.sharedCableGroupId ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 10.5, color: '#f59e0b', lineHeight: 1.35 }}>
                              Общий 8-жильный кабель · Канал{' '}
                              <strong>
                                {selectedRoute.sharedCableChannel === 'B'
                                  ? 'B (Б-Син/Син + Б-Кор/Кор)'
                                  : 'A (Б-Ор/Ор + Б-Зел/Зел)'}
                              </strong>
                              {pairMate ? ` · пара: ${pairMate.label}` : ''}
                            </div>
                            <button
                              type="button"
                              className="secondary-btn full"
                              onClick={() => unpairSplitCableRoute(selectedRoute.id)}
                            >
                              Разъединить на 2 кабеля (1 Гбит/с)
                            </button>
                          </div>
                        ) : (
                          !selectedRoute.splitPairs100M &&
                          pairCandidates.length > 0 && (
                            <label className="field-label">
                              Объединить в 1 кабель UTP с линией:
                              <select
                                className="select-input"
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    pairRoutesIntoSplitCable(selectedRoute.id, e.target.value);
                                  }
                                }}
                              >
                                <option value="">— выбрать 2-е устройство (канал B) —</option>
                                {pairCandidates.slice(0, 60).map((cand) => (
                                  <option key={cand.id} value={cand.id}>
                                    {cand.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )
                        )}
                      </div>
                    );
                  })()}

                  {selectedRoute.cableType !== 'power-vvg' && (() => {
                    const a = items.find((i) => i.id === selectedRoute.fromItemId);
                    const b = items.find((i) => i.id === selectedRoute.toItemId);
                    const rackPeer =
                      a && (a.kind === 'rack-floor' || a.kind === 'rack-wall')
                        ? a
                        : b && (b.kind === 'rack-floor' || b.kind === 'rack-wall')
                          ? b
                          : null;
                    const endItem = rackPeer?.id === a?.id ? b : a;
                    if (!rackPeer || !endItem) return null;
                    const st = resolveFloorplanLineRackStatus(
                      selectedRoute.id,
                      endItem.id,
                      rackPeer.nestedRack?.devices ?? [],
                      rackPeer.nestedRack?.cables ?? [],
                      rackPeer.nestedRack?.incomingLines ?? []
                    );
                    return (
                      <div
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          background: 'rgba(15,23,42,0.22)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: 11,
                        }}
                      >
                        <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>
                          Шкаф {rackPeer.label}:
                        </div>
                        <strong
                          style={{
                            color: st.patchedToSwitch
                              ? '#22c55e'
                              : st.terminated
                                ? '#f59e0b'
                                : '#38bdf8',
                          }}
                        >
                          {st.summary}
                        </strong>
                      </div>
                    );
                  })()}
                  <p className="hint-line">
                    {allowDirectRoutes
                      ? 'Включены прямые линии.'
                      : 'Режим 90°: перетягивание точки сохраняет прямые углы.'}
                  </p>
                  <button
                    type="button"
                    className="danger-btn full"
                    onClick={() => removeRoute(selectedRoute.id)}
                  >
                    <Trash2 size={13} />
                    Удалить трассу
                  </button>
                </div>
              )}

              {!selectedId && (
                <div className="form-section">
                  <div className="section-label">Управление CAD-планом</div>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Сетка:</strong> регулируется до <code>1 мм</code> в нижней строке или вкладке «Сетка».
                  </p>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Стыковка стен:</strong> тяните синие квадраты на концах стены к углу или телу другой стены (<code>Ctrl</code> — тянуть весь угол, <code>Shift</code> — без магнита).
                  </p>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Копирование:</strong> <code>Alt + перетягивание</code> по элементу или <code>Ctrl+C</code> / <code>Ctrl+V</code> (вставит у курсора).
                  </p>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Привязка к стене:</strong> подведите розетку/шкаф к стене и подержите <code>0.2 с</code> — прищёлкнется и развернётся.
                  </p>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Поворот:</strong> тяните синий кружок над выбранным объектом или жмите <code>R</code>.
                  </p>
                  <p className="hint-line" style={{ margin: 0 }}>
                    • <strong>Панели:</strong> тяните за шапку к левому или правому краю (магнит), регулируйте разделитель между блоками или жмите <strong>ПКМ</strong>.
                  </p>
                </div>
              )}
            </div>
          </aside>
        );

        const canCopyFp =
          multiSelTotal > 0 || (selectedId !== null && (selectedKind === 'item' || selectedKind === 'wall'));
        const fpBgContextItems: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            disabled: !canCopyFp,
            onClick: () => copyCurrentSelection(),
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label: 'Вставить сюда',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: !hasClipboard,
            onClick: () => pasteClipboardAt(),
          },
          { kind: 'separator' },
          {
            kind: 'action',
            prefId: 'common.undo',
            label: 'Отменить',
            shortcut: getHotkeyLabel('undo', hotkeyOverrides),
            icon: <Undo2 size={13} />,
            disabled: !canUndo,
            onClick: () => undo(),
          },
          {
            kind: 'action',
            prefId: 'common.redo',
            label: 'Повторить',
            shortcut: getHotkeyLabel('redo', hotkeyOverrides),
            icon: <Redo2 size={13} />,
            disabled: !canRedo,
            onClick: () => redo(),
          },
          {
            kind: 'action',
            prefId: 'common.save',
            label: 'Сохранить проект',
            shortcut: getHotkeyLabel('save', hotkeyOverrides),
            icon: <Save size={13} />,
            onClick: () => onManualSave(),
          },
          { kind: 'separator' },
          {
            kind: 'submenu',
            id: 'fp-view',
            prefId: 'group.view',
            label: 'Вид и отображение',
            icon: <Eye size={13} />,
            children: [
              {
                kind: 'action',
                label: 'Вписать план в экран',
                icon: <Maximize2 size={13} />,
                onClick: () => fitView(),
              },
              { kind: 'separator' },
              {
                kind: 'action',
                label: 'Режим: УГО (ГОСТ)',
                checked: displayMode === 'ugo',
                onClick: () => setDisplayMode('ugo'),
              },
              {
                kind: 'action',
                label: 'Режим: 2D-силуэты',
                checked: displayMode === '2d',
                onClick: () => setDisplayMode('2d'),
              },
              { kind: 'separator' },
              {
                kind: 'action',
                label: 'Теплокарта Wi-Fi (RF)',
                checked: showWifiHeatmap,
                keepOpen: true,
                onClick: () => setShowWifiHeatmap(!useFloorplanStore.getState().showWifiHeatmap),
              },
              {
                kind: 'action',
                label: 'Обзоры IP-камер',
                checked: showCamFov,
                keepOpen: true,
                onClick: () => setShowCamFov(!useFloorplanStore.getState().showCamFov),
              },
              {
                kind: 'action',
                label: 'Размеры СПДС (мм)',
                checked: showDimensions,
                keepOpen: true,
                onClick: () => setShowDimensions(!useFloorplanStore.getState().showDimensions),
              },
            ],
          },
        ];

        return (
          <DockWorkspaceLayout
            layoutKey="floorplan"
            className="fp-main"
            defaultColumnWidthPx={232}
            contextMenu={panelCtxMenu}
            contextMenuItems={fpBgContextItems}
            onCloseContextMenu={() => setPanelCtxMenu(null)}
            panels={[
              {
                id: 'fp-catalog',
                title: 'Каталог',
                defaultSide: 'left',
                defaultGroupKey: 'fp-plan',
                defaultOrder: 0,
                defaultWeight: 58,
                className: 'fp-narrow-panel',
                content: fpCatalogPanel,
              },
              {
                id: 'fp-grid',
                title: 'Сетка',
                defaultSide: 'left',
                defaultGroupKey: 'fp-plan',
                defaultOrder: 0,
                defaultWeight: 58,
                className: 'fp-narrow-panel',
                content: fpGridPanel,
              },
              {
                id: 'fp-cables',
                title: 'Трассы',
                defaultSide: 'left',
                defaultGroupKey: 'fp-plan',
                defaultOrder: 0,
                defaultWeight: 58,
                className: 'fp-narrow-panel',
                content: fpCablesPanel,
              },
              {
                id: 'fp-layers',
                title: `Слои (${layers.length})`,
                defaultSide: 'left',
                defaultGroupKey: 'fp-layers',
                defaultOrder: 1,
                defaultWeight: 42,
                className: 'fp-narrow-panel',
                content: fpLayersPanel,
              },
              {
                id: 'fp-inspector',
                title: 'Инспектор',
                defaultSide: 'right',
                defaultGroupKey: 'fp-insp',
                defaultOrder: 0,
                defaultWeight: 100,
                className: 'fp-narrow-panel',
                content: fpInspectorPanel,
              },
            ]}
          >
            {fpCenterViewport}
          </DockWorkspaceLayout>
        );
      })()}

      <FloorplanNormsModal open={normsModalOpen} onClose={() => setNormsModalOpen(false)} />

      <FloorplanImportModal
        open={importModalOpen}
        hasExistingContent={walls.length > 0 || items.length > 0}
        onClose={() => setImportModalOpen(false)}
        onApply={(payload) => {
          applyImportedPlan(payload);
          window.setTimeout(() => fitView(), 60);
        }}
      />

      {/* Object-Aware Cascade Context Menu for 2D Floorplan entities (Items, Walls, Routes, Rooms) */}
      {entityCtxMenu && (() => {
        const closeEntityCtx = () => setEntityCtxMenu(null);
        let header: { title: string; subtitle?: string } | undefined;
        let menuItems: ContextMenuNode[] = [];
        const editableLayers = layers.filter(
          (l) => !l.locked && l.id !== 'layer-rooms' && l.id !== 'layer-underlay'
        );

        if (entityCtxMenu.kind === 'item') {
          const it = items.find((x) => x.id === entityCtxMenu.id);
          if (!it) return null;
          const tpl = resolveFloorplanTemplate(it.templateId);
          header = { title: it.label, subtitle: tpl?.shortName };
          if (tpl?.isContainer) {
            menuItems.push({
              kind: 'action',
              prefId: 'fp.open3d',
              label: 'Открыть 3D-редактор',
              icon: <Box size={13} />,
              variant: 'primary',
              onClick: () => onOpenNestedContainer(it),
            });
          }
          menuItems.push(
            {
              kind: 'action',
              prefId: 'common.copy',
              label: 'Копировать',
              shortcut: getHotkeyLabel('copy', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => {
                clipboardRef.current = { items: [it.id], walls: [] };
                setHasClipboard(true);
                setToast(`Скопировано: ${it.label} (${getHotkeyLabel('paste', hotkeyOverrides)} — вставить)`);
              },
            },
            {
              kind: 'action',
              prefId: 'common.paste',
              label: 'Вставить',
              shortcut: getHotkeyLabel('paste', hotkeyOverrides),
              icon: <ClipboardPaste size={13} />,
              disabled: !hasClipboard,
              onClick: () => pasteClipboardAt(entityCtxMenu.worldPt),
            },
            {
              kind: 'action',
              prefId: 'fp.duplicate',
              label: 'Дублировать рядом',
              shortcut: getHotkeyLabel('duplicate', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => duplicateItem(it.id, it.x + 250, it.y + 250, it.rotationDeg),
            },
            {
              kind: 'action',
              prefId: 'fp.rotate90',
              label: 'Повернуть +90°',
              shortcut: getHotkeyLabel('rotate90', hotkeyOverrides),
              icon: <RotateCw size={13} />,
              onClick: () =>
                updateItem(it.id, { rotationDeg: ((Math.round(it.rotationDeg) + 90) % 360 + 360) % 360 }),
            },
            {
              kind: 'action',
              prefId: 'fp.routeFrom',
              label: 'Проложить трассу отсюда',
              icon: <Cable size={13} />,
              onClick: () => {
                setTool('route');
                startOrFinishRoute(it.id);
              },
            },
            {
              kind: 'action',
              prefId: 'fp.delete',
              label: 'Удалить точку',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeItem(it.id),
            },
            { kind: 'separator' }
          );

          if (tpl?.isSocketBlockable) {
            const blockChildren: ContextMenuNode[] = [
              {
                kind: 'action',
                label: '+ Розетка 220В в блок',
                icon: <Plus size={13} />,
                onClick: () => addSocketBlockNeighbor(it.id, 'fp-outlet-220'),
              },
              {
                kind: 'action',
                label: '+ Розетка RJ-45 в блок',
                icon: <Plus size={13} />,
                onClick: () => addSocketBlockNeighbor(it.id, 'fp-rj45-single'),
              },
              {
                kind: 'action',
                label: '+ Выключатель в блок',
                icon: <Plus size={13} />,
                onClick: () => addSocketBlockNeighbor(it.id, 'fp-switch-1g'),
              },
            ];
            if (it.blockGroupId) {
              blockChildren.push(
                { kind: 'separator' },
                {
                  kind: 'action',
                  label: 'Отцепить от блока',
                  onClick: () => updateItem(it.id, { blockGroupId: undefined }),
                }
              );
            }
            menuItems.push({
              kind: 'submenu',
              id: 'fp-socket-block',
              prefId: 'group.fp.socketBlock',
              label: 'Блок розеток',
              icon: <Grid2X2 size={13} />,
              children: blockChildren,
            });
          }

          if (editableLayers.length > 0) {
            menuItems.push({
              kind: 'submenu',
              id: 'fp-item-layer',
              prefId: 'group.fp.layer',
              label: 'Перенести в слой',
              icon: <Layers size={13} />,
              children: editableLayers.map((l) => ({
                kind: 'action',
                label: l.name,
                checked: it.layerId === l.id,
                onClick: () => {
                  updateItem(it.id, { layerId: l.id });
                  setToast(`«${it.label}» перенесён в слой «${l.name}»`);
                },
              })),
            });
          }
        } else if (entityCtxMenu.kind === 'column') {
          const col = columns.find((x) => x.id === entityCtxMenu.id);
          if (!col) return null;
          const reinforced = isColumnReinforced(col);
          header = {
            title: 'Колонна',
            subtitle:
              col.shape === 'round'
                ? `Круглая · Ø${col.widthMm} мм`
                : `${col.widthMm} × ${col.depthMm} мм · ${col.rotationDeg}°`,
          };
          menuItems.push(
            {
              kind: 'action',
              prefId: 'common.copy',
              label: 'Копировать',
              shortcut: getHotkeyLabel('copy', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => {
                clipboardRef.current = { items: [], walls: [], columns: [col.id] };
                setHasClipboard(true);
                setToast(`Колонна скопирована (${getHotkeyLabel('paste', hotkeyOverrides)} — вставить)`);
              },
            },
            {
              kind: 'action',
              prefId: 'common.paste',
              label: 'Вставить',
              shortcut: getHotkeyLabel('paste', hotkeyOverrides),
              icon: <ClipboardPaste size={13} />,
              disabled: !hasClipboard,
              onClick: () => pasteClipboardAt(entityCtxMenu.worldPt),
            },
            {
              kind: 'action',
              prefId: 'fp.duplicate',
              label: 'Дублировать колонну',
              shortcut: getHotkeyLabel('duplicate', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => duplicateColumn(col.id, col.widthMm + 300, 0),
            },
            ...(col.shape === 'rect'
              ? [
                  {
                    kind: 'action' as const,
                    label: 'Повернуть на 45°',
                    shortcut: getHotkeyLabel('rotate90', hotkeyOverrides),
                    icon: <RotateCw size={13} />,
                    onClick: () =>
                      updateColumn(col.id, { rotationDeg: (col.rotationDeg + 45) % 360 }),
                  },
                ]
              : []),
            {
              kind: 'action',
              prefId: 'fp.delete',
              label: 'Удалить колонну',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeColumn(col.id),
            },
            { kind: 'separator' },
            {
              kind: 'submenu',
              id: 'fp-col-shape',
              label: 'Форма колонны',
              icon: <Square size={13} />,
              children: [
                {
                  kind: 'action',
                  label: 'Прямоугольная / квадратная',
                  checked: col.shape === 'rect',
                  onClick: () => updateColumn(col.id, { shape: 'rect' }),
                },
                {
                  kind: 'action',
                  label: 'Круглая',
                  checked: col.shape === 'round',
                  onClick: () => updateColumn(col.id, { shape: 'round', depthMm: col.widthMm }),
                },
              ],
            },
            {
              kind: 'submenu',
              id: 'fp-col-mat',
              label: 'Материал колонны',
              icon: <Layers size={13} />,
              children: [
                {
                  kind: 'action',
                  label: 'Бетон / ЖБ (несущая)',
                  checked: col.material === 'concrete',
                  onClick: () => updateColumn(col.id, { material: 'concrete', reinforced: true }),
                },
                {
                  kind: 'action',
                  label: 'Кирпич (кладка)',
                  checked: col.material === 'brick',
                  onClick: () => updateColumn(col.id, { material: 'brick', reinforced: false }),
                },
                { kind: 'separator' },
                {
                  kind: 'action',
                  label: 'Армирование (+6 / +10 дБ)',
                  checked: reinforced,
                  onClick: () => updateColumn(col.id, { reinforced: !reinforced }),
                },
              ],
            },
            { kind: 'separator' }
          );
        } else if (entityCtxMenu.kind === 'wall') {
          const w = walls.find((x) => x.id === entityCtxMenu.id);
          if (!w) return null;
          const pr = projectPointOnWall(entityCtxMenu.worldPt.x, entityCtxMenu.worldPt.y, w);
          const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;
          const reinforced = isWallReinforced(w);
          header = { title: 'Стена', subtitle: `${Math.round(getWallLengthMm(w))} × ${w.thicknessMm} мм` };
          menuItems.push(
            {
              kind: 'action',
              prefId: 'common.copy',
              label: 'Копировать',
              shortcut: getHotkeyLabel('copy', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => {
                clipboardRef.current = { items: [], walls: [w.id] };
                setHasClipboard(true);
                setToast(`Стена скопирована (${getHotkeyLabel('paste', hotkeyOverrides)} — вставить)`);
              },
            },
            {
              kind: 'action',
              prefId: 'common.paste',
              label: 'Вставить',
              shortcut: getHotkeyLabel('paste', hotkeyOverrides),
              icon: <ClipboardPaste size={13} />,
              disabled: !hasClipboard,
              onClick: () => pasteClipboardAt(entityCtxMenu.worldPt),
            },
            {
              kind: 'action',
              prefId: 'fp.duplicate',
              label: 'Дублировать стену',
              shortcut: getHotkeyLabel('duplicate', hotkeyOverrides),
              icon: <Copy size={13} />,
              onClick: () => duplicateWall(w.id, 350, 350),
            },
            {
              kind: 'action',
              prefId: 'fp.wallCurve',
              label: isCurved ? 'Выпрямить стену' : 'Сделать дугой',
              icon: <RotateCw size={13} />,
              onClick: () =>
                updateWall(w.id, {
                  curveOffsetMm: isCurved ? 0 : Math.round(Math.max(300, getWallLengthMm(w) * 0.2)),
                }),
            },
            {
              kind: 'action',
              prefId: 'fp.delete',
              label: 'Удалить стену',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeWall(w.id),
            },
            { kind: 'separator' },
            {
              kind: 'submenu',
              id: 'fp-wall-mat',
              prefId: 'group.fp.wallMaterial',
              label: 'Материал стены',
              icon: <Layers size={13} />,
              children: [
                {
                  kind: 'action',
                  label: 'Бетон / ЖБ (несущая)',
                  checked: w.material === 'concrete',
                  onClick: () => updateWall(w.id, { material: 'concrete' }),
                },
                {
                  kind: 'action',
                  label: 'Кирпич (кладка с пустотами)',
                  checked: w.material === 'brick',
                  onClick: () => updateWall(w.id, { material: 'brick' }),
                },
                {
                  kind: 'action',
                  label: 'Гипсокартон (ГКЛ)',
                  checked: w.material === 'drywall',
                  onClick: () => updateWall(w.id, { material: 'drywall' }),
                },
                {
                  kind: 'action',
                  label: 'Стеклянная перегородка',
                  checked: w.material === 'glass',
                  onClick: () => updateWall(w.id, { material: 'glass', thicknessMm: Math.min(w.thicknessMm, 40) }),
                },
                ...(w.material === 'concrete' || w.material === 'brick'
                  ? [
                      { kind: 'separator' as const },
                      {
                        kind: 'action' as const,
                        label: 'Армирование (+6 / +10 дБ)',
                        checked: reinforced,
                        keepOpen: true,
                        onClick: () => updateWall(w.id, { reinforced: !reinforced }),
                      },
                    ]
                  : []),
              ],
            },
            {
              kind: 'submenu',
              id: 'fp-wall-opening',
              prefId: 'group.fp.wallOpening',
              label: 'Вставить проём сюда',
              icon: <DoorOpen size={13} />,
              children: [
                {
                  kind: 'action',
                  label: 'Дверь (900×2100)',
                  icon: <DoorOpen size={13} />,
                  onClick: () => addOpening(w.id, 'door', pr.offsetMm),
                },
                {
                  kind: 'action',
                  label: 'Двойная дверь (1400×2100)',
                  icon: <DoorOpen size={13} />,
                  onClick: () =>
                    addOpening(w.id, 'door', pr.offsetMm, { widthMm: 1400, doubleLeaf: true }),
                },
                {
                  kind: 'action',
                  label: 'Металлическая дверь (900×2100)',
                  icon: <DoorOpen size={13} />,
                  onClick: () =>
                    addOpening(w.id, 'door', pr.offsetMm, { doorMaterial: 'metal' }),
                },
                {
                  kind: 'action',
                  label: 'Стеклянная дверь',
                  icon: <DoorOpen size={13} />,
                  onClick: () => addOpening(w.id, 'glass-door', pr.offsetMm),
                },
                {
                  kind: 'action',
                  label: 'Окно (1500×1500)',
                  icon: <Square size={13} />,
                  onClick: () => addOpening(w.id, 'window', pr.offsetMm),
                },
                {
                  kind: 'action',
                  label: 'Пустой проём / арка (1200×2200)',
                  icon: <Maximize2 size={13} />,
                  onClick: () => addOpening(w.id, 'arch', pr.offsetMm),
                },
              ],
            }
          );
        } else if (entityCtxMenu.kind === 'opening') {
          const op = openings.find((x) => x.id === entityCtxMenu.id);
          if (!op) return null;
          const isDoor = op.kind === 'door' || op.kind === 'glass-door';
          const isArch = op.kind === 'arch';
          const doorMat = resolveOpeningDoorMaterial(op);
          const isDouble = Boolean(op.doubleLeaf);
          const hingeSide = op.hingeSide ?? 'left';
          const curH = op.heightMm ?? (isDoor ? 2100 : isArch ? 2200 : 1500);
          header = {
            title: isArch
              ? 'Пустой проём / арка'
              : !isDoor
                ? 'Окно'
                : isDouble
                  ? 'Двойная дверь'
                  : 'Дверь',
            subtitle: `${op.widthMm} × ${curH} мм${isDoor ? ` · ${DOOR_MATERIAL_META[doorMat].shortLabel}` : ''}`,
          };
          if (isArch) {
            menuItems.push(
              {
                kind: 'action',
                label: 'Установить дверное полотно',
                icon: <DoorOpen size={13} />,
                onClick: () =>
                  updateOpening(op.id, {
                    kind: 'door',
                    doorMaterial: 'wood',
                    hingeSide: 'left',
                    heightMm: 2100,
                  }),
              },
              { kind: 'separator' }
            );
          }
          if (isDoor) {
            menuItems.push(
              {
                kind: 'action',
                label: 'Убрать полотно (сделать пустым проёмом)',
                icon: <Maximize2 size={13} />,
                onClick: () => updateOpening(op.id, { kind: 'arch', doubleLeaf: false }),
              },
              {
                kind: 'action',
                label: isDouble ? 'Сделать одинарной' : 'Сделать двойной (2 створки)',
                icon: <DoorOpen size={13} />,
                onClick: () =>
                  updateOpening(op.id, {
                    doubleLeaf: !isDouble,
                    widthMm: !isDouble
                      ? Math.max(1400, op.widthMm)
                      : Math.min(900, op.widthMm),
                  }),
              },
              ...(!isDouble
                ? [
                    {
                      kind: 'action' as const,
                      label: hingeSide === 'left' ? 'Петли: перенести направо' : 'Петли: перенести налево',
                      icon: <RotateCw size={13} />,
                      onClick: () =>
                        updateOpening(op.id, {
                          hingeSide: hingeSide === 'left' ? 'right' : 'left',
                        }),
                    },
                  ]
                : []),
              {
                kind: 'action',
                label: 'Открывание: внутрь / наружу',
                icon: <RotateCw size={13} />,
                onClick: () =>
                  updateOpening(op.id, { swingSide: op.swingSide === 1 ? -1 : 1 }),
              },
              {
                kind: 'submenu',
                id: 'fp-door-mat',
                label: 'Материал двери',
                icon: <Layers size={13} />,
                children: (Object.keys(DOOR_MATERIAL_META) as DoorMaterial[]).map((mk) => ({
                  kind: 'action' as const,
                  label: DOOR_MATERIAL_META[mk].label,
                  checked: doorMat === mk,
                  onClick: () => updateOpening(op.id, { doorMaterial: mk }),
                })),
              },
              { kind: 'separator' }
            );
          }
          menuItems.push({
            kind: 'action',
            prefId: 'fp.delete',
            label: 'Удалить проём',
            shortcut: getHotkeyLabel('delete', hotkeyOverrides),
            icon: <Trash2 size={13} />,
            variant: 'danger',
            onClick: () => removeOpening(op.id),
          });
        } else if (entityCtxMenu.kind === 'route') {
          const rt = routes.find((x) => x.id === entityCtxMenu.id);
          if (!rt) return null;
          header = { title: rt.label, subtitle: rt.cableSpec };
          menuItems.push(
            {
              kind: 'action',
              prefId: 'common.copy',
              label: 'Копировать',
              shortcut: getHotkeyLabel('copy', hotkeyOverrides),
              icon: <Copy size={13} />,
              disabled: true,
              onClick: () => {},
            },
            {
              kind: 'action',
              prefId: 'common.paste',
              label: 'Вставить',
              shortcut: getHotkeyLabel('paste', hotkeyOverrides),
              icon: <ClipboardPaste size={13} />,
              disabled: !hasClipboard,
              onClick: () => pasteClipboardAt(entityCtxMenu.worldPt),
            },
            { kind: 'separator' },
            {
              kind: 'action',
              prefId: 'fp.routeWaypoint',
              label: 'Добавить излом в этой точке',
              icon: <GitBranch size={13} />,
              onClick: () =>
                addRouteWaypoint(rt.id, rt.waypoints.length, snapWorldPoint(entityCtxMenu.worldPt, false)),
            },
            {
              kind: 'action',
              prefId: 'fp.delete',
              label: 'Удалить трассу',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeRoute(rt.id),
            },
            { kind: 'separator' }
          );
          if (editableLayers.length > 0) {
            menuItems.push({
              kind: 'submenu',
              id: 'fp-route-layer',
              prefId: 'group.fp.layer',
              label: 'Перенести в слой',
              icon: <Layers size={13} />,
              children: editableLayers.map((l) => ({
                kind: 'action',
                label: l.name,
                checked: rt.layerId === l.id,
                onClick: () => {
                  updateRoute(rt.id, { layerId: l.id });
                  setToast(`Трасса перенесена в слой «${l.name}»`);
                },
              })),
            });
          }
        } else if (entityCtxMenu.kind === 'room') {
          const rm = rooms.find((x) => x.id === entityCtxMenu.id);
          if (!rm) return null;
          header = {
            title: rm.name,
            subtitle: rm.areaM2 ? `${rm.areaM2.toFixed(1)} м²` : 'Помещение',
          };
          menuItems.push(
            {
              kind: 'action',
              prefId: 'common.copy',
              label: 'Копировать',
              shortcut: getHotkeyLabel('copy', hotkeyOverrides),
              icon: <Copy size={13} />,
              disabled: true,
              onClick: () => {},
            },
            {
              kind: 'action',
              prefId: 'common.paste',
              label: 'Вставить',
              shortcut: getHotkeyLabel('paste', hotkeyOverrides),
              icon: <ClipboardPaste size={13} />,
              disabled: !hasClipboard,
              onClick: () => pasteClipboardAt(entityCtxMenu.worldPt),
            },
            { kind: 'separator' },
            {
              kind: 'action',
              prefId: 'fp.roomRedetect',
              label: 'Автоопределить границы по стенам',
              icon: <Sparkles size={13} />,
              onClick: () => redetectRoomPolygon(rm.id),
            },
            {
              kind: 'action',
              prefId: 'fp.delete',
              label: 'Удалить помещение',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeRoomLabel(rm.id),
            },
            { kind: 'separator' }
          );
        }

        menuItems.push(
          buildWorkspacePanelsSubmenu('floorplan'),
          { kind: 'separator' },
          buildOpenSettingsAction('floorplan')
        );

        return (
          <CascadeContextMenu
            x={entityCtxMenu.x}
            y={entityCtxMenu.y}
            header={header}
            items={menuItems}
            onClose={closeEntityCtx}
          />
        );
      })()}
    </div>
  );
};

export default FloorplanWorkspace;
