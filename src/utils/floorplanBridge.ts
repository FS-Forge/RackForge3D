import { computeRouteLengthMeters } from '../modules/floorplan/routing';
import type {
  FloorplanItem,
  FloorplanPoint,
  FloorplanRoomLabel,
  FloorplanRoute,
  FloorplanWall,
} from '../modules/floorplan/types';
import type { OutgoingCable, PlacedDinModule } from '../modules/electrical/types';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import type { RackIncomingLine, TrunkLineCategory } from '../types/rack';
import { resolveLiveTrunkLineColor } from './patchPanelLogic';

/** Point-in-polygon check (ray casting) in floorplan mm coordinates */
function isPointInPolygon(pt: FloorplanPoint, poly: FloorplanPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Resolves human-readable room name for any point on the 2D floorplan */
export function resolveRoomNameForPoint(
  pt: FloorplanPoint,
  rooms: FloorplanRoomLabel[]
): string | undefined {
  if (!rooms || rooms.length === 0) return undefined;
  for (const r of rooms) {
    if (r.polygon && r.polygon.length >= 3 && isPointInPolygon(pt, r.polygon)) {
      return r.name;
    }
  }
  let nearest: FloorplanRoomLabel | null = null;
  let bestDist = Infinity;
  for (const r of rooms) {
    const d = Math.hypot(pt.x - r.x, pt.y - r.y);
    if (d < bestDist) {
      bestDist = d;
      nearest = r;
    }
  }
  return nearest && bestDist <= 5500 ? nearest.name : undefined;
}

function mapFloorplanItemToTrunkCategory(
  item: FloorplanItem,
  route: FloorplanRoute
): TrunkLineCategory {
  if (route.cableType === 'fiber') return 'fiber';
  if (item.kind === 'custom-device') return 'custom';
  if (item.kind === 'wifi-ceiling' || item.kind === 'wifi-wall') return 'wifi';
  if (item.kind === 'cam-dome' || item.kind === 'cam-bullet') return 'cctv';
  if (item.kind === 'intercom-panel' || item.kind === 'intercom-monitor') return 'intercom';
  if (item.kind === 'skud-panel') return 'skud';
  return 'lan';
}

/**
 * Synchronizes all low-voltage / optical FloorplanRoutes connected to a 19" cabinet (rack-floor / rack-wall)
 * into RackIncomingLine[] while preserving existing rear patch panel terminations and manual lines.
 * Supports economy 2×100Mbps 4+4 wire split routes (both Variant A 2×RJ-45 and Variant B shared pair).
 */
export function syncFloorplanRoutesToRackIncomingLines(
  rackItem: FloorplanItem,
  allItems: FloorplanItem[],
  allRoutes: FloorplanRoute[],
  rooms: FloorplanRoomLabel[],
  ceilingHeightMm: number,
  existingLines: RackIncomingLine[] = [],
  defaultEntrySide: 'top' | 'bottom' = 'top'
): RackIncomingLine[] {
  const prefs = useWorkspacePrefsStore.getState();
  const byId = new Map<string, RackIncomingLine>();
  const byRouteId = new Map<string, RackIncomingLine>();
  const byItemId = new Map<string, RackIncomingLine>();
  const manualLines: RackIncomingLine[] = [];

  for (const ln of existingLines) {
    byId.set(ln.id, ln);
    if (ln.floorplanRouteId && !byRouteId.has(ln.floorplanRouteId)) {
      byRouteId.set(ln.floorplanRouteId, ln);
    }
    if (ln.floorplanItemId && !byItemId.has(ln.floorplanItemId)) {
      byItemId.set(ln.floorplanItemId, ln);
    }
    if (!ln.floorplanRouteId && !ln.floorplanItemId) {
      manualLines.push(ln);
    }
  }

  const syncedFromPlan: RackIncomingLine[] = [];
  const relevantRoutes = allRoutes.filter(
    (r) =>
      r.cableType !== 'power-vvg' &&
      (r.fromItemId === rackItem.id || r.toItemId === rackItem.id)
  );

  for (const route of relevantRoutes) {
    const peerId = route.fromItemId === rackItem.id ? route.toItemId : route.fromItemId;
    const peerItem = allItems.find((i) => i.id === peerId);
    if (!peerItem) continue;

    const category = mapFloorplanItemToTrunkCategory(peerItem, route);
    const customSpec =
      peerItem.kind === 'custom-device'
        ? prefs.customFloorplanDevices.find(
            (d) => d.id === peerItem.customDeviceId || d.id === peerItem.templateId
          )
        : undefined;
    const lengthM = computeRouteLengthMeters(route, allItems, ceilingHeightMm);
    const room = resolveRoomNameForPoint({ x: peerItem.x, y: peerItem.y }, rooms);
    const baseLabel = peerItem.label || route.label;

    const baseDraft: Omit<RackIncomingLine, 'id' | 'label'> = {
      floorplanRouteId: route.id,
      floorplanItemId: peerItem.id,
      room,
      category,
      medium: route.cableType === 'fiber' ? 'fiber' : 'utp',
      cableSpec: route.cableSpec || peerItem.cableSpec || 'UTP 4×2×0.52 Cat6',
      color: customSpec?.color ?? peerItem.customColor ?? '#ffffff',
      lengthM,
      poeW: peerItem.poeW ?? 0,
      entrySide: defaultEntrySide,
      customTypeId: customSpec?.id ?? peerItem.customDeviceId,
      customTypeName: customSpec?.name,
      customTypePrefix: customSpec?.codePrefix,
    };
    baseDraft.color = resolveLiveTrunkLineColor(
      {
        category: baseDraft.category,
        color: baseDraft.color,
        customTypeId: baseDraft.customTypeId,
      },
      prefs.cablePalette,
      prefs.customFloorplanDevices
    );

    // Variant A/C: single 8-core UTP split into 2×100Mbps channels (A + B) on a 2×RJ-45 outlet
    const isSelfSplit =
      route.cableType === 'utp-cat6' &&
      Boolean(route.splitPairs100M || peerItem.splitPairs100M) &&
      !route.sharedCableGroupId;

    if (isSelfSplit) {
      const idA = `fp-ln-${route.id}-A`;
      const idB = `fp-ln-${route.id}-B`;
      const prevA = byId.get(idA) ?? byRouteId.get(route.id) ?? byItemId.get(peerItem.id);
      const prevB = byId.get(idB);
      const groupId = `sp-${route.id}`;
      syncedFromPlan.push(
        {
          ...baseDraft,
          id: idA,
          label: `${baseLabel}/A`,
          cableSpec: '1×UTP Cat6 (Сплит A: ор+зел · 100М)',
          entrySide: prevA?.entrySide ?? defaultEntrySide,
          patchPanelId: prevA?.patchPanelId,
          patchPortId: prevA?.patchPortId,
          splitMode: 'split-A',
          splitPairGroupId: groupId,
          maxSpeedMbps: 100,
        },
        {
          ...baseDraft,
          id: idB,
          label: `${baseLabel}/B`,
          cableSpec: '1×UTP Cat6 (Сплит B: син+кор · 100М)',
          entrySide: prevB?.entrySide ?? prevA?.entrySide ?? defaultEntrySide,
          patchPanelId: prevB?.patchPanelId,
          patchPortId: prevB?.patchPortId,
          splitMode: 'split-B',
          splitPairGroupId: groupId,
          maxSpeedMbps: 100,
        }
      );
      continue;
    }

    // Variant B: two separate endpoints sharing 1 physical 8-core UTP cable (Channel A + Channel B)
    const isSharedSplit = route.cableType === 'utp-cat6' && Boolean(route.sharedCableGroupId);
    const id = `fp-ln-${route.id}`;
    const prev = byId.get(id) ?? byRouteId.get(route.id) ?? byItemId.get(peerItem.id);
    const ch = route.sharedCableChannel === 'B' ? 'split-B' : 'split-A';

    syncedFromPlan.push({
      ...baseDraft,
      id: prev?.id ?? id,
      label: isSharedSplit ? `${baseLabel} (${ch === 'split-B' ? '4ж-B' : '4ж-A'})` : baseLabel,
      entrySide: prev?.entrySide ?? defaultEntrySide,
      patchPanelId: prev?.patchPanelId,
      patchPortId: prev?.patchPortId,
      splitMode: isSharedSplit ? ch : 'none',
      splitPairGroupId: isSharedSplit ? route.sharedCableGroupId : undefined,
      maxSpeedMbps: isSharedSplit ? 100 : 1000,
    });
  }

  return [...syncedFromPlan, ...manualLines];
}

function parseCableGaugeFromSpec(spec: string, fallbackMm2: number): number {
  const m = spec.match(/[×xх*]\s*(\d+(?:[.,]\d+)?)/i);
  if (m) {
    const val = Number(m[1].replace(',', '.'));
    if (val >= 1.5 && val <= 35) return val;
  }
  return fallbackMm2;
}

/**
 * Synchronizes all power-vvg FloorplanRoutes connected to an Electrical Panel (elec-panel)
 * into OutgoingCable[] in the 3D DIN panel, preserving user-configured breaker links & appliances.
 */
export function syncFloorplanRoutesToElectricalCables(
  panelItem: FloorplanItem,
  allItems: FloorplanItem[],
  allRoutes: FloorplanRoute[],
  rooms: FloorplanRoomLabel[],
  ceilingHeightMm: number,
  existingCables: OutgoingCable[] = [],
  existingModules: PlacedDinModule[] = [],
  defaultEntrySide: 'top' | 'bottom' = 'top'
): OutgoingCable[] {
  const existingById = new Map(existingCables.map((c) => [c.id, c]));
  const powerRoutes = allRoutes.filter(
    (r) =>
      r.cableType === 'power-vvg' &&
      (r.fromItemId === panelItem.id || r.toItemId === panelItem.id)
  );

  if (powerRoutes.length === 0) return existingCables;

  const syncedIds = new Set<string>();
  const syncedFromPlan: OutgoingCable[] = [];

  for (const route of powerRoutes) {
    const peerId = route.fromItemId === panelItem.id ? route.toItemId : route.fromItemId;
    const peerItem = allItems.find((i) => i.id === peerId);
    if (!peerItem) continue;

    const cabId = `fp-ecab-${route.id}`;
    syncedIds.add(cabId);
    const prev = existingById.get(cabId);
    const lengthM = computeRouteLengthMeters(route, allItems, ceilingHeightMm);
    const room = resolveRoomNameForPoint({ x: peerItem.x, y: peerItem.y }, rooms);
    const isLight =
      peerItem.kind === 'light-ceiling' ||
      peerItem.kind === 'switch-1g' ||
      peerItem.kind === 'switch-2g';
    const is3Phase = peerItem.kind === 'socket-380';
    const defaultGauge = isLight ? 1.5 : is3Phase ? 4 : peerItem.kind === 'appliance-feed' ? 4 : 2.5;
    const gaugeMm2 = prev?.gaugeMm2 ?? parseCableGaugeFromSpec(route.cableSpec || peerItem.cableSpec, defaultGauge);
    const powerW = Math.max(100, peerItem.powerW || (isLight ? 200 : 1800));

    // Try auto-matching an existing breaker by label/room if not yet linked
    let linkedModuleId = prev?.linkedModuleId;
    if (!linkedModuleId && existingModules.length > 0) {
      const needle = (peerItem.label || '').toLowerCase();
      const roomNeedle = (room || '').toLowerCase();
      const match = existingModules.find((m) => {
        const lbl = m.label.toLowerCase();
        return (
          (needle && lbl.includes(needle)) ||
          (isLight && lbl.includes('свет') && (!roomNeedle || lbl.includes(roomNeedle))) ||
          (!isLight && lbl.includes('розет') && (!roomNeedle || lbl.includes(roomNeedle)))
        );
      });
      if (match) linkedModuleId = match.id;
    }

    const baseName = room ? `${peerItem.label} (${room})` : peerItem.label;
    const displayName = `${baseName} · ${lengthM}м`;

    syncedFromPlan.push({
      id: cabId,
      name: prev?.name ?? displayName,
      exitSide: prev?.exitSide ?? defaultEntrySide,
      glandSlotId: prev?.glandSlotId,
      material: prev?.material ?? 'cu',
      cableType: prev?.cableType ?? 'VVGng-LS',
      gaugeMm2,
      phases: prev?.phases ?? (is3Phase ? 3 : 1),
      hasCuAlAdapter: prev?.hasCuAlAdapter,
      isWetZone: prev?.isWetZone ?? peerItem.kind === 'socket-ip44',
      linkedModuleId,
      appliances:
        prev?.appliances && prev.appliances.length > 0
          ? prev.appliances
          : [
              {
                id: `fp-app-${peerItem.id}`,
                presetId: isLight ? 'led-light' : 'heater',
                name: baseName,
                powerW,
                active: true,
              },
            ],
    });
  }

  // Keep user-created / wizard cables that didn't come from floorplan routes
  const manualOrWizardCables = existingCables.filter(
    (c) => !c.id.startsWith('fp-ecab-') && !syncedIds.has(c.id)
  );

  return [...syncedFromPlan, ...manualOrWizardCables];
}

function segmentsProperlyIntersect(
  a: FloorplanPoint,
  b: FloorplanPoint,
  c: FloorplanPoint,
  d: FloorplanPoint
): boolean {
  const cross = (p: FloorplanPoint, q: FloorplanPoint, r: FloorplanPoint) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function pointToSegmentDistMm(p: FloorplanPoint, a: FloorplanPoint, b: FloorplanPoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

/**
 * Finds all electrical panels placed near `targetPanel` strictly within the SAME room:
 * 1) Center-to-center distance <= maxDistMm (default 1400 mm)
 * 2) No architectural wall crosses the line segment between the two panels (ignoring their shared host wall)
 * 3) If room labels/polygons exist for both panels, they must resolve to the exact same room!
 * Returned sorted left-to-right (by X, then Y) so 3D & 2D side-by-side order matches the 2D plan.
 */
export function findAdjacentElectricalPanelsInSameRoom(
  targetPanel: FloorplanItem,
  allItems: FloorplanItem[],
  walls: FloorplanWall[],
  rooms: FloorplanRoomLabel[],
  maxDistMm = 1400
): FloorplanItem[] {
  const allPanels = allItems.filter((i) => i.kind === 'elec-panel');
  if (allPanels.length <= 1) return [targetPanel];

  const targetRoom = resolveRoomNameForPoint({ x: targetPanel.x, y: targetPanel.y }, rooms);

  const isSameRoomAdjacent = (a: FloorplanItem, b: FloorplanItem): boolean => {
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist > maxDistMm) return false;

    const roomA = resolveRoomNameForPoint({ x: a.x, y: a.y }, rooms);
    const roomB = resolveRoomNameForPoint({ x: b.x, y: b.y }, rooms);
    if (roomA && roomB && roomA !== roomB) return false;
    if (targetRoom && roomB && roomB !== targetRoom) return false;

    // Trim endpoints slightly inward so a wall the panels are mounted ON does not falsely count as a divider
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const trim = Math.min(60, len * 0.15);
    const pA: FloorplanPoint = { x: a.x + (dx / len) * trim, y: a.y + (dy / len) * trim };
    const pB: FloorplanPoint = { x: b.x - (dx / len) * trim, y: b.y - (dy / len) * trim };

    for (const w of walls) {
      // Ignore the wall that BOTH panels are snapped/mounted onto
      if (a.snappedWallId && a.snappedWallId === w.id && b.snappedWallId === w.id) {
        continue;
      }
      const wA = { x: w.x1, y: w.y1 };
      const wB = { x: w.x2, y: w.y2 };
      // Also ignore a wall that runs directly under both panels (mounted on same face without snappedWallId)
      const dA = pointToSegmentDistMm(a, wA, wB);
      const dB = pointToSegmentDistMm(b, wA, wB);
      const hostThreshold = (w.thicknessMm || 120) / 2 + Math.max(a.depthMm, b.depthMm) / 2 + 45;
      if (dA <= hostThreshold && dB <= hostThreshold && !segmentsProperlyIntersect(pA, pB, wA, wB)) {
        continue;
      }
      if (segmentsProperlyIntersect(pA, pB, wA, wB)) {
        return false;
      }
    }
    return true;
  };

  // Flood-fill cluster of directly adjacent panels in the same room (handles 2, 3, ... panels in a row)
  const visited = new Set<string>([targetPanel.id]);
  const queue: FloorplanItem[] = [targetPanel];
  const cluster: FloorplanItem[] = [targetPanel];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const cand of allPanels) {
      if (visited.has(cand.id)) continue;
      if (isSameRoomAdjacent(cur, cand)) {
        visited.add(cand.id);
        queue.push(cand);
        cluster.push(cand);
      }
    }
  }

  // Sort visually left-to-right (or top-to-bottom if vertically aligned)
  return cluster.sort((a, b) =>
    Math.abs(a.x - b.x) > 80 ? a.x - b.x : a.y - b.y
  );
}
