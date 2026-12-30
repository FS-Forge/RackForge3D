import { resolveDeviceTemplate } from '../data/catalog';
import { CableConnection, PlacedDevice, RackConfig, RackIncomingLine } from '../types/rack';
import {
  getDeviceFootprintMeters,
  getDeviceWorldCenter,
  getInteriorBottomY,
  getUnitCenterY,
  U_HEIGHT,
} from '../utils/rackMath';
import { HistorySnapshot } from './storeTypes';

export const MAX_HISTORY = 50;

export function cloneSnapshot(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[],
  incomingLines: RackIncomingLine[] = []
): HistorySnapshot {
  return {
    rack: { ...rack },
    devices: devices.map((d) => ({
      ...d,
      ...(d.serverConfig
        ? { serverConfig: { ...d.serverConfig, drivesGb: [...d.serverConfig.drivesGb] } }
        : {}),
    })),
    cables: cables.map((c) => ({ ...c })),
    incomingLines: incomingLines.map((ln) => ({ ...ln })),
  };
}

export function pushHistory(state: {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  incomingLines?: RackIncomingLine[];
  historyPast: HistorySnapshot[];
}): { historyPast: HistorySnapshot[]; historyFuture: HistorySnapshot[] } {
  const nextPast = [
    ...state.historyPast,
    cloneSnapshot(state.rack, state.devices, state.cables, state.incomingLines ?? []),
  ];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.shift();
  }
  return { historyPast: nextPast, historyFuture: [] };
}


export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Computes vertical [bottomY, topY] inside the cabinet for any interior device (null if roof or floor-side) */
function computeInteriorVerticalSpan(
  dev: PlacedDevice,
  allDevices: PlacedDevice[],
  visited = new Set<string>()
): { bottomY: number; topY: number; mountSide: 'front' | 'rear'; rootId: string } | null {
  if (visited.has(dev.instanceId)) return null;
  const tpl = resolveDeviceTemplate(dev);
  if (!tpl || tpl.formFactor === 'tower' || dev.surface === 'floor-side' || dev.surface === 'rack-roof') {
    return null;
  }
  const foot = getDeviceFootprintMeters(tpl, dev.rotationYDeg ?? 0);

  if (dev.surface === 'rack-bottom') {
    const bottomY = getInteriorBottomY() + 0.002;
    return { bottomY, topY: bottomY + foot.heightM, mountSide: 'front', rootId: dev.instanceId };
  }

  if (dev.surface === 'on-device' && dev.parentDeviceId) {
    const host = allDevices.find((d) => d.instanceId === dev.parentDeviceId);
    if (!host) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(dev.instanceId);
    const hostSpan = computeInteriorVerticalSpan(host, allDevices, nextVisited);
    if (!hostSpan) return null;
    const bottomY = hostSpan.topY + 0.002;
    return {
      bottomY,
      topY: bottomY + foot.heightM,
      mountSide: hostSpan.mountSide,
      rootId: hostSpan.rootId,
    };
  }

  if (dev.shelfId) {
    const shelf = allDevices.find((d) => d.instanceId === dev.shelfId);
    const shelfUnit = shelf ? shelf.startUnit : dev.startUnit;
    const shelfMountSide = shelf ? shelf.mountSide : dev.mountSide;
    const shelfTrayTopY = getUnitCenterY(shelfUnit, 1) - U_HEIGHT / 2 + 0.007;
    const bottomY = shelfTrayTopY + 0.002;
    return {
      bottomY,
      topY: bottomY + foot.heightM,
      mountSide: shelfMountSide,
      rootId: shelf ? shelf.instanceId : dev.instanceId,
    };
  }

  // Standard 19" rail-mounted device
  const bottomY = getInteriorBottomY() + (dev.startUnit - 1) * U_HEIGHT;
  return {
    bottomY,
    topY: bottomY + tpl.uHeight * U_HEIGHT,
    mountSide: dev.mountSide,
    rootId: dev.instanceId,
  };
}

/**
 * Checks whether a device of given heightM can be stacked on top of `host` without colliding
 * with cabinet ceiling or any 19" devices mounted in units above `host`.
 */
