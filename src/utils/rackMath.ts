import * as THREE from 'three';
import { resolveDeviceTemplate } from '../data/catalog';
import {
  DeviceTemplate,
  PlacedDevice,
  PortSpec,
  RackConfig,
} from '../types/rack';

/** Standard EIA-310 19-inch rack dimensions in meters (1 Three.js unit = 1m) */
export const U_HEIGHT = 0.04445; // 44.45 mm
export const PANEL_WIDTH = 0.4826; // 482.6 mm (19")
export const CHASSIS_WIDTH = 0.442; // 442 mm (fits between 19" vertical rails)
export const PLINTH_HEIGHT = 0.075; // Bottom base + leveling feet
export const FRAME_THICKNESS = 0.032; // Top/bottom frame beam height
export const FRONT_RAIL_INSET = 0.088; // Front clearance behind door for patch cords & organizers
export const REAR_RAIL_INSET = 0.088; // Rear clearance behind rear rail for power & trunk looms

export function getRackWidthMeters(widthMm: 600 | 800 = 800): number {
  return widthMm / 1000;
}

export function getRackTotalHeight(units: number): number {
  return PLINTH_HEIGHT + FRAME_THICKNESS * 2 + units * U_HEIGHT;
}

export function getInteriorBottomY(): number {
  return PLINTH_HEIGHT + FRAME_THICKNESS;
}

export function getUnitCenterY(startUnit: number, uHeight: number): number {
  return getInteriorBottomY() + (startUnit - 1 + uHeight / 2) * U_HEIGHT;
}

export function getRackDepthMeters(depthMm: number): number {
  return depthMm / 1000;
}

export function getFrontRailZ(depthMm: number): number {
  return getRackDepthMeters(depthMm) / 2 - FRONT_RAIL_INSET;
}

export function getRearRailZ(depthMm: number): number {
  return -getRackDepthMeters(depthMm) / 2 + REAR_RAIL_INSET;
}

export function getUsableDepthMm(depthMm: number): number {
  return Math.max(200, depthMm - (FRONT_RAIL_INSET + 0.035) * 1000);
}

export function isDeviceOverDepth(template: DeviceTemplate, rack: RackConfig): boolean {
  return template.depthMm > getUsableDepthMm(rack.depthMm);
}

/**
 * Computes physical footprint (base and yaw-rotated effective X width & Z depth in meters)
 * for any rackmount, desktop shelf, or tower device.
 */
