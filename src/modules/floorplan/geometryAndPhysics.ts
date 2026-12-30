import { resolveFloorplanTemplate } from './catalog';
import {
  DoorMaterial,
  FloorplanColumn,
  FloorplanItem,
  FloorplanOpening,
  FloorplanPoint,
  FloorplanRoomLabel,
  FloorplanWall,
  WallMaterial,
  WifiBand,
} from './types';

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Oriented 2D bounding box (OBB) representing a solid wall piece or opening
 * with exact thickness & AABB for ultra-fast, trigonometry-free RF slab intersection.
 */
export interface RfWallBox {
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  halfLen: number;
  halfThick: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Optional circle mode for round columns (exact chord intersection) */
  isCircle?: boolean;
  radius?: number;
  /** Surface reflection + structural/rebar/cavity loss (dB) */
  base24Db: number;
  base5Db: number;
  /** Bulk material absorption per 100 mm of actual ray travel inside wall (dB / 100mm) */
  per100mm24Db: number;
  per100mm5Db: number;
}

/**
 * Physical RF attenuation parameters per wall material (ITU-R P.2040 + cavity/rebar physics):
 * - Brick includes hollow-cavity scattering trap (пустоты/щелевой кирпич: +3.5 / +5.5 dB)
 * - Concrete / masonry reinforcement adds Faraday rebar mesh shielding (+6 / +10 dB)
 * Total loss = baseDb + per100mmDb * (exactRayPathInsideWallMm / 100).
 */
export const WALL_RF_PHYSICS: Record<
  WallMaterial,
  {
    base24: number;
    per100mm24: number;
    base5: number;
    per100mm5: number;
    cavity24?: number;
    cavity5?: number;
  }
> = {
  glass: { base24: 1.2, per100mm24: 1.4, base5: 1.8, per100mm5: 2.0 },
  drywall: { base24: 1.0, per100mm24: 2.0, base5: 1.5, per100mm5: 2.8 },
  brick: {
    base24: 1.5,
    cavity24: 3.5,
    per100mm24: 4.4,
    base5: 2.2,
    cavity5: 5.5,
    per100mm5: 6.2,
  },
  concrete: { base24: 2.0, per100mm24: 5.5, base5: 3.0, per100mm5: 8.0 },
};

export const REBAR_SHIELD_DB = { g24: 6.0, g5: 10.0 };

export const DOOR_MATERIAL_META: Record<
  DoorMaterial,
  { label: string; shortLabel: string; color: string; g24: number; g5: number; transparent: boolean }
> = {
  wood: {
    label: 'Дерево / МДФ',
    shortLabel: 'Дерево',
    color: '#f59e0b',
    g24: 2.5,
    g5: 3.5,
    transparent: false,
  },
  metal: {
    label: 'Металл / Сталь (входная / серверная)',
    shortLabel: 'Металл',
    color: '#94a3b8',
    g24: 10.0,
    g5: 14.0,
    transparent: false,
  },
  'fire-steel': {
    label: 'Противопожарная (EI-60, сталь)',
    shortLabel: 'EI-60',
    color: '#ef4444',
    g24: 12.0,
    g5: 16.0,
    transparent: false,
  },
  glass: {
    label: 'Стекло / Алюминий+стекло',
    shortLabel: 'Стекло',
    color: '#06b6d4',
    g24: 1.5,
    g5: 2.2,
    transparent: true,
  },
  pvc: {
    label: 'ПВХ / Офисная',
    shortLabel: 'ПВХ',
    color: '#a3e635',
    g24: 2.0,
    g5: 3.0,
    transparent: false,
  },
};

export function resolveOpeningDoorMaterial(op: Pick<FloorplanOpening, 'kind' | 'doorMaterial'>): DoorMaterial {
  if (op.doorMaterial) return op.doorMaterial;
  return op.kind === 'glass-door' ? 'glass' : 'wood';
}

export function isOpeningCameraTransparent(op: Pick<FloorplanOpening, 'kind' | 'doorMaterial'>): boolean {
  if (op.kind === 'window' || op.kind === 'arch') return true;
  const mat = resolveOpeningDoorMaterial(op);
  return DOOR_MATERIAL_META[mat].transparent;
}

export function isWallReinforced(w: Pick<FloorplanWall, 'material' | 'reinforced'>): boolean {
  if (w.reinforced !== undefined) return w.reinforced;
  return w.material === 'concrete';
}

export function isColumnReinforced(c: Pick<FloorplanColumn, 'material' | 'reinforced'>): boolean {
  if (c.reinforced !== undefined) return c.reinforced;
  return c.material === 'concrete';
}

/** Returns the 4 world-space corner vertices of a rectangular column */
export function getColumnRectCorners(
  c: FloorplanColumn
): [FloorplanPoint, FloorplanPoint, FloorplanPoint, FloorplanPoint] {
  const rad = ((c.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = c.widthMm * 0.5;
  const hd = c.depthMm * 0.5;
  const local: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, ly]) => ({
    x: c.x + lx * cos - ly * sin,
    y: c.y + lx * sin + ly * cos,
  })) as [FloorplanPoint, FloorplanPoint, FloorplanPoint, FloorplanPoint];
}

/**
 * Projects an arbitrary point onto the outer face of a rectangular or round column.
 * Returns exact point on the column face, outward normal (nx, ny), distance to face,
 * and UGO faceRotationDeg so wall-mounted devices sit flush against the column.
 */
export function projectPointOnColumn(
  px: number,
  py: number,
  c: FloorplanColumn
): {
  dist: number;
  x: number;
  y: number;
  nx: number;
  ny: number;
  faceRotationDeg: number;
} {
  if (c.shape === 'round') {
    const r = Math.max(75, c.widthMm * 0.5);
    const dx = px - c.x;
    const dy = py - c.y;
    const centerDist = Math.hypot(dx, dy);
    const nx = centerDist > 1e-4 ? dx / centerDist : 0;
    const ny = centerDist > 1e-4 ? dy / centerDist : 1;
    const fx = c.x + nx * r;
    const fy = c.y + ny * r;
    const faceAngleRad = Math.atan2(ny, nx) - Math.PI / 2;
    const faceRotationDeg = ((Math.round((faceAngleRad * 180) / Math.PI) % 360) + 360) % 360;
    return {
      dist: Math.abs(centerDist - r),
      x: fx,
      y: fy,
      nx,
      ny,
      faceRotationDeg,
    };
  }

  const corners = getColumnRectCorners(c);
  let bestDist = Infinity;
  let bestX = corners[0].x;
  let bestY = corners[0].y;
  let bestNx = 0;
  let bestNy = 1;

  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const elen = Math.hypot(ex, ey) || 1;
    const t = Math.max(0, Math.min(1, ((px - a.x) * ex + (py - a.y) * ey) / (elen * elen)));
    const fx = a.x + t * ex;
    const fy = a.y + t * ey;
    const d = Math.hypot(px - fx, py - fy);
    if (d < bestDist) {
      bestDist = d;
      bestX = fx;
      bestY = fy;
      let nx = ey / elen;
      let ny = -ex / elen;
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      if ((midX - c.x) * nx + (midY - c.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      bestNx = nx;
      bestNy = ny;
    }
  }

  const faceAngleRad = Math.atan2(bestNy, bestNx) - Math.PI / 2;
  const faceRotationDeg = ((Math.round((faceAngleRad * 180) / Math.PI) % 360) + 360) % 360;
  return {
    dist: bestDist,
    x: bestX,
    y: bestY,
    nx: bestNx,
    ny: bestNy,
    faceRotationDeg,
  };
}

/** Computes normal-incidence RF attenuation (dB) for a wall of given material, thickness (mm), and reinforcement */
export function computeWallRfLossDb(
  material: WallMaterial,
  thicknessMm: number,
  reinforced?: boolean
): {
  g24: number;
  g5: number;
  base24: number;
  per100mm24: number;
  base5: number;
  per100mm5: number;
} {
  const phys = WALL_RF_PHYSICS[material] ?? WALL_RF_PHYSICS.concrete;
  const hasRebar = reinforced !== undefined ? reinforced : material === 'concrete';
  const rebar24 = hasRebar && (material === 'concrete' || material === 'brick') ? REBAR_SHIELD_DB.g24 : 0;
  const rebar5 = hasRebar && (material === 'concrete' || material === 'brick') ? REBAR_SHIELD_DB.g5 : 0;
  const base24 = phys.base24 + (phys.cavity24 ?? 0) + rebar24;
  const base5 = phys.base5 + (phys.cavity5 ?? 0) + rebar5;
  const t100 = Math.max(0.1, thicknessMm / 100);
  return {
    base24,
    per100mm24: phys.per100mm24,
    base5,
    per100mm5: phys.per100mm5,
    g24: Math.round((base24 + phys.per100mm24 * t100) * 10) / 10,
    g5: Math.round((base5 + phys.per100mm5 * t100) * 10) / 10,
  };
}

/** Computes quadratic Bezier control point for a radial/curved wall */
export function getWallControlPoint(w: FloorplanWall): FloorplanPoint {
  const mx = (w.x1 + w.x2) / 2;
  const my = (w.y1 + w.y2) / 2;
  const bulge = w.curveOffsetMm ?? 0;
  if (Math.abs(bulge) < 1) return { x: mx, y: my };
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  // For quadratic Bezier, midpoint at t=0.5 reaches 0.5 * controlOffset -> multiply by 2 so midpoint hits exact bulge!
  return {
    x: mx + nx * bulge * 2,
    y: my + ny * bulge * 2,
  };
}

/** Returns midpoint of a straight or curved wall (where the bulge drag handle sits) */
export function getWallMidpoint(w: FloorplanWall): FloorplanPoint {
  const mx = (w.x1 + w.x2) / 2;
  const my = (w.y1 + w.y2) / 2;
  const bulge = w.curveOffsetMm ?? 0;
  if (Math.abs(bulge) < 1) return { x: mx, y: my };
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: mx + (-dy / len) * bulge,
    y: my + (dx / len) * bulge,
  };
}

