import { FloorplanRoomLabel, FloorplanWall, WallMaterial } from '../types';

export type ImportSourceKind = 'dxf' | 'dwg' | 'pdf' | 'vsdx' | 'svg' | 'raster';

export interface RawVectorSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: string;
  /** Known wall thickness in raw source units (e.g. from raster CV or VSDX wall shapes) */
  knownWidthUnits?: number;
}

export interface RawVectorText {
  text: string;
  x: number;
  y: number;
  layer: string;
}

export interface RawLayerInfo {
  name: string;
  count: number;
  totalLength: number;
  likelyWall: boolean;
}

export interface ParsedPlanDocument {
  sourceKind: ImportSourceKind;
  fileName: string;
  /** Estimated multiplier converting raw source coordinates into millimeters */
  defaultScaleToMm: number;
  /** True for Y-up coordinate systems (DXF, DWG, VSDX, PDF user-space) that must flip to Y-down SVG */
  flipY: boolean;
  pageCount: number;
  activePage: number;
  pageNames: string[];
  segments: RawVectorSegment[];
  texts: RawVectorText[];
  layers: RawLayerInfo[];
  /** Optional raster underlay data URL (for PNG/JPG or rendered PDF page) */
  underlayDataUrl?: string;
  underlayWidthUnits?: number;
  underlayHeightUnits?: number;
  /** Optional raw canvas pixel dimensions for raster CV re-detection */
  rasterWidthPx?: number;
  rasterHeightPx?: number;
  notes?: string;
}

export interface ReconstructWallOptions {
  selectedLayers: Set<string>;
  scaleToMm: number;
  minWallLengthMm: number;
  defaultThicknessMm: number;
  defaultMaterial: WallMaterial;
  collapseDoubleLines: boolean;
  /** Maximum distance (mm) between two parallel lines to collapse them into one wall (default 550) */
  maxDoubleLineThicknessMm?: number;
  importRoomLabels: boolean;
  maxWalls?: number;
}

export interface ReconstructedPlanResult {
  walls: FloorplanWall[];
  rooms: FloorplanRoomLabel[];
  boundsMm: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    widthMm: number;
    heightMm: number;
  };
  /** World-space origin shift applied so the imported plan sits neatly near (1000, 1000) */
  offsetMm: { x: number; y: number };
  rawOriginUnits: { minX: number; minY: number; maxY: number };
  collapsedPairsCount: number;
}

const WALL_LAYER_HINTS = [
  'wall',
  'стен',
  'перегород',
  'несущ',
  'ar-wall',
  'a-wall',
  'arch',
  'арх',
  'контур',
  'план',
  'строй',
  'структ',
  'bldg',
];

const IGNORE_LAYER_HINTS = [
  'dim',
  'размер',
  'text',
  'текст',
  'annot',
  'штамп',
  'рамк',
  'title',
  'frame',
  'grid',
  'оси',
  'ось',
  'axis',
  'hatch',
  'штрих',
  'furn',
  'мебел',
  'equip',
  'оборуд',
  'defpoints',
  'viewport',
  'видов',
  'elec',
  'электр',
  'свет',
  'розет',
  'слабот',
  'сантех',
  'вент',
  'hvac',
];

export function buildLayerSummary(segments: RawVectorSegment[]): RawLayerInfo[] {
  const map = new Map<string, { count: number; totalLength: number }>();
  for (const s of segments) {
    const name = s.layer || '0';
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    const cur = map.get(name);
    if (cur) {
      cur.count += 1;
      cur.totalLength += len;
    } else {
      map.set(name, { count: 1, totalLength: len });
    }
  }

  const list: RawLayerInfo[] = [];
  for (const [name, st] of map.entries()) {
    const low = name.toLowerCase();
    const hasWallHint = WALL_LAYER_HINTS.some((h) => low.includes(h));
    const hasIgnoreHint = IGNORE_LAYER_HINTS.some((h) => low.includes(h));
    list.push({
      name,
      count: st.count,
      totalLength: st.totalLength,
      likelyWall: hasWallHint && !hasIgnoreHint,
    });
  }

  // If no layer explicitly matched wall keywords, mark top non-ignored layers with longest geometry
  const anyExplicit = list.some((l) => l.likelyWall);
  if (!anyExplicit && list.length > 0) {
    const eligible = list.filter((l) => {
      const low = l.name.toLowerCase();
      return !IGNORE_LAYER_HINTS.some((h) => low.includes(h));
    });
    const pool = eligible.length > 0 ? eligible : list;
    pool.sort((a, b) => b.totalLength - a.totalLength);
    for (let i = 0; i < Math.min(3, pool.length); i++) {
      pool[i].likelyWall = true;
    }
  }

  return list.sort((a, b) => {
    if (a.likelyWall !== b.likelyWall) return a.likelyWall ? -1 : 1;
    return b.count - a.count;
  });
}

