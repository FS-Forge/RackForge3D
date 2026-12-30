import React, { useEffect, useMemo, useState } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import { PlacedDevice, RackIncomingLine } from '../types/rack';
import {
  CHASSIS_WIDTH,
  getDeviceWorldCenter,
  getInteriorBottomY,
  getRackDepthMeters,
  getRackTotalHeight,
  getRackWidthMeters,
  PANEL_WIDTH,
} from '../utils/geometry';
import { isPatchPanelTemplate, resolveLiveTrunkLineColor } from '../utils/patchPanelLogic';

interface BundleWireMeshProps {
  points: THREE.Vector3[];
  color: string;
  radius: number;
  isSelected: boolean;
  isPending: boolean;
  onClick: () => void;
}

const BundleWireMesh: React.FC<BundleWireMeshProps> = React.memo(
  ({ points, color, radius, isSelected, isPending, onClick }) => {
    const [hovered, setHovered] = useState(false);

    const geometry = useMemo(() => {
      if (points.length < 2) return null;
      // Centripetal Catmull-Rom prevents overshoots/kinks when mixing long & short cable segments
      const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
      return new THREE.TubeGeometry(curve, Math.min(56, Math.max(20, points.length * 8)), radius, 7, false);
    }, [points, radius]);

    useEffect(() => {
      return () => {
        geometry?.dispose();
      };
    }, [geometry]);

    if (!geometry) return null;

    return (
      <mesh
        geometry={geometry}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
          document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <meshStandardMaterial
          color={isPending ? '#f59e0b' : isSelected ? '#ffffff' : color}
          roughness={0.38}
          metalness={0.08}
          emissive={isPending ? '#f59e0b' : isSelected || hovered ? color : '#000000'}
          emissiveIntensity={isPending ? 0.85 : isSelected ? 0.65 : hovered ? 0.45 : 0}
        />
      </mesh>
    );
  }
);

/** Black Velcro strap ring dressing a UTP/fiber bundle neatly without crushing jackets */
const VelcroStrapRing: React.FC<{
  position: [number, number, number];
  rotation?: [number, number, number];
  radiusX: number;
  radiusZ?: number;
}> = ({ position, rotation = [0, 0, 0], radiusX, radiusZ }) => {
  const rx = Math.max(0.008, radiusX);
  const rz = Math.max(0.008, radiusZ ?? radiusX);
  return (
    <mesh position={position} rotation={rotation} scale={[1, 1, rz / rx]}>
      <cylinderGeometry args={[rx, rx, 0.014, 14]} />
      <meshStandardMaterial color="#0f172a" roughness={0.88} metalness={0.05} />
    </mesh>
  );
};

/**
 * Renders the physical 3D incoming structured cabling trunk bundle from the 2D floorplan:
 * 1) Terminated cables: dressed down left/right rear vertical channels with Velcro straps,
 *    sweeping smoothly onto each Patch Panel's Rear Support Bar and fanning out ("herringbone")
 *    into individual 110 IDC blocks / ODF PG glands.
 * 2) Unterminated cables: hanging neatly in a bundled tail from the roof/bottom grommet,
 *    clickable directly in 3D to start 1-click punch-down termination!
 */
