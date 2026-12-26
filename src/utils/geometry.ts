import * as THREE from 'three';
import { resolveDeviceTemplate } from '../data/catalog';
import {
  CableConnection,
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
  allDevices?: PlacedDevice[]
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

  // 4. Stacked on top of another host rackmount device (small gear on top of large server/UPS)
  if (device.surface === 'on-device' && device.parentDeviceId && allDevices) {
    const hostDev = allDevices.find((d) => d.instanceId === device.parentDeviceId);
    const hostTpl = hostDev ? resolveDeviceTemplate(hostDev) : null;
    if (hostDev && hostTpl && hostDev.instanceId !== device.instanceId) {
      const hostCenter = getDeviceWorldCenter(hostDev, hostTpl, rack, allDevices);
      const hostH =
        hostTpl.formFactor === 'shelf' || hostTpl.formFactor === 'tower'
          ? (hostTpl.heightMm ?? 30) / 1000
          : hostTpl.uHeight * U_HEIGHT;
      const devH =
        template.formFactor === 'shelf'
          ? (template.heightMm ?? 30) / 1000
          : template.uHeight * U_HEIGHT;
      const y = hostCenter.y + hostH / 2 + devH / 2 + 0.002;
      const x = hostCenter.x + (device.shelfOffsetX ?? 0);
      const hostFrontZ = hostCenter.z + hostTpl.depthMm / 2000;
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

  const localZ = port.face === 'front' ? halfDepth + 0.004 : -(halfDepth + 0.004);
  const localNormalZ = port.face === 'front' ? 1 : -1;

  const worldX = center.x + (isFlipped ? -port.x : port.x);
  const worldY = center.y + port.y;
  const worldZ = center.z + (isFlipped ? -localZ : localZ);
  const worldNormalZ = isFlipped ? -localNormalZ : localNormalZ;

  return {
    position: new THREE.Vector3(worldX, worldY, worldZ),
    normal: new THREE.Vector3(0, 0, worldNormalZ),
    worldFace: worldNormalZ > 0 ? 'front' : 'rear',
  };
}

interface DeviceObstacleBox {
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function getDeviceObstacles(devices: PlacedDevice[], rack: RackConfig): DeviceObstacleBox[] {
  const boxes: DeviceObstacleBox[] = [];
  for (const dev of devices) {
    if (dev.shelfId || (dev.surface && dev.surface !== 'rack')) continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.formFactor === 'tower') continue;
    const c = getDeviceWorldCenter(dev, tpl, rack, devices);
    const halfH = (tpl.uHeight * U_HEIGHT) / 2;
    const halfD = tpl.depthMm / 2000;
    boxes.push({
      minY: c.y - halfH,
      maxY: c.y + halfH,
      minZ: c.z - halfD,
      maxZ: c.z + halfD,
    });
  }
  return boxes;
}

/**
 * Finds the rearmost Z coordinate of any device intersecting the vertical span [yA, yB].
 */
function findClearRearZ(
  yA: number,
  yB: number,
  zA: number,
  zB: number,
  obstacles: DeviceObstacleBox[],
  minSafeZ: number
): number {
  const loY = Math.min(yA, yB) - 0.006;
  const hiY = Math.max(yA, yB) + 0.006;
  let clearZ = Math.min(zA, zB) - 0.024;

  for (const box of obstacles) {
    if (box.maxY >= loY && box.minY <= hiY) {
      if (box.minZ - 0.02 < clearZ) {
        clearZ = box.minZ - 0.02;
      }
    }
  }
  return Math.max(minSafeZ, clearZ);
}

/**
 * Finds the nearest 1U horizontal cable organizer mounted on the same rack face
 * within 1U above or below a specific port (e.g. bottom switch row prefers organizer below,
 * top switch row prefers organizer above).
 */
function findNearestOrganizerForPort(
  portY: number,
  worldFace: 'front' | 'rear',
  devices: PlacedDevice[]
): number | null {
  const maxDist = U_HEIGHT * 1.45;
  let bestY: number | null = null;
  let bestDist = Infinity;

  for (const dev of devices) {
    if (dev.mountSide !== worldFace) continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.visualStyle !== 'organizer') continue;
    const orgY = getUnitCenterY(dev.startUnit, tpl.uHeight);
    const dist = Math.abs(orgY - portY);
    if (dist <= maxDist && dist < bestDist) {
      bestDist = dist;
      bestY = orgY;
    }
  }
  return bestY;
}

/**
 * Finds an installed 1U horizontal cable organizer positioned between or immediately adjacent
 * to two front-mounted ports so patch cords naturally route through its D-rings.
 */
function findHorizontalOrganizerY(
  yA: number,
  yB: number,
  devices: PlacedDevice[]
): number | null {
  const lo = Math.min(yA, yB) - U_HEIGHT * 1.1;
  const hi = Math.max(yA, yB) + U_HEIGHT * 1.1;
  let bestY: number | null = null;
  let bestDist = Infinity;
  const mid = (yA + yB) / 2;

  for (const dev of devices) {
    if (dev.mountSide !== 'front') continue;
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl || tpl.visualStyle !== 'organizer') continue;
    const orgY = getUnitCenterY(dev.startUnit, tpl.uHeight);
    if (orgY >= lo && orgY <= hi) {
      const dist = Math.abs(orgY - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestY = orgY;
      }
    }
  }
  return bestY;
}

