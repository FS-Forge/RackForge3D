import { isLightHexColor } from '../../store/useRackStore';
import {
  type CablePaletteKey,
  type CustomFloorplanDeviceSpec,
  useWorkspacePrefsStore,
} from '../../store/useWorkspacePrefsStore';
import { resolveFloorplanTemplate } from './catalog';
import {
  FloorplanCableType,
  FloorplanItem,
  FloorplanItemKind,
  FloorplanLayer,
  FloorplanPoint,
  FloorplanRoute,
  FloorplanWall,
} from './types';

export const CABLE_TYPE_META: Record<
  FloorplanCableType,
  { label: string; color: string; dash?: string }
> = {
  'power-vvg': { label: 'Силовой ВВГнг-LS', color: '#dc2626' },
  'utp-cat6': { label: 'СКС Витая пара UTP', color: '#0284c7' },
  fiber: { label: 'Оптика (SM/MM)', color: '#d97706', dash: '140 70' },
};

export const BASE_ARCHITECTURAL_LAYERS: FloorplanLayer[] = [
  { id: 'layer-walls', name: '0 — Стены и проёмы', color: '#94a3b8', visible: true, locked: false, autoKey: 'walls' },
  { id: 'layer-rooms', name: 'Помещения и размеры', color: '#64748b', visible: true, locked: false, autoKey: 'rooms' },
  { id: 'layer-underlay', name: 'Подложка чертежа', color: '#475569', visible: true, locked: false, autoKey: 'underlay' },
];

export const AUTO_LAYER_PRESETS: Record<string, Omit<FloorplanLayer, 'visible' | 'locked'>> = {
  panels: { id: 'layer-panels', name: 'Шкафы и щиты', color: '#f59e0b', autoKey: 'panels' },
  light: { id: 'layer-light', name: 'Освещение (Свет)', color: '#eab308', autoKey: 'light' },
  power: { id: 'layer-power', name: 'Силовые розетки', color: '#ef4444', autoKey: 'power' },
  sks: { id: 'layer-sks', name: 'СКС (Розетки RJ-45)', color: '#f8fafc', autoKey: 'sks' },
  wifi: { id: 'layer-wifi', name: 'Wi-Fi', color: '#16a34a', autoKey: 'wifi' },
  cctv: { id: 'layer-cctv', name: 'Видеонаблюдение', color: '#2563eb', autoKey: 'cctv' },
  skud: { id: 'layer-skud', name: 'СКУД', color: '#1e293b', autoKey: 'skud' },
  intercom: { id: 'layer-intercom', name: 'Домофония', color: '#9333ea', autoKey: 'intercom' },
  custom: { id: 'layer-custom', name: 'Кастомные устройства', color: '#ec4899', autoKey: 'custom' },
};

/**
 * Resolves live cable stroke color from the user's Cable Palette (Settings -> Палитра кабелей)
 * plus custom device overrides, adding a subtle edge only when the line contrasts poorly with background.
 */