export function canStackOnHostDevice(
  host: PlacedDevice,
  devHeightM: number,
  devices: PlacedDevice[],
  rackUnits: number,
  rackDepthMm: number,
  excludeDeviceId?: string
): boolean {
  const hostSpan = computeInteriorVerticalSpan(host, devices);
  // Roof or external hosts have no ceiling / U-slot restrictions
  if (!hostSpan) return true;

  const interiorBottom = getInteriorBottomY();
  const newBottomY = hostSpan.topY + 0.002;
  const newTopY = newBottomY + devHeightM;
  const occStart = Math.max(1, Math.floor((newBottomY - interiorBottom + 0.004) / U_HEIGHT) + 1);
  const occEnd = Math.ceil((newTopY - interiorBottom - 0.004) / U_HEIGHT);
  if (occEnd > rackUnits) return false;
  if (occEnd < occStart) return true;

  const hostTpl = resolveDeviceTemplate(host);
  const hostDepthMm = hostTpl?.depthMm ?? 300;
  // Exclude host itself and sibling items resting side-by-side on the same host top
  const extraExcl = new Set<string>([host.instanceId]);
  for (const d of devices) {
    if (d.parentDeviceId === host.instanceId) extraExcl.add(d.instanceId);
  }
  return canPlaceDevice(
    devices,
    rackUnits,
    occStart,
    occEnd - occStart + 1,
    hostSpan.mountSide,
    hostDepthMm,
    rackDepthMm,
    excludeDeviceId,
    extraExcl
  );
}

/** Returns extra U height above a rackmount device occupied by stacked 'on-device' children */
export function getStackedOverheadUnits(hostId: string, devices: PlacedDevice[]): number {
  const host = devices.find((d) => d.instanceId === hostId);
  if (!host) return 0;
  const hostSpan = computeInteriorVerticalSpan(host, devices);
  if (!hostSpan) return 0;
  let maxTopY = hostSpan.topY;
  for (const d of devices) {
    if (d.instanceId === hostId || d.surface !== 'on-device') continue;
    const sp = computeInteriorVerticalSpan(d, devices);
    if (sp && sp.rootId === hostId && sp.topY > maxTopY) {
      maxTopY = sp.topY;
    }
  }
  const extraM = maxTopY - hostSpan.topY;
  if (extraM <= 0.004) return 0;
  return Math.ceil((extraM - 0.004) / U_HEIGHT);
}

export function canPlaceDevice(
  devices: PlacedDevice[],
  rackUnits: number,
  startUnit: number,
  uHeight: number,
  mountSide: 'front' | 'rear',
  depthMm: number,
  rackDepthMm: number,
  excludeInstanceId?: string,
  extraExcludeIds?: Set<string>
): boolean {
  if (startUnit < 1 || startUnit + uHeight - 1 > rackUnits) return false;
  const newEnd = startUnit + uHeight - 1;
  const interiorBottom = getInteriorBottomY();

  const isExcluded = (dev: PlacedDevice): boolean => {
    if (dev.instanceId === excludeInstanceId || extraExcludeIds?.has(dev.instanceId)) return true;
    // Also exclude children stacked directly/indirectly on top of the device being moved
    if (excludeInstanceId) {
      let cur: PlacedDevice | undefined = dev;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.instanceId)) {
        seen.add(cur.instanceId);
        if (cur.parentDeviceId === excludeInstanceId || cur.shelfId === excludeInstanceId) {
          return true;
        }
        const nextId: string | undefined = cur.parentDeviceId ?? cur.shelfId;
        cur = nextId ? devices.find((x) => x.instanceId === nextId) : undefined;
      }
    }
    return false;
  };

  for (const dev of devices) {
    if (isExcluded(dev)) continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.formFactor === 'tower' || dev.surface === 'floor-side' || dev.surface === 'rack-roof') {
      continue;
    }

    // 1. Standard 19" rail-mounted device
    if (!dev.shelfId && (!dev.surface || dev.surface === 'rack')) {
      const devEnd = dev.startUnit + tpl.uHeight - 1;
      const overlapsUnit = !(newEnd < dev.startUnit || startUnit > devEnd);
      if (!overlapsUnit) continue;

      // Allow front + rear device on the same U ONLY if their combined depths fit inside the rack
      if (dev.mountSide !== mountSide) {
        const usableDepth = rackDepthMm - 150;
        if (tpl.depthMm + depthMm <= usableDepth) {
          continue;
        }
      }
      return false;
    }

    // 2. Interior free-surface devices ('on-device', 'rack-bottom', or tall items on a 'shelf'):
    // block the rack units physically occupied by their chassis height!
    const span = computeInteriorVerticalSpan(dev, devices);
    if (!span) continue;
    const occStart = Math.max(1, Math.floor((span.bottomY - interiorBottom + 0.004) / U_HEIGHT) + 1);
    const occEnd = Math.ceil((span.topY - interiorBottom - 0.004) / U_HEIGHT);
    if (occEnd < occStart) continue;
    const overlapsUnit = !(newEnd < occStart || startUnit > occEnd);
    if (!overlapsUnit) continue;

    if (span.mountSide !== mountSide) {
      const usableDepth = rackDepthMm - 150;
      const foot = getDeviceFootprintMeters(tpl, dev.rotationYDeg ?? 0);
      if (Math.round(foot.effD * 1000) + depthMm <= usableDepth) {
        continue;
      }
    }
    return false;
  }
  return true;
}