/**
 * Clamps any waypoint strictly inside the cabinet interior walls, roof, base, and doors.
 */
function clampInsideCabinet(p: THREE.Vector3, rack: RackConfig): THREE.Vector3 {
  const width = getRackWidthMeters(rack.widthMm);
  const depth = getRackDepthMeters(rack.depthMm);
  const maxWallX = width / 2 - 0.018;
  const minY = getInteriorBottomY() + 0.008;
  const maxY = getInteriorBottomY() + rack.units * U_HEIGHT - 0.008;
  const minZ = -(depth / 2 - 0.018);
  const maxZ = depth / 2 - 0.018;

  return new THREE.Vector3(
    THREE.MathUtils.clamp(p.x, -maxWallX, maxWallX),
    THREE.MathUtils.clamp(p.y, minY, maxY),
    THREE.MathUtils.clamp(p.z, minZ, maxZ)
  );
}

/**
 * Builds a collision-safe smooth CurvePath from waypoints using straight runs and
 * quadratic Bezier bends (respecting realistic minimum bend radius, zero spline overshoot,
 * and NEVER skipping a corner waypoint).
 */
function buildRoundedPolylineCurve(
  rawPoints: THREE.Vector3[],
  cornerRadius = 0.018
): THREE.CurvePath<THREE.Vector3> {
  // Deduplicate only near-identical consecutive points (< 3mm)
  const pts: THREE.Vector3[] = [];
  for (const p of rawPoints) {
    if (pts.length === 0 || pts[pts.length - 1].distanceTo(p) > 0.003) {
      pts.push(p.clone());
    }
  }

  const path = new THREE.CurvePath<THREE.Vector3>();
  if (pts.length < 2) {
    path.add(new THREE.LineCurve3(rawPoints[0], rawPoints[rawPoints.length - 1]));
    return path;
  }

  let cursor = pts[0].clone();
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = cursor;
    const curr = pts[i];
    const next = pts[i + 1];

    const vIn = prev.clone().sub(curr);
    const vOut = next.clone().sub(curr);
    const lenIn = vIn.length();
    const lenOut = vOut.length();

    if (lenIn < 0.002) continue;
    if (lenOut < 0.002) {
      path.add(new THREE.LineCurve3(cursor, curr));
      cursor = curr.clone();
      continue;
    }

    const dirIn = vIn.clone().normalize();
    const dirOut = vOut.clone().normalize();
    // Skip redundant collinear point (straight continuation)
    if (dirIn.dot(dirOut) < -0.999) {
      continue;
    }

    const r = Math.min(cornerRadius, lenIn * 0.42, lenOut * 0.42);
    if (r < 0.0015) {
      path.add(new THREE.LineCurve3(cursor, curr));
      cursor = curr.clone();
      continue;
    }

    const cornerStart = curr.clone().addScaledVector(dirIn, r);
    const cornerEnd = curr.clone().addScaledVector(dirOut, r);

    if (cursor.distanceTo(cornerStart) > 0.0008) {
      path.add(new THREE.LineCurve3(cursor, cornerStart));
    }
    path.add(new THREE.QuadraticBezierCurve3(cornerStart, curr, cornerEnd));
    cursor = cornerEnd;
  }

  const last = pts[pts.length - 1];
  if (cursor.distanceTo(last) > 0.0008) {
    path.add(new THREE.LineCurve3(cursor, last));
  }

  return path;
}

/**
 * Resolves which vertical cable manager side (-1 left, +1 right) or 'direct' a cable should use,
 * following TIA-942 Power vs. Data separation by default:
 * - Data (UTP / Fiber) -> Left vertical cable manager (-1)
 * - Power (220V) -> Right vertical cable manager (+1)
 */
export function resolveCableSide(
  cable: Pick<CableConnection, 'type' | 'route'>,
  rack: RackConfig,
  fromX: number,
  toX: number
): -1 | 1 | 'direct' {
  if (cable.route === 'left') return -1;
  if (cable.route === 'right') return 1;
  if (cable.route === 'direct') return 'direct';

  if (rack.cableRoutingMode === 'direct') return 'direct';
  if (rack.cableRoutingMode === 'nearest') {
    return fromX + toX >= 0 ? 1 : -1;
  }
  // TIA-942 default: Data on left (-1), Power on right (+1)
  return cable.type === 'power' ? 1 : -1;
}

export interface CableSlotAssignment {
  /** Unique index within the vertical side loom (ensures zero overlap in vertical bundles) */
  loomSlot: number;
  /** Index among cables exiting horizontally on the 'from' end (prevents horizontal merging) */
  fromHorizSlot: number;
  fromHorizCount: number;
  /** Index among cables entering horizontally on the 'to' end (prevents horizontal merging) */
  toHorizSlot: number;
  toHorizCount: number;
}