/** Guesses a sensible scaleToMm multiplier when CAD units are unspecified (e.g. meters vs cm vs mm) */
export function guessScaleToMm(segments: RawVectorSegment[]): number {
  if (segments.length === 0) return 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of segments) {
    if (s.x1 < minX) minX = s.x1;
    if (s.x2 < minX) minX = s.x2;
    if (s.y1 < minY) minY = s.y1;
    if (s.y2 < minY) minY = s.y2;
    if (s.x1 > maxX) maxX = s.x1;
    if (s.x2 > maxX) maxX = s.x2;
    if (s.y1 > maxY) maxY = s.y1;
    if (s.y2 > maxY) maxY = s.y2;
  }
  const span = Math.max(maxX - minX, maxY - minY);
  if (span <= 0) return 1;
  if (span < 120) return 1000; // Meters (e.g. 12m x 8m building)
  if (span < 1500) return 10; // Centimeters or small drawing units
  return 1; // Millimeters (standard architectural CAD)
}

interface Seg2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number; // normalized [0, PI)
  len: number;
  thicknessMm: number;
}

function makeSeg(x1: number, y1: number, x2: number, y2: number, thicknessMm: number): Seg2D {
  let a = Math.atan2(y2 - y1, x2 - x1);
  if (a < 0) a += Math.PI;
  if (a >= Math.PI) a -= Math.PI;
  return {
    x1,
    y1,
    x2,
    y2,
    angle: a,
    len: Math.hypot(x2 - x1, y2 - y1),
    thicknessMm,
  };
}

function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, Math.PI - d);
}

/** Merges nearly-collinear overlapping or barely-gapped segments into single clean spans (bucketed by angle) */
function mergeCollinearSegments(segs: Seg2D[], gapTolMm = 45, perpTolMm = 20): Seg2D[] {
  const BUCKETS = 90; // 2° per bucket across [0, PI)
  const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);
  const bucketOf = (ang: number) => Math.min(BUCKETS - 1, Math.max(0, Math.floor((ang / Math.PI) * BUCKETS)));
  for (let i = 0; i < segs.length; i++) {
    buckets[bucketOf(segs[i].angle)].push(i);
  }

  const used = new Array<boolean>(segs.length).fill(false);
  const out: Seg2D[] = [];
  const ANGLE_TOL = (2.5 * Math.PI) / 180;

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const base = segs[i];
    const ux = Math.cos(base.angle);
    const uy = Math.sin(base.angle);
    const nx = -uy;
    const ny = ux;
    const baseN = base.x1 * nx + base.y1 * ny;

    let minT = Math.min(base.x1 * ux + base.y1 * uy, base.x2 * ux + base.y2 * uy);
    let maxT = Math.max(base.x1 * ux + base.y1 * uy, base.x2 * ux + base.y2 * uy);
    let nAccum = baseN * base.len;
    let wAccum = base.len;
    let thick = base.thicknessMm;

    const bIdx = bucketOf(base.angle);
    const candIndices: number[] = [];
    for (let db = -2; db <= 2; db++) {
      const nb = (bIdx + db + BUCKETS) % BUCKETS;
      const arr = buckets[nb];
      for (let k = 0; k < arr.length; k++) {
        const j = arr[k];
        if (j > i && !used[j]) candIndices.push(j);
      }
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (let ci = 0; ci < candIndices.length; ci++) {
        const j = candIndices[ci];
        if (used[j]) continue;
        const cand = segs[j];
        if (angleDiff(base.angle, cand.angle) > ANGLE_TOL) continue;
        const avgN = nAccum / wAccum;
        const n1 = cand.x1 * nx + cand.y1 * ny;
        const n2 = cand.x2 * nx + cand.y2 * ny;
        if (Math.abs((n1 + n2) / 2 - avgN) > perpTolMm) continue;
        const t1 = Math.min(cand.x1 * ux + cand.y1 * uy, cand.x2 * ux + cand.y2 * uy);
        const t2 = Math.max(cand.x1 * ux + cand.y1 * uy, cand.x2 * ux + cand.y2 * uy);
        if (t1 <= maxT + gapTolMm && t2 >= minT - gapTolMm) {
          minT = Math.min(minT, t1);
          maxT = Math.max(maxT, t2);
          nAccum += ((n1 + n2) / 2) * cand.len;
          wAccum += cand.len;
          thick = Math.max(thick, cand.thicknessMm);
          used[j] = true;
          changed = true;
        }
      }
    }

    const finalN = nAccum / wAccum;
    const x1 = ux * minT + nx * finalN;
    const y1 = uy * minT + ny * finalN;
    const x2 = ux * maxT + nx * finalN;
    const y2 = uy * maxT + ny * finalN;
    out.push(makeSeg(x1, y1, x2, y2, thick));
  }

  return out;
}