/** Samples centerline points along a straight (2 pts) or curved wall (N+1 pts) */
export function sampleWallCenterline(w: FloorplanWall, segments = 18): FloorplanPoint[] {
  const bulge = w.curveOffsetMm ?? 0;
  if (Math.abs(bulge) < 2) {
    return [
      { x: w.x1, y: w.y1 },
      { x: w.x2, y: w.y2 },
    ];
  }
  const chord = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const adaptiveSteps = Math.max(
    segments,
    Math.min(64, Math.ceil((chord + Math.abs(bulge) * 2) / 600))
  );
  const ctrl = getWallControlPoint(w);
  const pts: FloorplanPoint[] = [];
  for (let i = 0; i <= adaptiveSteps; i++) {
    const t = i / adaptiveSteps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * w.x1 + 2 * mt * t * ctrl.x + t * t * w.x2,
      y: mt * mt * w.y1 + 2 * mt * t * ctrl.y + t * t * w.y2,
    });
  }
  return pts;
}

/** Total arc length of a straight or curved wall in mm */
export function getWallLengthMm(w: FloorplanWall): number {
  const pts = sampleWallCenterline(w, 16);
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return total;
}

function intersectInfiniteLines(
  p1: FloorplanPoint,
  d1: FloorplanPoint,
  p2: FloorplanPoint,
  d2: FloorplanPoint
): FloorplanPoint | null {
  const denom = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(denom) < 1e-6) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const t = (dx * d2.y - dy * d2.x) / denom;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
}

function clampMiterPoint(pt: FloorplanPoint, vertex: FloorplanPoint, maxDist: number): FloorplanPoint {
  const d = Math.hypot(pt.x - vertex.x, pt.y - vertex.y);
  if (d <= maxDist || d < 1e-6) return pt;
  const k = maxDist / d;
  return { x: vertex.x + (pt.x - vertex.x) * k, y: vertex.y + (pt.y - vertex.y) * k };
}

interface HostWallHit {
  host: FloorplanWall;
  sameMaterial: boolean;
  projX: number;
  projY: number;
  hostTx: number;
  hostTy: number;
  /** Unit normal of host wall pointing toward the incoming wall body */
  faceNx: number;
  faceNy: number;
}

/**
 * Finds a host wall whose body receives the endpoint `pt` of an incoming wall (T-junction).
 * Works across both identical and different wall materials (e.g. brick/drywall/glass meeting concrete).
 */
function findHostWallAtPoint(
  pt: FloorplanPoint,
  inwardDir: FloorplanPoint,
  excludeIds: Set<string>,
  material: WallMaterial,
  allWalls: FloorplanWall[],
  allowHostEndpoint = false
): HostWallHit | null {
  let best: (HostWallHit & { score: number }) | null = null;

  for (const host of allWalls) {
    if (excludeIds.has(host.id)) continue;
    const pad = host.thicknessMm * 0.6 + 24 + Math.abs(host.curveOffsetMm ?? 0);
    const hMinX = host.x1 < host.x2 ? host.x1 : host.x2;
    const hMaxX = host.x1 > host.x2 ? host.x1 : host.x2;
    if (pt.x < hMinX - pad || pt.x > hMaxX + pad) continue;
    const hMinY = host.y1 < host.y2 ? host.y1 : host.y2;
    const hMaxY = host.y1 > host.y2 ? host.y1 : host.y2;
    if (pt.y < hMinY - pad || pt.y > hMaxY + pad) continue;
    const pr = projectPointOnWall(pt.x, pt.y, host);
    if (pr.dist > host.thicknessMm * 0.55 + 12) continue;

    const isInterior = pr.offsetMm > 20 && pr.offsetMm < pr.lengthMm - 20;
    const isNearEnd = pr.offsetMm >= -12 && pr.offsetMm <= pr.lengthMm + 12;
    if (!isInterior && !(allowHostEndpoint && isNearEnd)) continue;

    // Must not be nearly collinear with the host wall
    const parallelDot = Math.abs(inwardDir.x * pr.tx + inwardDir.y * pr.ty);
    if (parallelDot > 0.92) continue;

    // Compute host normal pointing toward the incoming wall body
    let faceNx = -pr.ty;
    let faceNy = pr.tx;
    const nDot = inwardDir.x * faceNx + inwardDir.y * faceNy;
    if (Math.abs(nDot) < 0.15) continue;
    if (nDot < 0) {
      faceNx = -faceNx;
      faceNy = -faceNy;
    }

    const sameMaterial = host.material === material;
    // Prefer interior T-hits over endpoint T-hits, then same material, then thicker structural wall
    const score =
      (isInterior ? 10000 : 0) +
      (sameMaterial ? 1000 : 0) +
      (host.material === 'glass' ? -500 : 0) +
      host.thicknessMm -
      pr.dist;

    if (!best || score > best.score) {
      best = {
        host,
        sameMaterial,
        projX: pr.x,
        projY: pr.y,
        hostTx: pr.tx,
        hostTy: pr.ty,
        faceNx,
        faceNy,
        score,
      };
    }
  }

  return best;
}

/** Checks if point `pt` lies on the interior body of ANY other wall (T-junction host) */
function isPointInsideHostWall(
  pt: FloorplanPoint,
  excludeIds: Set<string>,
  allWalls: FloorplanWall[]
): boolean {
  for (const host of allWalls) {
    if (excludeIds.has(host.id)) continue;
    const pad = host.thicknessMm * 0.6 + 24 + Math.abs(host.curveOffsetMm ?? 0);
    const hMinX = host.x1 < host.x2 ? host.x1 : host.x2;
    const hMaxX = host.x1 > host.x2 ? host.x1 : host.x2;
    if (pt.x < hMinX - pad || pt.x > hMaxX + pad) continue;
    const hMinY = host.y1 < host.y2 ? host.y1 : host.y2;
    const hMaxY = host.y1 > host.y2 ? host.y1 : host.y2;
    if (pt.y < hMinY - pad || pt.y > hMaxY + pad) continue;
    const pr = projectPointOnWall(pt.x, pt.y, host);
    if (pr.dist <= host.thicknessMm * 0.55 + 12 && pr.offsetMm > 20 && pr.offsetMm < pr.lengthMm - 20) {
      return true;
    }
  }
  return false;
}

interface MiterCornerResult {
  plus: FloorplanPoint;
  minus: FloorplanPoint;
  partnerId: string;
  uB: FloorplanPoint;
  sameMaterial: boolean;
}

/**
 * Computes exact architectural miter corner points (left-of-uA, right-of-uA) when two straight walls
 * meet at a FREE 2-wall corner (not a T-junction into a 3rd host wall).
 * Supports both identical materials (monolithic fuse) and different opaque materials (miter + seam).
 */
