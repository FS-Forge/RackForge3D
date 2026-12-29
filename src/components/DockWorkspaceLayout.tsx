import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  Dock,
  ExternalLink,
  Eye,
  EyeOff,
  GripHorizontal,
  LayoutPanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';
import { create } from 'zustand';

export interface DockPanelDef {
  id: string;
  title: string;
  defaultSide: 'left' | 'right';
  /** Panels with the same defaultGroupKey start combined as tabs in one dock */
  defaultGroupKey?: string;
  defaultOrder?: number;
  defaultWeight?: number;
  className?: string;
  dataTour?: string;
  content: React.ReactNode;
}

interface DockPanelMeta {
  id: string;
  title: string;
  defaultSide: 'left' | 'right';
  defaultGroupKey: string;
  defaultOrder: number;
  defaultWeight: number;
}

export interface DockGroupRuntime {
  id: string;
  tabIds: string[];
  activeTabId: string;
  dock: 'left' | 'right' | 'floating' | 'collapsed';
  lastSide: 'left' | 'right';
  order: number;
  weight: number;
  floatRect: { x: number; y: number; w: number; h: number };
}

interface SavedDockLayout {
  groups: DockGroupRuntime[];
  leftColW: number;
  rightColW: number;
}

type DockPreset = 'default' | 'all-left' | 'all-right' | 'clean';

type DropTarget =
  | {
      kind: 'merge';
      targetGroupId: string;
      rect: { left: number; top: number; width: number; height: number };
    }
  | {
      kind: 'dock-edge';
      side: 'left' | 'right';
      insertIndex: number;
      slotCount: number;
      previewWidth: number;
    };

const STORAGE_PREFIX = 'rackforge-dock-v2-';