/**
 * Architectural CAD / PDF / PNG plans represent each wall as TWO (or 3-4 multi-layer) parallel face lines.
 * Moreover, one continuous outer face often faces MULTIPLE broken inner segments split by partitions/doors.
 * This bucketed cluster pass collapses an entire parallel wall band (1-to-many + inner layers + double strokes)
 * into ONE centerline wall with exact measured thickness!
 */
function collapseParallelWallPairs(
  segs: Seg2D[],
  defaultThicknessMm: number,
  maxWallThickMm = 550
): { segments: Seg2D[]; collapsedCount: number } {
  const ANGLE_TOL = (3.0 * Math.PI) / 180;
  const BUCKETS = 90;
  const bucketOf = (ang: number) => Math.min(BUCKETS - 1, Math.max(0, Math.floor((ang / Math.PI) * BUCKETS)));

  // Sort longest first so continuous outer wall faces anchor each wall band cleanly
  const sorted = [...segs].sort((a, b) => b.len - a.len);
  const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);
  for (let i = 0; i < sorted.length; i++) {
    buckets[bucketOf(sorted[i].angle)].push(i);
  }

  const used = new Array<boolean>(sorted.length).fill(false);
  const result: Seg2D[] = [];
  let collapsedCount = 0;

  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const a = sorted[i];
    const ux = Math.cos(a.angle);
    const uy = Math.sin(a.angle);
    const nx = -uy;
    const ny = ux;
    const aN = ((a.x1 + a.x2) / 2) * nx + ((a.y1 + a.y2) / 2) * ny;
    const aT1 = Math.min(a.x1 * ux + a.y1 * uy, a.x2 * ux + a.y2 * uy);
    const aT2 = Math.max(a.x1 * ux + a.y1 * uy, a.x2 * ux + a.y2 * uy);

    const bIdx = bucketOf(a.angle);
    interface ParallelCand {
      j: number;
      signedDist: number;
      absDist: number;
      t1: number;
      t2: number;
      overlap: number;
      bN: number;
    }

    const posCands: ParallelCand[] = [];
    const negCands: ParallelCand[] = [];
    const nearDupCands: ParallelCand[] = [];

    for (let db = -2; db <= 2; db++) {
      const nb = (bIdx + db + BUCKETS) % BUCKETS;
      const arr = buckets[nb];
      for (let k = 0; k < arr.length; k++) {
        const j = arr[k];
        if (j <= i || used[j]) continue;
        const b = sorted[j];
        if (angleDiff(a.angle, b.angle) > ANGLE_TOL) continue;

        const bN = ((b.x1 + b.x2) / 2) * nx + ((b.y1 + b.y2) / 2) * ny;
        const signedDist = bN - aN;
        const absDist = Math.abs(signedDist);
        if (absDist > maxWallThickMm) continue;

        const bT1 = Math.min(b.x1 * ux + b.y1 * uy, b.x2 * ux + b.y2 * uy);
        const bT2 = Math.max(b.x1 * ux + b.y1 * uy, b.x2 * ux + b.y2 * uy);
        const ov1 = Math.max(aT1, bT1);
        const ov2 = Math.min(aT2, bT2);
        const overlap = ov2 - ov1;
        const minLen = Math.min(a.len, b.len);
        // Require meaningful axial overlap (allows short broken inner segments along a long outer wall!)
        if (overlap < Math.min(200, minLen * 0.38)) continue;

        const cand: ParallelCand = { j, signedDist, absDist, t1: bT1, t2: bT2, overlap, bN };
        if (absDist < 42) {
          // Near-coincident duplicate stroke of the exact same wall line
          nearDupCands.push(cand);
        } else if (signedDist > 0) {
          posCands.push(cand);
        } else {
          negCands.push(cand);
        }
      }
    }

    // Pick the best side (+ or -) representing the opposite face of THIS wall (prefer closer face!)
    const scoreSide = (list: ParallelCand[]): { bestDist: number; totalOverlap: number } | null => {
      if (list.length === 0) return null;
      // Group candidates by distance bands (25mm bins) to find the strongest parallel face line
      let bestDist = Infinity;
      let totalOverlap = 0;
      for (const c of list) {
        if (c.absDist < bestDist) bestDist = c.absDist;
        totalOverlap += c.overlap;
      }
      return { bestDist, totalOverlap };
    };

    const posInfo = scoreSide(posCands);
    const negInfo = scoreSide(negCands);

    let chosenSide: ParallelCand[] | null = null;
    if (posInfo && negInfo) {
      // Closer parallel face almost always belongs to the same wall; opposite side is usually an adjacent room wall
      if (Math.abs(posInfo.bestDist - negInfo.bestDist) > 45) {
        chosenSide = posInfo.bestDist < negInfo.bestDist ? posCands : negCands;
      } else {
        chosenSide = posInfo.totalOverlap >= negInfo.totalOverlap ? posCands : negCands;
      }
    } else if (posInfo) {
      chosenSide = posCands;
    } else if (negInfo) {
      chosenSide = negCands;
    }

    // Absorb near-coincident duplicate strokes on the same face first
    for (const dup of nearDupCands) {
      used[dup.j] = true;
      collapsedCount++;
    }

    if (chosenSide && chosenSide.length > 0) {
      // Find primary opposite face distance: prefer the dominant face band with largest overlap
      // (handles both 2-line walls and 3-4 line multi-layer insulated walls within maxWallThickMm!)
      chosenSide.sort((c1, c2) => c1.absDist - c2.absDist);
      const nearestDist = chosenSide[0].absDist;

      // Determine the outer edge of this wall band:
      // Include all inner layers / broken segments along the same wall thickness (up to nearestDist + 240mm, capped at maxWallThickMm)
      const bandMaxDist = Math.min(maxWallThickMm, Math.max(nearestDist + 55, Math.min(maxWallThickMm, nearestDist * 2.1)));
      const bandMembers = chosenSide.filter((c) => c.absDist <= bandMaxDist);

      // Compute weighted opposite face coordinate & outer wall span
      let oppDistMax = nearestDist;
      let spanT1 = aT1;
      let spanT2 = aT2;
      let sign = bandMembers[0].signedDist >= 0 ? 1 : -1;

      for (const m of bandMembers) {
        used[m.j] = true;
        collapsedCount++;
        if (m.absDist > oppDistMax) oppDistMax = m.absDist;
        // Extend wall span if opposite face runs slightly past a's end (e.g. corner overlap)
        if (m.t1 < spanT1 && aT1 - m.t1 <= maxWallThickMm + 120) spanT1 = m.t1;
        if (m.t2 > spanT2 && m.t2 - aT2 <= maxWallThickMm + 120) spanT2 = m.t2;
      }

      const midN = aN + sign * (oppDistMax * 0.5);
      const thick = Math.max(60, Math.min(650, Math.round(oppDistMax / 10) * 10));
      const x1 = ux * spanT1 + nx * midN;
      const y1 = uy * spanT1 + ny * midN;
      const x2 = ux * spanT2 + nx * midN;
      const y2 = uy * spanT2 + ny * midN;
      result.push(makeSeg(x1, y1, x2, y2, thick));
      used[i] = true;
    } else {
      used[i] = true;
      result.push(
        makeSeg(a.x1, a.y1, a.x2, a.y2, a.thicknessMm || defaultThicknessMm)
      );
    }
  }

  return { segments: result, collapsedCount };
}