function computeStraightMiterAtEndpoint(
  w: FloorplanWall,
  vertex: FloorplanPoint,
  uA: FloorplanPoint,
  allWalls: FloorplanWall[]
): MiterCornerResult | null {
  const sameMatPartners: Array<{ nb: FloorplanWall; uB: FloorplanPoint }> = [];
  const otherOpaquePartners: Array<{ nb: FloorplanWall; uB: FloorplanPoint }> = [];

  for (const nb of allWalls) {
    if (nb.id === w.id) continue;
    if (Math.abs(nb.curveOffsetMm ?? 0) >= 2) continue;
    const nearStart = Math.abs(nb.x1 - vertex.x) <= 18 && Math.abs(nb.y1 - vertex.y) <= 18;
    const nearEnd = !nearStart && Math.abs(nb.x2 - vertex.x) <= 18 && Math.abs(nb.y2 - vertex.y) <= 18;
    if (!nearStart && !nearEnd) continue;
    const nbLen = Math.hypot(nb.x2 - nb.x1, nb.y2 - nb.y1);
    if (nbLen < 10) continue;

    let uB: FloorplanPoint | null = null;
    if (nearStart && Math.hypot(nb.x1 - vertex.x, nb.y1 - vertex.y) <= 18) {
      uB = { x: (nb.x2 - nb.x1) / nbLen, y: (nb.y2 - nb.y1) / nbLen };
    } else if (nearEnd && Math.hypot(nb.x2 - vertex.x, nb.y2 - vertex.y) <= 18) {
      uB = { x: (nb.x1 - nb.x2) / nbLen, y: (nb.y1 - nb.y2) / nbLen };
    }
    if (!uB) continue;

    if (nb.material === w.material) {
      sameMatPartners.push({ nb, uB });
    } else if (w.material !== 'glass' && nb.material !== 'glass') {
      otherOpaquePartners.push({ nb, uB });
    }
  }

  let chosen: { nb: FloorplanWall; uB: FloorplanPoint; sameMaterial: boolean } | null = null;
  if (sameMatPartners.length === 1) {
    chosen = { ...sameMatPartners[0], sameMaterial: true };
  } else if (sameMatPartners.length === 0 && otherOpaquePartners.length === 1) {
    chosen = { ...otherOpaquePartners[0], sameMaterial: false };
  }
  if (!chosen) return null;

  const { nb, uB, sameMaterial } = chosen;
  // If this vertex lies on the interior of a 3rd wall (T-junction!), do NOT miter past the host wall!
  if (isPointInsideHostWall(vertex, new Set([w.id, nb.id]), allWalls)) {
    return null;
  }

  const cross = uA.x * uB.y - uA.y * uB.x;
  if (Math.abs(cross) < 0.08) return null; // nearly collinear

  const halfTA = w.thicknessMm / 2;
  const halfTB = nb.thicknessMm / 2;
  const nALeft = { x: -uA.y, y: uA.x };
  const nBLeft = { x: -uB.y, y: uB.x };

  const pPlusRaw = intersectInfiniteLines(
    { x: vertex.x + nALeft.x * halfTA, y: vertex.y + nALeft.y * halfTA },
    uA,
    { x: vertex.x - nBLeft.x * halfTB, y: vertex.y - nBLeft.y * halfTB },
    uB
  );
  const pMinusRaw = intersectInfiniteLines(
    { x: vertex.x - nALeft.x * halfTA, y: vertex.y - nALeft.y * halfTA },
    uA,
    { x: vertex.x + nBLeft.x * halfTB, y: vertex.y + nBLeft.y * halfTB },
    uB
  );
  if (!pPlusRaw || !pMinusRaw) return null;

  const maxMiter = Math.max(halfTA, halfTB) * 6.5;
  return {
    plus: clampMiterPoint(pPlusRaw, vertex, maxMiter),
    minus: clampMiterPoint(pMinusRaw, vertex, maxMiter),
    partnerId: nb.id,
    uB,
    sameMaterial,
  };
}

interface WallMaterialSeam {
  a: FloorplanPoint;
  b: FloorplanPoint;
  strokeWidth: number;
  isGlass: boolean;
}

interface StraightWallGeom {
  l0: FloorplanPoint;
  r0: FloorplanPoint;
  l1: FloorplanPoint;
  r1: FloorplanPoint;
  tx: number;
  ty: number;
  mStart: MiterCornerResult | null;
  mEnd: MiterCornerResult | null;
  startConnected: boolean;
  endConnected: boolean;
  seams: WallMaterialSeam[];
}

function trimEndpointToHostFace(
  pL: FloorplanPoint,
  pR: FloorplanPoint,
  inwardDir: FloorplanPoint,
  wallLen: number,
  halfT: number,
  hit: HostWallHit
): { l: FloorplanPoint; r: FloorplanPoint; seam: WallMaterialSeam } | null {
  const faceDist = hit.host.thicknessMm / 2;
  const faceOrigin = {
    x: hit.projX + hit.faceNx * faceDist,
    y: hit.projY + hit.faceNy * faceDist,
  };
  const faceDir = { x: hit.hostTx, y: hit.hostTy };

  const newL = intersectInfiniteLines(pL, inwardDir, faceOrigin, faceDir);
  const newR = intersectInfiniteLines(pR, inwardDir, faceOrigin, faceDir);
  if (!newL || !newR) return null;

  const tL = (newL.x - pL.x) * inwardDir.x + (newL.y - pL.y) * inwardDir.y;
  const tR = (newR.x - pR.x) * inwardDir.x + (newR.y - pR.y) * inwardDir.y;
  const minT = -hit.host.thicknessMm;
  const maxT = Math.min(wallLen * 0.85, hit.host.thicknessMm * 2.5 + halfT * 2.5);
  if (tL < minT || tL > maxT || tR < minT || tR > maxT) return null;

  // Seam stroke sits exactly along the outer visible border of the host wall (hostOuterStrokeW / 2)
  const isGlassHost = hit.host.material === 'glass';
  const visStrokeW = isGlassHost ? 17 : 22;
  const seamOrigin = {
    x: hit.projX + hit.faceNx * (faceDist + visStrokeW / 2),
    y: hit.projY + hit.faceNy * (faceDist + visStrokeW / 2),
  };
  const seamL = intersectInfiniteLines(pL, inwardDir, seamOrigin, faceDir) ?? newL;
  const seamR = intersectInfiniteLines(pR, inwardDir, seamOrigin, faceDir) ?? newR;

  // Extend seam slightly along host face direction (1.5 mm) to prevent sub-pixel antialiasing gaps at corners
  const sdx = seamR.x - seamL.x;
  const sdy = seamR.y - seamL.y;
  const slen = Math.hypot(sdx, sdy) || 1;
  const pad = 1.5;

  return {
    l: newL,
    r: newR,
    seam: {
      a: { x: seamL.x - (sdx / slen) * pad, y: seamL.y - (sdy / slen) * pad },
      b: { x: seamR.x + (sdx / slen) * pad, y: seamR.y + (sdy / slen) * pad },
      strokeWidth: visStrokeW,
      isGlass: isGlassHost,
    },
  };
}

function computeStraightWallGeom(w: FloorplanWall, allWalls?: FloorplanWall[]): StraightWallGeom {
  const halfT = w.thicknessMm / 2;
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  const nx = -ty;
  const ny = tx;

  let l0: FloorplanPoint = { x: w.x1 + nx * halfT, y: w.y1 + ny * halfT };
  let r0: FloorplanPoint = { x: w.x1 - nx * halfT, y: w.y1 - ny * halfT };
  let l1: FloorplanPoint = { x: w.x2 + nx * halfT, y: w.y2 + ny * halfT };
  let r1: FloorplanPoint = { x: w.x2 - nx * halfT, y: w.y2 - ny * halfT };
  let mStart: MiterCornerResult | null = null;
  let mEnd: MiterCornerResult | null = null;
  let startConnected = false;
  let endConnected = false;
  const seams: WallMaterialSeam[] = [];

  if (allWalls && allWalls.length > 1) {
    const vStart = { x: w.x1, y: w.y1 };
    const vEnd = { x: w.x2, y: w.y2 };
    const inStart = { x: tx, y: ty };
    const inEnd = { x: -tx, y: -ty };

    mStart = computeStraightMiterAtEndpoint(w, vStart, inStart, allWalls);
    if (mStart) {
      l0 = mStart.plus;
      r0 = mStart.minus;
      startConnected = true;
      if (!mStart.sameMaterial && w.id < mStart.partnerId) {
        seams.push({ a: mStart.plus, b: mStart.minus, strokeWidth: 22, isGlass: false });
      }
    } else {
      const hostStart = findHostWallAtPoint(vStart, inStart, new Set([w.id]), w.material, allWalls, true);
      if (hostStart) {
        startConnected = true;
        if (!hostStart.sameMaterial) {
          const trimmed = trimEndpointToHostFace(l0, r0, inStart, len, halfT, hostStart);
          if (trimmed) {
            l0 = trimmed.l;
            r0 = trimmed.r;
            seams.push(trimmed.seam);
          }
        }
      }
    }

    mEnd = computeStraightMiterAtEndpoint(w, vEnd, inEnd, allWalls);
    if (mEnd) {
      l1 = mEnd.minus;
      r1 = mEnd.plus;
      endConnected = true;
      if (!mEnd.sameMaterial && w.id < mEnd.partnerId) {
        seams.push({ a: mEnd.plus, b: mEnd.minus, strokeWidth: 22, isGlass: false });
      }
    } else {
      const hostEnd = findHostWallAtPoint(vEnd, inEnd, new Set([w.id]), w.material, allWalls, true);
      if (hostEnd) {
        endConnected = true;
        if (!hostEnd.sameMaterial) {
          const trimmed = trimEndpointToHostFace(l1, r1, inEnd, len, halfT, hostEnd);
          if (trimmed) {
            l1 = trimmed.l;
            r1 = trimmed.r;
            seams.push(trimmed.seam);
          }
        }
      }
    }
  }

  return { l0, r0, l1, r1, tx, ty, mStart, mEnd, startConnected, endConnected, seams };
}

/**
 * Returns crisp material-divider seam strokes for Pass 2.5 where walls of DIFFERENT materials meet
 * (T-junction flush against host face, or L-corner miter divider).
 */
export function buildWallMaterialSeamPaths(
  allWalls: FloorplanWall[]
): Array<{ key: string; d: string; strokeWidth: number; isGlass: boolean }> {
  const out: Array<{ key: string; d: string; strokeWidth: number; isGlass: boolean }> = [];
  for (const w of allWalls) {
    if (Math.abs(w.curveOffsetMm ?? 0) >= 2) continue;
    const g = computeStraightWallGeom(w, allWalls);
    g.seams.forEach((s, idx) => {
      out.push({
        key: `seam-${w.id}-${idx}`,
        d: `M ${s.a.x.toFixed(1)} ${s.a.y.toFixed(1)} L ${s.b.x.toFixed(1)} ${s.b.y.toFixed(1)}`,
        strokeWidth: s.strokeWidth,
        isGlass: s.isGlass,
      });
    });
  }
  return out;
}

/**
 * Builds a closed SVG polygon path representing the full thickness of a straight or radial wall.
 * When `allWalls` is provided, computes true sharp architectural miter corners at any angle (20°–170°)
 * while terminating cleanly inside host walls at T-junctions.
 */