export const SHELF_HALF_USABLE_W = 0.212; // 424 mm clear interior width between shelf side flanges
export const SHELF_MIN_Z = 0.006; // 6 mm inset from front shelf lip
export const SHELF_REAR_MARGIN = 0.012; // 12 mm clearance before rear flange

/**
 * Universal 2D X/Z footprint collision check on any free horizontal surface
 * ('rack-roof', 'rack-bottom', 'on-device', or 'shelf'), accounting for yaw rotation.
 */
export function hasFreeSurfaceCollision(
  devices: PlacedDevice[],
  rack: RackConfig,
  surface: 'rack-roof' | 'rack-bottom' | 'on-device' | 'shelf',
  worldX: number,
  worldZ: number,
  effW: number,
  effD: number,
  opts?: {
    parentDeviceId?: string;
    shelfId?: string;
    excludeInstanceId?: string;
    margin?: number;
  }
): boolean {
  const margin = opts?.margin ?? 0.006;
  const excludeId = opts?.excludeInstanceId;

  for (const other of devices) {
    if (other.instanceId === excludeId) continue;

    let samePlane = false;
    if (surface === 'rack-roof') {
      samePlane = other.surface === 'rack-roof';
    } else if (surface === 'rack-bottom') {
      samePlane = other.surface === 'rack-bottom';
    } else if (surface === 'on-device') {
      samePlane =
        other.surface === 'on-device' &&
        Boolean(opts?.parentDeviceId) &&
        other.parentDeviceId === opts?.parentDeviceId;
    } else if (surface === 'shelf') {
      samePlane = Boolean(opts?.shelfId) && other.shelfId === opts?.shelfId;
    }
    if (!samePlane) continue;

    const otherTpl = resolveDeviceTemplate(other);
    if (!otherTpl) continue;
    const otherFoot = getDeviceFootprintMeters(otherTpl, other.rotationYDeg ?? 0);
    const otherCenter = getDeviceWorldCenter(other, otherTpl, rack, devices);

    const overlapX = Math.abs(worldX - otherCenter.x) < effW / 2 + otherFoot.effW / 2 + margin;
    const overlapZ = Math.abs(worldZ - otherCenter.z) < effD / 2 + otherFoot.effD / 2 + margin;
    if (overlapX && overlapZ) {
      return true;
    }
  }
  return false;
}

/** Checks whether a candidate PlacedDevice collides with neighbors on its horizontal surface */
export function checkPlacedDeviceSurfaceCollision(
  candidate: PlacedDevice,
  allDevices: PlacedDevice[],
  rack: RackConfig,
  margin = 0.006
): boolean {
  const surf = candidate.surface ?? (candidate.shelfId ? 'shelf' : 'rack');
  if (surf !== 'rack-roof' && surf !== 'rack-bottom' && surf !== 'on-device' && surf !== 'shelf') {
    return false;
  }
  const tpl = resolveDeviceTemplate(candidate);
  if (!tpl) return false;
  const foot = getDeviceFootprintMeters(tpl, candidate.rotationYDeg ?? 0);
  const center = getDeviceWorldCenter(candidate, tpl, rack, allDevices);
  return hasFreeSurfaceCollision(allDevices, rack, surf, center.x, center.z, foot.effW, foot.effD, {
    parentDeviceId: candidate.parentDeviceId,
    shelfId: candidate.shelfId,
    excludeInstanceId: candidate.instanceId,
    margin,
  });
}

