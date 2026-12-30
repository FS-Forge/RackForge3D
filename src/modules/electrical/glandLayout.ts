import { DIN_MODULE_WIDTH_MM } from './catalog';
import { EnclosureConfig, OutgoingCable } from './types';

export interface GlandSlotSpec {
  id: string;
  side: 'top' | 'bottom';
  /** 0 = rear row (closer to backplate), 1 = front row (closer to door) */
  row: 0 | 1;
  indexInRow: number;
  /** X position relative to enclosure center (meters) */
  x: number;
  /** Z offset relative to railZ (meters) */
  zOffset: number;
  /** Reserved for incoming feeder cable #1 (Main Grid) */
  reservedForFeed?: boolean;
  /** Reserved for incoming feeder cable #2 (Reserve / Generator for ATS) */
  reservedForReserveFeed?: boolean;
}

const MOD_W = DIN_MODULE_WIDTH_MM / 1000;

/**
 * Generates a realistic 2-row staggered (chessboard) matrix of cable entry knockout glands
 * on both the top wall and bottom wall of the electrical enclosure.
 * Rear row (row 0) sits closer to the backplate; Front row (row 1) sits staggered by half-pitch forward.
 */
export function computeEnclosureGlandSlots(
  enclosure: EnclosureConfig,
  hasReserveFeed = false
): GlandSlotSpec[] {
  const isNku = enclosure.kind === 'industrial-nku';
  const railSpanW = enclosure.modulesPerRail * MOD_W;
  const sidePad = isNku ? 0.082 : 0.062;
  const boxW = railSpanW + sidePad * 2;

  const usableLeft = -boxW / 2 + 0.044;
  const usableRight = boxW / 2 - 0.044;
  const usableSpan = Math.max(0.16, usableRight - usableLeft);

  // Physical pitch between neighboring glands in the same row (~46 mm so flat ВВГнг cables never touch!)
  const minPitch = 0.046;
  const rearCount = Math.max(4, Math.min(14, Math.floor(usableSpan / minPitch) + 1));
  const pitch = usableSpan / Math.max(1, rearCount - 1);
  const frontCount = Math.max(3, rearCount - 1);

  // Both staggered cable entry rows sit cleanly in the 35mm rear wiring cavity BEHIND the DIN rails (railZ = 0.048)
  const zRear = -0.028; // ~7mm off backplate (Z ≈ 0.020)
  const zFront = -0.012; // ~12mm behind DIN rail (Z ≈ 0.036, staggered 16mm forward of rear row)

  const inEntrySide = enclosure.incomingEntrySide ?? 'top';
  const slots: GlandSlotSpec[] = [];

  for (const side of ['top', 'bottom'] as const) {
    // Rear row (row 0)
    for (let i = 0; i < rearCount; i++) {
      const x = usableLeft + i * pitch;
      slots.push({
        id: `${side}-r0-${i}`,
        side,
        row: 0,
        indexInRow: i,
        x,
        zOffset: zRear,
        reservedForFeed: side === inEntrySide && i === 0,
        reservedForReserveFeed: hasReserveFeed && side === inEntrySide && i === 1,
      });
    }
    // Front staggered row (row 1, shifted by +0.5 * pitch)
    for (let i = 0; i < frontCount; i++) {
      const x = usableLeft + (i + 0.5) * pitch;
      slots.push({
        id: `${side}-r1-${i}`,
        side,
        row: 1,
        indexInRow: i,
        x,
        zOffset: zFront,
      });
    }
  }

  return slots;
}

/**
 * Resolves the assigned GlandSlotSpec for each outgoing cable (respecting explicit glandSlotId
 * when free, or assigning the next available staggered slot on its chosen side).
 */
export function mapOutgoingCablesToGlands(
  enclosure: EnclosureConfig,
  cables: OutgoingCable[],
  hasReserveFeed = false
): {
  slots: GlandSlotSpec[];
  cableToSlot: Map<string, GlandSlotSpec>;
  occupiedSlotIds: Set<string>;
  freeTopSlots: GlandSlotSpec[];
  freeBottomSlots: GlandSlotSpec[];
} {
  const slots = computeEnclosureGlandSlots(enclosure, hasReserveFeed);
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const occupiedSlotIds = new Set<string>();
  const cableToSlot = new Map<string, GlandSlotSpec>();

  // Reserve incoming feeder slot(s)
  for (const s of slots) {
    if (s.reservedForFeed || s.reservedForReserveFeed) occupiedSlotIds.add(s.id);
  }

  // First pass: honor explicit glandSlotId if valid and free
  for (const cab of cables) {
    if (cab.glandSlotId) {
      const target = slotById.get(cab.glandSlotId);
      if (target && !occupiedSlotIds.has(target.id) && target.side === cab.exitSide) {
        occupiedSlotIds.add(target.id);
        cableToSlot.set(cab.id, target);
      }
    }
  }

  // Second pass: assign remaining cables sequentially across staggered slots (alternating rows naturally by X!)
  const topAvailable = slots
    .filter((s) => s.side === 'top' && !occupiedSlotIds.has(s.id))
    .sort((a, b) => a.x - b.x);
  const botAvailable = slots
    .filter((s) => s.side === 'bottom' && !occupiedSlotIds.has(s.id))
    .sort((a, b) => a.x - b.x);

  for (const cab of cables) {
    if (cableToSlot.has(cab.id)) continue;
    const pool = cab.exitSide === 'bottom' ? botAvailable : topAvailable;
    const next = pool.shift() ?? (cab.exitSide === 'bottom' ? topAvailable.shift() : botAvailable.shift());
    if (next) {
      occupiedSlotIds.add(next.id);
      cableToSlot.set(cab.id, next);
    }
  }

  const freeTopSlots = slots.filter((s) => s.side === 'top' && !occupiedSlotIds.has(s.id));
  const freeBottomSlots = slots.filter((s) => s.side === 'bottom' && !occupiedSlotIds.has(s.id));

  return { slots, cableToSlot, occupiedSlotIds, freeTopSlots, freeBottomSlots };
}