export function buildWallPolygonPath(w: FloorplanWall, allWalls?: FloorplanWall[]): string {
  const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;

  if (!isCurved) {
    const g = computeStraightWallGeom(w, allWalls);
    return `M ${g.l0.x.toFixed(1)} ${g.l0.y.toFixed(1)} L ${g.l1.x.toFixed(1)} ${g.l1.y.toFixed(1)} L ${g.r1.x.toFixed(1)} ${g.r1.y.toFixed(1)} L ${g.r0.x.toFixed(1)} ${g.r0.y.toFixed(1)} Z`;
  }

  const halfT = w.thicknessMm / 2;
  const pts = sampleWallCenterline(w, 20);
  const leftSide: FloorplanPoint[] = [];
  const rightSide: FloorplanPoint[] = [];

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    leftSide.push({ x: pts[i].x + nx * halfT, y: pts[i].y + ny * halfT });
    rightSide.push({ x: pts[i].x - nx * halfT, y: pts[i].y - ny * halfT });
  }

  const all = [...leftSide, ...rightSide.reverse()];
  return (
    all
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ') + ' Z'
  );
}

/**
 * Builds clean outer-contour SVG path for Pass 1 of monolithic wall rendering:
 * - Strokes ONLY exposed side edges + true free end-caps (NEVER strokes internal miter seam cuts -> zero "ears"!)
 * - Adds exact 2-segment miter corner caps at shared 2-wall vertices so acute/90°/obtuse corners form ONE razor-sharp vertex!
 */
export function buildWallOutlineStrokePath(w: FloorplanWall, allWalls: FloorplanWall[]): string {
  const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;
  if (isCurved) {
    return buildWallPolygonPath(w, allWalls);
  }
  const g = computeStraightWallGeom(w, allWalls);
  const cmds: string[] = [
    // Left and right outer side lines
    `M ${g.l0.x.toFixed(1)} ${g.l0.y.toFixed(1)} L ${g.l1.x.toFixed(1)} ${g.l1.y.toFixed(1)}`,
    `M ${g.r0.x.toFixed(1)} ${g.r0.y.toFixed(1)} L ${g.r1.x.toFixed(1)} ${g.r1.y.toFixed(1)}`,
  ];

  // End caps ONLY on truly free ends (as 3-segment miter U-cap so free corners stay razor-sharp with zero notches!)
  const stub = Math.min(120, Math.max(20, Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * 0.35));
  if (!g.startConnected) {
    cmds.push(
      `M ${(g.l0.x + g.tx * stub).toFixed(1)} ${(g.l0.y + g.ty * stub).toFixed(1)} L ${g.l0.x.toFixed(1)} ${g.l0.y.toFixed(1)} L ${g.r0.x.toFixed(1)} ${g.r0.y.toFixed(1)} L ${(g.r0.x + g.tx * stub).toFixed(1)} ${(g.r0.y + g.ty * stub).toFixed(1)}`
    );
  }
  if (!g.endConnected) {
    cmds.push(
      `M ${(g.l1.x - g.tx * stub).toFixed(1)} ${(g.l1.y - g.ty * stub).toFixed(1)} L ${g.l1.x.toFixed(1)} ${g.l1.y.toFixed(1)} L ${g.r1.x.toFixed(1)} ${g.r1.y.toFixed(1)} L ${(g.r1.x - g.tx * stub).toFixed(1)} ${(g.r1.y - g.ty * stub).toFixed(1)}`
    );
  }

  // Emit ONE razor-sharp 2-segment miter corner join per shared 2-wall vertex (deduplicated by w.id < partnerId)
  if (g.mStart && w.id < g.mStart.partnerId) {
    const uA = { x: g.tx, y: g.ty };
    const uB = g.mStart.uB;
    for (const p of [g.mStart.plus, g.mStart.minus]) {
      cmds.push(
        `M ${(p.x + uA.x * stub).toFixed(1)} ${(p.y + uA.y * stub).toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + uB.x * stub).toFixed(1)} ${(p.y + uB.y * stub).toFixed(1)}`
      );
    }
  }
  if (g.mEnd && w.id < g.mEnd.partnerId) {
    const uA = { x: -g.tx, y: -g.ty };
    const uB = g.mEnd.uB;
    for (const p of [g.mEnd.plus, g.mEnd.minus]) {
      cmds.push(
        `M ${(p.x + uA.x * stub).toFixed(1)} ${(p.y + uA.y * stub).toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + uB.x * stub).toFixed(1)} ${(p.y + uB.y * stub).toFixed(1)}`
      );
    }
  }

  return cmds.join(' ');
}

export interface WallRenderEntry {
  wall: FloorplanWall;
  polygonPath: string;
  chordLen: number;
  arcLenMm: number;
  mid: FloorplanPoint;
  normAng: number;
  isCurved: boolean;
}

export interface AllWallsRenderCache {
  outlineByMat: Record<WallMaterial, string>;
  fillByMat: Record<WallMaterial, string>;
  seamNormalD: string;
  seamGlassD: string;
  entries: WallRenderEntry[];
  byId: Map<string, WallRenderEntry>;
}

/** Merges overlapping openings on a wall and returns solid remaining wall intervals within [0, wallLen] */
function computeSolidWallIntervals(
  wallLen: number,
  wallOpenings: FloorplanOpening[]
): Array<[number, number]> {
  if (wallOpenings.length === 0) return [[0, wallLen]];
  const rawCuts = wallOpenings
    .map((o) => ({
      a: Math.max(0, o.offsetMm - o.widthMm * 0.5),
      b: Math.min(wallLen, o.offsetMm + o.widthMm * 0.5),
    }))
    .filter((c) => c.b > c.a + 10)
    .sort((x, y) => x.a - y.a);

  if (rawCuts.length === 0) return [[0, wallLen]];
  const merged: Array<{ a: number; b: number }> = [rawCuts[0]];
  for (let i = 1; i < rawCuts.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = rawCuts[i];
    if (cur.a <= prev.b + 10) {
      prev.b = Math.max(prev.b, cur.b);
    } else {
      merged.push({ ...cur });
    }
  }

  const solid: Array<[number, number]> = [];
  let cursor = 0;
  for (const cut of merged) {
    if (cut.a > cursor + 15) {
      solid.push([cursor, cut.a]);
    }
    cursor = Math.max(cursor, cut.b);
  }
  if (wallLen > cursor + 15) {
    solid.push([cursor, wallLen]);
  }
  return solid;
}

function buildCurvedWallSlicePolygonPath(w: FloorplanWall, aOff: number, bOff: number): string {
  const halfT = w.thicknessMm * 0.5;
  const span = Math.max(1, bOff - aOff);
  const steps = Math.max(4, Math.min(36, Math.ceil(span / 450)));
  const leftSide: FloorplanPoint[] = [];
  const rightSide: FloorplanPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const off = aOff + (span * i) / steps;
    const s = sampleWallAtOffset(w, off);
    leftSide.push({ x: s.x + s.nx * halfT, y: s.y + s.ny * halfT });
    rightSide.push({ x: s.x - s.nx * halfT, y: s.y - s.ny * halfT });
  }
  const all = [...leftSide, ...rightSide.reverse()];
  return (
    all
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ') + ' Z'
  );
}

/**
 * Single-pass monolithic wall geometry cache & SVG path batcher:
 * Computes straight miter / T-junction geometry ONCE per wall (instead of 4×),
 * truly cuts wall geometry at door/window/arch openings (no opaque background mask!),
 * and merges all wall outlines & hatches per material into single batched SVG <path> strings.
 */
