import * as THREE from 'three';
import {
  DatacenterConfig,
  DatacenterRackEntry,
  InterRackCable,
} from '../types/rack';
import {
  getRackDepthMeters,
  getRackTotalHeight,
  getRackWidthMeters,
} from './geometry';

export interface RackWorldPlacement {
  rackId: string;
  code: string;
  row: 'A' | 'B';
  /** World center X in meters */
  x: number;
  /** World center Z in meters */
  z: number;
  /** World Y rotation: Row A = 0 (faces +Z into cold aisle), Row B = Math.PI (faces -Z into cold aisle) */
  rotationY: number;
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface DatacenterLayoutGeometry {
  placements: Record<string, RackWorldPlacement>;
  placementList: RackWorldPlacement[];
  rowAZ: number;
  rowBZ: number;
  hasRowB: boolean;
  /** World Y of the data/fiber overhead tray (front side of cabinets) */
  dataTrayY: number;
  /** World Y of the power 220V overhead tray (rear side of cabinets) */
  powerTrayY: number;
  /** World Z of Row A data tray & power tray */
  rowADataTrayZ: number;
  rowAPowerTrayZ: number;
  /** World Z of Row B data tray & power tray */
  rowBDataTrayZ: number;
  rowBPowerTrayZ: number;
  /** Min and max X span across all racks (for continuous overhead ladders) */
  minX: number;
  maxX: number;
  /** X coordinates of overhead bridges connecting Row A and Row B */
  bridgeXs: number[];
  /** Bounding size of the datacenter hall floor */
  hallWidthM: number;
  hallDepthM: number;
}

export function computeDatacenterLayout(
  racks: DatacenterRackEntry[],
  config: DatacenterConfig
): DatacenterLayoutGeometry {
  const gapM = (config.rackGapMm ?? 40) / 1000;
  const aisleM = Math.max(0.9, Math.min(2.2, (config.aisleWidthMm ?? 1200) / 1000));

  const rowARacks =
    config.layout === 'single-row' ? racks : racks.filter((r) => r.row === 'A');
  const rowBRacks =
    config.layout === 'single-row' ? [] : racks.filter((r) => r.row === 'B');
  const hasRowB = rowBRacks.length > 0;

  const maxDepthA = rowARacks.reduce(
    (m, r) => Math.max(m, getRackDepthMeters(r.rack.depthMm)),
    1.0
  );
  const maxDepthB = rowBRacks.reduce(
    (m, r) => Math.max(m, getRackDepthMeters(r.rack.depthMm)),
    1.0
  );
  const maxHeight = racks.reduce(
    (m, r) => Math.max(m, getRackTotalHeight(r.rack.units)),
    2.0
  );

  // Cold aisle centered at Z = 0 when 2 rows exist:
  // Row A stands on -Z side facing +Z (front face at z = -aisleM/2)
  // Row B stands on +Z side facing -Z (front face at z = +aisleM/2)
  const rowAZ = hasRowB ? -(aisleM / 2 + maxDepthA / 2) : 0;
  const rowBZ = hasRowB ? aisleM / 2 + maxDepthB / 2 : 0;

  const placements: Record<string, RackWorldPlacement> = {};
  const placementList: RackWorldPlacement[] = [];

  const placeRow = (list: DatacenterRackEntry[], row: 'A' | 'B', rowZ: number, rotY: number) => {
    if (list.length === 0) return;
    const widths = list.map((r) => getRackWidthMeters(r.rack.widthMm));
    const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, list.length - 1) * gapM;
    let cursorX = -totalW / 2;

    list.forEach((entry, idx) => {
      const wM = widths[idx];
      const dM = getRackDepthMeters(entry.rack.depthMm);
      const hM = getRackTotalHeight(entry.rack.units);
      const cx = cursorX + wM / 2;
      // Align front faces cleanly along the cold aisle edge
      const alignedZ =
        row === 'A'
          ? hasRowB
            ? -aisleM / 2 - dM / 2
            : rowZ
          : aisleM / 2 + dM / 2;

      const p: RackWorldPlacement = {
        rackId: entry.id,
        code: entry.code,
        row,
        x: cx,
        z: alignedZ,
        rotationY: rotY,
        widthM: wM,
        depthM: dM,
        heightM: hM,
      };
      placements[entry.id] = p;
      placementList.push(p);
      cursorX += wM + gapM;
    });
  };

  placeRow(rowARacks, 'A', rowAZ, 0);
  placeRow(rowBRacks, 'B', rowBZ, Math.PI);

  let minX = -1.2;
  let maxX = 1.2;
  if (placementList.length > 0) {
    minX = Math.min(...placementList.map((p) => p.x - p.widthM / 2));
    maxX = Math.max(...placementList.map((p) => p.x + p.widthM / 2));
  }

  // Two segregated overhead cable trays above tallest cabinet:
  // 1) Low-voltage Data/Fiber tray on the front half (+0.18m toward cold aisle)
  // 2) Power 220V ladder tray on the rear half (-0.22m toward hot aisle)
  const dataTrayY = maxHeight + 0.24;
  const powerTrayY = maxHeight + 0.34;

  const rowADataTrayZ = rowAZ + maxDepthA * 0.22;
  const rowAPowerTrayZ = rowAZ - maxDepthA * 0.24;
  const rowBDataTrayZ = rowBZ - maxDepthB * 0.22;
  const rowBPowerTrayZ = rowBZ + maxDepthB * 0.24;