/**
 * Computes deterministic non-overlapping lane indices for every cable in the rack:
 * - Vertical looms: unified slot counter per side/face (so fiber + UTP or multiple power cords never collide).
 * - Horizontal runs: groups cables sharing the same device unit & face & direction, sorted from
 *   nearest-to-channel to farthest so cables comb into clean parallel ribbons without crossing or z-fighting.
 */
export function computeCableSlotAssignments(
  cables: CableConnection[],
  devices: PlacedDevice[],
  rack: RackConfig
): Record<string, CableSlotAssignment> {
  const result: Record<string, CableSlotAssignment> = {};
  const loomCounters: Record<string, number> = {};

  interface HorizEntry {
    cableId: string;
    end: 'from' | 'to';
    portX: number;
    sideSign: number;
  }
  const horizGroups: Record<string, HorizEntry[]> = {};

  for (const cab of cables) {
    const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
    const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
    const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);

    const fromTf =
      fromDev && fromTpl && fromPort
        ? getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices)
        : null;
    const toTf =
      toDev && toTpl && toPort
        ? getPortWorldTransform(toDev, toTpl, toPort, rack, devices)
        : null;

    const side = resolveCableSide(
      cab,
      rack,
      fromTf?.position.x ?? 0,
      toTf?.position.x ?? 0
    );

    // Unified vertical loom counter per side (left/right/direct) regardless of cable type
    const loomKey = String(side);
    const loomSlot = loomCounters[loomKey] ?? 0;
    loomCounters[loomKey] = loomSlot + 1;

    result[cab.id] = {
      loomSlot,
      fromHorizSlot: 0,
      fromHorizCount: 1,
      toHorizSlot: 0,
      toHorizCount: 1,
    };

    const sideSign = side === 'direct' ? 0 : side;

    if (fromTf && fromDev) {
      const yBucket = Math.round(fromTf.position.y / (U_HEIGHT * 0.65));
      const key = `${fromTf.worldFace}:${sideSign}:${yBucket}`;
      (horizGroups[key] ??= []).push({
        cableId: cab.id,
        end: 'from',
        portX: fromTf.position.x,
        sideSign,
      });
    }

    if (toTf && toDev) {
      const yBucket = Math.round(toTf.position.y / (U_HEIGHT * 0.65));
      const key = `${toTf.worldFace}:${sideSign}:${yBucket}`;
      (horizGroups[key] ??= []).push({
        cableId: cab.id,
        end: 'to',
        portX: toTf.position.x,
        sideSign,
      });
    }
  }

  // Sort each horizontal band so ports closest to the side channel take the inner lane (clean combing)
  for (const entries of Object.values(horizGroups)) {
    entries.sort((a, b) => {
      if (a.sideSign < 0) return a.portX - b.portX; // Going left: leftmost port first
      if (a.sideSign > 0) return b.portX - a.portX; // Going right: rightmost port first
      return a.portX - b.portX;
    });
    const count = entries.length;
    entries.forEach((entry, idx) => {
      const rec = result[entry.cableId];
      if (!rec) return;
      if (entry.end === 'from') {
        rec.fromHorizSlot = idx;
        rec.fromHorizCount = count;
      } else {
        rec.toHorizSlot = idx;
        rec.toHorizCount = count;
      }
    });
  }

  return result;
}

/**
 * Compact 2D bundle offset inside a vertical cable trunk with strict center-to-center spacing
 * larger than the outer jacket diameter so cables sit cleanly side-by-side without merging.
 */
function getBundleOffset(
  slotInLoom: number,
  cableType: CableConnection['type'],
  widthMm: 600 | 800
): { dx: number; dz: number } {
  if (widthMm === 600) {
    // 600mm compact rack: narrow X gap between 19" rail (0.241m) and corner post (0.256m) ->
    // stack cables cleanly in Z depth with tight 2-column X offset so nothing clips posts or rails
    const pitchZ = cableType === 'power' ? 0.0092 : cableType === 'fiber' ? 0.0056 : 0.0072;
    const col = slotInLoom % 2;
    const row = Math.floor(slotInLoom / 2);
    return {
      dx: (col - 0.5) * 0.005,
      dz: row * pitchZ,
    };
  }
  const pitchX = cableType === 'power' ? 0.0098 : cableType === 'fiber' ? 0.006 : 0.0076;
  const pitchZ = cableType === 'power' ? 0.0096 : cableType === 'fiber' ? 0.006 : 0.0076;
  const cols = 4;
  const col = slotInLoom % cols;
  const row = Math.floor(slotInLoom / cols);
  return {
    dx: (col - (cols - 1) / 2) * pitchX,
    dz: (row - 0.5) * pitchZ,
  };
}

/**
 * Computes centered vertical (Y) and stepped depth (Z) ribbon offsets for cables traveling
 * horizontally along the same unit so parallel wires sit distinctly side-by-side
 * while staying strictly inside their own U height (never clipping adjacent units).
 */