export function buildAllWallsRenderCache(
  allWalls: FloorplanWall[],
  openings: FloorplanOpening[] = []
): AllWallsRenderCache {
  const outlineParts: Record<WallMaterial, string[]> = {
    glass: [],
    drywall: [],
    brick: [],
    concrete: [],
  };
  const fillParts: Record<WallMaterial, string[]> = {
    glass: [],
    drywall: [],
    brick: [],
    concrete: [],
  };
  const seamNormalParts: string[] = [];
  const seamGlassParts: string[] = [];
  const entries: WallRenderEntry[] = [];
  const byId = new Map<string, WallRenderEntry>();

  const openingsByWall = new Map<string, FloorplanOpening[]>();
  for (const op of openings) {
    const arr = openingsByWall.get(op.wallId);
    if (arr) arr.push(op);
    else openingsByWall.set(op.wallId, [op]);
  }

  for (const w of allWalls) {
    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const chordLen = Math.hypot(dx, dy) || 1;
    const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    const normAng = ang > 90 || ang < -90 ? ang + 180 : ang;
    const mid = getWallMidpoint(w);
    const wOpenings = openingsByWall.get(w.id) ?? [];

    let polygonPath: string;
    let arcLenMm: number;
    const mat = w.material;

    if (isCurved) {
      polygonPath = buildWallPolygonPath(w);
      arcLenMm = getWallLengthMm(w);
      if (wOpenings.length === 0) {
        outlineParts[mat].push(polygonPath);
        fillParts[mat].push(polygonPath);
      } else {
        const solidIntervals = computeSolidWallIntervals(arcLenMm, wOpenings);
        for (const [sa, sb] of solidIntervals) {
          const slicePoly = buildCurvedWallSlicePolygonPath(w, sa, sb);
          outlineParts[mat].push(slicePoly);
          fillParts[mat].push(slicePoly);
        }
      }
    } else {
      const g = computeStraightWallGeom(w, allWalls);
      arcLenMm = chordLen;
      polygonPath = `M ${g.l0.x.toFixed(1)} ${g.l0.y.toFixed(1)} L ${g.l1.x.toFixed(1)} ${g.l1.y.toFixed(1)} L ${g.r1.x.toFixed(1)} ${g.r1.y.toFixed(1)} L ${g.r0.x.toFixed(1)} ${g.r0.y.toFixed(1)} Z`;

      const solidIntervals = computeSolidWallIntervals(chordLen, wOpenings);
      const halfT = w.thicknessMm * 0.5;
      const nx = -g.ty;
      const ny = g.tx;
      const cmds: string[] = [];

      for (const [sa, sb] of solidIntervals) {
        const atStart = sa <= 1;
        const atEnd = sb >= chordLen - 1;
        const sl0 = atStart
          ? g.l0
          : { x: w.x1 + g.tx * sa + nx * halfT, y: w.y1 + g.ty * sa + ny * halfT };
        const sr0 = atStart
          ? g.r0
          : { x: w.x1 + g.tx * sa - nx * halfT, y: w.y1 + g.ty * sa - ny * halfT };
        const sl1 = atEnd
          ? g.l1
          : { x: w.x1 + g.tx * sb + nx * halfT, y: w.y1 + g.ty * sb + ny * halfT };
        const sr1 = atEnd
          ? g.r1
          : { x: w.x1 + g.tx * sb - nx * halfT, y: w.y1 + g.ty * sb - ny * halfT };

        const piecePoly = `M ${sl0.x.toFixed(1)} ${sl0.y.toFixed(1)} L ${sl1.x.toFixed(1)} ${sl1.y.toFixed(1)} L ${sr1.x.toFixed(1)} ${sr1.y.toFixed(1)} L ${sr0.x.toFixed(1)} ${sr0.y.toFixed(1)} Z`;
        fillParts[mat].push(piecePoly);

        // Exposed longitudinal outer walls of this solid slice
        cmds.push(
          `M ${sl0.x.toFixed(1)} ${sl0.y.toFixed(1)} L ${sl1.x.toFixed(1)} ${sl1.y.toFixed(1)}`,
          `M ${sr0.x.toFixed(1)} ${sr0.y.toFixed(1)} L ${sr1.x.toFixed(1)} ${sr1.y.toFixed(1)}`
        );

        const sliceLen = Math.max(10, sb - sa);
        const stub = Math.min(120, Math.max(14, sliceLen * 0.35));

        // Cap free wall end OR door/window/arch opening jamb at sa
        if (!atStart || !g.startConnected) {
          cmds.push(
            `M ${(sl0.x + g.tx * stub).toFixed(1)} ${(sl0.y + g.ty * stub).toFixed(1)} L ${sl0.x.toFixed(1)} ${sl0.y.toFixed(1)} L ${sr0.x.toFixed(1)} ${sr0.y.toFixed(1)} L ${(sr0.x + g.tx * stub).toFixed(1)} ${(sr0.y + g.ty * stub).toFixed(1)}`
          );
        }
        // Cap free wall end OR door/window/arch opening jamb at sb
        if (!atEnd || !g.endConnected) {
          cmds.push(
            `M ${(sl1.x - g.tx * stub).toFixed(1)} ${(sl1.y - g.ty * stub).toFixed(1)} L ${sl1.x.toFixed(1)} ${sl1.y.toFixed(1)} L ${sr1.x.toFixed(1)} ${sr1.y.toFixed(1)} L ${(sr1.x - g.tx * stub).toFixed(1)} ${(sr1.y - g.ty * stub).toFixed(1)}`
          );
        }
      }

      const fullStub = Math.min(120, Math.max(20, chordLen * 0.35));
      if (g.mStart && w.id < g.mStart.partnerId && solidIntervals.some(([sa]) => sa <= 1)) {
        const uA = { x: g.tx, y: g.ty };
        const uB = g.mStart.uB;
        for (const p of [g.mStart.plus, g.mStart.minus]) {
          cmds.push(
            `M ${(p.x + uA.x * fullStub).toFixed(1)} ${(p.y + uA.y * fullStub).toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + uB.x * fullStub).toFixed(1)} ${(p.y + uB.y * fullStub).toFixed(1)}`
          );
        }
      }
      if (g.mEnd && w.id < g.mEnd.partnerId && solidIntervals.some(([, sb]) => sb >= chordLen - 1)) {
        const uA = { x: -g.tx, y: -g.ty };
        const uB = g.mEnd.uB;
        for (const p of [g.mEnd.plus, g.mEnd.minus]) {
          cmds.push(
            `M ${(p.x + uA.x * fullStub).toFixed(1)} ${(p.y + uA.y * fullStub).toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + uB.x * fullStub).toFixed(1)} ${(p.y + uB.y * fullStub).toFixed(1)}`
          );
        }
      }
      if (cmds.length > 0) outlineParts[mat].push(cmds.join(' '));

      for (const s of g.seams) {
        const segD = `M ${s.a.x.toFixed(1)} ${s.a.y.toFixed(1)} L ${s.b.x.toFixed(1)} ${s.b.y.toFixed(1)}`;
        if (s.isGlass) seamGlassParts.push(segD);
        else seamNormalParts.push(segD);
      }
    }

    const entry: WallRenderEntry = {
      wall: w,
      polygonPath,
      chordLen,
      arcLenMm,
      mid,
      normAng,
      isCurved,
    };
    entries.push(entry);
    byId.set(w.id, entry);
  }

  return {
    outlineByMat: {
      glass: outlineParts.glass.join(' '),
      drywall: outlineParts.drywall.join(' '),
      brick: outlineParts.brick.join(' '),
      concrete: outlineParts.concrete.join(' '),
    },
    fillByMat: {
      glass: fillParts.glass.join(' '),
      drywall: fillParts.drywall.join(' '),
      brick: fillParts.brick.join(' '),
      concrete: fillParts.concrete.join(' '),
    },
    seamNormalD: seamNormalParts.join(' '),
    seamGlassD: seamGlassParts.join(' '),
    entries,
    byId,
  };
}

/** Evaluates position, tangent angle and normal at distance offsetMm along a straight or curved wall */
export function sampleWallAtOffset(
  w: FloorplanWall,
  offsetMm: number
): { x: number; y: number; deg: number; nx: number; ny: number } {
  const pts = sampleWallCenterline(w, Math.abs(w.curveOffsetMm ?? 0) >= 2 ? 20 : 1);
  let accum = 0;
  for (let i = 1; i < pts.length; i++) {
    const segLen = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) || 1;
    if (accum + segLen >= offsetMm || i === pts.length - 1) {
      const t = Math.max(0, Math.min(1, (offsetMm - accum) / segLen));
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      return {
        x: pts[i - 1].x + dx * t,
        y: pts[i - 1].y + dy * t,
        deg: (Math.atan2(dy, dx) * 180) / Math.PI,
        nx: -dy / segLen,
        ny: dx / segLen,
      };
    }
    accum += segLen;
  }
  return { x: w.x1, y: w.y1, deg: 0, nx: 0, ny: 1 };
}

/** Projects any point (px, py) onto a straight or radial wall */
export function projectPointOnWall(
  px: number,
  py: number,
  w: FloorplanWall
): {
  dist: number;
  offsetMm: number;
  lengthMm: number;
  x: number;
  y: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
  faceRotationDeg: number;
} {
  const pts = sampleWallCenterline(w, Math.abs(w.curveOffsetMm ?? 0) >= 2 ? 22 : 1);
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const sl = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) || 1;
    segLens.push(sl);
    totalLen += sl;
  }

  let bestDist = Infinity;
  let bestX = w.x1;
  let bestY = w.y1;
  let bestOffset = 0;
  let bestTx = 1;
  let bestTy = 0;
  let accum = 0;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const sl = segLens[i - 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (sl * sl)));
    const cx = a.x + t * dx;
    const cy = a.y + t * dy;
    const d = Math.hypot(px - cx, py - cy);
    if (d < bestDist) {
      bestDist = d;
      bestX = cx;
      bestY = cy;
      bestOffset = accum + t * sl;
      bestTx = dx / sl;
      bestTy = dy / sl;
    }
    accum += sl;
  }

  let nx = -bestTy;
  let ny = bestTx;
  if ((px - bestX) * nx + (py - bestY) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }

  // Local +Y of UGO/2D symbols faces into the room -> align local +Y with (nx, ny)
  const faceAngleRad = Math.atan2(ny, nx) - Math.PI / 2;
  const faceRotationDeg = ((Math.round((faceAngleRad * 180) / Math.PI) % 360) + 360) % 360;

  return {
    dist: bestDist,
    offsetMm: bestOffset,
    lengthMm: totalLen,
    x: bestX,
    y: bestY,
    nx,
    ny,
    tx: bestTx,
    ty: bestTy,
    faceRotationDeg,
  };
}

// ==================== 2D RAYCASTING FOR IP CAMERA OBSTACLES ====================