export function getDeviceFootprintMeters(
  template: DeviceTemplate,
  rotationYDeg = 0
): { baseW: number; baseD: number; effW: number; effD: number; heightM: number } {
  const isNonRack = template.formFactor === 'shelf' || template.formFactor === 'tower';
  const baseW = isNonRack ? (template.widthMm ?? 120) / 1000 : PANEL_WIDTH;
  const baseD = template.depthMm / 1000;
  const heightM = isNonRack
    ? (template.heightMm ?? 30) / 1000
    : template.uHeight * U_HEIGHT;
  const rad = (rotationYDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return {
    baseW,
    baseD,
    effW: baseW * c + baseD * s,
    effD: baseW * s + baseD * c,
    heightM,
  };
}

/**
 * Center X coordinate of the left (-1) or right (+1) vertical cable manager channel.
 * In 800mm cabinets there is a wide dedicated vertical tray beside the 19" rails (like TIA-942 racks);
 * in 600mm cabinets cables sit cleanly inside the compact side gap between 19" rails and side wall.
 */
export function getVerticalChannelCenterX(widthMm: 600 | 800, side: -1 | 1): number {
  if (widthMm === 800) {
    return side * 0.305; // Centered between 19" rail (0.241) and corner post (0.356)
  }
  return side * 0.251; // Clean gap between 19" rail (0.2413) and corner post (0.256)
}

/**
 * Center position of a placed device in world coordinates.
 * - Rackmount devices sit flush against the front/rear rail.
 * - Shelf-mounted devices ('shelfId' set) sit directly on top of their parent shelf's steel tray.
 */
export function getDeviceWorldCenter(
  device: PlacedDevice,
  template: DeviceTemplate,
  rack: RackConfig,
  allDevices?: PlacedDevice[],
  visited?: Set<string>
): THREE.Vector3 {
  const depthM = template.depthMm / 1000;

  // 1. Floor-side Tower / Rolling UPS standing on the floor beside the cabinet
  if (device.surface === 'floor-side' || template.formFactor === 'tower') {
    const rackW = getRackWidthMeters(rack.widthMm);
    const devW = (template.widthMm ?? 210) / 1000;
    const devH = (template.heightMm ?? 450) / 1000;
    const wheelLift = template.hasWheels ? 0.048 : 0.012;
    const sideSign = (device.shelfOffsetX ?? 1) < 0 ? -1 : 1;
    const extraX = Math.abs(device.shelfOffsetX ?? 0) > 0.05 && Math.abs(device.shelfOffsetX ?? 0) < 0.99
      ? device.shelfOffsetX ?? 0
      : 0;
    const x =
      sideSign * (rackW / 2 + 0.14 + devW / 2) +
      (Math.abs(extraX) > 0 ? extraX : 0);
    const y = wheelLift + devH / 2;
    const z = getRackDepthMeters(rack.depthMm) / 2 - depthM / 2 - (device.shelfOffsetZ ?? 0.06);
    return new THREE.Vector3(x, y, z);
  }

  // 2. Resting directly on the bottom floor inside the cabinet
  if (device.surface === 'rack-bottom') {
    const devH =
      template.formFactor === 'shelf'
        ? (template.heightMm ?? 30) / 1000
        : template.uHeight * U_HEIGHT;
    const y = getInteriorBottomY() + devH / 2 + 0.002;
    const x = device.shelfOffsetX ?? 0;
    const z = getFrontRailZ(rack.depthMm) - (device.shelfOffsetZ ?? 0.03) - depthM / 2;
    return new THREE.Vector3(x, y, z);
  }

  // 3. Resting on top of the cabinet roof
  if (device.surface === 'rack-roof') {
    const devH =
      template.formFactor === 'shelf'
        ? (template.heightMm ?? 30) / 1000
        : template.uHeight * U_HEIGHT;
    const y = getRackTotalHeight(rack.units) + devH / 2 + 0.008;
    const x = device.shelfOffsetX ?? 0;
    const z = getRackDepthMeters(rack.depthMm) / 2 - 0.14 - (device.shelfOffsetZ ?? 0.04) - depthM / 2;
    return new THREE.Vector3(x, y, z);
  }

  // 4. Stacked on top of another host rackmount or free-surface device (small gear on top of larger gear)
  if (device.surface === 'on-device' && device.parentDeviceId && allDevices) {
    const seen = visited ?? new Set<string>([device.instanceId]);
    const hostDev = allDevices.find((d) => d.instanceId === device.parentDeviceId);
    const hostTpl = hostDev ? resolveDeviceTemplate(hostDev) : null;
    if (hostDev && hostTpl && !seen.has(hostDev.instanceId)) {
      const nextSeen = new Set(seen);
      nextSeen.add(hostDev.instanceId);
      const hostCenter = getDeviceWorldCenter(hostDev, hostTpl, rack, allDevices, nextSeen);
      const hostFoot = getDeviceFootprintMeters(hostTpl, hostDev.rotationYDeg ?? 0);
      const devH =
        template.formFactor === 'shelf'
          ? (template.heightMm ?? 30) / 1000
          : template.uHeight * U_HEIGHT;
      const y = hostCenter.y + hostFoot.heightM / 2 + devH / 2 + 0.002;
      const x = hostCenter.x + (device.shelfOffsetX ?? 0);
      const hostFrontZ = hostCenter.z + hostFoot.effD / 2;
      const z = hostFrontZ - (device.shelfOffsetZ ?? 0.02) - depthM / 2;
      return new THREE.Vector3(x, y, z);
    }
  }

  // 5. Mounted onto a 1U cantilever shelf
  if (device.shelfId) {
    const parentShelf = allDevices?.find((d) => d.instanceId === device.shelfId);
    const shelfUnit = parentShelf ? parentShelf.startUnit : device.startUnit;
    const shelfMountSide = parentShelf ? parentShelf.mountSide : device.mountSide;
    const shelfCenterY = getUnitCenterY(shelfUnit, 1);
    const shelfTrayTopY = shelfCenterY - U_HEIGHT / 2 + 0.007;
    const devHeightM = (template.heightMm ?? 30) / 1000;
    const y = shelfTrayTopY + devHeightM / 2 + 0.002;
    const x = device.shelfOffsetX ?? 0;
    const offsetZ = device.shelfOffsetZ ?? 0.01;

    if (shelfMountSide === 'front') {
      const z = getFrontRailZ(rack.depthMm) - offsetZ - depthM / 2;
      return new THREE.Vector3(x, y, z);
    }
    const z = getRearRailZ(rack.depthMm) + offsetZ + depthM / 2;
    return new THREE.Vector3(x, y, z);
  }

  // 6. Standard 19" rail-mounted equipment
  const y = getUnitCenterY(device.startUnit, template.uHeight);
  if (device.mountSide === 'front') {
    const z = getFrontRailZ(rack.depthMm) - depthM / 2;
    return new THREE.Vector3(0, y, z);
  }
  const z = getRearRailZ(rack.depthMm) + depthM / 2;
  return new THREE.Vector3(0, y, z);
}

export interface PortWorldTransform {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  worldFace: 'front' | 'rear';
}

/**
 * Computes exact world coordinates and outward normal for any port on a placed device.
 */
export function getPortWorldTransform(
  device: PlacedDevice,
  template: DeviceTemplate,
  port: PortSpec,
  rack: RackConfig,
  allDevices?: PlacedDevice[]
): PortWorldTransform {
  const center = getDeviceWorldCenter(device, template, rack, allDevices);
  const halfDepth = template.depthMm / 2000;
  const parentShelf = device.shelfId
    ? allDevices?.find((d) => d.instanceId === device.shelfId)
    : null;
  const effectiveMountSide = parentShelf ? parentShelf.mountSide : device.mountSide;
  const isFlipped = effectiveMountSide === 'rear';
  const isFreeSurface = Boolean(
    device.shelfId ||
      (device.surface && device.surface !== 'rack' && device.surface !== 'floor-side')
  );
  const yawRad =
    (isFlipped ? Math.PI : 0) +
    (isFreeSurface ? ((device.rotationYDeg ?? 0) * Math.PI) / 180 : 0);

  const localZ = port.face === 'front' ? halfDepth + 0.004 : -(halfDepth + 0.004);
  const localNormalZ = port.face === 'front' ? 1 : -1;

  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const worldX = center.x + port.x * cos + localZ * sin;
  const worldY = center.y + port.y;
  const worldZ = center.z - port.x * sin + localZ * cos;
  const worldNormalX = localNormalZ * sin;
  const worldNormalZ = localNormalZ * cos;

  return {
    position: new THREE.Vector3(worldX, worldY, worldZ),
    normal: new THREE.Vector3(worldNormalX, 0, worldNormalZ),
    worldFace: worldNormalZ >= 0 ? 'front' : 'rear',
  };
}

export interface RackOccupancyStats {
  frontUsedU: number;
  rearUsedU: number;
  shelfDeviceCount: number;
  totalPowerW: number;
  totalWeightKg: number;
}

/**
 * Accurately computes rack occupancy separately for Front rails, Rear rails,
 * and non-rackmount devices resting on shelves (prevents Front+Rear > totalUnits bugs).
 */
export function computeRackStats(
  devices: PlacedDevice[],
  resolveTpl: (dev: PlacedDevice) => DeviceTemplate | null
): RackOccupancyStats {
  const frontSet = new Set<number>();
  const rearSet = new Set<number>();
  let shelfDeviceCount = 0;
  let totalPowerW = 0;
  let totalWeightKg = 0;

  for (const dev of devices) {
    const tpl = resolveTpl(dev);
    if (!tpl) continue;
    totalPowerW += tpl.powerW;
    totalWeightKg += tpl.weightKg;

    if (dev.shelfId || (dev.surface && dev.surface !== 'rack') || tpl.formFactor === 'tower') {
      shelfDeviceCount += 1;
      continue;
    }

    const targetSet = dev.mountSide === 'rear' ? rearSet : frontSet;
    for (let u = dev.startUnit; u < dev.startUnit + tpl.uHeight; u++) {
      targetSet.add(u);
    }
  }

  return {
    frontUsedU: frontSet.size,
    rearUsedU: rearSet.size,
    shelfDeviceCount,
    totalPowerW,
    totalWeightKg,
  };
}