export function resolveFloorplanRouteStroke(
  route: FloorplanRoute,
  items: FloorplanItem[],
  isLight: boolean,
  paletteOverride?: Record<CablePaletteKey, string>,
  customDevicesOverride?: CustomFloorplanDeviceSpec[]
): { color: string; outlineColor?: string; dash?: string } {
  const prefs = useWorkspacePrefsStore.getState();
  const palette = paletteOverride ?? prefs.cablePalette;
  const customDevs = customDevicesOverride ?? prefs.customFloorplanDevices;

  const wrapContrast = (hex: string, dash?: string) => {
    const lineIsLight = isLightHexColor(hex);
    if (isLight && lineIsLight) {
      return { color: hex, outlineColor: '#94a3b8', dash };
    }
    if (!isLight && !lineIsLight) {
      // Very dark stroke on dark background (e.g. black SKUD cable): add very thin slate outline
      const c = hex.replace('#', '');
      const r = parseInt(c.slice(0, 2), 16) || 0;
      const g = parseInt(c.slice(2, 4), 16) || 0;
      const b = parseInt(c.slice(4, 6), 16) || 0;
      if (r + g + b < 95) {
        return { color: hex, outlineColor: '#64748b', dash };
      }
    }
    return { color: hex, dash };
  };

  if (route.cableType === 'power-vvg') {
    return wrapContrast(palette.power);
  }
  if (route.cableType === 'fiber') {
    return wrapContrast(palette.fiber, '140 70');
  }
  const from = items.find((i) => i.id === route.fromItemId);
  const to = items.find((i) => i.id === route.toItemId);
  const endItem =
    from && (from.kind === 'rack-floor' || from.kind === 'rack-wall')
      ? to
      : to && (to.kind === 'rack-floor' || to.kind === 'rack-wall')
        ? from
        : to ?? from;

  const splitDash = route.splitPairs100M || route.sharedCableGroupId ? '180 55' : undefined;

  if (endItem) {
    if (endItem.kind === 'custom-device') {
      const spec = customDevs.find(
        (d) => d.id === endItem.customDeviceId || d.id === endItem.templateId
      );
      return wrapContrast(spec?.color ?? endItem.customColor ?? '#ec4899', splitDash);
    }
    if (endItem.kind === 'rj45-1' || endItem.kind === 'rj45-2') {
      return wrapContrast(palette.lan, splitDash);
    }
    if (endItem.kind === 'cam-dome' || endItem.kind === 'cam-bullet') {
      return wrapContrast(palette.cctv, splitDash);
    }
    if (endItem.kind === 'wifi-ceiling' || endItem.kind === 'wifi-wall') {
      return wrapContrast(palette.wifi, splitDash);
    }
    if (endItem.kind === 'intercom-panel' || endItem.kind === 'intercom-monitor') {
      return wrapContrast(palette.intercom, splitDash);
    }
    if (endItem.kind === 'skud-panel') {
      return wrapContrast(palette.skud, splitDash);
    }
  }
  return wrapContrast(palette.skud, splitDash);
}

/** Maps a floorplan item kind to its semantic AutoCAD auto-layer preset */
export function getAutoLayerPresetForKind(
  kind: FloorplanItemKind
): Omit<FloorplanLayer, 'visible' | 'locked'> {
  if (kind === 'rack-floor' || kind === 'rack-wall' || kind === 'elec-panel') {
    return AUTO_LAYER_PRESETS.panels;
  }
  if (kind === 'light-ceiling' || kind === 'switch-1g' || kind === 'switch-2g') {
    return AUTO_LAYER_PRESETS.light;
  }
  if (kind === 'rj45-1' || kind === 'rj45-2') {
    return AUTO_LAYER_PRESETS.sks;
  }
  if (kind === 'wifi-ceiling' || kind === 'wifi-wall') {
    return AUTO_LAYER_PRESETS.wifi;
  }
  if (kind === 'cam-dome' || kind === 'cam-bullet') {
    return AUTO_LAYER_PRESETS.cctv;
  }
  if (kind === 'intercom-panel' || kind === 'intercom-monitor') {
    return AUTO_LAYER_PRESETS.intercom;
  }
  if (kind === 'skud-panel') {
    return AUTO_LAYER_PRESETS.skud;
  }
  if (kind === 'custom-device') {
    return AUTO_LAYER_PRESETS.custom;
  }
  return AUTO_LAYER_PRESETS.power;
}

/** Ensures all auto-layers referenced by existing items are present in layers[] */
export function ensureLayersForItems(
  layers: FloorplanLayer[],
  items: FloorplanItem[]
): FloorplanLayer[] {
  const next = layers.length > 0 ? layers.map((l) => ({ ...l })) : BASE_ARCHITECTURAL_LAYERS.map((l) => ({ ...l }));
  const have = new Set(next.map((l) => l.id));
  for (const b of BASE_ARCHITECTURAL_LAYERS) {
    if (!have.has(b.id)) {
      next.unshift({ ...b });
      have.add(b.id);
    }
  }
  for (const it of items) {
    const preset = getAutoLayerPresetForKind(it.kind);
    const lid = it.layerId || preset.id;
    if (!have.has(lid)) {
      next.push({ ...preset, id: lid, visible: true, locked: false });
      have.add(lid);
    }
  }
  return next;
}

/**
 * Computes full polyline points from source UGO center -> waypoints -> destination UGO center.
 */
export function getRouteFullPoints(
  route: FloorplanRoute,
  items: FloorplanItem[]
): FloorplanPoint[] {
  const from = items.find((i) => i.id === route.fromItemId);
  const to = items.find((i) => i.id === route.toItemId);
  if (!from || !to) return [];
  return [{ x: from.x, y: from.y }, ...route.waypoints, { x: to.x, y: to.y }];
}

