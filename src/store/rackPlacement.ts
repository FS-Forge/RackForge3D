import { resolveDeviceTemplate } from '../data/catalog';
import { CableConnection, PlacedDevice, RackConfig } from '../types/rack';
import { HistorySnapshot } from './storeTypes';

export const MAX_HISTORY = 50;

export function cloneSnapshot(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[]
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
  };
}

export function pushHistory(state: {
  rack: RackConfig;
  devices: PlacedDevice[];
  cables: CableConnection[];
  historyPast: HistorySnapshot[];
}): { historyPast: HistorySnapshot[]; historyFuture: HistorySnapshot[] } {
  const nextPast = [
    ...state.historyPast,
    cloneSnapshot(state.rack, state.devices, state.cables),
  ];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.shift();
  }
  return { historyPast: nextPast, historyFuture: [] };
}


export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function canPlaceDevice(
  devices: PlacedDevice[],
  rackUnits: number,
  startUnit: number,
  uHeight: number,
  mountSide: 'front' | 'rear',
  depthMm: number,
  rackDepthMm: number,
  excludeInstanceId?: string
): boolean {
  if (startUnit < 1 || startUnit + uHeight - 1 > rackUnits) return false;
  const newEnd = startUnit + uHeight - 1;

  for (const dev of devices) {
    if (dev.shelfId || (dev.surface && dev.surface !== 'rack')) continue;
    if (dev.instanceId === excludeInstanceId) continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.formFactor === 'tower') continue;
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
  return true;
}

export const SHELF_HALF_USABLE_W = 0.212; // 424 mm clear interior width between shelf side flanges
export const SHELF_MIN_Z = 0.006; // 6 mm inset from front shelf lip
export const SHELF_REAR_MARGIN = 0.012; // 12 mm clearance before rear flange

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