/** Returns real physical vertical span [bottomMm, topMm] of a cabinet or electrical panel */
export function getContainerVerticalSpanMm(
  item: FloorplanItem
): { bottomMm: number; topMm: number; bodyHeightMm: number } | null {
  if (item.kind === 'rack-floor') {
    const units = item.nestedRack?.rack.units ?? 42;
    const bodyHeightMm = Math.round(units * 44.45 + 180);
    return { bottomMm: item.heightMm, topMm: item.heightMm + bodyHeightMm, bodyHeightMm };
  }
  if (item.kind === 'rack-wall') {
    const units = item.nestedRack?.rack.units ?? 12;
    const bodyHeightMm = Math.round(units * 44.45 + 120);
    return { bottomMm: item.heightMm, topMm: item.heightMm + bodyHeightMm, bodyHeightMm };
  }
  if (item.kind === 'elec-panel') {
    const rails = item.nestedElectrical?.enclosure.railsCount ?? 3;
    const bodyHeightMm = Math.round(rails * 145 + 90);
    return { bottomMm: item.heightMm, topMm: item.heightMm + bodyHeightMm, bodyHeightMm };
  }
  return null;
}

/**
 * Extracts opaque 4-edge bounding boxes of cabinets / electrical panels whose vertical Z span
 * overlaps the given IP camera's mounting height (±200 mm lens/sightline band).
 */
export function extractCabinetObstacleSegmentsForCamera(
  camItem: FloorplanItem,
  items: FloorplanItem[]
): Segment2D[] {
  const segs: Segment2D[] = [];
  const camH = camItem.heightMm;

  for (const obj of items) {
    if (obj.id === camItem.id) continue;
    const span = getContainerVerticalSpanMm(obj);
    if (!span) continue;

    // Camera is blocked if its lens height intersects [bottomMm - 200, topMm + 200]
    if (camH < span.bottomMm - 200 || camH > span.topMm + 200) continue;

    const hw = obj.widthMm / 2;
    const hd = obj.depthMm / 2;
    const rad = (obj.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const rotPt = (lx: number, ly: number): FloorplanPoint => ({
      x: obj.x + lx * cos - ly * sin,
      y: obj.y + lx * sin + ly * cos,
    });

    const p0 = rotPt(-hw, -hd);
    const p1 = rotPt(hw, -hd);
    const p2 = rotPt(hw, hd);
    const p3 = rotPt(-hw, hd);

    segs.push(
      { x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y },
      { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y },
      { x1: p2.x, y1: p2.y, x2: p3.x, y2: p3.y },
      { x1: p3.x, y1: p3.y, x2: p0.x, y2: p0.y }
    );
  }
  return segs;
}

/**
 * Extracts opaque wall segments that block camera line-of-sight:
 * - Glass partitions ('glass') are transparent (skipped!)
 * - Windows ('window') and glass doors ('glass-door') cut transparent gaps in solid walls!
 */
export function extractCameraOpaqueSegments(
  walls: FloorplanWall[],
  openings: FloorplanOpening[],
  columns: FloorplanColumn[] = []
): Segment2D[] {
  const segs: Segment2D[] = [];

  for (const w of walls) {
    if (w.material === 'glass') continue; // Camera sees right through glass partitions!

    const wLen = getWallLengthMm(w);
    const transparentOps = openings
      .filter((o) => o.wallId === w.id && isOpeningCameraTransparent(o))
      .map((o) => ({
        start: Math.max(0, o.offsetMm - o.widthMm / 2),
        end: Math.min(wLen, o.offsetMm + o.widthMm / 2),
      }))
      .sort((a, b) => a.start - b.start);

    // Build opaque intervals along [0, wLen]
    const intervals: Array<[number, number]> = [];
    let cursor = 0;
    for (const op of transparentOps) {
      if (op.start > cursor + 10) intervals.push([cursor, op.start]);
      cursor = Math.max(cursor, op.end);
    }
    if (wLen > cursor + 10) intervals.push([cursor, wLen]);

    const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;
    for (const [aOff, bOff] of intervals) {
      const steps = isCurved ? Math.max(4, Math.ceil(((bOff - aOff) / wLen) * 18)) : 1;
      let prev = sampleWallAtOffset(w, aOff);
      for (let s = 1; s <= steps; s++) {
        const cur = sampleWallAtOffset(w, aOff + ((bOff - aOff) * s) / steps);
        segs.push({ x1: prev.x, y1: prev.y, x2: cur.x, y2: cur.y });
        prev = cur;
      }
    }
  }

  for (const col of columns) {
    if (col.shape === 'round') {
      const r = Math.max(75, col.widthMm * 0.5);
      const sides = 12;
      for (let i = 0; i < sides; i++) {
        const a1 = (i / sides) * Math.PI * 2;
        const a2 = ((i + 1) / sides) * Math.PI * 2;
        segs.push({
          x1: col.x + Math.cos(a1) * r,
          y1: col.y + Math.sin(a1) * r,
          x2: col.x + Math.cos(a2) * r,
          y2: col.y + Math.sin(a2) * r,
        });
      }
    } else {
      const cs = getColumnRectCorners(col);
      for (let i = 0; i < 4; i++) {
        const a = cs[i];
        const b = cs[(i + 1) % 4];
        segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    }
  }

  return segs;
}

function raySegmentIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  seg: Segment2D
): number | null {
  const sx = seg.x2 - seg.x1;
  const sy = seg.y2 - seg.y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = seg.x1 - ox;
  const qpy = seg.y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0.001 && u >= -1e-4 && u <= 1 + 1e-4) {
    return t;
  }
  return null;
}

/**
 * Computes an accurate 2D visibility polygon for an IP camera clipped against all opaque walls
 * (seeing cleanly through windows, glass partitions, and glass doors).
 * Returned as SVG path string in world mm coordinates.
 */
export function computeCameraVisibilityPath(
  camX: number,
  camY: number,
  rotationDeg: number,
  fovDeg: number,
  rangeMm: number,
  opaqueSegments: Segment2D[]
): string {
  // Local +Y (angle +90°) rotated by rotationDeg is the camera aim direction
  const centerRad = ((rotationDeg + 90) * Math.PI) / 180;
  const halfFovRad = ((Math.max(10, Math.min(175, fovDeg)) / 2) * Math.PI) / 180;
  const startRad = centerRad - halfFovRad;
  const endRad = centerRad + halfFovRad;

  // Cast uniform angular fan + extra rays directly at wall corners inside the FOV for crisp shadow edges!
  const angles: number[] = [];
  const fanCount = 56;
  for (let i = 0; i <= fanCount; i++) {
    angles.push(startRad + ((endRad - startRad) * i) / fanCount);
  }

  const normalizeAngleNear = (a: number, ref: number) => {
    let diff = a - ref;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return ref + diff;
  };

  for (const seg of opaqueSegments) {
    for (const [vx, vy] of [
      [seg.x1, seg.y1],
      [seg.x2, seg.y2],
    ]) {
      const d = Math.hypot(vx - camX, vy - camY);
      if (d < 40 || d > rangeMm * 1.05) continue;
      const a = normalizeAngleNear(Math.atan2(vy - camY, vx - camX), centerRad);
      if (a >= startRad && a <= endRad) {
        angles.push(a - 0.0015, a, a + 0.0015);
      }
    }
  }

  angles.sort((a, b) => a - b);

  // Small 35mm offset forward so a wall-mounted camera doesn't self-clip on its own host wall
  const ox = camX + Math.cos(centerRad) * 35;
  const oy = camY + Math.sin(centerRad) * 35;

  const polyPts: string[] = [`M ${camX.toFixed(1)} ${camY.toFixed(1)}`];
  for (const ang of angles) {
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let minT = rangeMm;
    for (const seg of opaqueSegments) {
      const t = raySegmentIntersect(ox, oy, dx, dy, seg);
      if (t !== null && t < minT) minT = t;
    }
    const px = ox + dx * minT;
    const py = oy + dy * minT;
    polyPts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
  }
  polyPts.push('Z');
  return polyPts.join(' ');
}

// ==================== PHYSICAL WI-FI RF HEATMAP ENGINE ====================

/**
 * Exact 2D OBB (Liang-Barsky slab) ray intersection — zero trig, AABB early-reject.
 * Returns exact millimeter length `insideMm` that segment AB spends inside the solid wall box,
 * or 0 if it misses.
 */