/**
 * Post-cleanup pass: removes leftover parallel ghost fragments lying inside the body
 * of an already-reconstructed thicker wall (common in multi-layer CAD/PDF drawings).
 */
function absorbEmbeddedParallelGhosts(segs: Seg2D[]): { segments: Seg2D[]; absorbedCount: number } {
  const ANGLE_TOL = (3.5 * Math.PI) / 180;
  const sorted = [...segs].sort((a, b) => b.len - a.len);
  const dropped = new Array<boolean>(sorted.length).fill(false);
  let absorbedCount = 0;

  for (let i = 0; i < sorted.length; i++) {
    if (dropped[i]) continue;
    const host = sorted[i];
    const ux = Math.cos(host.angle);
    const uy = Math.sin(host.angle);
    const nx = -uy;
    const ny = ux;
    const hostN = ((host.x1 + host.x2) / 2) * nx + ((host.y1 + host.y2) / 2) * ny;
    const hT1 = Math.min(host.x1 * ux + host.y1 * uy, host.x2 * ux + host.y2 * uy);
    const hT2 = Math.max(host.x1 * ux + host.y1 * uy, host.x2 * ux + host.y2 * uy);
    const maxGhostDist = Math.max(95, host.thicknessMm * 0.72 + 25);

    for (let j = i + 1; j < sorted.length; j++) {
      if (dropped[j]) continue;
      const g = sorted[j];
      if (angleDiff(host.angle, g.angle) > ANGLE_TOL) continue;
      const gN = ((g.x1 + g.x2) / 2) * nx + ((g.y1 + g.y2) / 2) * ny;
      if (Math.abs(gN - hostN) > maxGhostDist) continue;
      const gT1 = Math.min(g.x1 * ux + g.y1 * uy, g.x2 * ux + g.y2 * uy);
      const gT2 = Math.max(g.x1 * ux + g.y1 * uy, g.x2 * ux + g.y2 * uy);
      const ov = Math.min(hT2, gT2) - Math.max(hT1, gT1);
      if (ov >= g.len * 0.62) {
        dropped[j] = true;
        absorbedCount++;
      }
    }
  }

  return {
    segments: sorted.filter((_, idx) => !dropped[idx]),
    absorbedCount,
  };
}