  const spanX = Math.max(0.8, maxX - minX);
  const bridgeXs = hasRowB
    ? spanX > 2.2
      ? [minX + 0.35, 0, maxX - 0.35]
      : [minX + 0.35, maxX - 0.35]
    : [];

  const hallWidthM = Math.max(5.4, spanX + 2.8);
  const hallDepthM = hasRowB ? Math.max(5.6, aisleM + maxDepthA + maxDepthB + 2.6) : 4.2;

  return {
    placements,
    placementList,
    rowAZ,
    rowBZ,
    hasRowB,
    dataTrayY,
    powerTrayY,
    rowADataTrayZ,
    rowAPowerTrayZ,
    rowBDataTrayZ,
    rowBPowerTrayZ,
    minX,
    maxX,
    bridgeXs,
    hallWidthM,
    hallDepthM,
  };
}

/**
 * Builds an orthogonal 3D cable path between two different cabinets via the overhead cable trays
 * (and cross-aisle bridge if the cabinets are in opposite rows A <-> B).
 */
export function buildInterRackCableCurve(
  link: InterRackCable,
  layout: DatacenterLayoutGeometry,
  laneIndex: number
): THREE.CurvePath<THREE.Vector3> | null {
  const fromP = layout.placements[link.fromRackId];
  const toP = layout.placements[link.toRackId];
  if (!fromP || !toP) return null;

  const isPower = link.type === 'power';
  const trayY = (isPower ? layout.powerTrayY : layout.dataTrayY) + 0.014;
  const laneSpread = ((laneIndex % 7) - 3) * 0.016;

  const getRoofEntry = (p: RackWorldPlacement): THREE.Vector3 => {
    const zTray =
      p.row === 'A'
        ? isPower
          ? layout.rowAPowerTrayZ
          : layout.rowADataTrayZ
        : isPower
          ? layout.rowBPowerTrayZ
          : layout.rowBDataTrayZ;
    const xOffset = isPower ? 0.14 : -0.14;
    const xSign = p.row === 'A' ? 1 : -1;
    return new THREE.Vector3(p.x + xOffset * xSign + laneSpread * 0.5, p.heightM - 0.06, zTray);
  };

  const entryA = getRoofEntry(fromP);
  const entryB = getRoofEntry(toP);

  const pts: THREE.Vector3[] = [
    entryA,
    new THREE.Vector3(entryA.x, trayY, entryA.z + laneSpread * 0.6),
  ];

  if (fromP.row === toP.row) {
    // Same row: straight run along the row's overhead tray
    pts.push(new THREE.Vector3(entryB.x, trayY, entryB.z + laneSpread * 0.6));
  } else {
    // Opposite rows (A <-> B): route across the nearest overhead bridge over the cold aisle
    const midX = (entryA.x + entryB.x) / 2;
    let bridgeX = layout.bridgeXs[0] ?? 0;
    let bestDist = Infinity;
    for (const bx of layout.bridgeXs) {
      const d = Math.abs(bx - midX);
      if (d < bestDist) {
        bestDist = d;
        bridgeX = bx;
      }
    }
    const bxOffset = bridgeX + laneSpread;
    pts.push(new THREE.Vector3(bxOffset, trayY, entryA.z + laneSpread * 0.6));
    pts.push(new THREE.Vector3(bxOffset, trayY, entryB.z + laneSpread * 0.6));
    pts.push(new THREE.Vector3(entryB.x, trayY, entryB.z + laneSpread * 0.6));
  }

  pts.push(entryB);

  // Convert polyline into smoothly filleted CurvePath
  const path = new THREE.CurvePath<THREE.Vector3>();
  const fillet = 0.045;
  let prevEnd = pts[0].clone();

  for (let i = 1; i < pts.length - 1; i++) {
    const pPrev = pts[i - 1];
    const pCurr = pts[i];
    const pNext = pts[i + 1];

    const vIn = new THREE.Vector3().subVectors(pCurr, pPrev);
    const vOut = new THREE.Vector3().subVectors(pNext, pCurr);
    const lenIn = vIn.length();
    const lenOut = vOut.length();
    if (lenIn < 0.005 || lenOut < 0.005) continue;

    const r = Math.min(fillet, lenIn * 0.4, lenOut * 0.4);
    const cornerStart = pCurr.clone().addScaledVector(vIn.normalize(), -r);
    const cornerEnd = pCurr.clone().addScaledVector(vOut.normalize(), r);

    if (prevEnd.distanceTo(cornerStart) > 0.002) {
      path.add(new THREE.LineCurve3(prevEnd, cornerStart));
    }
    path.add(new THREE.QuadraticBezierCurve3(cornerStart, pCurr, cornerEnd));
    prevEnd = cornerEnd;
  }

  const last = pts[pts.length - 1];
  if (prevEnd.distanceTo(last) > 0.002) {
    path.add(new THREE.LineCurve3(prevEnd, last));
  }

  return path;
}

export function estimateInterRackLengthMeters(
  link: InterRackCable,
  layout: DatacenterLayoutGeometry
): number {
  const curve = buildInterRackCableCurve(link, layout, 0);
  if (!curve) return 3.0;
  // Add ~2.4m vertical drop inside both racks from device ports up to roof brush entry
  const raw = curve.getLength() + 2.4;
  return Math.max(2.0, Math.ceil(raw * 2) / 2);
}