/**
 * Full 2D area collision check (X left-right AND Z front-back) across a cantilever shelf.
 */
export function canPlaceOnShelf(
  devices: PlacedDevice[],
  shelfId: string,
  offsetX: number,
  offsetZ: number,
  widthMm: number,
  depthMm: number,
  shelfDepthMm = 350,
  excludeInstanceId?: string
): boolean {
  const halfW = widthMm / 2000;
  const depthM = depthMm / 1000;
  const maxZ = shelfDepthMm / 1000 - SHELF_REAR_MARGIN;

  if (offsetX - halfW < -SHELF_HALF_USABLE_W - 0.001 || offsetX + halfW > SHELF_HALF_USABLE_W + 0.001) {
    return false;
  }
  if (offsetZ < SHELF_MIN_Z - 0.001 || offsetZ + depthM > maxZ + 0.001) {
    return false;
  }

  const margin = 0.008;
  for (const dev of devices) {
    if (dev.shelfId !== shelfId || dev.instanceId === excludeInstanceId) continue;
    const tpl = resolveDeviceTemplate(dev);
    const otherHalfW = (tpl?.widthMm ?? 120) / 2000;
    const otherDepthM = (tpl?.depthMm ?? 100) / 1000;
    const otherX = dev.shelfOffsetX ?? 0;
    const otherZ = dev.shelfOffsetZ ?? 0.01;

    const overlapX = Math.abs(offsetX - otherX) < halfW + otherHalfW + margin;
    const overlapZ =
      !(offsetZ + depthM + margin <= otherZ || otherZ + otherDepthM + margin <= offsetZ);
    if (overlapX && overlapZ) {
      return false;
    }
  }
  return true;
}

/**
 * Scans the entire 2D shelf surface (front-to-back rows, left-to-right columns)
 * to find the cleanest free (X, Z) spot for a desktop device.
 */
export function findFreeShelfPosition(
  devices: PlacedDevice[],
  shelfId: string,
  widthMm: number,
  depthMm: number,
  shelfDepthMm = 350
): { x: number; z: number } | null {
  const halfW = widthMm / 2000;
  const depthM = depthMm / 1000;
  const minX = -SHELF_HALF_USABLE_W + halfW + 0.004;
  const maxX = SHELF_HALF_USABLE_W - halfW - 0.004;
  const minZ = SHELF_MIN_Z + 0.004;
  const maxZ = shelfDepthMm / 1000 - SHELF_REAR_MARGIN - depthM;
  if (minX > maxX || minZ > maxZ) return null;

  for (let z = minZ; z <= maxZ + 0.001; z += 0.025) {
    const cz = Math.min(maxZ, z);
    for (let x = minX; x <= maxX + 0.001; x += 0.015) {
      const cx = Math.min(maxX, x);
      if (canPlaceOnShelf(devices, shelfId, cx, cz, widthMm, depthMm, shelfDepthMm)) {
        return { x: Number(cx.toFixed(3)), z: Number(cz.toFixed(3)) };
      }
    }
  }
  return null;
}

export function findFreeUnit(
  devices: PlacedDevice[],
  rackUnits: number,
  uHeight: number,
  mountSide: 'front' | 'rear',
  depthMm: number,
  rackDepthMm: number,
  preferTop: boolean
): number | null {
  const candidates: number[] = [];
  if (preferTop) {
    for (let u = rackUnits - uHeight + 1; u >= 1; u--) candidates.push(u);
  } else {
    for (let u = 1; u <= rackUnits - uHeight + 1; u++) candidates.push(u);
  }
  for (const u of candidates) {
    if (canPlaceDevice(devices, rackUnits, u, uHeight, mountSide, depthMm, rackDepthMm)) {
      return u;
    }
  }
  return null;
}