/** Snaps close wall endpoints within snapTolMm into unified monolithic architectural corners */
function snapWallEndpoints(segs: Seg2D[], snapTolMm = 65): Seg2D[] {
  const pts: Array<{ x: number; y: number }> = [];
  const findOrSnap = (x: number, y: number): { x: number; y: number } => {
    for (const p of pts) {
      if (Math.hypot(p.x - x, p.y - y) <= snapTolMm) {
        return p;
      }
    }
    const np = { x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10 };
    pts.push(np);
    return np;
  };

  return segs
    .map((s) => {
      const p1 = findOrSnap(s.x1, s.y1);
      const p2 = findOrSnap(s.x2, s.y2);
      return makeSeg(p1.x, p1.y, p2.x, p2.y, s.thicknessMm);
    })
    .filter((s) => s.len >= 120);
}

/** Filters CAD text labels so only meaningful room names (not bare dimension numbers) become room labels */
function isPlausibleRoomName(raw: string): boolean {
  const clean = raw.trim();
  if (clean.length < 2 || clean.length > 42) return false;
  // Skip pure numbers, dimensions, grid axes (A, B, 1, 2, 4500, +3.200)
  if (/^[+-]?\d+([.,]\d+)?\s*(мм|mm|м|m|м2|м²)?$/i.test(clean)) return false;
  if (/^[A-ZА-ЯЁ0-9]{1,2}$/.test(clean)) return false;
  return /[А-Яа-яЁёA-Za-z]{2,}/.test(clean);
}

/**
 * Full pipeline converting raw parsed segments/texts from DXF, DWG, PDF, VSDX, SVG, or Raster CV
 * into ready-to-edit RackForge FloorplanWall[] and FloorplanRoomLabel[].
 */