/**
 * Builds a strict 90° orthogonal path between two points (used when allowDirect === false).
 */
export function buildOrthogonalBetween(
  from: FloorplanPoint,
  to: FloorplanPoint,
  horizontalFirst = true
): FloorplanPoint[] {
  if (Math.abs(from.x - to.x) < 1 || Math.abs(from.y - to.y) < 1) {
    return [];
  }
  return horizontalFirst ? [{ x: to.x, y: from.y }] : [{ x: from.x, y: to.y }];
}

/**
 * Strictly enforces 90° orthogonal segments across an ENTIRE route (from -> waypoints -> to),
 * eliminating ANY diagonal segments, collinear duplicates, and 180° U-turn "beaks".
 */
export function enforceStrictOrthogonalWaypoints(
  from: FloorplanPoint,
  waypoints: FloorplanPoint[],
  to: FloorplanPoint
): FloorplanPoint[] {
  const full: FloorplanPoint[] = [
    { x: Math.round(from.x), y: Math.round(from.y) },
    ...waypoints.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    { x: Math.round(to.x), y: Math.round(to.y) },
  ];

  // 1. Break every non-orthogonal segment into a crisp 90° elbow
  const ortho: FloorplanPoint[] = [full[0]];
  let lastWasHoriz: boolean | null = null;
  for (let i = 1; i < full.length; i++) {
    const a = ortho[ortho.length - 1];
    const b = full[i];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx <= 1 && dy <= 1) continue;
    if (dx <= 1) {
      ortho.push({ x: a.x, y: b.y });
      lastWasHoriz = false;
    } else if (dy <= 1) {
      ortho.push({ x: b.x, y: a.y });
      lastWasHoriz = true;
    } else {
      // Alternate orientation with previous segment to avoid sharp spikes
      const goHorizFirst = lastWasHoriz === null ? dx >= dy : !lastWasHoriz;
      if (goHorizFirst) {
        ortho.push({ x: b.x, y: a.y });
        ortho.push({ x: b.x, y: b.y });
        lastWasHoriz = false;
      } else {
        ortho.push({ x: a.x, y: b.y });
        ortho.push({ x: b.x, y: b.y });
        lastWasHoriz = true;
      }
    }
  }

  // Ensure exact destination match
  if (ortho.length >= 2) {
    const last = ortho[ortho.length - 1];
    const target = full[full.length - 1];
    if (Math.abs(last.x - target.x) > 1 || Math.abs(last.y - target.y) > 1) {
      ortho.push({ x: target.x, y: last.y });
      ortho.push(target);
    }
  }

  // 2. Clean redundant collinear points & 180° hairpin reversals
  let cleaned = ortho;
  for (let pass = 0; pass < 3; pass++) {
    const next: FloorplanPoint[] = [];
    for (const p of cleaned) {
      if (next.length > 0) {
        const prev = next[next.length - 1];
        if (Math.abs(prev.x - p.x) <= 1 && Math.abs(prev.y - p.y) <= 1) continue;
      }
      next.push(p);
      while (next.length >= 3) {
        const a = next[next.length - 3];
        const b = next[next.length - 2];
        const c = next[next.length - 1];
        const sameX = Math.abs(a.x - b.x) <= 1 && Math.abs(b.x - c.x) <= 1;
        const sameY = Math.abs(a.y - b.y) <= 1 && Math.abs(b.y - c.y) <= 1;
        if (sameX || sameY) {
          // Remove middle point B (works for both collinear continuation and 180° backtrack!)
          next.splice(next.length - 2, 1);
        } else {
          break;
        }
      }
    }
    cleaned = next;
  }

  // Strip start (from) and end (to) to return strictly intermediate waypoints
  return cleaned.length > 2 ? cleaned.slice(1, cleaned.length - 1) : [];
}

/**
 * Keeps a dragged intermediate waypoint strictly orthogonal (90°) relative to its neighbors
 * so cable lines never drift into messy diagonal angles unless allowDirect is checked.
 */