export const IncomingTrunkBundle: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const selectedIncomingLineId = useRackStore((s) => s.selectedIncomingLineId);
  const pendingIncomingLineId = useRackStore((s) => s.pendingIncomingLineId);
  const openIncomingLineDialog = useRackStore((s) => s.openIncomingLineDialog);
  const selectIncomingLine = useRackStore((s) => s.selectIncomingLine);
  const autoBuildPatchPanelsFromIncoming = useRackStore(
    (s) => s.autoBuildPatchPanelsFromIncoming
  );
  const readOnly = useRackStore((s) => s.readOnly);
  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);

  if (!rack.showCables || incomingLines.length === 0) return null;

  const rackW = getRackWidthMeters(rack.widthMm);
  const rackD = getRackDepthMeters(rack.depthMm);
  const rackH = getRackTotalHeight(rack.units);
  const bottomY = getInteriorBottomY() + 0.012;
  const topY = rackH - 0.02;

  // Rear vertical channel X inside cabinet frame (outside 19" equipment width, inside walls)
  const channelAbsX = Math.min(rackW / 2 - 0.036, Math.max(PANEL_WIDTH / 2 + 0.022, CHASSIS_WIDTH / 2 + 0.032));
  const rearSpineZ = -rackD / 2 + 0.12;

  const deviceMap = new Map<string, PlacedDevice>(devices.map((d) => [d.instanceId, d]));

  const unterminated: RackIncomingLine[] = [];
  const terminatedByPanel = new Map<
    string,
    Array<{ line: RackIncomingLine; panel: PlacedDevice; portX: number; portY: number; isFrontMount: boolean }>
  >();

  for (const ln of incomingLines) {
    if (ln.patchPanelId && ln.patchPortId) {
      const panel = deviceMap.get(ln.patchPanelId);
      const tpl = panel ? resolveDeviceTemplate(panel) : null;
      const port = tpl?.ports.find((p) => p.id === ln.patchPortId);
      if (panel && tpl && port && isPatchPanelTemplate(tpl)) {
        const list = terminatedByPanel.get(panel.instanceId) ?? [];
        list.push({
          line: ln,
          panel,
          portX: port.x,
          portY: port.y,
          isFrontMount: panel.mountSide !== 'rear',
        });
        terminatedByPanel.set(panel.instanceId, list);
        continue;
      }
    }
    unterminated.push(ln);
  }

  // Collect vertical spine bounds on left/right so Velcro straps wrap around real trunk spans
  const leftYs: number[] = [];
  const rightYs: number[] = [];

  const renderedTerminated: React.ReactNode[] = [];
  const renderedStraps: React.ReactNode[] = [];

  for (const [panelId, entries] of terminatedByPanel.entries()) {
    const panel = deviceMap.get(panelId)!;
    const tpl = resolveDeviceTemplate(panel)!;
    const center = getDeviceWorldCenter(panel, tpl, rack, devices);
    const halfDepth = tpl.depthMm / 2000;
    const isRearMount = panel.mountSide === 'rear';
    const bundleSide = panel.patchBundleSide ?? 'split';

    // World Z of IDC block & Rear Support Bar behind this patch panel (matching DeviceMesh.tsx exactly)
    const forwardSign = isRearMount ? -1 : 1; // direction from rear bar toward IDC block
    const idcWorldZ = isRearMount
      ? center.z - (halfDepth - 0.043)
      : center.z + (tpl.visualStyle === 'patch-panel' ? halfDepth - 0.043 : -halfDepth + 0.004);
    const barWorldZ = isRearMount
      ? center.z + (halfDepth - 0.006)
      : center.z - (halfDepth - 0.006);
    const approachZ = isRearMount
      ? Math.max(barWorldZ + 0.032, rearSpineZ)
      : Math.min(barWorldZ - 0.032, rearSpineZ);

    // Split entries by physical port row (48p has upper/lower rows with their own steel bar) & left/right side
    const rowBuckets = new Map<string, { left: typeof entries; right: typeof entries; rowY: number }>();
    for (const item of entries) {
      const worldPortX = isRearMount ? -item.portX : item.portX;
      const rowKey = String(Math.round(item.portY * 100));
      let bucket = rowBuckets.get(rowKey);
      if (!bucket) {
        bucket = { left: [], right: [], rowY: center.y + item.portY };
        rowBuckets.set(rowKey, bucket);
      }
      if (bundleSide === 'left') bucket.left.push(item);
      else if (bundleSide === 'right') bucket.right.push(item);
      else if (worldPortX <= 0) bucket.left.push(item);
      else bucket.right.push(item);
    }

    const CABLE_R = 0.0022; // 4.4mm visual OD (crisp Cat6 proportion)
    const PITCH_Z = 0.0049; // > 2*CABLE_R so adjacent cables NEVER clip each other
    const PITCH_Y = 0.0048;

    const buildSideWires = (
      sideList: typeof entries,
      sideSign: -1 | 1,
      rowY: number,
      rowKey: string
    ) => {
      if (sideList.length === 0) return;
      const chX = sideSign * channelAbsX;
      const turnX = sideSign * (CHASSIS_WIDTH / 2 + 0.006);

      // Strict nearest-to-entry -> farthest-from-entry sort along X (works for split, left, AND right!)
      // Keep split-A right before split-B when sharing a cable jacket
      const orderedSide = [...sideList].sort((a, b) => {
        const ax = isRearMount ? -a.portX : a.portX;
        const bx = isRearMount ? -b.portX : b.portX;
        const distA = Math.abs(ax - turnX);
        const distB = Math.abs(bx - turnX);
        if (Math.abs(distA - distB) > 0.001) return distA - distB;
        const aIsB = a.line.splitMode === 'split-B' ? 1 : 0;
        const bIsB = b.line.splitMode === 'split-B' ? 1 : 0;
        return aIsB - bIsB;
      });

      // True datacenter herringbone packing: stack 2-high (or 3-high for >14 cables) while stepping
      // monotonically backward in Z as ports get farther from entry -> ZERO lattice/crossings!
      const stackHeight = orderedSide.length > 14 ? 3 : 2;
      const splitBranchPoint = new Map<string, THREE.Vector3>();
      let maxTierUsed = 0;
      let maxColZUsed = 0;

      orderedSide.forEach((item, idx) => {
        const entrySide = item.line.entrySide ?? rack.trunkEntrySide ?? 'top';
        const entryY = entrySide === 'bottom' ? bottomY : topY;
        const worldPortX = isRearMount ? -item.portX : item.portX;
        const worldPortY = center.y + item.portY;
        const liveColor = resolveLiveTrunkLineColor(
          item.line,
          cablePalette,
          customFloorplanDevices
        );

        // Monotonic Z column ensures farther cables ALWAYS ride behind already-branched cables (no grid!)
        const colZ = Math.floor(idx / stackHeight);
        const tierY = idx % stackHeight;
        if (tierY > maxTierUsed) maxTierUsed = tierY;
        if (colZ > maxColZUsed) maxColZUsed = colZ;

        // Steel bar top is at (rowY - 0.003), loops top at (rowY + 0.001) -> rest cleanly on top at +0.0042!
        const laneY = rowY + 0.0042 + tierY * PITCH_Y;
        const laneZ = barWorldZ - forwardSign * (0.002 + colZ * PITCH_Z);

        // Compact non-overlapping vertical trunk grid inside rear side channel
        const chCol = idx % 3;
        const chRow = Math.floor(idx / 3);
        const chOffX = sideSign * ((chCol - 1) * 0.0049);
        const chOffZ = -forwardSign * ((chRow - 1) * 0.0049);

        const isSplit = Boolean(item.line.splitPairGroupId);
        const grpKey = item.line.splitPairGroupId ?? '';
        const existingFork = isSplit ? splitBranchPoint.get(grpKey) : undefined;

        if (isSplit && existingFork) {
          // Channel B (4-wire split tail): forks cleanly from Channel A's collar into its neighboring IDC!
          const ptsB: THREE.Vector3[] = [
            existingFork.clone(),
            new THREE.Vector3(worldPortX, existingFork.y, existingFork.z + forwardSign * 0.009),
            new THREE.Vector3(worldPortX, worldPortY + 0.0025, idcWorldZ - forwardSign * 0.009),
            new THREE.Vector3(worldPortX, worldPortY, idcWorldZ),
          ];
          renderedTerminated.push(
            <BundleWireMesh
              key={`term-ln-${item.line.id}`}
              points={ptsB}
              color={liveColor}
              radius={0.0016}
              isSelected={selectedIncomingLineId === item.line.id}
              isPending={pendingIncomingLineId === item.line.id}
              onClick={() => openIncomingLineDialog(item.line.id)}
            />
          );
          return;
        }

        // Smooth 90° bend from support bar toward IDC block (zero bar clipping & zero reversal loops!)
        const towardEntrySign = Math.sign(turnX - worldPortX) || sideSign;
        const preTurnOffset = Math.min(0.011, Math.abs(turnX - worldPortX) * 0.45);
        const preTurnX = worldPortX + towardEntrySign * preTurnOffset;
        const barCornerPt = new THREE.Vector3(worldPortX, laneY, laneZ + forwardSign * 0.007);
        const idcApproachPt = new THREE.Vector3(
          worldPortX,
          worldPortY + 0.0025,
          idcWorldZ - forwardSign * 0.009
        );

        if (isSplit) {
          splitBranchPoint.set(grpKey, barCornerPt);
          renderedStraps.push(
            <mesh
              key={`split-sleeve-${grpKey}-${panelId}`}
              position={[barCornerPt.x, barCornerPt.y, barCornerPt.z]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.0036, 0.0036, 0.009, 10]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.45} metalness={0.1} />
            </mesh>
          );
        }

        const pts: THREE.Vector3[] = [
          new THREE.Vector3(chX + chOffX, entryY, approachZ + chOffZ),
          new THREE.Vector3(chX + chOffX, laneY, approachZ + chOffZ),
          new THREE.Vector3(turnX, laneY, laneZ),
          new THREE.Vector3(preTurnX, laneY, laneZ),
          barCornerPt,
          idcApproachPt,
          new THREE.Vector3(worldPortX, worldPortY, idcWorldZ),
        ];

        if (sideSign < 0) leftYs.push(entryY, laneY);
        else rightYs.push(entryY, laneY);

        renderedTerminated.push(
          <BundleWireMesh
            key={`term-ln-${item.line.id}`}
            points={pts}
            color={liveColor}
            radius={item.line.medium === 'fiber' ? 0.0018 : isSplit ? 0.002 : CABLE_R}
            isSelected={selectedIncomingLineId === item.line.id}
            isPending={pendingIncomingLineId === item.line.id}
            onClick={() => openIncomingLineDialog(item.line.id)}
          />
        );
      });

      // Place Velcro retention strap cleanly centered around the actual cable stack above the support bar
      if (orderedSide.length >= 2) {
        const barStrapX = sideSign * (CHASSIS_WIDTH * 0.42);
        const strapCenterY = rowY + 0.0042 + (maxTierUsed * PITCH_Y) / 2;
        const strapCenterZ = barWorldZ - forwardSign * (0.002 + (maxColZUsed * PITCH_Z) / 2);
        const halfSpanY = ((maxTierUsed + 1) * PITCH_Y) / 2 + 0.0022;
        const halfSpanZ = ((maxColZUsed + 1) * PITCH_Z) / 2 + 0.0022;
        renderedStraps.push(
          <VelcroStrapRing
            key={`bar-strap-${panelId}-${rowKey}-${sideSign}`}
            position={[barStrapX, strapCenterY, strapCenterZ]}
            rotation={[0, 0, Math.PI / 2]}
            radiusX={Math.max(0.005, halfSpanY)}
            radiusZ={Math.max(0.006, halfSpanZ)}
          />
        );
      }
    };

    for (const [rowKey, bucket] of rowBuckets.entries()) {
      buildSideWires(bucket.left, -1, bucket.rowY, rowKey);
      buildSideWires(bucket.right, 1, bucket.rowY, rowKey);
    }
  }

  // Vertical spine Velcro straps every ~18 cm on left & right trunks
  const addVerticalStraps = (ys: number[], sideSign: -1 | 1) => {
    if (ys.length < 2) return;
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const step = 0.18;
    const count = Math.min(10, Math.max(1, Math.floor((maxY - minY) / step)));
    for (let i = 1; i <= count; i++) {
      const sy = minY + ((maxY - minY) * i) / (count + 1);
      renderedStraps.push(
        <VelcroStrapRing
          key={`vstrap-${sideSign}-${i}`}
          position={[sideSign * channelAbsX, sy, rearSpineZ]}
          radiusX={0.016}
        />
      );
    }
  };
  addVerticalStraps(leftYs, -1);
  addVerticalStraps(rightYs, 1);

  // === Unterminated Hanging Trunk Bundle ("Коса нерасключённых кабелей") ===
  const renderedHanging: React.ReactNode[] = [];
  const defaultEntry = rack.trunkEntrySide ?? 'top';
  const hangEntryY = defaultEntry === 'bottom' ? bottomY : topY;
  const hangEndY =
    defaultEntry === 'bottom'
      ? Math.min(rackH * 0.42, bottomY + 0.42)
      : Math.max(bottomY + 0.25, topY - 0.46);
  const hangX = -channelAbsX + 0.012;
  const hangZ = rearSpineZ + 0.035;

  unterminated.forEach((ln, idx) => {
    const angle = (idx * 2.39996) % (Math.PI * 2);
    const packR = Math.min(0.015, 0.0038 * Math.sqrt(idx + 1));
    const fanSpreadX = ((idx % 6) - 2.5) * 0.0085;
    const fanSpreadZ = Math.floor(idx / 6) * 0.009;
    const tipY = hangEndY + (defaultEntry === 'bottom' ? 1 : -1) * ((idx % 4) * 0.018);

    const pts = [
      new THREE.Vector3(hangX + Math.cos(angle) * packR * 0.6, hangEntryY, hangZ + Math.sin(angle) * packR * 0.6),
      new THREE.Vector3(
        hangX + Math.cos(angle) * packR,
        THREE.MathUtils.lerp(hangEntryY, hangEndY, 0.55),
        hangZ + Math.sin(angle) * packR
      ),
      new THREE.Vector3(
        hangX + fanSpreadX + 0.018,
        tipY,
        hangZ + 0.025 + fanSpreadZ
      ),
    ];

    renderedHanging.push(
      <BundleWireMesh
        key={`hang-ln-${ln.id}`}
        points={pts}
        color={resolveLiveTrunkLineColor(ln, cablePalette, customFloorplanDevices)}
        radius={ln.medium === 'fiber' ? 0.0024 : 0.0032}
        isSelected={selectedIncomingLineId === ln.id}
        isPending={pendingIncomingLineId === ln.id}
        onClick={() => {
          if (readOnly) selectIncomingLine(ln.id);
          else openIncomingLineDialog(ln.id);
        }}
      />
    );
  });

  return (
    <group name="incoming-trunk-bundle">
      {renderedTerminated}
      {renderedStraps}
      {renderedHanging}

      {/* Velcro wrap & clickable floating badge on the unterminated hanging bundle */}
      {unterminated.length > 0 && (
        <group>
          <VelcroStrapRing
            position={[hangX, THREE.MathUtils.lerp(hangEntryY, hangEndY, 0.35), hangZ]}
            radiusX={Math.min(0.018, 0.008 + unterminated.length * 0.0007)}
          />
          <VelcroStrapRing
            position={[hangX, THREE.MathUtils.lerp(hangEntryY, hangEndY, 0.65), hangZ]}
            radiusX={Math.min(0.018, 0.008 + unterminated.length * 0.0007)}
          />
          <Html
            position={[hangX + 0.03, hangEndY, hangZ + 0.05]}
            center
            zIndexRange={[18, 1]}
            style={{ pointerEvents: 'auto' }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!readOnly) {
                  autoBuildPatchPanelsFromIncoming();
                }
              }}
              style={{
                background: '#0f172a',
                color: '#f8fafc',
                border: '1.5px solid #38bdf8',
                borderRadius: 6,
                padding: '3px 8px',
                fontSize: 11,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
              }}
              title="Автоматически установить патч-панели и расшить оставшиеся линии"
            >
              Коса: {unterminated.length} не влезло — Авторасшивка
            </button>
          </Html>
        </group>
      )}
    </group>
  );
};