function rayLengthInsideWallBoxMm(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rayLenMm: number,
  box: RfWallBox
): number {
  const rMinX = ax < bx ? ax : bx;
  const rMaxX = ax > bx ? ax : bx;
  if (rMaxX < box.minX || rMinX > box.maxX) return 0;
  const rMinY = ay < by ? ay : by;
  const rMaxY = ay > by ? ay : by;
  if (rMaxY < box.minY || rMinY > box.maxY) return 0;

  const rx0 = ax - box.cx;
  const ry0 = ay - box.cy;
  const rdx = bx - ax;
  const rdy = by - ay;

  // Exact segment-circle chord length for round concrete/brick columns
  if (box.isCircle && box.radius) {
    const r = box.radius;
    const a = rdx * rdx + rdy * rdy;
    if (a < 1e-9) return 0;
    const b = 2 * (rx0 * rdx + ry0 * rdy);
    const c = rx0 * rx0 + ry0 * ry0 - r * r;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) return 0;
    const sqrtD = Math.sqrt(disc);
    const t1 = Math.max(0, (-b - sqrtD) / (2 * a));
    const t2 = Math.min(1, (-b + sqrtD) / (2 * a));
    if (t2 <= t1 + 1e-4) return 0;
    return (t2 - t1) * rayLenMm;
  }

  const u0 = rx0 * box.tx + ry0 * box.ty;
  const du = rdx * box.tx + rdy * box.ty;
  const v0 = rx0 * box.nx + ry0 * box.ny;
  const dv = rdx * box.nx + rdy * box.ny;

  let tMin = 0;
  let tMax = 1;

  // Clip along wall tangent axis [-halfLen, +halfLen]
  if (Math.abs(du) < 1e-9) {
    if (u0 < -box.halfLen || u0 > box.halfLen) return 0;
  } else {
    const inv = 1 / du;
    let t1 = (-box.halfLen - u0) * inv;
    let t2 = (box.halfLen - u0) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin >= tMax) return 0;
  }

  // Clip along wall thickness axis [-halfThick, +halfThick]
  if (Math.abs(dv) < 1e-9) {
    if (v0 < -box.halfThick || v0 > box.halfThick) return 0;
  } else {
    const inv = 1 / dv;
    let t1 = (-box.halfThick - v0) * inv;
    let t2 = (box.halfThick - v0) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin >= tMax) return 0;
  }

  const dt = tMax - tMin;
  if (dt <= 1e-4) return 0;
  return dt * rayLenMm;
}

function makeRfWallBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thicknessMm: number,
  extStartMm: number,
  extEndMm: number,
  base24Db: number,
  per100mm24Db: number,
  base5Db: number,
  per100mm5Db: number
): RfWallBox {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  const nx = -ty;
  const ny = tx;

  const sx = x1 - tx * extStartMm;
  const sy = y1 - ty * extStartMm;
  const ex = x2 + tx * extEndMm;
  const ey = y2 + ty * extEndMm;
  const fullLen = len + extStartMm + extEndMm;
  const cx = (sx + ex) * 0.5;
  const cy = (sy + ey) * 0.5;
  const halfLen = fullLen * 0.5;
  const halfThick = Math.max(8, thicknessMm * 0.5);

  const extentX = Math.abs(tx) * halfLen + Math.abs(nx) * halfThick;
  const extentY = Math.abs(ty) * halfLen + Math.abs(ny) * halfThick;

  return {
    cx,
    cy,
    tx,
    ty,
    nx,
    ny,
    halfLen,
    halfThick,
    minX: cx - extentX,
    maxX: cx + extentX,
    minY: cy - extentY,
    maxY: cy + extentY,
    base24Db,
    base5Db,
    per100mm24Db,
    per100mm5Db,
  };
}