function makeGroupId(): string {
  return `dg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildDefaultLayout(meta: DockPanelMeta[], defaultColW: number): SavedDockLayout {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 900;
  const byKey = new Map<string, DockPanelMeta[]>();
  const keyOrder: string[] = [];

  for (const m of meta) {
    if (!byKey.has(m.defaultGroupKey)) {
      keyOrder.push(m.defaultGroupKey);
      byKey.set(m.defaultGroupKey, []);
    }
    byKey.get(m.defaultGroupKey)!.push(m);
  }

  const groups: DockGroupRuntime[] = keyOrder.map((gKey, idx) => {
    const members = byKey.get(gKey)!;
    const first = members[0];
    const floatW = Math.max(256, defaultColW);
    const floatH = Math.min(540, Math.round(winH * 0.56));
    return {
      id: `grp-${gKey}`,
      tabIds: members.map((m) => m.id),
      activeTabId: first.id,
      dock: first.defaultSide,
      lastSide: first.defaultSide,
      order: first.defaultOrder,
      weight: first.defaultWeight,
      floatRect: {
        x: first.defaultSide === 'left' ? 24 + idx * 22 : Math.max(24, winW - floatW - 24 - idx * 18),
        y: 66 + idx * 24,
        w: floatW,
        h: floatH,
      },
    };
  });

  return { groups, leftColW: defaultColW, rightColW: defaultColW };
}

function loadAndSanitizeLayout(
  layoutKey: string,
  meta: DockPanelMeta[],
  defaultColW: number
): SavedDockLayout {
  const fallback = buildDefaultLayout(meta, defaultColW);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + layoutKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedDockLayout>;
    if (!parsed || !Array.isArray(parsed.groups)) return fallback;

    const validIds = new Set(meta.map((m) => m.id));
    const seen = new Set<string>();
    const cleanGroups: DockGroupRuntime[] = [];

    for (const g of parsed.groups) {
      if (!g || !Array.isArray(g.tabIds)) continue;
      const tabs = g.tabIds.filter((tid) => validIds.has(tid) && !seen.has(tid));
      tabs.forEach((tid) => seen.add(tid));
      if (tabs.length === 0) continue;
      cleanGroups.push({
        id: typeof g.id === 'string' ? g.id : makeGroupId(),
        tabIds: tabs,
        activeTabId: tabs.includes(g.activeTabId) ? g.activeTabId : tabs[0],
        dock:
          g.dock === 'left' || g.dock === 'right' || g.dock === 'floating' || g.dock === 'collapsed'
            ? g.dock
            : 'left',
        lastSide: g.lastSide === 'right' ? 'right' : 'left',
        order: typeof g.order === 'number' ? g.order : cleanGroups.length,
        weight: typeof g.weight === 'number' && g.weight > 5 ? g.weight : 50,
        floatRect:
          g.floatRect && typeof g.floatRect.w === 'number'
            ? g.floatRect
            : { x: 40, y: 80, w: Math.max(256, defaultColW), h: 460 },
      });
    }

    // Re-attach any newly introduced panel IDs that weren't in saved storage
    for (const m of meta) {
      if (!seen.has(m.id)) {
        const match = cleanGroups.find((cg) => cg.id === `grp-${m.defaultGroupKey}`);
        if (match) {
          match.tabIds.push(m.id);
        } else {
          cleanGroups.push({
            id: `grp-${m.defaultGroupKey}`,
            tabIds: [m.id],
            activeTabId: m.id,
            dock: m.defaultSide,
            lastSide: m.defaultSide,
            order: m.defaultOrder,
            weight: m.defaultWeight,
            floatRect: { x: 40, y: 80, w: Math.max(256, defaultColW), h: 460 },
          });
        }
      }
    }

    return {
      groups: cleanGroups,
      leftColW:
        typeof parsed.leftColW === 'number'
          ? Math.max(190, Math.min(480, parsed.leftColW))
          : defaultColW,
      rightColW:
        typeof parsed.rightColW === 'number'
          ? Math.max(190, Math.min(480, parsed.rightColW))
          : defaultColW,
    };
  } catch {
    return fallback;
  }
}

function persistLayout(layoutKey: string, layout: SavedDockLayout) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + layoutKey, JSON.stringify(layout));
  } catch {
    // ignore quota errors
  }
}

interface DockLayoutStoreState {
  layouts: Record<string, SavedDockLayout>;
  metas: Record<string, DockPanelMeta[]>;
  defaultColWidths: Record<string, number>;

  ensureLayout: (layoutKey: string, meta: DockPanelMeta[], defaultColW: number) => void;
  updateLayout: (layoutKey: string, updater: (prev: SavedDockLayout) => SavedDockLayout) => void;
  togglePanelVisible: (layoutKey: string, panelId: string) => void;
  activatePanel: (layoutKey: string, panelId: string) => void;
  applyPreset: (layoutKey: string, preset: DockPreset) => void;
  resetLayout: (layoutKey: string) => void;
}

export const useDockLayoutStore = create<DockLayoutStoreState>((set, get) => ({
  layouts: {},
  metas: {},
  defaultColWidths: {},

  ensureLayout: (layoutKey, meta, defaultColW) => {
    const cur = get();
    const prevMeta = cur.metas[layoutKey];
    const metaChanged =
      !prevMeta ||
      prevMeta.length !== meta.length ||
      prevMeta.some((m, i) => m.id !== meta[i].id || m.title !== meta[i].title);

    if (cur.layouts[layoutKey] && !metaChanged) return;

    const nextLayout = cur.layouts[layoutKey]
      ? cur.layouts[layoutKey]
      : loadAndSanitizeLayout(layoutKey, meta, defaultColW);

    set((s) => ({
      layouts: { ...s.layouts, [layoutKey]: nextLayout },
      metas: { ...s.metas, [layoutKey]: meta },
      defaultColWidths: { ...s.defaultColWidths, [layoutKey]: defaultColW },
    }));
  },

  updateLayout: (layoutKey, updater) => {
    const cur = get().layouts[layoutKey];
    if (!cur) return;
    const next = updater(cur);
    persistLayout(layoutKey, next);
    set((s) => ({
      layouts: { ...s.layouts, [layoutKey]: next },
    }));
  },

  togglePanelVisible: (layoutKey, panelId) => {
    const meta = get().metas[layoutKey] ?? [];
    const def = meta.find((m) => m.id === panelId);
    get().updateLayout(layoutKey, (prev) => {
      const host = prev.groups.find((g) => g.tabIds.includes(panelId));
      if (!host) return prev;

      if (host.dock === 'collapsed') {
        // Restore collapsed group back to its lastSide
        const targetSide = host.lastSide;
        const sideCount = prev.groups.filter((g) => g.dock === targetSide).length;
        return {
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === host.id
              ? { ...g, dock: targetSide, activeTabId: panelId, order: sideCount }
              : g
          ),
        };
      }

      // Hide only this atomic panel (if shared with other tabs, peel it off into a collapsed group)
      if (host.tabIds.length > 1) {
        const remaining = host.tabIds.filter((tid) => tid !== panelId);
        const collapsedGroup: DockGroupRuntime = {
          id: makeGroupId(),
          tabIds: [panelId],
          activeTabId: panelId,
          dock: 'collapsed',
          lastSide: host.dock === 'right' ? 'right' : host.dock === 'left' ? 'left' : def?.defaultSide ?? 'left',
          order: prev.groups.length,
          weight: def?.defaultWeight ?? 45,
          floatRect: { ...host.floatRect },
        };
        return {
          ...prev,
          groups: [
            ...prev.groups.map((g) =>
              g.id === host.id
                ? {
                    ...g,
                    tabIds: remaining,
                    activeTabId: g.activeTabId === panelId ? remaining[0] : g.activeTabId,
                  }
                : g
            ),
            collapsedGroup,
          ],
        };
      }

      return {
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === host.id ? { ...g, dock: 'collapsed' } : g
        ),
      };
    });
  },

  activatePanel: (layoutKey, panelId) => {
    get().updateLayout(layoutKey, (prev) => {
      const host = prev.groups.find((g) => g.tabIds.includes(panelId));
      if (!host) return prev;
      return {
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === host.id
            ? {
                ...g,
                activeTabId: panelId,
                dock: g.dock === 'collapsed' ? g.lastSide : g.dock,
              }
            : g
        ),
      };
    });
  },

  applyPreset: (layoutKey, preset) => {
    const meta = get().metas[layoutKey] ?? [];
    const defaultColW = get().defaultColWidths[layoutKey] ?? 284;
    if (meta.length === 0) return;

    if (preset === 'default') {
      const fresh = buildDefaultLayout(meta, defaultColW);
      persistLayout(layoutKey, fresh);
      set((s) => ({ layouts: { ...s.layouts, [layoutKey]: fresh } }));
      return;
    }

    if (preset === 'all-left' || preset === 'all-right') {
      const targetSide = preset === 'all-left' ? 'left' : 'right';
      const fresh = buildDefaultLayout(meta, defaultColW);
      const grouped = fresh.groups.map((g, idx) => ({
        ...g,
        dock: targetSide as 'left' | 'right',
        lastSide: targetSide as 'left' | 'right',
        order: idx,
        weight: Math.round(100 / Math.max(1, fresh.groups.length)),
      }));
      const next = { ...fresh, groups: grouped };
      persistLayout(layoutKey, next);
      set((s) => ({ layouts: { ...s.layouts, [layoutKey]: next } }));
      return;
    }

    if (preset === 'clean') {
      get().updateLayout(layoutKey, (prev) => ({
        ...prev,
        groups: prev.groups.map((g) => ({
          ...g,
          dock: 'collapsed',
        })),
      }));
    }
  },

  resetLayout: (layoutKey) => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_PREFIX + layoutKey);
    }
    get().applyPreset(layoutKey, 'default');
  },
}));

/**
 * Compact classic "Рабочая среда / Окна" icon button + popover for TopBar across all 4 workspaces.
 */
export const WorkspaceLayoutButton: React.FC<{ layoutKey: string }> = ({ layoutKey }) => {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  const layout = useDockLayoutStore((s) => s.layouts[layoutKey]);
  const meta = useDockLayoutStore((s) => s.metas[layoutKey] ?? []);
  const togglePanelVisible = useDockLayoutStore((s) => s.togglePanelVisible);
  const applyPreset = useDockLayoutStore((s) => s.applyPreset);
  const resetLayout = useDockLayoutStore((s) => s.resetLayout);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const panelStatus = (panelId: string): { visible: boolean; badge: string } => {
    const g = layout?.groups.find((x) => x.tabIds.includes(panelId));
    if (!g || g.dock === 'collapsed') return { visible: false, badge: 'скрыта' };
    if (g.dock === 'floating') return { visible: true, badge: 'окно' };
    return { visible: true, badge: g.dock === 'left' ? 'слева' : 'справа' };
  };

  return (
    <div className="bg-picker-wrap" ref={popRef}>
      <button
        type="button"
        className={`icon-btn ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title="Рабочая среда: пресеты и отображение панелей"
      >
        <LayoutPanelLeft size={14} />
      </button>
      {open && (
        <div className="dock-layout-popover" onMouseDown={(e) => e.stopPropagation()}>
          <div className="dock-layout-pop-head">
            <span>Рабочая среда</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Гибкий докинг</span>
          </div>

          <div className="dock-preset-grid">
            <button
              type="button"
              className="dock-preset-btn"
              onClick={() => {
                applyPreset(layoutKey, 'default');
                setOpen(false);
              }}
            >
              Стандартная
            </button>
            <button
              type="button"
              className="dock-preset-btn"
              onClick={() => {
                applyPreset(layoutKey, 'all-left');
                setOpen(false);
              }}
            >
              Всё слева
            </button>
            <button
              type="button"
              className="dock-preset-btn"
              onClick={() => {
                applyPreset(layoutKey, 'all-right');
                setOpen(false);
              }}
            >
              Всё справа
            </button>
            <button
              type="button"
              className="dock-preset-btn"
              onClick={() => {
                applyPreset(layoutKey, 'clean');
                setOpen(false);
              }}
            >
              Чистый экран
            </button>
          </div>

          {meta.length > 0 && (
            <>
              <div className="dock-layout-pop-sub">Панели (перетягивайте вкладки)</div>
              <div className="dock-layout-panel-list">
                {meta.map((m) => {
                  const st = panelStatus(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`dock-layout-panel-row ${st.visible ? 'on' : ''}`}
                      onClick={() => togglePanelVisible(layoutKey, m.id)}
                    >
                      <span className={`dock-layout-check ${st.visible ? 'on' : ''}`}>
                        {st.visible && <Check size={11} />}
                      </span>
                      <span className="dock-layout-panel-name">{m.title}</span>
                      <span className="dock-layout-badge">{st.badge}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <button
            type="button"
            className="dock-layout-reset-btn"
            onClick={() => {
              resetLayout(layoutKey);
              setOpen(false);
            }}
          >
            <RotateCcw size={12} />
            Сбросить раскладку
          </button>
        </div>
      )}
    </div>
  );
};

export interface DockWorkspaceLayoutProps {
  layoutKey: string;
  panels: DockPanelDef[];
  defaultColumnWidthPx?: number;
  minColumnWidthPx?: number;
  maxColumnWidthPx?: number;
  className?: string;
  children: React.ReactNode;
  mobileDrawer?: 'none' | 'left' | 'right';
  onCloseMobileDrawer?: () => void;
  contextMenu?: { x: number; y: number } | null;
  onCloseContextMenu?: () => void;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
}

/**
 * Unified Adobe CC / Premiere-style Tabbed Dock Layout Engine across all 4 workspaces:
 * - Every tab is an independent atomic panel: drag a tab label (>6px) to peel it off into its own dock
 * - Drag any dock over the header/center of another dock to merge them together as tabs
 * - Drag to left/right edges (or top/bottom of a column) to snap as separate stacked blocks with splitters
 * - Layout persists automatically in localStorage per workspace + controlled via TopBar WorkspaceLayoutButton
 */
export const DockWorkspaceLayout: React.FC<DockWorkspaceLayoutProps> = ({
  layoutKey,
  panels,
  defaultColumnWidthPx = 284,
  minColumnWidthPx = 190,
  maxColumnWidthPx = 480,
  className = 'workspace',
  children,
  mobileDrawer = 'none',
  onCloseMobileDrawer,
  contextMenu = null,
  onCloseContextMenu,
  onMouseDown,
  onContextMenu,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const leftColRef = useRef<HTMLDivElement>(null);
  const rightColRef = useRef<HTMLDivElement>(null);

  const ensureLayout = useDockLayoutStore((s) => s.ensureLayout);
  const updateLayout = useDockLayoutStore((s) => s.updateLayout);
  const togglePanelVisible = useDockLayoutStore((s) => s.togglePanelVisible);
  const applyPreset = useDockLayoutStore((s) => s.applyPreset);
  const resetLayout = useDockLayoutStore((s) => s.resetLayout);
  const storeLayout = useDockLayoutStore((s) => s.layouts[layoutKey]);

  const panelMeta = useMemo<DockPanelMeta[]>(
    () =>
      panels.map((p, idx) => ({
        id: p.id,
        title: p.title,
        defaultSide: p.defaultSide,
        defaultGroupKey: p.defaultGroupKey ?? p.id,
        defaultOrder: p.defaultOrder ?? idx,
        defaultWeight: p.defaultWeight ?? 50,
      })),
    [panels]
  );

  useEffect(() => {
    ensureLayout(layoutKey, panelMeta, defaultColumnWidthPx);
  }, [ensureLayout, layoutKey, panelMeta, defaultColumnWidthPx]);

  const layout = useMemo(
    () => storeLayout ?? buildDefaultLayout(panelMeta, defaultColumnWidthPx),
    [storeLayout, panelMeta, defaultColumnWidthPx]
  );

  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [activeFloatId, setActiveFloatId] = useState<string | null>(null);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const dropRef = useRef(dropTarget);
  dropRef.current = dropTarget;

  // Pending tear-off (either single tab or whole group header)
  const pendingDragRef = useRef<{
    groupId: string;
    peelTabId?: string;
    startX: number;
    startY: number;
    width: number;
    height: number;
  } | null>(null);

  const floatDragRef = useRef<{
    groupId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const colResizeRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    origW: number;
  } | null>(null);

  const splitResizeRef = useRef<{
    topId: string;
    botId: string;
    startY: number;
    origTopW: number;
    origBotW: number;
    colHeightPx: number;
    totalWeight: number;
  } | null>(null);

  const floatResizeRef = useRef<{
    groupId: string;
    kind: 'e' | 'w' | 's' | 'se' | 'sw';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const computeDropTarget = useCallback(
    (clientX: number, clientY: number, draggingGroupId: string): DropTarget | null => {
      // 1. Check Tab-Merge hit on any OTHER visible dock group (docked pane or floating window)
      const candidates = document.querySelectorAll<HTMLElement>('[data-dock-group-id]');
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        const gid = el.dataset.dockGroupId;
        if (!gid || gid === draggingGroupId) continue;
        const r = el.getBoundingClientRect();
        if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) {
          continue;
        }
        const relY = (clientY - r.top) / Math.max(1, r.height);
        const inHeaderZone = clientY - r.top <= 56;
        const inCenterMergeZone = relY >= 0.25 && relY <= 0.75;
        if (inHeaderZone || inCenterMergeZone) {
          return {
            kind: 'merge',
            targetGroupId: gid,
            rect: { left: r.left, top: r.top, width: r.width, height: r.height },
          };
        }
      }

      // 2. Otherwise check Left / Right Column Magnetic Edge zones
      const wrap = wrapRef.current;
      if (!wrap) return null;
      const rect = wrap.getBoundingClientRect();
      if (clientY < rect.top - 24 || clientY > rect.bottom + 24) return null;

      const cur = layoutRef.current;
      const leftOthers = cur.groups
        .filter((g) => g.dock === 'left' && g.id !== draggingGroupId)
        .sort((a, b) => a.order - b.order);
      const rightOthers = cur.groups
        .filter((g) => g.dock === 'right' && g.id !== draggingGroupId)
        .sort((a, b) => a.order - b.order);

      const leftThreshold = leftOthers.length > 0 ? Math.max(96, cur.leftColW + 28) : 92;
      const rightThreshold = rightOthers.length > 0 ? Math.max(96, cur.rightColW + 28) : 92;

      let side: 'left' | 'right' | null = null;
      let others: DockGroupRuntime[] = [];
      let previewWidth = defaultColumnWidthPx;

      if (clientX - rect.left <= leftThreshold) {
        side = 'left';
        others = leftOthers;
        previewWidth = leftOthers.length > 0 ? cur.leftColW : defaultColumnWidthPx;
      } else if (rect.right - clientX <= rightThreshold) {
        side = 'right';
        others = rightOthers;
        previewWidth = rightOthers.length > 0 ? cur.rightColW : defaultColumnWidthPx;
      }
      if (!side) return null;

      const ratio = Math.max(0, Math.min(0.999, (clientY - rect.top) / Math.max(1, rect.height)));
      const slotCount = others.length + 1;
      const insertIndex = Math.min(others.length, Math.floor(ratio * slotCount));

      return { kind: 'dock-edge', side, insertIndex, slotCount, previewWidth };
    },
    [defaultColumnWidthPx]
  );

  const dockGroupIntoSide = useCallback(
    (groupId: string, side: 'left' | 'right', insertIndex?: number) => {
      updateLayout(layoutKey, (prev) => {
        const target = prev.groups.find((g) => g.id === groupId);
        if (!target) return prev;
        const others = prev.groups
          .filter((g) => g.dock === side && g.id !== groupId)
          .sort((a, b) => a.order - b.order);
        const idx =
          insertIndex !== undefined
            ? Math.max(0, Math.min(others.length, insertIndex))
            : others.length;
        const orderedIds = others.map((o) => o.id);
        orderedIds.splice(idx, 0, groupId);
        const avgWeight =
          others.length > 0
            ? Math.max(25, Math.round(others.reduce((a, b) => a + b.weight, 0) / others.length))
            : 50;

        const orderMap = new Map(orderedIds.map((id, order) => [id, order]));
        return {
          ...prev,
          groups: prev.groups.map((g) => {
            if (!orderMap.has(g.id)) return g;
            return {
              ...g,
              dock: side,
              lastSide: side,
              order: orderMap.get(g.id)!,
              weight: g.id === groupId ? avgWeight : g.weight,
            };
          }),
        };
      });
    },
    [layoutKey, updateLayout]
  );

  const mergeGroupIntoTarget = useCallback(
    (sourceGroupId: string, targetGroupId: string) => {
      if (sourceGroupId === targetGroupId) return;
      updateLayout(layoutKey, (prev) => {
        const src = prev.groups.find((g) => g.id === sourceGroupId);
        const dst = prev.groups.find((g) => g.id === targetGroupId);
        if (!src || !dst) return prev;
        const mergedTabs = [...dst.tabIds, ...src.tabIds.filter((t) => !dst.tabIds.includes(t))];
        return {
          ...prev,
          groups: prev.groups
            .filter((g) => g.id !== sourceGroupId)
            .map((g) =>
              g.id === targetGroupId
                ? { ...g, tabIds: mergedTabs, activeTabId: src.activeTabId || mergedTabs[mergedTabs.length - 1] }
                : g
            ),
        };
      });
    },
    [layoutKey, updateLayout]
  );

  const setGroupDockMode = useCallback(
    (groupId: string, mode: 'docked' | 'floating' | 'collapsed') => {
      const grp = layoutRef.current.groups.find((g) => g.id === groupId);
      if (!grp) return;
      if (mode === 'docked') {
        dockGroupIntoSide(groupId, grp.lastSide);
        return;
      }
      updateLayout(layoutKey, (prev) => ({
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, dock: mode } : g)),
      }));
      if (mode === 'floating') setActiveFloatId(groupId);
    },
    [dockGroupIntoSide, layoutKey, updateLayout]
  );

  const setGroupActiveTab = useCallback(
    (groupId: string, tabId: string) => {
      updateLayout(layoutKey, (prev) => ({
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, activeTabId: tabId } : g)),
      }));
    },
    [layoutKey, updateLayout]
  );

  // Global mouse handlers for tab tear-off, group drag, tab-merge, magnetic edge docking & resizing
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      // 1. Threshold to tear off a tab or detach a docked group
      const pend = pendingDragRef.current;
      if (pend) {
        if (Math.hypot(e.clientX - pend.startX, e.clientY - pend.startY) >= 6) {
          const w = Math.max(256, Math.min(420, pend.width));
          const h = Math.max(260, Math.min(560, pend.height));
          const nx = Math.max(8, Math.min(window.innerWidth - w - 8, e.clientX - Math.round(w / 2)));
          const ny = Math.max(52, Math.min(window.innerHeight - 80, e.clientY - 14));
          pendingDragRef.current = null;

          const curGroup = layoutRef.current.groups.find((g) => g.id === pend.groupId);
          if (!curGroup) return;

          let draggingGid = curGroup.id;
          if (pend.peelTabId && curGroup.tabIds.length > 1) {
            // Peel ONLY that single tab into a brand-new floating dock group!
            const newGid = makeGroupId();
            draggingGid = newGid;
            const peelTab = pend.peelTabId;
            const remaining = curGroup.tabIds.filter((t) => t !== peelTab);
            const peeledGroup: DockGroupRuntime = {
              id: newGid,
              tabIds: [peelTab],
              activeTabId: peelTab,
              dock: 'floating',
              lastSide: curGroup.lastSide,
              order: layoutRef.current.groups.length,
              weight: 45,
              floatRect: { x: nx, y: ny, w, h },
            };
            updateLayout(layoutKey, (prev) => ({
              ...prev,
              groups: [
                ...prev.groups.map((g) =>
                  g.id === curGroup.id
                    ? {
                        ...g,
                        tabIds: remaining,
                        activeTabId: g.activeTabId === peelTab ? remaining[0] : g.activeTabId,
                      }
                    : g
                ),
                peeledGroup,
              ],
            }));
          } else {
            updateLayout(layoutKey, (prev) => ({
              ...prev,
              groups: prev.groups.map((g) =>
                g.id === curGroup.id
                  ? { ...g, dock: 'floating', floatRect: { x: nx, y: ny, w, h } }
                  : g
              ),
            }));
          }

          setActiveFloatId(draggingGid);
          floatDragRef.current = {
            groupId: draggingGid,
            startX: e.clientX,
            startY: e.clientY,
            origX: nx,
            origY: ny,
          };
          document.body.style.cursor = 'grabbing';
          document.body.style.userSelect = 'none';
          setDropTarget(computeDropTarget(e.clientX, e.clientY, draggingGid));
        }
        return;
      }

      // 2. Active floating group drag + live merge / edge detection
      const fd = floatDragRef.current;
      if (fd) {
        const nx = Math.max(8, Math.min(window.innerWidth - 160, fd.origX + (e.clientX - fd.startX)));
        const ny = Math.max(52, Math.min(window.innerHeight - 80, fd.origY + (e.clientY - fd.startY)));
        updateLayout(layoutKey, (prev) => ({
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === fd.groupId ? { ...g, floatRect: { ...g.floatRect, x: nx, y: ny } } : g
          ),
        }));
        setDropTarget(computeDropTarget(e.clientX, e.clientY, fd.groupId));
        return;
      }

      // 3. Column horizontal edge resize
      const cr = colResizeRef.current;
      if (cr) {
        const dx = e.clientX - cr.startX;
        const delta = cr.side === 'left' ? dx : -dx;
        const nextW = Math.max(minColumnWidthPx, Math.min(maxColumnWidthPx, Math.round(cr.origW + delta)));
        updateLayout(layoutKey, (prev) =>
          cr.side === 'left' ? { ...prev, leftColW: nextW } : { ...prev, rightColW: nextW }
        );
        return;
      }

      // 4. Vertical splitter resize between stacked groups
      const sr = splitResizeRef.current;
      if (sr) {
        const dy = e.clientY - sr.startY;
        const deltaWeight = (dy / Math.max(120, sr.colHeightPx)) * sr.totalWeight;
        const minWeight = Math.max(12, (105 / Math.max(200, sr.colHeightPx)) * sr.totalWeight);
        const pairSum = sr.origTopW + sr.origBotW;
        const nextTop = Math.max(minWeight, Math.min(pairSum - minWeight, sr.origTopW + deltaWeight));
        const nextBot = pairSum - nextTop;
        updateLayout(layoutKey, (prev) => ({
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === sr.topId
              ? { ...g, weight: nextTop }
              : g.id === sr.botId
                ? { ...g, weight: nextBot }
                : g
          ),
        }));
        return;
      }

      // 5. Floating window resize
      const fr = floatResizeRef.current;
      if (fr) {
        const dx = e.clientX - fr.startX;
        const dy = e.clientY - fr.startY;
        updateLayout(layoutKey, (prev) => ({
          ...prev,
          groups: prev.groups.map((g) => {
            if (g.id !== fr.groupId) return g;
            let nextX = g.floatRect.x;
            let nextW = g.floatRect.w;
            let nextH = g.floatRect.h;
            if (fr.kind === 'e' || fr.kind === 'se') {
              nextW = Math.max(220, Math.min(680, Math.round(fr.origW + dx)));
            }
            if (fr.kind === 'w' || fr.kind === 'sw') {
              const clampedW = Math.max(220, Math.min(680, Math.round(fr.origW - dx)));
              nextX = Math.max(8, fr.origX + (fr.origW - clampedW));
              nextW = clampedW;
            }
            if (fr.kind === 's' || fr.kind === 'se' || fr.kind === 'sw') {
              nextH = Math.max(200, Math.min(window.innerHeight - fr.origY - 12, Math.round(fr.origH + dy)));
            }
            return { ...g, floatRect: { ...g.floatRect, x: nextX, w: nextW, h: nextH } };
          }),
        }));
      }
    };

    const onUp = () => {
      pendingDragRef.current = null;
      const fd = floatDragRef.current;
      const target = dropRef.current;
      if (fd && target) {
        if (target.kind === 'merge') {
          mergeGroupIntoTarget(fd.groupId, target.targetGroupId);
        } else {
          dockGroupIntoSide(fd.groupId, target.side, target.insertIndex);
        }
      }
      if (fd || colResizeRef.current || splitResizeRef.current || floatResizeRef.current) {
        floatDragRef.current = null;
        colResizeRef.current = null;
        splitResizeRef.current = null;
        floatResizeRef.current = null;
        setDropTarget(null);
        document.body.style.cursor = 'auto';
        document.body.style.userSelect = '';
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [
    layoutKey,
    updateLayout,
    computeDropTarget,
    dockGroupIntoSide,
    mergeGroupIntoTarget,
    minColumnWidthPx,
    maxColumnWidthPx,
  ]);

  // Close context menu on click outside / Esc
  useEffect(() => {
    if (!contextMenu || !onCloseContextMenu) return;
    const close = () => onCloseContextMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseContextMenu();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu, onCloseContextMenu]);

  const defMap = useMemo(() => new Map(panels.map((p) => [p.id, p])), [panels]);

  const leftDocked = useMemo(
    () => layout.groups.filter((g) => g.dock === 'left').sort((a, b) => a.order - b.order),
    [layout.groups]
  );
  const rightDocked = useMemo(
    () => layout.groups.filter((g) => g.dock === 'right').sort((a, b) => a.order - b.order),
    [layout.groups]
  );
  const leftCollapsed = useMemo(
    () => layout.groups.filter((g) => g.dock === 'collapsed' && g.lastSide === 'left'),
    [layout.groups]
  );
  const rightCollapsed = useMemo(
    () => layout.groups.filter((g) => g.dock === 'collapsed' && g.lastSide === 'right'),
    [layout.groups]
  );
  const floatingGroups = useMemo(
    () => layout.groups.filter((g) => g.dock === 'floating'),
    [layout.groups]
  );

  const renderGroupTabBar = (grp: DockGroupRuntime) => {
    if (grp.tabIds.length < 2) return null;
    return (
      <div className="dock-tab-bar" role="tablist">
        {grp.tabIds.map((tid) => {
          const def = defMap.get(tid);
          if (!def) return null;
          const active = grp.activeTabId === tid;
          return (
            <button
              key={tid}
              type="button"
              role="tab"
              aria-selected={active}
              className={`dock-tab-btn ${active ? 'active' : ''}`}
              onClick={() => setGroupActiveTab(grp.id, tid)}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                setGroupActiveTab(grp.id, tid);
                const paneEl = e.currentTarget.closest('[data-dock-group-id]') as HTMLElement | null;
                const r = paneEl?.getBoundingClientRect();
                pendingDragRef.current = {
                  groupId: grp.id,
                  peelTabId: tid,
                  startX: e.clientX,
                  startY: e.clientY,
                  width: r ? r.width : defaultColumnWidthPx,
                  height: r ? r.height : 420,
                };
              }}
              title="Клик — открыть · Потяните ярлык — вытащить в отдельный док или склеить с другим"
            >
              {def.title}
            </button>
          );
        })}
      </div>
    );
  };

  const getGroupHeaderTitle = (grp: DockGroupRuntime): string => {
    const activeDef = defMap.get(grp.activeTabId) ?? defMap.get(grp.tabIds[0]);
    if (grp.tabIds.length === 1) return activeDef?.title ?? grp.id;
    return grp.tabIds
      .map((id) => defMap.get(id)?.title)
      .filter(Boolean)
      .slice(0, 2)
      .join(' · ') + (grp.tabIds.length > 2 ? ` +${grp.tabIds.length - 2}` : '');
  };

  const renderDockedColumn = (
    side: 'left' | 'right',
    groups: DockGroupRuntime[],
    colW: number,
    colRef: React.RefObject<HTMLDivElement>
  ) => {
    if (groups.length === 0) return null;
    const totalWeight = groups.reduce((acc, g) => acc + g.weight, 0) || 1;
    const mobileClass =
      mobileDrawer !== 'none' || onCloseMobileDrawer
        ? `mobile-drawer-slot ${side} ${mobileDrawer === side ? 'open' : ''}`
        : '';

    return (
      <div
        ref={colRef}
        className={`dock-column ${side} ${mobileClass}`}
        style={{ width: colW }}
      >
        {groups.map((grp, idx) => {
          const activeDef = defMap.get(grp.activeTabId) ?? defMap.get(grp.tabIds[0]);
          if (!activeDef) return null;
          const isMergeHover =
            dropTarget?.kind === 'merge' && dropTarget.targetGroupId === grp.id;

          return (
            <React.Fragment key={grp.id}>
              <div
                data-dock-group-id={grp.id}
                data-tour={activeDef.dataTour}
                className={`dock-pane ${activeDef.className ?? ''} ${isMergeHover ? 'merge-hover' : ''}`}
                style={{ flex: `${grp.weight} 1 0%` }}
              >
                <div
                  className="dock-strip dock-drag-strip"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest('button')) return;
                    const paneEl = e.currentTarget.parentElement as HTMLElement | null;
                    const rect = paneEl?.getBoundingClientRect();
                    pendingDragRef.current = {
                      groupId: grp.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      width: rect ? rect.width : colW,
                      height: rect ? rect.height : 420,
                    };
                  }}
                  title="Потяните за шапку, чтобы перенести док или объединить с другим во вкладки"
                >
                  <span className="dock-strip-title">
                    <GripHorizontal size={12} style={{ opacity: 0.65, flexShrink: 0 }} />
                    {getGroupHeaderTitle(grp)}
                  </span>
                  <div className="dock-strip-actions">
                    <button
                      type="button"
                      className="dock-mini-btn"
                      onClick={() => setGroupDockMode(grp.id, 'floating')}
                      title="Открепить в плавающее окно"
                    >
                      <ExternalLink size={12} />
                    </button>
                    <button
                      type="button"
                      className="dock-mini-btn"
                      onClick={() => setGroupDockMode(grp.id, 'collapsed')}
                      title="Свернуть блок"
                    >
                      {side === 'left' ? <PanelLeftClose size={12} /> : <PanelRightClose size={12} />}
                    </button>
                  </div>
                </div>
                {renderGroupTabBar(grp)}
                <div className="dock-panel-content">{activeDef.content}</div>
              </div>

              {idx < groups.length - 1 && (
                <div
                  className="dock-v-splitter"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const colRect = colRef.current?.getBoundingClientRect();
                    const nextGrp = groups[idx + 1];
                    splitResizeRef.current = {
                      topId: grp.id,
                      botId: nextGrp.id,
                      startY: e.clientY,
                      origTopW: grp.weight,
                      origBotW: nextGrp.weight,
                      colHeightPx: colRect ? colRect.height : 700,
                      totalWeight,
                    };
                    document.body.style.cursor = 'row-resize';
                    document.body.style.userSelect = 'none';
                  }}
                  onDoubleClick={() => {
                    updateLayout(layoutKey, (prev) => ({
                      ...prev,
                      groups: prev.groups.map((g) =>
                        g.dock === side ? { ...g, weight: 50 } : g
                      ),
                    }));
                  }}
                  title="Потяните вверх/вниз для изменения высоты блоков (2×ЛКМ — поровну)"
                />
              )}
            </React.Fragment>
          );
        })}

        <div
          className={`dock-resizer-edge ${side}`}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            colResizeRef.current = { side, startX: e.clientX, origW: colW };
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
          }}
          onDoubleClick={() => {
            updateLayout(layoutKey, (prev) =>
              side === 'left'
                ? { ...prev, leftColW: defaultColumnWidthPx }
                : { ...prev, rightColW: defaultColumnWidthPx }
            );
          }}
          title="Потяните для изменения ширины колонки (2×ЛКМ — сброс)"
        />
      </div>
    );
  };

  const renderCollapsedStrip = (side: 'left' | 'right', groups: DockGroupRuntime[]) => {
    if (groups.length === 0) return null;
    return (
      <div className={`dock-edge-strip ${side}`}>
        {groups.map((grp) => (
          <button
            key={grp.id}
            type="button"
            className={`dock-edge-tab ${side}`}
            onClick={() => dockGroupIntoSide(grp.id, side)}
            title={`Развернуть «${getGroupHeaderTitle(grp)}»`}
          >
            {side === 'left' ? <PanelLeftOpen size={14} /> : <PanelRightOpen size={14} />}
            <span>{getGroupHeaderTitle(grp)}</span>
          </button>
        ))}
      </div>
    );
  };

  const edgePreview =
    dropTarget?.kind === 'dock-edge'
      ? {
          style: {
            position: 'absolute' as const,
            top: `${(dropTarget.insertIndex * 100) / dropTarget.slotCount}%`,
            height: `${100 / dropTarget.slotCount}%`,
            width: dropTarget.previewWidth,
            ...(dropTarget.side === 'left' ? { left: 0 } : { right: 0 }),
          },
          label:
            dropTarget.slotCount === 1
              ? dropTarget.side === 'left'
                ? 'Прикрепить слева'
                : 'Прикрепить справа'
              : dropTarget.insertIndex === 0
                ? 'Прикрепить сверху'
                : dropTarget.insertIndex === dropTarget.slotCount - 1
                  ? 'Прикрепить снизу'
                  : 'Вставить между блоками',
        }
      : null;

  return (
    <div
      ref={wrapRef}
      className={`${className} dock-workspace-host`}
      onMouseDown={onMouseDown}
      onContextMenu={onContextMenu}
    >
      {onCloseMobileDrawer && (
        <div
          className={`mobile-drawer-backdrop ${mobileDrawer !== 'none' ? 'open' : ''}`}
          onClick={onCloseMobileDrawer}
        />
      )}

      {renderCollapsedStrip('left', leftCollapsed)}
      {renderDockedColumn('left', leftDocked, layout.leftColW, leftColRef)}

      {children}

      {renderDockedColumn('right', rightDocked, layout.rightColW, rightColRef)}
      {renderCollapsedStrip('right', rightCollapsed)}

      {/* Edge Magnetic Preview */}
      {edgePreview && (
        <div className="dock-magnet-preview" style={edgePreview.style}>
          <span>{edgePreview.label}</span>
        </div>
      )}

      {/* Tab-Merge Highlight Overlay (works over BOTH docked & floating target docks!) */}
      {dropTarget?.kind === 'merge' &&
        createPortal(
          <div
            className="dock-merge-preview"
            style={{
              left: dropTarget.rect.left,
              top: dropTarget.rect.top,
              width: dropTarget.rect.width,
              height: dropTarget.rect.height,
            }}
          >
            <span>Объединить во вкладки</span>
          </div>,
          document.body
        )}

      {/* Floating Dock Group Windows */}
      {floatingGroups.map((grp) => {
        const activeDef = defMap.get(grp.activeTabId) ?? defMap.get(grp.tabIds[0]);
        if (!activeDef) return null;
        return createPortal(
          <div
            key={grp.id}
            data-dock-group-id={grp.id}
            data-tour={activeDef.dataTour}
            className={`dock-floating-window ${activeDef.className ?? ''}`}
            style={{
              left: grp.floatRect.x,
              top: grp.floatRect.y,
              width: grp.floatRect.w,
              height: grp.floatRect.h,
              zIndex: activeFloatId === grp.id ? 72 : 65,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              setActiveFloatId(grp.id);
            }}
          >
            <div
              className="dock-strip floating-drag-handle"
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                const target = e.target as HTMLElement | null;
                if (target?.closest('button')) return;
                setActiveFloatId(grp.id);
                floatDragRef.current = {
                  groupId: grp.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: grp.floatRect.x,
                  origY: grp.floatRect.y,
                };
                document.body.style.cursor = 'grabbing';
                document.body.style.userSelect = 'none';
              }}
              title="Наведите на другой док для склейки во вкладки или к краям для магнита"
            >
              <span className="dock-strip-title">
                <GripHorizontal size={13} />
                {getGroupHeaderTitle(grp)}
              </span>
              <div className="dock-strip-actions">
                <button
                  type="button"
                  className="dock-mini-btn"
                  onClick={() => dockGroupIntoSide(grp.id, 'left')}
                  title="Прикрепить слева"
                >
                  <ArrowLeftToLine size={12} />
                </button>
                <button
                  type="button"
                  className="dock-mini-btn"
                  onClick={() => dockGroupIntoSide(grp.id, 'right')}
                  title="Прикрепить справа"
                >
                  <ArrowRightToLine size={12} />
                </button>
                <button
                  type="button"
                  className="dock-mini-btn"
                  onClick={() => setGroupDockMode(grp.id, 'collapsed')}
                  title="Свернуть блок"
                >
                  {grp.lastSide === 'left' ? <PanelLeftClose size={12} /> : <PanelRightClose size={12} />}
                </button>
              </div>
            </div>
            {renderGroupTabBar(grp)}
            <div className="dock-panel-content">{activeDef.content}</div>

            {(['e', 'w', 's', 'se', 'sw'] as const).map((dir) => (
              <div
                key={dir}
                className={`dock-resizer-${dir}`}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  floatResizeRef.current = {
                    groupId: grp.id,
                    kind: dir,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: grp.floatRect.x,
                    origY: grp.floatRect.y,
                    origW: grp.floatRect.w,
                    origH: grp.floatRect.h,
                  };
                  document.body.style.cursor =
                    dir === 's'
                      ? 'ns-resize'
                      : dir === 'se'
                        ? 'nwse-resize'
                        : dir === 'sw'
                          ? 'nesw-resize'
                          : 'ew-resize';
                  document.body.style.userSelect = 'none';
                }}
              />
            ))}
          </div>,
          document.body
        );
      })}

      {/* Right-click context menu for panels & presets */}
      {contextMenu &&
        onCloseContextMenu &&
        createPortal(
          <div
            className="ctx-menu"
            style={{
              position: 'fixed',
              left: Math.min(contextMenu.x, window.innerWidth - 255),
              top: Math.min(contextMenu.y, window.innerHeight - 160 - panels.length * 28),
              zIndex: 9998,
              minWidth: 245,
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '4px 10px',
                fontSize: 10.5,
                fontWeight: 600,
                color: 'var(--text-muted)',
              }}
            >
              Панели рабочей среды
            </div>
            {panels.map((p) => {
              const host = layout.groups.find((g) => g.tabIds.includes(p.id));
              const isHidden = !host || host.dock === 'collapsed';
              return (
                <button
                  key={p.id}
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    togglePanelVisible(layoutKey, p.id);
                    onCloseContextMenu();
                  }}
                >
                  {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                  <span>{isHidden ? `Показать «${p.title}»` : `Скрыть «${p.title}»`}</span>
                </button>
              );
            })}
            <div className="ctx-menu-sep" />
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                applyPreset(layoutKey, 'all-left');
                onCloseContextMenu();
              }}
            >
              <ArrowLeftToLine size={13} />
              <span>Собрать всё слева</span>
            </button>
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                applyPreset(layoutKey, 'all-right');
                onCloseContextMenu();
              }}
            >
              <ArrowRightToLine size={13} />
              <span>Собрать всё справа</span>
            </button>
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                applyPreset(layoutKey, 'clean');
                onCloseContextMenu();
              }}
            >
              <Dock size={13} />
              <span>Свернуть все (Чистый экран)</span>
            </button>
            <div className="ctx-menu-sep" />
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                resetLayout(layoutKey);
                onCloseContextMenu();
              }}
            >
              <RotateCcw size={13} />
              <span>Сбросить раскладку</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