export function snapWaypointOrthogonal(
  waypoints: FloorplanPoint[],
  wpIdx: number,
  target: FloorplanPoint,
  from: FloorplanPoint,
  to: FloorplanPoint
): FloorplanPoint[] {
  const next = waypoints.map((w) => ({ ...w }));
  const prev = wpIdx === 0 ? from : next[wpIdx - 1];
  const after = wpIdx === next.length - 1 ? to : next[wpIdx + 1];

  if (next.length === 1) {
    const cornerA = { x: from.x, y: to.y };
    const cornerB = { x: to.x, y: from.y };
    const dA = Math.hypot(target.x - cornerA.x, target.y - cornerA.y);
    const dB = Math.hypot(target.x - cornerB.x, target.y - cornerB.y);
    next[0] = dA <= dB ? cornerA : cornerB;
    return enforceStrictOrthogonalWaypoints(from, next, to);
  }

  const cur = next[wpIdx];
  const isHorizToPrev = Math.abs(cur.y - prev.y) <= Math.abs(cur.x - prev.x);
  if (isHorizToPrev) {
    const newX = Math.round(target.x);
    const newY = Math.round(target.y);
    next[wpIdx] = { x: wpIdx === next.length - 1 ? after.x : newX, y: wpIdx === 0 ? prev.y : newY };
    if (wpIdx > 0) next[wpIdx - 1] = { ...next[wpIdx - 1], y: next[wpIdx].y };
    if (wpIdx < next.length - 1) next[wpIdx + 1] = { ...next[wpIdx + 1], x: next[wpIdx].x };
  } else {
    const newX = Math.round(target.x);
    const newY = Math.round(target.y);
    next[wpIdx] = { x: wpIdx === 0 ? prev.x : newX, y: wpIdx === next.length - 1 ? after.y : newY };
    if (wpIdx > 0) next[wpIdx - 1] = { ...next[wpIdx - 1], x: next[wpIdx].x };
    if (wpIdx < next.length - 1) next[wpIdx + 1] = { ...next[wpIdx + 1], y: next[wpIdx].y };
  }
  return enforceStrictOrthogonalWaypoints(from, next, to);
}

/**
 * Calculates total physical cable length in meters:
 * horizontal 2D plan run + vertical rise/drop from ceiling to both endpoints + 15% termination margin.
 */
export function computeRouteLengthMeters(
  route: FloorplanRoute,
  items: FloorplanItem[],
  ceilingHeightMm: number
): number {
  const from = items.find((i) => i.id === route.fromItemId);
  const to = items.find((i) => i.id === route.toItemId);
  if (!from || !to) return 0;

  const pts = getRouteFullPoints(route, items);
  let horizMm = 0;
  for (let i = 1; i < pts.length; i++) {
    horizMm += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }

  const fromDrop = Math.abs(ceilingHeightMm - (from.heightMm ?? 0));
  const toDrop = Math.abs(ceilingHeightMm - (to.heightMm ?? 0));
  const rawMeters = (horizMm + fromDrop + toDrop) / 1000;
  return Number((rawMeters * 1.15).toFixed(1));
}

export interface CableSpecSummaryRow {
  cableType: FloorplanCableType;
  cableSpec: string;
  linesCount: number;
  totalMeters: number;
  hasUtpOver90m: boolean;
}