export function reconstructFloorplanFromSegments(
  doc: ParsedPlanDocument,
  options: ReconstructWallOptions
): ReconstructedPlanResult {
  const scale = Math.max(0.0001, options.scaleToMm);
  const activeSegs = doc.segments.filter(
    (s) => options.selectedLayers.size === 0 || options.selectedLayers.has(s.layer || '0')
  );

  // Determine raw bounds across selected segments (or all segments if none)
  const boundPool = activeSegs.length > 0 ? activeSegs : doc.segments;
  let rMinX = Infinity;
  let rMinY = Infinity;
  let rMaxX = -Infinity;
  let rMaxY = -Infinity;
  for (const s of boundPool) {
    if (s.x1 < rMinX) rMinX = s.x1;
    if (s.x2 < rMinX) rMinX = s.x2;
    if (s.y1 < rMinY) rMinY = s.y1;
    if (s.y2 < rMinY) rMinY = s.y2;
    if (s.x1 > rMaxX) rMaxX = s.x1;
    if (s.x2 > rMaxX) rMaxX = s.x2;
    if (s.y1 > rMaxY) rMaxY = s.y1;
    if (s.y2 > rMaxY) rMaxY = s.y2;
  }
  if (!Number.isFinite(rMinX)) {
    rMinX = 0;
    rMinY = 0;
    rMaxX = doc.underlayWidthUnits ?? 10000;
    rMaxY = doc.underlayHeightUnits ?? 6000;
  }

  const originPadMm = 1000;
  const toWorldX = (rx: number) => (rx - rMinX) * scale + originPadMm;
  const toWorldY = (ry: number) =>
    doc.flipY
      ? (rMaxY - ry) * scale + originPadMm
      : (ry - rMinY) * scale + originPadMm;

  // Convert segments to mm & discard tiny noise fragments
  const preFilterMin = Math.max(60, options.minWallLengthMm * 0.45);
  let workSegs: Seg2D[] = [];
  for (const s of activeSegs) {
    const x1 = toWorldX(s.x1);
    const y1 = toWorldY(s.y1);
    const x2 = toWorldX(s.x2);
    const y2 = toWorldY(s.y2);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < preFilterMin) continue;
    const thick = s.knownWidthUnits
      ? Math.max(60, Math.min(450, Math.round((s.knownWidthUnits * scale) / 10) * 10))
      : options.defaultThicknessMm;
    workSegs.push(makeSeg(x1, y1, x2, y2, thick));
  }

  // Merge broken collinear fragments
  workSegs = mergeCollinearSegments(workSegs);

  // Collapse double-line / multi-layer walls into single centerline walls with true thickness
  let collapsedPairsCount = 0;
  if (options.collapseDoubleLines && workSegs.length <= 15000) {
    const maxThick = Math.max(150, Math.min(900, options.maxDoubleLineThicknessMm ?? 550));
    const col = collapseParallelWallPairs(workSegs, options.defaultThicknessMm, maxThick);
    workSegs = col.segments;
    collapsedPairsCount = col.collapsedCount;
    workSegs = mergeCollinearSegments(workSegs, 65, 30);
    // Second pass absorbs any remaining parallel ghosts inside reconstructed wall bodies
    const ghostPass = absorbEmbeddedParallelGhosts(workSegs);
    workSegs = ghostPass.segments;
    collapsedPairsCount += ghostPass.absorbedCount;
  }

  // Apply user minWallLengthMm filter & snap corners
  workSegs = workSegs.filter((s) => s.len >= options.minWallLengthMm);
  workSegs = snapWallEndpoints(workSegs, 65);

  // Cap extreme messy CAD imports to prevent SVG freeze
  const limit = options.maxWalls ?? 450;
  if (workSegs.length > limit) {
    workSegs = [...workSegs].sort((a, b) => b.len - a.len).slice(0, limit);
  }

  const stamp = Date.now().toString(36);
  const walls: FloorplanWall[] = workSegs.map((s, idx) => ({
    id: `imp-w-${stamp}-${idx}`,
    x1: Math.round(s.x1),
    y1: Math.round(s.y1),
    x2: Math.round(s.x2),
    y2: Math.round(s.y2),
    thicknessMm: s.thicknessMm,
    material: options.defaultMaterial,
  }));

  const rooms: FloorplanRoomLabel[] = [];
  if (options.importRoomLabels && doc.texts.length > 0) {
    const seenPos: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < doc.texts.length && rooms.length < 80; i++) {
      const t = doc.texts[i];
      if (!isPlausibleRoomName(t.text)) continue;
      const wx = Math.round(toWorldX(t.x));
      const wy = Math.round(toWorldY(t.y));
      // Deduplicate stacked CAD text annotations within 350 mm
      if (seenPos.some((p) => Math.hypot(p.x - wx, p.y - wy) < 350)) continue;
      seenPos.push({ x: wx, y: wy });
      rooms.push({
        id: `imp-rm-${stamp}-${rooms.length}`,
        name: t.text.trim(),
        x: wx,
        y: wy,
      });
    }
  }

  const minX = originPadMm;
  const minY = originPadMm;
  const maxX = Math.round((rMaxX - rMinX) * scale + originPadMm);
  const maxY = Math.round((rMaxY - rMinY) * scale + originPadMm);

  return {
    walls,
    rooms,
    boundsMm: {
      minX,
      minY,
      maxX,
      maxY,
      widthMm: Math.max(1000, maxX - minX),
      heightMm: Math.max(1000, maxY - minY),
    },
    offsetMm: { x: originPadMm, y: originPadMm },
    rawOriginUnits: { minX: rMinX, minY: rMinY, maxY: rMaxY },
    collapsedPairsCount,
  };
}