export function extractRfWallSegments(
  walls: FloorplanWall[],
  openings: FloorplanOpening[],
  columns: FloorplanColumn[] = []
): RfWallBox[] {
  const out: RfWallBox[] = [];
  for (const w of walls) {
    const loss = computeWallRfLossDb(w.material, w.thicknessMm, isWallReinforced(w));
    const wLen = getWallLengthMm(w);
    const ops = openings
      .filter((o) => o.wallId === w.id)
      .map((o) => ({
        op: o,
        start: Math.max(0, o.offsetMm - o.widthMm / 2),
        end: Math.min(wLen, o.offsetMm + o.widthMm / 2),
      }))
      .sort((a, b) => a.start - b.start);

    const pieces: Array<{
      a: number;
      b: number;
      base24: number;
      per100_24: number;
      base5: number;
      per100_5: number;
      isOpening: boolean;
    }> = [];
    let cursor = 0;
    for (const item of ops) {
      if (item.start > cursor + 15) {
        pieces.push({
          a: cursor,
          b: item.start,
          base24: loss.base24,
          per100_24: loss.per100mm24,
          base5: loss.base5,
          per100_5: loss.per100mm5,
          isOpening: false,
        });
      }
      if (item.op.kind !== 'arch') {
        const isWin = item.op.kind === 'window';
        const doorMeta = DOOR_MATERIAL_META[resolveOpeningDoorMaterial(item.op)];
        const opLoss24 = isWin ? 1.5 : doorMeta.g24;
        const opLoss5 = isWin ? 2.2 : doorMeta.g5;
        pieces.push({
          a: item.start,
          b: item.end,
          base24: opLoss24,
          per100_24: 0,
          base5: opLoss5,
          per100_5: 0,
          isOpening: true,
        });
      }
      cursor = Math.max(cursor, item.end);
    }
    if (wLen > cursor + 15) {
      pieces.push({
        a: cursor,
        b: wLen,
        base24: loss.base24,
        per100_24: loss.per100mm24,
        base5: loss.base5,
        per100_5: loss.per100mm5,
        isOpening: false,
      });
    }

    const isCurved = Math.abs(w.curveOffsetMm ?? 0) >= 2;
    const halfT = w.thicknessMm * 0.5;
    for (const pc of pieces) {
      const steps = isCurved ? Math.max(3, Math.ceil(((pc.b - pc.a) / wLen) * 14)) : 1;
      let prev = sampleWallAtOffset(w, pc.a);
      for (let s = 1; s <= steps; s++) {
        const cur = sampleWallAtOffset(w, pc.a + ((pc.b - pc.a) * s) / steps);
        // Extend outer ends of straight solid wall pieces by halfT so RF shadow matches buildWallPolygonPath pixel-for-pixel!
        const extStart = !isCurved && !pc.isOpening && s === 1 && pc.a <= 1 ? halfT : 0;
        const extEnd = !isCurved && !pc.isOpening && s === steps && pc.b >= wLen - 1 ? halfT : 0;
        const effThick = pc.isOpening ? Math.min(w.thicknessMm, 45) : w.thicknessMm;
        out.push(
          makeRfWallBox(
            prev.x,
            prev.y,
            cur.x,
            cur.y,
            effThick,
            extStart,
            extEnd,
            pc.base24,
            pc.per100_24,
            pc.base5,
            pc.per100_5
          )
        );
        prev = cur;
      }
    }
  }

  for (const col of columns) {
    const refThick = col.shape === 'round' ? col.widthMm : Math.min(col.widthMm, col.depthMm);
    const loss = computeWallRfLossDb(col.material, refThick, isColumnReinforced(col));
    if (col.shape === 'round') {
      const r = Math.max(75, col.widthMm * 0.5);
      out.push({
        cx: col.x,
        cy: col.y,
        tx: 1,
        ty: 0,
        nx: 0,
        ny: 1,
        halfLen: r,
        halfThick: r,
        minX: col.x - r,
        maxX: col.x + r,
        minY: col.y - r,
        maxY: col.y + r,
        isCircle: true,
        radius: r,
        base24Db: loss.base24,
        base5Db: loss.base5,
        per100mm24Db: loss.per100mm24,
        per100mm5Db: loss.per100mm5,
      });
    } else {
      const rad = ((col.rotationDeg || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const hw = col.widthMm * 0.5;
      out.push(
        makeRfWallBox(
          col.x - cos * hw,
          col.y - sin * hw,
          col.x + cos * hw,
          col.y + sin * hw,
          col.depthMm,
          0,
          0,
          loss.base24,
          loss.per100mm24,
          loss.base5,
          loss.per100mm5
        )
      );
    }
  }

  return out;
}

export interface WifiApRadioPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  eirpDbm: number;
}

export function extractWifiRadios(items: FloorplanItem[], band: WifiBand): WifiApRadioPoint[] {
  const list: WifiApRadioPoint[] = [];
  for (const it of items) {
    if (it.kind !== 'wifi-ceiling' && it.kind !== 'wifi-wall') continue;
    const tpl = resolveFloorplanTemplate(it.templateId);
    const spec = tpl?.wifiSpec;
    // EIRP = TxPower + AntennaGain (realistic indoor caps)
    const tx = spec ? (band === '5ghz' ? spec.tx5Dbm : spec.tx24Dbm) : 22;
    const gain = spec ? (band === '5ghz' ? spec.gain5Dbi : spec.gain24Dbi) : 4;
    list.push({
      id: it.id,
      label: it.label,
      x: it.x,
      y: it.y,
      eirpDbm: tx + gain,
    });
  }
  return list;
}

/**
 * Computes best RSSI (dBm) at a given point (x, y) mm using ITU-R P.1238 indoor office propagation
 * + exact 2D OBB wall path length (including rebar shielding & hollow-brick cavity scattering).
 */
export function computeWifiRssiAtPoint(
  px: number,
  py: number,
  radios: WifiApRadioPoint[],
  rfWalls: RfWallBox[],
  band: WifiBand
): { rssiDbm: number; bestApLabel: string } | null {
  if (radios.length === 0) return null;
  // ITU-R P.1238 indoor office model:
  // FSPL(1m) = 40.2 dB (2.4 GHz) / 47.3 dB (5 GHz); office path exponent N = 26 (2.4G) / 30 (5G);
  // 6 dB typical indoor client antenna / body / regulatory headroom (preserves vendor differences).
  const fspl1m = band === '5ghz' ? 47.3 : 40.2;
  const pathExp = band === '5ghz' ? 30 : 26;
  const indoorOffsetDb = 6;

  let bestRssi = -120;
  let bestApLabel = '';

  for (const ap of radios) {
    const rayLenMm = Math.hypot(px - ap.x, py - ap.y);
    const distM = Math.max(0.5, rayLenMm / 1000);
    let wallLoss = 0;
    if (rayLenMm > 20) {
      for (let i = 0; i < rfWalls.length; i++) {
        const box = rfWalls[i];
        const insideMm = rayLengthInsideWallBoxMm(ap.x, ap.y, px, py, rayLenMm, box);
        if (insideMm > 0) {
          // Cap oblique grazing inside a single wall to 2.4× normal thickness so long grazing rays stay realistic
          const cappedMm = Math.min(insideMm, box.halfThick * 4.8);
          const bulkDb =
            (band === '5ghz' ? box.per100mm5Db : box.per100mm24Db) * (cappedMm / 100);
          wallLoss += (band === '5ghz' ? box.base5Db : box.base24Db) + bulkDb;
          if (wallLoss > 130) break;
        }
      }
    }
    const rssi = ap.eirpDbm - indoorOffsetDb - (fspl1m + pathExp * Math.log10(distM)) - wallLoss;
    if (rssi > bestRssi) {
      bestRssi = rssi;
      bestApLabel = ap.label;
    }
  }

  return { rssiDbm: Math.round(bestRssi), bestApLabel };
}

function rssiToRgba(rssi: number): [number, number, number, number] {
  if (rssi < -85) return [0, 0, 0, 0];
  if (rssi >= -50) return [16, 185, 129, 138]; // Emerald excellent
  if (rssi >= -60) {
    const t = (rssi + 60) / 10;
    return [Math.round(132 - 116 * t), Math.round(204 - 19 * t), Math.round(22 + 107 * t), 125];
  }
  if (rssi >= -70) {
    const t = (rssi + 70) / 10;
    return [Math.round(250 - 118 * t), Math.round(204), Math.round(21 + 1 * t), 115];
  }
  if (rssi >= -78) {
    const t = (rssi + 78) / 8;
    return [Math.round(249 + 1 * t), Math.round(115 + 89 * t), Math.round(22 - 1 * t), 102];
  }
  const t = (rssi + 85) / 7;
  return [239, Math.round(68 + 47 * t), 68, Math.round(28 + 68 * t)];
}

export interface WifiHeatmapRenderResult {
  dataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Generates an offscreen RGBA heatmap PNG for all Wi-Fi APs with wall attenuation.
 * Fast (~8–15 ms at 140×90 grid), smoothly bilinearly scaled inside SVG <image>.
 */
export function renderWifiHeatmapDataUrl(
  items: FloorplanItem[],
  walls: FloorplanWall[],
  openings: FloorplanOpening[],
  band: WifiBand,
  columns: FloorplanColumn[] = []
): WifiHeatmapRenderResult | null {
  if (typeof document === 'undefined') return null;
  const radios = extractWifiRadios(items, band);
  if (radios.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2);
    maxX = Math.max(maxX, w.x1, w.x2);
    maxY = Math.max(maxY, w.y1, w.y2);
  }
  for (const col of columns) {
    const r = Math.max(col.widthMm, col.depthMm) * 0.5;
    minX = Math.min(minX, col.x - r);
    minY = Math.min(minY, col.y - r);
    maxX = Math.max(maxX, col.x + r);
    maxY = Math.max(maxY, col.y + r);
  }
  for (const ap of radios) {
    minX = Math.min(minX, ap.x - 9000);
    minY = Math.min(minY, ap.y - 9000);
    maxX = Math.max(maxX, ap.x + 9000);
    maxY = Math.max(maxY, ap.y + 9000);
  }
  const pad = 2500;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const spanW = Math.max(4000, maxX - minX);
  const spanH = Math.max(4000, maxY - minY);

  const cols = 136;
  const rows = Math.max(48, Math.min(136, Math.round((cols * spanH) / spanW)));
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.createImageData(cols, rows);
  const buf = imgData.data;
  const rfWalls = extractRfWallSegments(walls, openings, columns);

  for (let r = 0; r < rows; r++) {
    const wy = minY + ((r + 0.5) / rows) * spanH;
    for (let c = 0; c < cols; c++) {
      const wx = minX + ((c + 0.5) / cols) * spanW;
      const sample = computeWifiRssiAtPoint(wx, wy, radios, rfWalls, band);
      const [R, G, B, A] = sample ? rssiToRgba(sample.rssiDbm) : [0, 0, 0, 0];
      const off = (r * cols + c) * 4;
      buf[off] = R;
      buf[off + 1] = G;
      buf[off + 2] = B;
      buf[off + 3] = A;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return {
    dataUrl: canvas.toDataURL('image/png'),
    x: minX,
    y: minY,
    width: spanW,
    height: spanH,
  };
}

// ==================== ROOM BOUNDARY AUTO-DETECTION & POLYGON GEOMETRY ====================

/** Computes area of a closed 2D polygon (coordinates in mm) in square meters (m²) */
export function computePolygonAreaM2(pts: FloorplanPoint[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.round((Math.abs(sum) / 2 / 1_000_000) * 10) / 10;
}

/** Ray-casting point-in-polygon check (with optional border tolerance for wall-mounted items) */
export function isPointInPolygon(
  px: number,
  py: number,
  poly: FloorplanPoint[],
  edgeToleranceMm = 260
): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;

    // Treat points sitting right on/near an edge (like wall-mounted outlets) as inside
    if (edgeToleranceMm > 0) {
      const dx = xj - xi;
      const dy = yj - yi;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1 ? Math.max(0, Math.min(1, ((px - xi) * dx + (py - yi) * dy) / lenSq)) : 0;
      const dist = Math.hypot(px - (xi + t * dx), py - (yi + t * dy));
      if (dist <= edgeToleranceMm) return true;
    }

    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Automatically detects a room boundary rectangle from surrounding walls around (cx, cy)
 * by casting 4 cardinal rays (-X, +X, -Y, +Y) to the nearest wall centerlines.
 * Works cleanly even for open-sided rooms (like an open-space office next to a corridor).
 */
export function autoDetectRoomPolygon(
  cx: number,
  cy: number,
  walls: FloorplanWall[]
): FloorplanPoint[] {
  const segs: Segment2D[] = [];
  for (const w of walls) {
    const pts = sampleWallCenterline(w, Math.abs(w.curveOffsetMm ?? 0) >= 2 ? 12 : 1);
    for (let i = 1; i < pts.length; i++) {
      segs.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
    }
  }

  const castAxis = (dx: number, dy: number): number | null => {
    let bestT: number | null = null;
    for (const s of segs) {
      const t = raySegmentIntersect(cx, cy, dx, dy, s);
      if (t !== null && t > 50 && (bestT === null || t < bestT)) {
        bestT = t;
      }
    }
    return bestT;
  };

  const dLeft = castAxis(-1, 0);
  const dRight = castAxis(1, 0);
  const dUp = castAxis(0, -1);
  const dDown = castAxis(0, 1);

  const fallback = 1600;
  const x1 = Math.round(cx - (dLeft ?? fallback));
  const x2 = Math.round(cx + (dRight ?? fallback));
  const y1 = Math.round(cy - (dUp ?? fallback));
  const y2 = Math.round(cy + (dDown ?? fallback));

  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

function countWallCrossings(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  walls: FloorplanWall[]
): number {
  let count = 0;
  const rx = bx - ax;
  const ry = by - ay;
  for (const w of walls) {
    const sx = w.x2 - w.x1;
    const sy = w.y2 - w.y1;
    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-9) continue;
    const qpx = w.x1 - ax;
    const qpy = w.y1 - ay;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t > 0.04 && t < 0.96 && u >= 0 && u <= 1) {
      count++;
    }
  }
  return count;
}

/**
 * Determines which room a point (x, y) belongs to:
 * 1) Strict polygon inclusion (smallest containing room wins if polygons overlap at a shared wall)
 * 2) Wall-aware nearest room fallback (fewest wall crossings, then closest distance)
 */
export function findRoomForPoint(
  px: number,
  py: number,
  rooms: FloorplanRoomLabel[],
  walls: FloorplanWall[]
): FloorplanRoomLabel | null {
  if (rooms.length === 0) return null;

  // Pass 1: exact strict interior (0 tolerance) first, then wall-border tolerance (280 mm)
  for (const tol of [0, 280]) {
    let best: { rm: FloorplanRoomLabel; area: number; dist: number } | null = null;
    for (const rm of rooms) {
      const poly = rm.polygon && rm.polygon.length >= 3 ? rm.polygon : autoDetectRoomPolygon(rm.x, rm.y, walls);
      if (isPointInPolygon(px, py, poly, tol)) {
        const area = computePolygonAreaM2(poly) || 9999;
        const dist = Math.hypot(px - rm.x, py - rm.y);
        if (!best || dist < best.dist - 200 || (Math.abs(dist - best.dist) <= 200 && area < best.area)) {
          best = { rm, area, dist };
        }
      }
    }
    if (best) return best.rm;
  }

  // Pass 2: fallback by fewest wall crossings
  let bestFallback: { rm: FloorplanRoomLabel; crosses: number; dist: number } | null = null;
  for (const rm of rooms) {
    const crosses = countWallCrossings(px, py, rm.x, rm.y, walls);
    const dist = Math.hypot(px - rm.x, py - rm.y);
    if (crosses === 0 && dist <= 5500) {
      if (!bestFallback || dist < bestFallback.dist) {
        bestFallback = { rm, crosses, dist };
      }
    }
  }
  return bestFallback ? bestFallback.rm : null;
}