function getHorizontalRibbonOffset(
  slot: number,
  count: number,
  cableType: CableConnection['type']
): { dy: number; dzStep: number } {
  if (count <= 1) return { dy: 0, dzStep: 0 };
  const pitchY = cableType === 'power' ? 0.0086 : cableType === 'fiber' ? 0.0054 : 0.007;
  const maxRows = 3; // Keeps vertical ribbon within +-9mm (strictly inside 1U +-21mm height!)
  const row = slot % maxRows;
  const rowsUsed = Math.min(count, maxRows);
  const dy = (row - (rowsUsed - 1) / 2) * pitchY;
  const layer = Math.floor(slot / maxRows);
  const dzStep = slot * 0.0036 + layer * (pitchY * 1.15);
  return { dy, dzStep };
}

/**
 * Builds a datacenter-grade TIA-942 physical 3D cable path:
 * - Power (right vertical loom) separated from Data/Fiber (left vertical loom).
 * - Parallel cables sharing a unit or vertical channel are combed into distinct side-by-side lanes.
 * - Routes nearby front patch cords through installed 1U horizontal cable organizers.
 * - Zero collisions with walls, doors, corner posts, or device chassis.
 */
export function buildCableCurve(
  from: PortWorldTransform,
  to: PortWorldTransform,
  rack: RackConfig,
  devices: PlacedDevice[],
  cable: Pick<CableConnection, 'type' | 'sag' | 'route' | 'entry'>,
  slotsOrIndex: number | CableSlotAssignment = 0
): THREE.Curve<THREE.Vector3> {
  const slots: CableSlotAssignment =
    typeof slotsOrIndex === 'number'
      ? {
          loomSlot: slotsOrIndex,
          fromHorizSlot: 0,
          fromHorizCount: 1,
          toHorizSlot: 0,
          toHorizCount: 1,
        }
      : slotsOrIndex;

  const depth = getRackDepthMeters(rack.depthMm);
  const rackW = getRackWidthMeters(rack.widthMm);
  const totalH = getRackTotalHeight(rack.units);
  const interiorBottom = getInteriorBottomY();
  const minSafeZ = -(depth / 2 - 0.02);
  const maxSafeZ = depth / 2 - 0.02;
  const frontRailZ = getFrontRailZ(rack.depthMm);
  const rearRailZ = getRearRailZ(rack.depthMm);

  const obstacles = getDeviceObstacles(devices, rack);
  const resolvedSide = resolveCableSide(cable, rack, from.position.x, to.position.x);
  const bundle = getBundleOffset(slots.loomSlot, cable.type, rack.widthMm);
  const fromRibbon = getHorizontalRibbonOffset(
    slots.fromHorizSlot,
    slots.fromHorizCount,
    cable.type
  );
  const toRibbon = getHorizontalRibbonOffset(
    slots.toHorizSlot,
    slots.toHorizCount,
    cable.type
  );

  // CASE 0: External floor-side Tower UPS or roof-mounted device ->
  // Route STRICTLY through Top or Bottom rear brush cable-entry grommets and into the obstacle-free side channel!
  // Never pierces the rear door/wall, side panels, or internal equipment chassis.
  const isExternalA =
    Math.abs(from.position.x) > rackW / 2 + 0.02 || from.position.y > totalH + 0.005;
  const isExternalB =
    Math.abs(to.position.x) > rackW / 2 + 0.02 || to.position.y > totalH + 0.005;

  if (isExternalA || isExternalB) {
    // Both ends external: route cleanly outside the cabinet perimeter
    if (isExternalA && isExternalB) {
      const p0 = from.position.clone();
      const pEnd = to.position.clone();
      const p1 = p0.clone().addScaledVector(from.normal, 0.035);
      const pPre = pEnd.clone().addScaledVector(to.normal, 0.035);
      const rearExtZ = -(depth / 2 + 0.055 + (slots.loomSlot % 5) * 0.011);
      const runY =
        p0.y > totalH || pEnd.y > totalH
          ? totalH + 0.025 + (slots.loomSlot % 4) * 0.008
          : 0.018 + (slots.loomSlot % 4) * 0.009;
      return buildRoundedPolylineCurve(
        [
          p0,
          p1,
          new THREE.Vector3(p1.x, p1.y, rearExtZ),
          new THREE.Vector3(p1.x, runY, rearExtZ),
          new THREE.Vector3(pPre.x, runY, rearExtZ),
          new THREE.Vector3(pPre.x, pPre.y, rearExtZ),
          pPre,
          pEnd,
        ],
        0.025
      );
    }

    // Exactly one end is external (ext), one end is inside the cabinet (inner)
    const ext = isExternalA ? from : to;
    const inner = isExternalA ? to : from;
    const innerRibbon = isExternalA ? toRibbon : fromRibbon;

    const extP0 = ext.position.clone();
    const extP1 = extP0.clone().addScaledVector(ext.normal, 0.032);
    const innerP0 = inner.position.clone();
    const innerP1 = clampInsideCabinet(
      innerP0.clone().addScaledVector(inner.normal, 0.022),
      rack
    );

    const isExtOnRoof = extP0.y >= totalH - 0.02;
    const useTopGrommet =
      cable.entry === 'top'
        ? true
        : cable.entry === 'bottom'
          ? false
          : isExtOnRoof; // auto: roof devices enter via top grommet, floor UPS enters via bottom grommet

    // Pick vertical side channel (-1 left or +1 right)
    const side: -1 | 1 =
      resolvedSide === 'direct'
        ? extP0.x < 0
          ? -1
          : 1
        : resolvedSide;

    // Exact physical brush grommet opening coordinates (matching RackFrame.tsx!)
    // Spread cables side-by-side inside the 144mm x 48mm brush grommet slot
    const grommetSlotX = ((slots.loomSlot % 5) - 2) * 0.012;
    const grommetSlotZ = ((Math.floor(slots.loomSlot / 5) % 3) - 1) * 0.009;
    const grommetX = side * (rackW * 0.22) + grommetSlotX;
    const grommetZ = -depth / 2 + 0.095 + grommetSlotZ;

    // Obstacle-free side vertical channel inside the cabinet
    const channelX =
      getVerticalChannelCenterX(rack.widthMm, side) +
      bundle.dx * (rack.widthMm === 800 ? 1 : 0.45);
    const rearLoomZ = Math.max(
      minSafeZ,
      rearRailZ - 0.026 - Math.abs(bundle.dz) * 0.55
    );
    const frontPlaneZ = Math.min(maxSafeZ, frontRailZ + 0.028 + innerRibbon.dzStep);

    const pts: THREE.Vector3[] = [extP0, extP1];

    // 1. Exterior leg from external device strictly OUTSIDE walls to Top or Bottom brush grommet
    const rearExtZ = -(depth / 2 + 0.048 + (slots.loomSlot % 5) * 0.01);
    const insideEntryY = useTopGrommet
      ? totalH - FRAME_THICKNESS - 0.014
      : interiorBottom + 0.016;

    if (useTopGrommet) {
      const roofRunY = totalH + 0.022 + (slots.loomSlot % 4) * 0.008;
      if (isExtOnRoof) {
        // Stay cleanly over the roof straight into the rear top brush grommet
        pts.push(new THREE.Vector3(extP1.x, roofRunY, extP1.z));
        pts.push(new THREE.Vector3(grommetX, roofRunY, extP1.z));
        pts.push(new THREE.Vector3(grommetX, roofRunY, grommetZ));
      } else {
        // Floor-side device routed to TOP grommet: go behind cabinet outside, rise vertically outside rear, cross roof into grommet
        const extOutX =
          Math.abs(extP1.x) > rackW / 2 + 0.03
            ? extP1.x
            : (extP1.x >= 0 ? 1 : -1) * (rackW / 2 + 0.05);
        pts.push(new THREE.Vector3(extOutX, extP1.y, rearExtZ));
        pts.push(new THREE.Vector3(extOutX, roofRunY, rearExtZ));
        pts.push(new THREE.Vector3(grommetX, roofRunY, rearExtZ));
        pts.push(new THREE.Vector3(grommetX, roofRunY, grommetZ));
      }
      // Drop vertically through top brush grommet into cabinet interior
      pts.push(new THREE.Vector3(grommetX, insideEntryY, grommetZ));
    } else {
      // Bottom cable entry: drop to floor outside cabinet, slide under plinth/floor gap, rise vertically through bottom grommet
      const floorRunY = 0.016 + (slots.loomSlot % 4) * 0.008;
      if (isExtOnRoof) {
        // Roof device forced to bottom entry: go off rear edge of roof, drop outside rear to floor, enter bottom grommet
        pts.push(new THREE.Vector3(extP1.x, totalH + 0.02, rearExtZ));
        pts.push(new THREE.Vector3(grommetX, totalH + 0.02, rearExtZ));
        pts.push(new THREE.Vector3(grommetX, floorRunY, rearExtZ));
      } else {
        pts.push(new THREE.Vector3(extP1.x, extP1.y, rearExtZ));
        pts.push(new THREE.Vector3(extP1.x, floorRunY, rearExtZ));
        pts.push(new THREE.Vector3(grommetX, floorRunY, rearExtZ));
      }
      pts.push(new THREE.Vector3(grommetX, floorRunY, grommetZ));
      // Rise vertically through bottom brush grommet into cabinet interior
      pts.push(new THREE.Vector3(grommetX, insideEntryY, grommetZ));
    }

    // 2. Interior leg: strictly inside the obstacle-free side vertical channel -> target port
    const innerOrgY = findNearestOrganizerForPort(innerP0.y, inner.worldFace, devices);
    const innerTrackY = THREE.MathUtils.clamp(
      innerOrgY !== null
        ? innerOrgY + THREE.MathUtils.clamp(innerRibbon.dy, -0.01, 0.01)
        : innerP1.y + innerRibbon.dy,
      interiorBottom + 0.01,
      totalH - FRAME_THICKNESS - 0.01
    );

    pts.push(clampInsideCabinet(new THREE.Vector3(grommetX, insideEntryY, rearLoomZ), rack));
    pts.push(clampInsideCabinet(new THREE.Vector3(channelX, insideEntryY, rearLoomZ), rack));
    pts.push(clampInsideCabinet(new THREE.Vector3(channelX, innerTrackY, rearLoomZ), rack));

    if (inner.worldFace === 'rear') {
      const innerTrackZ = Math.max(minSafeZ, innerP1.z - 0.012 - innerRibbon.dzStep);
      pts.push(clampInsideCabinet(new THREE.Vector3(channelX, innerTrackY, innerTrackZ), rack));
      pts.push(clampInsideCabinet(new THREE.Vector3(innerP1.x, innerTrackY, innerTrackZ), rack));
      pts.push(clampInsideCabinet(new THREE.Vector3(innerP1.x, innerP1.y, innerTrackZ), rack));
    } else {
      // Pass from rear to front strictly inside the obstacle-free side channel!
      pts.push(clampInsideCabinet(new THREE.Vector3(channelX, innerTrackY, frontPlaneZ), rack));
      pts.push(clampInsideCabinet(new THREE.Vector3(innerP1.x, innerTrackY, frontPlaneZ), rack));
      pts.push(clampInsideCabinet(new THREE.Vector3(innerP1.x, innerP1.y, frontPlaneZ), rack));
    }

    pts.push(innerP1, innerP0);

    if (!isExternalA) {
      pts.reverse();
    }
    return buildRoundedPolylineCurve(pts, 0.02);
  }
  const bendRadius = cable.type === 'fiber' ? 0.026 : cable.type === 'power' ? 0.024 : 0.02;

  const p0 = from.position.clone();
  const pEnd = to.position.clone();
  const leadOut = 0.022;
  const p1 = clampInsideCabinet(p0.clone().addScaledVector(from.normal, leadOut), rack);
  const pPreEnd = clampInsideCabinet(pEnd.clone().addScaledVector(to.normal, leadOut), rack);

  const dy = Math.abs(p0.y - pEnd.y);
  const dx = Math.abs(p0.x - pEnd.x);

  // =========================================================================
  // CASE 1: FRONT-TO-FRONT (Patch panels, Switches, ODF, Routers)
  // =========================================================================
  if (from.worldFace === 'front' && to.worldFace === 'front') {
    const orgY = findHorizontalOrganizerY(p0.y, pEnd.y, devices);
    const ringCenterZ = Math.min(maxSafeZ, frontRailZ + 0.026);
    const ringLaneY = THREE.MathUtils.clamp(fromRibbon.dy, -0.011, 0.011);
    const ringLaneZ = THREE.MathUtils.clamp(bundle.dz * 0.75, -0.012, 0.012);

    // 1A. Short adjacent patch passing through a 1U Horizontal Cable Organizer!
    if (orgY !== null && dy <= U_HEIGHT * 3.5 && resolvedSide !== 'direct') {
      const orgZ = Math.min(maxSafeZ, ringCenterZ + ringLaneZ);
      const trackY = orgY + ringLaneY;
      const waypoints = [
        p0,
        p1,
        new THREE.Vector3(p1.x, p1.y, orgZ),
        new THREE.Vector3(p1.x, trackY, orgZ),
        new THREE.Vector3(pPreEnd.x, trackY, orgZ),
        new THREE.Vector3(pPreEnd.x, pPreEnd.y, orgZ),
        pPreEnd,
        pEnd,
      ];
      return buildRoundedPolylineCurve(
        waypoints.map((pt, i) =>
          i === 0 || i === waypoints.length - 1 ? pt : clampInsideCabinet(pt, rack)
        ),
        0.014
      );
    }

    // 1B. Direct short jump (without organizer, or explicitly 'direct' mode)
    if (resolvedSide === 'direct' || (dy <= U_HEIGHT * 2.4 && dx < 0.16)) {
      const mid = p1.clone().lerp(pPreEnd, 0.5);
      mid.z = Math.min(maxSafeZ, Math.max(p1.z, pPreEnd.z) + 0.018 + cable.sag * 0.08 + fromRibbon.dzStep);
      mid.y -= 0.008 + cable.sag * 0.09;
      return new THREE.CatmullRomCurve3(
        [p0, p1, clampInsideCabinet(mid, rack), pPreEnd, pEnd],
        false,
        'catmullrom',
        0.45
      );
    }

    // 1C. Structured TIA-942 Front Loom
    const side = resolvedSide;
    const channelX = getVerticalChannelCenterX(rack.widthMm, side) + bundle.dx;
    const fromOrgY = findNearestOrganizerForPort(p0.y, 'front', devices);
    const toOrgY = findNearestOrganizerForPort(pEnd.y, 'front', devices);

    const exitY = fromOrgY !== null ? fromOrgY + ringLaneY : p1.y + fromRibbon.dy;
    const entryY = toOrgY !== null ? toOrgY + ringLaneY : pPreEnd.y + toRibbon.dy;
    const exitZ =
      fromOrgY !== null
        ? Math.min(maxSafeZ, ringCenterZ + ringLaneZ)
        : Math.min(maxSafeZ, frontRailZ + 0.028 + fromRibbon.dzStep);
    const entryZ =
      toOrgY !== null
        ? Math.min(maxSafeZ, ringCenterZ + ringLaneZ)
        : Math.min(maxSafeZ, frontRailZ + 0.028 + toRibbon.dzStep);
    const loomZ = Math.min(maxSafeZ, Math.max(exitZ, entryZ, frontRailZ + 0.03 + bundle.dz * 0.5));

    const waypoints: THREE.Vector3[] = [
      p0,
      p1,
      new THREE.Vector3(p1.x, exitY, exitZ),
      new THREE.Vector3(channelX, exitY, exitZ),
      new THREE.Vector3(channelX, exitY, loomZ),
      new THREE.Vector3(channelX, entryY, loomZ),
      new THREE.Vector3(channelX, entryY, entryZ),
      new THREE.Vector3(pPreEnd.x, entryY, entryZ),
      pPreEnd,
      pEnd,
    ];
    return buildRoundedPolylineCurve(
      waypoints.map((pt, i) =>
        i === 0 || i === waypoints.length - 1 ? pt : clampInsideCabinet(pt, rack)
      ),
      0.015
    );
  }

  // =========================================================================
  // CASE 2: REAR-TO-REAR (Power UPS -> PDU -> PSU, Rear Server LAN)
  // =========================================================================
  if (from.worldFace === 'rear' && to.worldFace === 'rear') {
    const clearZ = findClearRearZ(p0.y, pEnd.y, p1.z, pPreEnd.z, obstacles, minSafeZ);

    // 2A. Explicit 'direct' mode ONLY (never auto-shortcut across chassis of different depths!)
    if (resolvedSide === 'direct') {
      const planeZ = Math.max(minSafeZ, clearZ - fromRibbon.dzStep);
      const trackX = p1.x + bundle.dx * 0.5;
      const p1Back = new THREE.Vector3(p1.x, p1.y, Math.min(p1.z, planeZ));
      const pEndBack = new THREE.Vector3(pPreEnd.x, pPreEnd.y, Math.min(pPreEnd.z, planeZ));
      const waypoints: THREE.Vector3[] = [
        p0,
        p1,
        p1Back,
        new THREE.Vector3(trackX, p1.y + fromRibbon.dy, planeZ),
        new THREE.Vector3(trackX, pPreEnd.y + toRibbon.dy, planeZ),
        pEndBack,
        pPreEnd,
        pEnd,
      ];
      return buildRoundedPolylineCurve(
        waypoints.map((pt, i) =>
          i === 0 || i === waypoints.length - 1 ? pt : clampInsideCabinet(pt, rack)
        ),
        bendRadius
      );
    }

    // 2B. Collision-free TIA-942 Rear Loom:
    // Each port exits strictly into the empty space immediately behind its own device (p.z - 0.024),
    // routes horizontally at its own U-level directly to the obstacle-free side channel (channelX),
    // travels in depth & vertically ONLY inside channelX (where zero 19" chassis exist!),
    // then enters the target port strictly from behind the target device.
    // This mathematically prevents piercing any intermediate deep server or same-U rear PDU!
    const side = resolvedSide;
    const channelX = getVerticalChannelCenterX(rack.widthMm, side) + bundle.dx;

    const fromRearOrgY = findNearestOrganizerForPort(p0.y, 'rear', devices);
    const toRearOrgY = findNearestOrganizerForPort(pEnd.y, 'rear', devices);
    const rearRingLaneY = THREE.MathUtils.clamp(fromRibbon.dy, -0.01, 0.01);
    const rearRingLaneZ = THREE.MathUtils.clamp(bundle.dz * 0.7, -0.011, 0.011);

    // Exit directly behind each port's own device (never jumping behind an unrelated same-U rear PDU!)
    const fromPortClearZ = Math.max(minSafeZ, p1.z - 0.01 - fromRibbon.dzStep);
    const toPortClearZ = Math.max(minSafeZ, pPreEnd.z - 0.01 - toRibbon.dzStep);

    const fromTrackY = fromRearOrgY !== null ? fromRearOrgY + rearRingLaneY : p1.y + fromRibbon.dy;
    const toTrackY = toRearOrgY !== null ? toRearOrgY + rearRingLaneY : pPreEnd.y + toRibbon.dy;
    const fromTrackZ =
      fromRearOrgY !== null
        ? Math.max(minSafeZ, Math.min(fromPortClearZ, rearRailZ - 0.026 - rearRingLaneZ))
        : fromPortClearZ;
    const toTrackZ =
      toRearOrgY !== null
        ? Math.max(minSafeZ, Math.min(toPortClearZ, rearRailZ - 0.026 - rearRingLaneZ))
        : toPortClearZ;

    // Vertical travel Z inside the obstacle-free side channel
    const rearLoomZ = Math.max(
      minSafeZ,
      Math.min(rearRailZ - 0.026, fromTrackZ, toTrackZ) - Math.abs(bundle.dz) * 0.6
    );

    const waypoints: THREE.Vector3[] = [
      p0,
      p1,
      new THREE.Vector3(p1.x, fromTrackY, fromTrackZ),
      new THREE.Vector3(channelX, fromTrackY, fromTrackZ),
      new THREE.Vector3(channelX, fromTrackY, rearLoomZ),
      new THREE.Vector3(channelX, toTrackY, rearLoomZ),
      new THREE.Vector3(channelX, toTrackY, toTrackZ),
      new THREE.Vector3(pPreEnd.x, toTrackY, toTrackZ),
      pPreEnd,
      pEnd,
    ];

    return buildRoundedPolylineCurve(
      waypoints.map((pt, i) =>
        i === 0 || i === waypoints.length - 1 ? pt : clampInsideCabinet(pt, rack)
      ),
      0.016
    );
  }

  // =========================================================================
  // CASE 3: FRONT-TO-REAR (e.g. Front Switch port -> Rear Server LAN port)
  // =========================================================================
  const side: -1 | 1 =
    resolvedSide === 'direct' ? (p0.x + pEnd.x >= 0 ? 1 : -1) : resolvedSide;

  const isFromFront = from.worldFace === 'front';
  const frontP0 = isFromFront ? p0 : pEnd;
  const frontP1 = isFromFront ? p1 : pPreEnd;
  const rearP0 = isFromFront ? pEnd : p0;
  const rearP1 = isFromFront ? pPreEnd : p1;
  const frontRibbon = isFromFront ? fromRibbon : toRibbon;
  const rearRibbon = isFromFront ? toRibbon : fromRibbon;

  const passX =
    getVerticalChannelCenterX(rack.widthMm, side) +
    bundle.dx * (rack.widthMm === 800 ? 1 : 0.45);

  const frontOrgY = findNearestOrganizerForPort(frontP0.y, 'front', devices);
  const rearOrgY = findNearestOrganizerForPort(rearP0.y, 'rear', devices);
  const frontRingLaneY = THREE.MathUtils.clamp(frontRibbon.dy, -0.011, 0.011);
  const rearRingLaneY = THREE.MathUtils.clamp(rearRibbon.dy, -0.011, 0.011);
  const ringLaneZ = THREE.MathUtils.clamp(bundle.dz * 0.75, -0.012, 0.012);

  const frontTrackY = frontOrgY !== null ? frontOrgY + frontRingLaneY : frontP1.y + frontRibbon.dy;
  const frontPlaneZ =
    frontOrgY !== null
      ? Math.min(maxSafeZ, frontRailZ + 0.026 + ringLaneZ)
      : Math.min(maxSafeZ, frontRailZ + 0.028 + frontRibbon.dzStep);

  const rearExitBaseZ = Math.max(minSafeZ, rearP1.z - 0.01);
  const rearTrackY = rearOrgY !== null ? rearOrgY + rearRingLaneY : rearP1.y + rearRibbon.dy;
  const rearTrackZ =
    rearOrgY !== null
      ? Math.max(minSafeZ, rearRailZ - 0.026 - ringLaneZ)
      : Math.max(minSafeZ, rearExitBaseZ - rearRibbon.dzStep);
  const rearLoomZ = Math.max(
    minSafeZ,
    Math.min(rearRailZ - 0.026, rearTrackZ) - Math.abs(bundle.dz) * 0.5
  );

  // Clean 90-degree path: exit port -> through organizer horizontally to side channel passX ->
  // run front-to-back inside side channel -> travel vertically in rear channel -> enter rear port
  const frontToRearPoints: THREE.Vector3[] = [
    frontP0,
    frontP1,
    new THREE.Vector3(frontP1.x, frontTrackY, frontPlaneZ),
    new THREE.Vector3(passX, frontTrackY, frontPlaneZ),
    new THREE.Vector3(passX, frontTrackY, rearLoomZ),
    new THREE.Vector3(passX, rearTrackY, rearLoomZ),
    new THREE.Vector3(passX, rearTrackY, rearTrackZ),
    new THREE.Vector3(rearP1.x, rearTrackY, rearTrackZ),
    new THREE.Vector3(rearP1.x, rearP1.y, rearTrackZ),
    rearP1,
    rearP0,
  ];

  if (!isFromFront) {
    frontToRearPoints.reverse();
  }

  return buildRoundedPolylineCurve(
    frontToRearPoints.map((pt, i) =>
      i === 0 || i === frontToRearPoints.length - 1 ? pt : clampInsideCabinet(pt, rack)
    ),
    0.016
  );
}

/** Approximate physical patch cord length in meters for the cable schedule CSV */
export function estimateCableLengthMeters(curve: THREE.Curve<THREE.Vector3>): number {
  const raw = curve.getLength();
  if (raw <= 0.25) return 0.3;
  if (raw <= 0.5) return 0.5;
  if (raw <= 1.0) return 1.0;
  if (raw <= 1.5) return 1.5;
  if (raw <= 2.0) return 2.0;
  return Math.ceil(raw * 2) / 2;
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