export function computeCableSummary(
  routes: FloorplanRoute[],
  items: FloorplanItem[],
  ceilingHeightMm: number
): CableSpecSummaryRow[] {
  const map = new Map<string, CableSpecSummaryRow>();
  const countedSharedGroups = new Set<string>();

  for (const r of routes) {
    const len = computeRouteLengthMeters(r, items, ceilingHeightMm);
    const over90 = r.cableType === 'utp-cat6' && len > 90;

    // For Variant B shared physical cable pairs (Channel A + B), count physical cable length ONCE (max of pair)
    if (r.sharedCableGroupId) {
      if (countedSharedGroups.has(r.sharedCableGroupId)) continue;
      countedSharedGroups.add(r.sharedCableGroupId);
      const siblings = routes.filter((x) => x.sharedCableGroupId === r.sharedCableGroupId);
      const physLen = Math.max(
        ...siblings.map((x) => computeRouteLengthMeters(x, items, ceilingHeightMm))
      );
      const specLabel = '1×UTP Cat6 (сплит 2×100М · 4+4ж)';
      const key = `${r.cableType}::${specLabel}`;
      const prev = map.get(key);
      if (prev) {
        prev.linesCount += 1;
        prev.totalMeters = Number((prev.totalMeters + physLen).toFixed(1));
        if (physLen > 90) prev.hasUtpOver90m = true;
      } else {
        map.set(key, {
          cableType: r.cableType,
          cableSpec: specLabel,
          linesCount: 1,
          totalMeters: physLen,
          hasUtpOver90m: physLen > 90,
        });
      }
      continue;
    }

    // For Variant A/C 2×RJ-45 outlet: normal = 2 physical UTP cables, splitPairs100M = 1 physical UTP cable!
    const isDoubleUtp =
      r.cableType === 'utp-cat6' && !r.splitPairs100M && /^2\s*[×xх]/i.test(r.cableSpec);
    const physLen = isDoubleUtp ? Number((len * 2).toFixed(1)) : len;
    const specLabel = r.splitPairs100M ? '1×UTP Cat6 (сплит 2×100М · 4+4ж)' : r.cableSpec;
    const key = `${r.cableType}::${specLabel}`;
    const prev = map.get(key);
    if (prev) {
      prev.linesCount += isDoubleUtp ? 2 : 1;
      prev.totalMeters = Number((prev.totalMeters + physLen).toFixed(1));
      if (over90) prev.hasUtpOver90m = true;
    } else {
      map.set(key, {
        cableType: r.cableType,
        cableSpec: specLabel,
        linesCount: isDoubleUtp ? 2 : 1,
        totalMeters: physLen,
        hasUtpOver90m: over90,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalMeters - a.totalMeters);
}

/** Computes how many meters of physical UTP cable are saved by 2×100Mbps 4+4 split routes */
export function computeEconomySavingsMeters(
  routes: FloorplanRoute[],
  items: FloorplanItem[],
  ceilingHeightMm: number
): { savedMeters: number; splitCount: number } {
  let savedMeters = 0;
  let splitCount = 0;
  const seenShared = new Set<string>();
  for (const r of routes) {
    if (r.sharedCableGroupId) {
      if (seenShared.has(r.sharedCableGroupId)) continue;
      seenShared.add(r.sharedCableGroupId);
      const siblings = routes.filter((x) => x.sharedCableGroupId === r.sharedCableGroupId);
      if (siblings.length >= 2) {
        const lens = siblings.map((x) => computeRouteLengthMeters(x, items, ceilingHeightMm));
        savedMeters += Math.min(...lens);
        splitCount += 1;
      }
    } else if (r.splitPairs100M) {
      savedMeters += computeRouteLengthMeters(r, items, ceilingHeightMm);
      splitCount += 1;
    }
  }
  return { savedMeters: Number(savedMeters.toFixed(1)), splitCount };
}

/**
 * Finds the best horizontal corridor/wall-parallel trunk Y coordinate per SP 256 / PUE-7 / TIA-569:
 * - Hugs internal horizontal partition walls with a 180 mm clearance offset
 * - Separates Power (ВВГнг-LS) and Low-Voltage/SCS (UTP) trunks by at least 260 mm (zero EMI crosstalk)
 * - Ensures every crossing is strictly 90°.
 */
function pickNormativeTrunkY(
  src: FloorplanPoint,
  dst: FloorplanPoint,
  walls: FloorplanWall[],
  isNetwork: boolean,
  laneIdx: number
): number {
  const minY = Math.min(src.y, dst.y);
  const maxY = Math.max(src.y, dst.y);

  // Look for horizontal walls in the building that can carry the cable tray/conduit along the wall (+180 mm offset)
  const horizWallYs: number[] = [];
  for (const w of walls) {
    if (Math.abs(w.y1 - w.y2) < 80 && Math.abs(w.x2 - w.x1) >= 1500) {
      horizWallYs.push((w.y1 + w.y2) / 2);
    }
  }

  let baseY: number;
  // Prefer a horizontal wall close to the source or between src and dst
  const inBand = horizWallYs.filter((wy) => wy >= minY - 400 && wy <= maxY + 400);
  if (inBand.length > 0) {
    // Pick the horizontal wall closest to the midpoint toward source
    inBand.sort((a, b) => Math.abs(a - src.y) - Math.abs(b - src.y));
    const wallY = inBand[0];
    // Offset 180 mm toward dst from wall face, plus dedicated separation between Power (-/+0) and SCS (+280 mm)
    const dir = dst.y >= wallY ? 1 : -1;
    baseY = wallY + dir * (isNetwork ? 460 : 180);
  } else {
    // Fallback: clean orthogonal spine separated by >=280 mm between Power and SCS
    baseY = src.y + (dst.y >= src.y ? 1 : -1) * (isNetwork ? 520 : 220);
  }

  // Spread parallel lines neatly by 60 mm per lane so they never merge into one unreadable line
  const laneOffset = (laneIdx % 5) * 60 * (isNetwork ? 1 : -1);
  return Math.round(baseY + laneOffset);
}

/**
 * Generates normative routes strictly connecting container UGO anchors to target UGOs
 * following SP 256.1325800.2016, PUE-7, and TIA-568/569 (strict 90° orthogonal by default,
 * wall-hugging trunks with >=260 mm Power/UTP separation, or direct lines when allowDirect=true).
 */
export function buildAutoFloorplanRoutes(
  items: FloorplanItem[],
  walls: FloorplanWall[] = [],
  allowDirect = false
): FloorplanRoute[] {
  const panels = items.filter((i) => i.kind === 'elec-panel');
  const racks = items.filter((i) => i.kind === 'rack-floor' || i.kind === 'rack-wall');
  const routes: FloorplanRoute[] = [];

  const laneCounters = new Map<string, number>();
  const nextLane = (key: string): number => {
    const n = laneCounters.get(key) ?? 0;
    laneCounters.set(key, n + 1);
    return n;
  };

  for (const item of items) {
    const tpl = resolveFloorplanTemplate(item.templateId);
    if (!tpl || tpl.isContainer) continue;

    const isNetwork = tpl.category === 'network';
    const sources = isNetwork ? racks : panels;
    if (sources.length === 0) continue;

    // Pick nearest container of matching domain
    let bestSrc = sources[0];
    let bestDist = Infinity;
    for (const s of sources) {
      const d = Math.hypot(item.x - s.x, item.y - s.y);
      if (d < bestDist) {
        bestDist = d;
        bestSrc = s;
      }
    }

    let waypoints: FloorplanPoint[] = [];
    if (!allowDirect) {
      const dx = Math.abs(item.x - bestSrc.x);
      const dy = Math.abs(item.y - bestSrc.y);
      if (dx >= 1 && dy >= 1) {
        const laneIdx = nextLane(`${bestSrc.id}:${isNetwork ? 'net' : 'pwr'}`);
        const trunkY = pickNormativeTrunkY(bestSrc, item, walls, isNetwork, laneIdx);
        waypoints = enforceStrictOrthogonalWaypoints(
          bestSrc,
          [
            { x: bestSrc.x, y: trunkY },
            { x: item.x, y: trunkY },
          ],
          item
        );
      }
    }

    routes.push({
      id: `fpr-${bestSrc.id}-${item.id}`,
      fromItemId: bestSrc.id,
      toItemId: item.id,
      cableType: item.cableType,
      cableSpec: item.cableSpec,
      label: `${bestSrc.label} → ${item.label}`,
      waypoints,
      autoGenerated: true,
      layerId: item.layerId || getAutoLayerPresetForKind(item.kind).id,
      isDirect: allowDirect,
    });
  }

  // Dedicated power feeder line from nearest electrical panel to each server/wall rack
  if (panels.length > 0 && racks.length > 0) {
    for (const rk of racks) {
      let bestPanel = panels[0];
      let bestDist = Infinity;
      for (const p of panels) {
        const d = Math.hypot(rk.x - p.x, rk.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          bestPanel = p;
        }
      }
      const waypoints: FloorplanPoint[] =
        !allowDirect && (Math.abs(rk.x - bestPanel.x) >= 1 && Math.abs(rk.y - bestPanel.y) >= 1)
          ? enforceStrictOrthogonalWaypoints(bestPanel, [{ x: bestPanel.x, y: rk.y }], rk)
          : [];
      routes.push({
        id: `fpr-pwr-${bestPanel.id}-${rk.id}`,
        fromItemId: bestPanel.id,
        toItemId: rk.id,
        cableType: 'power-vvg',
        cableSpec: 'ВВГнг(А)-LS 3×4 (выделенная линия)',
        label: `Питание ${bestPanel.label} → ${rk.label}`,
        waypoints,
        autoGenerated: true,
        layerId: rk.layerId || 'layer-panels',
        isDirect: allowDirect,
      });
    }
  }

  return routes;
}
