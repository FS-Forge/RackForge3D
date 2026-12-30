import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  GizmoHelper,
  GizmoViewport,
  Grid,
  Html,
  Lightformer,
  OrbitControls,
  Text,
} from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { LONG_PRESS_DRAG_MS, LongPressRing } from '../../components/LongPressRing';
import { isLightHexColor, resolveCanvasBgColor } from '../../store/presets';
import { useWorkspacePrefsStore } from '../../store/useWorkspacePrefsStore';
import { useOrbitMouseButtons } from '../../utils/mouseControls';
import { DIN_MODULE_WIDTH_MM, resolveDinTemplate } from './catalog';
import { getDinFaceplateTexture } from './dinTextures';
import { GlandSlotSpec, mapOutgoingCablesToGlands } from './glandLayout';
import { AtsRuntimeState, SimulationState } from './simulatorEngine';
import {
  ConductorMaterial,
  DinTerminalRef,
  DinWire,
  ElectricalPanelEntry,
  EnclosureConfig,
  LedBacklightColor,
  OutgoingCable,
  PhaseId,
  PlacedDinModule,
  WireRole,
} from './types';
import { canPlaceDinModule } from './useElectricalStore';
import {
  BUS_N_ID,
  BUS_PE_ID,
  checkTerminalCompatibility,
  getOutgoingCableId,
  IN_FEED_ID,
  IN_RESERVE_FEED_ID,
  isOutgoingCableRef,
  makeOutgoingCableModuleId,
  panelHasReserveFeed,
  resolveTerminalRole,
  WIRE_ROLE_COLORS,
} from './wireRouting';

export type ElecCameraPreset = 'iso' | 'front' | 'closeup' | 'side';

export interface DinDragDropHandlers {
  onDragOverPoint: (clientX: number, clientY: number, templateId: string) => void;
  onDragLeave: () => void;
  onDropPoint: (clientX: number, clientY: number, templateId: string) => void;
}

interface DinGhostPreview {
  railIndex: number;
  slotM: number;
  widthM: number;
  valid: boolean;
  label: string;
}

interface ElectricalScene3DProps {
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
  outgoingCables: OutgoingCable[];
  editingCableId: string | null;
  selectedModuleId: string | null;
  selectedWireId: string | null;
  movingModuleId?: string | null;
  wiringMode: boolean;
  pendingTerminal: DinTerminalRef | null;
  energizedMap: Map<string, boolean>;
  moduleIssueMap: Map<string, 'error' | 'warning' | 'info'>;
  sim: SimulationState;
  showDoor: boolean;
  doorOpen: boolean;
  showPlastron: boolean;
  showInternalWires: boolean;
  showOutgoingCables: boolean;
  /** Optional set of wire IDs hidden via wire-group eye toggles */
  hiddenWireIds?: Set<string>;
  /** Optional set of wire IDs highlighted via wire-group selection */
  highlightedWireIds?: Set<string>;
  theme: 'dark' | 'light';
  canvasBgColor: string | null;
  cameraPreset: ElecCameraPreset;
  cameraTrigger: number;
  onRegisterDragDrop?: (handlers: DinDragDropHandlers) => void;
  onSelectPanel: (panelId: string) => void;
  onSelectModule: (id: string | null) => void;
  onSelectWire: (id: string | null) => void;
  onOpenWireDialog?: (wireId: string) => void;
  onToggleSwitch: (id: string) => void;
  onTestRcd: (id: string) => void;
  onCycleAtsPosition?: (id: string) => void;
  onToggleAtsMode?: () => void;
  onToggleSmartChannel?: (id: string, chIdx: number) => void;
  onClickTerminal: (ref: DinTerminalRef) => void;
  onOpenCableDialog: (cableId: string) => void;
  onOpenIncomingDialog?: (which: 'main' | 'reserve') => void;
  onAddOutgoingCable: () => void;
  onAddCableAtSlot: (side: 'top' | 'bottom', glandSlotId: string) => void;
  onDropTemplateAt: (templateId: string, railIndex: number, slotM: number) => void;
  onMoveModuleAt: (moduleId: string, railIndex: number, slotM: number) => void;
  onModuleContextMenu?: (moduleId: string, x: number, y: number) => void;
  onCancelMove?: () => void;
}

const MOD_W = DIN_MODULE_WIDTH_MM / 1000; // 0.0175 m (17.5 mm)
const MOD_H = 0.084; // 84 mm standard DIN breaker height
const MOD_D = 0.068; // 68 mm depth from DIN rail
const RAIL_PITCH_Y = 0.144; // 144 mm vertical pitch between DIN rails for clean parallel bundles

interface EnclosureDims {
  isNku: boolean;
  railSpanW: number;
  sidePad: number;
  topPad: number;
  bottomBusSpace: number;
  boxW: number;
  boxH: number;
  boxD: number;
  backWallZ: number;
  railZ: number;
  modZBase: number;
  wireEntryZ: number;
  topRailCenterY: number;
  busBarY: number;
  busBarZ: number;
  busPEX: number;
  busNX: number;
  busHalfW: number;
  leftChannelX: number;
  rightChannelX: number;
}

function computeEnclosureDims(enclosure: EnclosureConfig): EnclosureDims {
  const isNku = enclosure.kind === 'industrial-nku';
  const railSpanW = enclosure.modulesPerRail * MOD_W;
  const sidePad = isNku ? 0.082 : 0.062;
  const topPad = 0.086;
  const bottomBusSpace = 0.128;
  const boxW = railSpanW + sidePad * 2;
  const railsTotalSpan = (enclosure.railsCount - 1) * RAIL_PITCH_Y + MOD_H;
  const boxH = Math.max(0.32, railsTotalSpan + topPad + bottomBusSpace);
  // Deep 152mm enclosure with a dedicated 35mm rear wiring cavity BEHIND the DIN frame!
  const boxD = 0.152;
  const backWallZ = 0.01;
  const railZ = backWallZ + 0.038; // 0.048m -> 35mm clear wiring space between backplate (0.013) and DIN rail (0.048)
  const modZBase = railZ + 0.007;
  const wireEntryZ = modZBase + 0.036;
  const topRailCenterY = boxH / 2 - topPad - MOD_H / 2;
  const busBarY = -boxH / 2 + 0.044;
  const busBarZ = railZ + 0.022;
  // Keep both PE & N busbars cleanly inside the DIN rail span (well clear of outer steel frame uprights!)
  const busHalfW = Math.min(0.074, railSpanW * 0.21);
  const busPEX = -railSpanW * 0.26;
  const busNX = enclosure.earthing === 'tn-c' ? 0 : railSpanW * 0.26;
  const leftChannelX = -railSpanW / 2 - 0.028;
  const rightChannelX = railSpanW / 2 + 0.028;
  return {
    isNku,
    railSpanW,
    sidePad,
    topPad,
    bottomBusSpace,
    boxW,
    boxH,
    boxD,
    backWallZ,
    railZ,
    modZBase,
    wireEntryZ,
    topRailCenterY,
    busBarY,
    busBarZ,
    busPEX,
    busNX,
    busHalfW,
    leftChannelX,
    rightChannelX,
  };
}

const FLAT_CORE_PITCH = 0.0054; // 5.4 mm center-to-center inside flat ВВГнг-LS cross-section

function getFeedCoresForEnclosure(enclosure: EnclosureConfig): { id: string; role: WireRole }[] {
  const list: { id: string; role: WireRole }[] =
    enclosure.supplyType === '3p-400'
      ? [
          { id: 'in-l1', role: 'L1' },
          { id: 'in-l2', role: 'L2' },
          { id: 'in-l3', role: 'L3' },
          { id: 'in-n', role: 'N' },
        ]
      : [
          { id: 'in-l1', role: 'L1' },
          { id: 'in-n', role: 'N' },
        ];
  if (enclosure.earthing !== 'tn-c') {
    list.push({ id: 'in-pe', role: 'PE' });
  }
  return list;
}

function getOutgoingCoresForCable(
  cab: OutgoingCable,
  enclosure: EnclosureConfig
): { id: string; role: WireRole }[] {
  const list: { id: string; role: WireRole }[] =
    cab.phases === 3
      ? [
          { id: 'out-l1', role: 'L1' },
          { id: 'out-l2', role: 'L2' },
          { id: 'out-l3', role: 'L3' },
          { id: 'out-n', role: 'N' },
        ]
      : [
          { id: 'out-l1', role: 'L1' },
          { id: 'out-n', role: 'N' },
        ];
  if (enclosure.earthing !== 'tn-c') {
    list.push({ id: 'out-pe', role: 'PE' });
  }
  return list;
}

const PHASE_HEX: Record<PhaseId, string> = {
  L1: '#4a2511', // Dark chocolate-brown L1 (realistic PVC PuGV)
  L2: '#1e293b', // Black L2
  L3: '#dc2626', // Red L3
  '3P': '#6366f1',
};

const LED_BACKLIGHT_HEX: Record<LedBacklightColor, string> = {
  blue: '#3b82f6',
  cyan: '#06b6d4',
  white: '#f8fafc',
  red: '#ef4444',
  green: '#22c55e',
  amber: '#f59e0b',
};

function resolveEnclosurePalette(enclosure: EnclosureConfig) {
  const style =
    enclosure.bodyColorStyle ??
    (enclosure.kind === 'industrial-nku' ? 'nku-gray' : 'white');
  if (style === 'black-matte') {
    return {
      bodyHex: '#111827',
      interiorHex: '#0b0f19',
      flangeHex: '#1e293b',
      frameHex: '#111827',
      labelHex: '#e2e8f0',
      metalness: 0.42,
      isDarkBody: true,
    };
  }
  if (style === 'graphite') {
    return {
      bodyHex: '#27303f',
      interiorHex: '#161d29',
      flangeHex: '#334155',
      frameHex: '#27303f',
      labelHex: '#e2e8f0',
      metalness: 0.38,
      isDarkBody: true,
    };
  }
  if (style === 'nku-gray') {
    return {
      bodyHex: '#cbd5e1',
      interiorHex: '#64748b',
      flangeHex: '#e2e8f0',
      frameHex: '#cbd5e1',
      labelHex: '#1e293b',
      metalness: 0.42,
      isDarkBody: false,
    };
  }
  return {
    bodyHex: '#f1f5f9',
    interiorHex: '#cbd5e1',
    flangeHex: '#f8fafc',
    frameHex: '#f4f6f8',
    labelHex: '#1e293b',
    metalness: 0.08,
    isDarkBody: false,
  };
}

let cachedAcrylicHexTex: THREE.CanvasTexture | null = null;
function getAcrylicHexTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedAcrylicHexTex) return cachedAcrylicHexTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
  ctx.lineWidth = 1.6;
  const r = 18;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  cachedAcrylicHexTex = tex;
  return tex;
}

function getPaddleColor(vendor: string, kind: string): string {
  if (kind === 'load-switch' || kind === 'transfer-switch') return '#dc2626';
  if (vendor === 'ABB') return '#1e3a8a';
  if (kind === 'rcd') return '#0284c7';
  if (kind === 'rcbo') return '#0d9488';
  if (vendor === 'IEK') return '#f59e0b';
  if (vendor === 'EKF') return '#dc2626';
  if (vendor === 'DEKraft') return '#0284c7';
  if (vendor === 'Systeme Electric') return '#10b981';
  return '#1e293b';
}

/**
 * Builds a crisp orthogonal 90° wire CurvePath with tight rounded bends (radius ~5 mm),
 * eliminating wavy CatmullRom "spaghetti" curves completely.
 */
function buildRoundedOrthogonalPath(
  rawPoints: THREE.Vector3[],
  cornerRadius = 0.0055
): THREE.CurvePath<THREE.Vector3> {
  // Deduplicate consecutive identical points
  const pts: THREE.Vector3[] = [];
  for (const p of rawPoints) {
    if (pts.length === 0 || pts[pts.length - 1].distanceTo(p) > 0.0008) {
      pts.push(p.clone());
    }
  }
  const path = new THREE.CurvePath<THREE.Vector3>();
  if (pts.length < 2) return path;
  if (pts.length === 2) {
    path.add(new THREE.LineCurve3(pts[0], pts[1]));
    return path;
  }

  let cursor = pts[0].clone();
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const vIn = new THREE.Vector3().subVectors(curr, prev);
    const vOut = new THREE.Vector3().subVectors(next, curr);
    const lenIn = vIn.length();
    const lenOut = vOut.length();
    if (lenIn < 0.001 || lenOut < 0.001) continue;

    const r = Math.min(cornerRadius, lenIn * 0.42, lenOut * 0.42);
    const pStart = curr.clone().addScaledVector(vIn.normalize(), -r);
    const pEnd = curr.clone().addScaledVector(vOut.normalize(), r);

    if (cursor.distanceTo(pStart) > 0.0005) {
      path.add(new THREE.LineCurve3(cursor, pStart));
    }
    path.add(new THREE.QuadraticBezierCurve3(pStart, curr.clone(), pEnd));
    cursor = pEnd;
  }

  const last = pts[pts.length - 1];
  if (cursor.distanceTo(last) > 0.0005) {
    path.add(new THREE.LineCurve3(cursor, last));
  }
  return path;
}

/** Recessed cylindrical screw terminal well + metallic Phillips screw head + realistic top/bottom cable entry socket with clamp cage */
const ScrewTerminal3D: React.FC<{
  position: [number, number, number];
  isTop: boolean;
  wiringMode: boolean;
  isPending: boolean;
  isBlocked: boolean;
  roleColor: string;
  onClick: () => void;
}> = ({ position, isTop, wiringMode, isPending, isBlocked, roleColor, onClick }) => {
  const [hovered, setHovered] = useState(false);
  const edgeY = isTop ? 0.008 : -0.008;
  const dirY = isTop ? 1 : -1;
  const faceRotX = isTop ? -Math.PI / 2 : Math.PI / 2;
  // Local Z of exact wire entry point (wireEntryZ = 0.036, screw sits at backDepth + 0.0005 = 0.0425)
  const entryZ = -0.0065;

  return (
    <group
      position={position}
      onPointerOver={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = isBlocked ? 'not-allowed' : 'crosshair';
      }}
      onPointerOut={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        onClick();
      }}
    >
      {/* Front recessed screw access well */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0048, 0.0048, 0.0024, 16]} />
        <meshStandardMaterial color="#0b111b" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0, 0.0008]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0034, 0.0034, 0.0018, 12]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.88} />
      </mesh>
      <mesh position={[0, 0, 0.002]}>
        <boxGeometry args={[0.0042, 0.0009, 0.0006]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0, 0, 0.002]}>
        <boxGeometry args={[0.0009, 0.0042, 0.0006]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>

      {/* Top / Bottom Face Cable Entry Hole (упрощённая 2-слойная клемма с polygonOffset — без z-fighting) */}
      <group position={[0, edgeY, entryZ]}>
        {/* Metallic clamp bezel frame flush on top/bottom face */}
        <mesh position={[0, dirY * 0.0004, 0]} rotation={[faceRotX, 0, 0]}>
          <planeGeometry args={[0.0102, 0.0104]} />
          <meshStandardMaterial
            color="#64748b"
            roughness={0.35}
            metalness={0.78}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
        {/* Clean dark cable entry opening inside the clamp bezel */}
        <mesh position={[0, dirY * 0.0008, 0]} rotation={[faceRotX, 0, 0]}>
          <planeGeometry args={[0.0074, 0.0076]} />
          <meshBasicMaterial
            color="#05080f"
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
        {/* Dedicated narrow rear slot for PIN comb busbar prong */}
        <mesh position={[0, dirY * 0.0005, -0.0072]} rotation={[faceRotX, 0, 0]}>
          <planeGeometry args={[0.0062, 0.0018]} />
          <meshBasicMaterial
            color="#0b111b"
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
        {/* Clickable glowing ring on the terminal socket itself in Wiring Mode */}
        {(wiringMode || isPending) && (
          <mesh position={[0, dirY * 0.0014, 0]} rotation={[faceRotX, 0, 0]}>
            <ringGeometry args={[0.0038, 0.0058, 18]} />
            <meshBasicMaterial
              color={
                isPending
                  ? '#f59e0b'
                  : isBlocked
                    ? '#ef4444'
                    : hovered
                      ? '#ffffff'
                      : roleColor
              }
              transparent
              opacity={isBlocked ? 0.35 : 0.95}
              polygonOffset
              polygonOffsetFactor={-3}
              polygonOffsetUnits={-3}
            />
          </mesh>
        )}
      </group>

      {(wiringMode || isPending) && (
        <mesh position={[0, 0, 0.0036]}>
          <ringGeometry args={[0.0046, 0.0068, 18]} />
          <meshBasicMaterial
            color={
              isPending
                ? '#f59e0b'
                : isBlocked
                  ? '#ef4444'
                  : hovered
                    ? '#ffffff'
                    : roleColor
            }
            transparent
            opacity={isBlocked ? 0.35 : 0.95}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
};

/** Clickable Brass Screw Terminal on Bottom N / PE Busbar Block */
const BusbarTerminal3D: React.FC<{
  position: [number, number, number];
  wiringMode: boolean;
  isPending: boolean;
  isBlocked: boolean;
  roleColor: string;
  screwMetalHex: string;
  onClick: () => void;
}> = ({ position, wiringMode, isPending, isBlocked, roleColor, screwMetalHex, onClick }) => {
  const [hovered, setHovered] = useState(false);

  return (
    <group
      position={position}
      onPointerOver={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = isBlocked ? 'not-allowed' : 'crosshair';
      }}
      onPointerOut={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        onClick();
      }}
    >
      {/* Top wire clamp hole entering brass bar */}
      <mesh position={[0, 0.011, -0.008]}>
        <cylinderGeometry args={[0.0024, 0.0024, 0.003, 10]} />
        <meshStandardMaterial color="#0b111b" roughness={0.85} />
      </mesh>
      {/* Front clamping screw head */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0032, 0.0032, 0.0038, 12]} />
        <meshStandardMaterial
          color={
            isPending
              ? '#f59e0b'
              : isBlocked
                ? '#ef4444'
                : hovered && wiringMode
                  ? '#ffffff'
                  : screwMetalHex
          }
          roughness={0.25}
          metalness={0.85}
        />
      </mesh>
      {/* Screw slot cross */}
      <mesh position={[0, 0, 0.0022]}>
        <boxGeometry args={[0.0038, 0.0008, 0.0005]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0, 0, 0.0022]}>
        <boxGeometry args={[0.0008, 0.0038, 0.0005]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>

      {/* Generous invisible hitbox + crisp glowing target ring in Wiring Mode */}
      {(wiringMode || isPending) && (
        <>
          <mesh position={[0, 0, 0.003]}>
            <sphereGeometry args={[0.0056, 10, 10]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0, 0.0034]}>
            <ringGeometry args={[0.004, 0.0062, 18]} />
            <meshBasicMaterial
              color={
                isPending
                  ? '#f59e0b'
                  : isBlocked
                    ? '#ef4444'
                    : hovered
                      ? '#ffffff'
                      : roleColor
              }
              transparent
              opacity={isBlocked ? 0.35 : 0.96}
              side={THREE.DoubleSide}
            />
          </mesh>
        </>
      )}
    </group>
  );
};

/**
 * Realistic 3D PIN Comb Busbar (Шина-гребёнка PIN) matching reference image #1:
 * White/light-gray PVC insulated body spine + flat solid copper prongs every 17.5mm entering breaker clamps.
 */
const CombBusbar3D: React.FC<{
  wireIds: string[];
  xStart: number;
  xEnd: number;
  pinXs: number[];
  yTop: number;
  zClamp: number;
  isSelected: boolean;
  isTraceHighlighted: boolean;
  isDimmed: boolean;
  onSelect: () => void;
}> = React.memo(
  ({
    xStart,
    xEnd,
    pinXs,
    yTop,
    zClamp,
    isSelected,
    isTraceHighlighted,
    isDimmed,
    onSelect,
  }) => {
    const [hovered, setHovered] = useState(false);
    const barLen = Math.max(MOD_W, xEnd - xStart + MOD_W * 0.72);
    const cx = (xStart + xEnd) / 2;
    const barY = yTop + 0.0105;

    return (
      <group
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
          onSelect();
        }}
      >
        <mesh position={[cx, barY, zClamp]} castShadow>
          <boxGeometry args={[barLen, 0.0095, 0.0075]} />
          <meshStandardMaterial
            color={
              isSelected
                ? '#38bdf8'
                : isTraceHighlighted
                  ? '#fbbf24'
                  : hovered
                    ? '#f8fafc'
                    : '#e5e9f0'
            }
            emissive={isTraceHighlighted ? '#f59e0b' : isSelected ? '#0ea5e9' : '#000000'}
            emissiveIntensity={isTraceHighlighted ? 0.65 : isSelected ? 0.5 : 0}
            roughness={0.34}
            metalness={0.05}
            transparent={isDimmed}
            opacity={isDimmed ? 0.28 : 1}
          />
        </mesh>
        {[-barLen / 2 - 0.0014, barLen / 2 + 0.0014].map((ex, i) => (
          <mesh key={i} position={[cx + ex, barY, zClamp]}>
            <boxGeometry args={[0.0028, 0.0102, 0.0082]} />
            <meshStandardMaterial
              color="#94a3b8"
              roughness={0.4}
              transparent={isDimmed}
              opacity={isDimmed ? 0.28 : 1}
            />
          </mesh>
        ))}
        {pinXs.map((px, i) => (
          <mesh key={`pin-${i}`} position={[px, yTop + 0.002, zClamp]} castShadow>
            <boxGeometry args={[0.0038, 0.013, 0.0018]} />
            <meshStandardMaterial
              color="#d97706"
              emissive={isTraceHighlighted ? '#f59e0b' : '#000000'}
              emissiveIntensity={isTraceHighlighted ? 0.7 : 0}
              roughness={0.24}
              metalness={0.9}
              transparent={isDimmed}
              opacity={isDimmed ? 0.3 : 1}
            />
          </mesh>
        ))}
      </group>
    );
  }
);

/** Realistic 3D DIN Module with enlarged toggle hitbox, working RCD/RCBO TEST ("T") button, direct 3D drag, and 2x-click selection */
const DinModule3D: React.FC<{
  mod: PlacedDinModule;
  allModules: PlacedDinModule[];
  x: number;
  y: number;
  zBase: number;
  isSelected: boolean;
  isBeingDragged?: boolean;
  traceRelation: 'upstream' | 'downstream' | null;
  isEnergized: boolean;
  hasError: boolean;
  wiringMode: boolean;
  pendingTerminal: DinTerminalRef | null;
  liveA: number;
  cableTempC: number;
  thermalPct: number;
  simActive: boolean;
  voltageV: number;
  rknTripped: boolean;
  atsState?: AtsRuntimeState;
  atsMode?: 'auto' | 'manual';
  onSelect: () => void;
  onToggle: () => void;
  onTestRcd: () => void;
  onCycleAtsPosition?: () => void;
  onToggleAtsMode?: () => void;
  onToggleSmartChannel?: (chIdx: number) => void;
  onClickTerminal: (ref: DinTerminalRef) => void;
  onStartGrab?: (clientX: number, clientY: number) => void;
  onContextMenu?: (clientX: number, clientY: number) => void;
}> = React.memo(
  ({
    mod,
    allModules,
    x,
    y,
    zBase,
    isSelected,
    isBeingDragged,
    traceRelation,
    isEnergized,
    hasError,
    wiringMode,
    pendingTerminal,
    liveA,
    cableTempC,
    thermalPct,
    simActive,
    voltageV,
    rknTripped,
    atsState,
    atsMode,
    onSelect,
    onToggle,
    onTestRcd,
    onCycleAtsPosition,
    onToggleAtsMode,
    onToggleSmartChannel,
    onClickTerminal,
    onStartGrab,
    onContextMenu,
  }) => {
    const tpl = resolveDinTemplate(mod.templateId);
    const togglePivotRef = useRef<THREE.Group | null>(null);
    const rmbDownRef = useRef<{ x: number; y: number } | null>(null);
    const lmbDownRef = useRef<{ x: number; y: number } | null>(null);
    const select3dTrigger = useWorkspacePrefsStore((s) => s.mouseConfig.select3dTrigger);
    const [toggleHover, setToggleHover] = useState(false);
    const [testBtnHover, setTestBtnHover] = useState(false);

    const faceplateTex = useMemo(
      () => (tpl && tpl.kind !== 'blank' ? getDinFaceplateTexture(tpl) : null),
      [tpl]
    );

    useFrame((_, delta) => {
      if (!togglePivotRef.current) return;
      const targetRot = mod.isOn ? -0.52 : 0.52;
      togglePivotRef.current.rotation.x = THREE.MathUtils.lerp(
        togglePivotRef.current.rotation.x,
        targetRot,
        Math.min(1, delta * 18)
      );
    });

    if (!tpl) return null;

    const w = tpl.widthM * MOD_W - 0.0007;
    const isBlank = tpl.kind === 'blank';
    const isRkn = tpl.kind === 'voltage-relay';
    const isCross = tpl.kind === 'cross-module';
    const isRcdOrRcbo = tpl.kind === 'rcd' || tpl.kind === 'rcbo';
    const isBus = tpl.kind === 'busbar-n' || tpl.kind === 'busbar-pe';
    const isAts = tpl.kind === 'ats' || tpl.kind === 'transfer-switch';
    const isAtsCtrl = tpl.kind === 'ats-controller';
    const isSmartCtrl = tpl.kind === 'smart-controller';
    const isSmartRelay = tpl.kind === 'smart-relay';
    const isDinTerminal = tpl.kind === 'din-terminal';
    const hasSwitch =
      !isBlank &&
      !isCross &&
      !isBus &&
      !isRkn &&
      !isAts &&
      !isAtsCtrl &&
      !isSmartCtrl &&
      !isSmartRelay &&
      !isDinTerminal &&
      tpl.kind !== 'meter' &&
      tpl.kind !== 'spd' &&
      tpl.kind !== 'din-psu';

    const paddleHex = getPaddleColor(tpl.vendor, tpl.kind);
    const bodyHex = tpl.bodyColor || '#eef2f6';
    const sideHex = '#e2e8f0';

    const isOverheating = cableTempC >= 58;
    const isFire = cableTempC >= 70;
    const cableColor = isFire
      ? '#ef4444'
      : isOverheating
        ? '#f97316'
        : PHASE_HEX[mod.phase];

    const backDepth = 0.042;
    const noseDepth = 0.024;
    const frontZ = backDepth + noseDepth;
    const dragOpacity = isBeingDragged ? 0.38 : 1;

    // Clean molded DIN Blanking Plate (Заглушка) — flush face, no switch, no terminals!
    if (isBlank) {
      return (
        <group
          position={[x, y, zBase]}
          onPointerDown={(e) => {
            if (e.button === 2) {
              rmbDownRef.current = { x: e.clientX, y: e.clientY };
              return;
            }
            if (e.button === 0) {
              lmbDownRef.current = { x: e.clientX, y: e.clientY };
            }
            if (e.button === 0 && !e.shiftKey && !e.altKey && !wiringMode && onStartGrab) {
              e.stopPropagation();
              onStartGrab(e.clientX, e.clientY);
            }
          }}
          onClick={(e) => {
            if (select3dTrigger !== 'click' || wiringMode) return;
            const st = lmbDownRef.current;
            if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
            e.stopPropagation();
            onSelect();
          }}
          onContextMenu={(e) => {
            const st = rmbDownRef.current;
            rmbDownRef.current = null;
            if (st && Math.hypot(e.nativeEvent.clientX - st.x, e.nativeEvent.clientY - st.y) > 6) return;
            if (onContextMenu) {
              e.stopPropagation();
              e.nativeEvent.preventDefault();
              onContextMenu(e.nativeEvent.clientX, e.nativeEvent.clientY);
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          <mesh position={[0, 0, backDepth / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, MOD_H, backDepth]} />
            <meshStandardMaterial
              color="#dce3ec"
              roughness={0.42}
              metalness={0.04}
              transparent={Boolean(isBeingDragged)}
              opacity={dragOpacity}
            />
          </mesh>
          {/* Flush central front plastron cover cap */}
          <mesh position={[0, 0, backDepth + noseDepth * 0.45]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.0005, 0.046, noseDepth * 0.9]} />
            <meshStandardMaterial
              color="#e6ecf3"
              roughness={0.36}
              metalness={0.04}
              transparent={Boolean(isBeingDragged)}
              opacity={dragOpacity}
            />
          </mesh>
          {/* Subtle decorative horizontal grip seam */}
          <mesh position={[0, 0, backDepth + noseDepth * 0.91]}>
            <boxGeometry args={[w - 0.004, 0.0016, 0.0008]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.5} />
          </mesh>
          <mesh position={[0, -MOD_H / 2 - 0.0025, 0.008]}>
            <boxGeometry args={[Math.min(w * 0.55, 0.014), 0.005, 0.012]} />
            <meshStandardMaterial color="#64748b" roughness={0.5} />
          </mesh>
          {isSelected && (
            <mesh position={[0, 0, MOD_D / 2]}>
              <boxGeometry args={[w + 0.0024, MOD_H + 0.0024, MOD_D + 0.003]} />
              <meshBasicMaterial color="#3b82f6" wireframe transparent opacity={0.92} />
            </mesh>
          )}
        </group>
      );
    }

    return (
      <group
        position={[x, y, zBase]}
        onPointerDown={(e) => {
          if (e.button === 2) {
            rmbDownRef.current = { x: e.clientX, y: e.clientY };
            return;
          }
          if (e.button === 0) {
            lmbDownRef.current = { x: e.clientX, y: e.clientY };
          }
          if (e.button === 0 && !e.shiftKey && !e.altKey && !wiringMode && onStartGrab) {
            e.stopPropagation();
            onStartGrab(e.clientX, e.clientY);
          }
        }}
        onClick={(e) => {
          if (select3dTrigger !== 'click' || wiringMode) return;
          const st = lmbDownRef.current;
          if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
          e.stopPropagation();
          onSelect();
        }}
        onContextMenu={(e) => {
          const st = rmbDownRef.current;
          rmbDownRef.current = null;
          if (st && Math.hypot(e.nativeEvent.clientX - st.x, e.nativeEvent.clientY - st.y) > 6) return;
          if (onContextMenu) {
            e.stopPropagation();
            e.nativeEvent.preventDefault();
            onContextMenu(e.nativeEvent.clientX, e.nativeEvent.clientY);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        {/* 1. Full-height rear chassis body */}
        <mesh position={[0, 0, backDepth / 2]} castShadow receiveShadow>
          <boxGeometry args={[w, MOD_H, backDepth]} />
          <meshStandardMaterial
            color={bodyHex}
            roughness={0.4}
            metalness={0.05}
            transparent={isCross || Boolean(isBeingDragged)}
            opacity={isBeingDragged ? dragOpacity : isCross ? 0.68 : 1}
          />
        </mesh>

        {/* Bottom DIN-rail latch */}
        <mesh position={[0, -MOD_H / 2 - 0.0025, 0.008]}>
          <boxGeometry args={[Math.min(w * 0.55, 0.014), 0.005, 0.012]} />
          <meshStandardMaterial color="#64748b" roughness={0.5} />
        </mesh>

        {/* 2. Stepped Upper Front Faceplate Nose */}
        <mesh position={[0, 0.0135, backDepth + noseDepth / 2]} castShadow receiveShadow>
          <boxGeometry args={[w - 0.0004, 0.029, noseDepth]} />
          <meshStandardMaterial
            color={bodyHex}
            roughness={0.34}
            metalness={0.05}
            transparent={isCross}
            opacity={isCross ? 0.6 : 1}
          />
        </mesh>

        {/* High-DPI Printed Faceplate Graphic */}
        {faceplateTex && !isCross && !isBus && (
          <mesh position={[0, 0.0135, frontZ + 0.0004]}>
            <planeGeometry args={[w - 0.001, 0.0285]} />
            <meshStandardMaterial map={faceplateTex} roughness={0.42} metalness={0.02} />
          </mesh>
        )}

        {/* Recessed Oval Mechanical Contact Indicator Window */}
        {hasSwitch && (
          <group position={[-w * 0.24, 0.0155, frontZ + 0.0006]}>
            <mesh>
              <boxGeometry args={[Math.min(0.0058, w * 0.3), 0.0026, 0.0006]} />
              <meshStandardMaterial color="#1e293b" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.0004]}>
              <boxGeometry args={[Math.min(0.0046, w * 0.24), 0.0018, 0.0004]} />
              <meshBasicMaterial color={mod.isOn ? '#dc2626' : '#16a34a'} />
            </mesh>
          </group>
        )}

        {/* 3. Lower Front Shoulder Step */}
        <mesh position={[0, -0.022, backDepth + noseDepth * 0.36]} castShadow receiveShadow>
          <boxGeometry args={[w - 0.0004, 0.011, noseDepth * 0.72]} />
          <meshStandardMaterial color={bodyHex} roughness={0.38} metalness={0.05} />
        </mesh>

        {/* 4. Sculpted Toggle Pocket + Enlarged Clickable Toggle Hitbox (1-click flip!) */}
        {hasSwitch && (
          <group position={[0, -0.0085, backDepth + noseDepth * 0.42]}>
            <mesh position={[0, 0, -0.002]}>
              <boxGeometry args={[w - 0.0036, 0.017, 0.012]} />
              <meshStandardMaterial color="#1e293b" roughness={0.85} />
            </mesh>
            {[-w / 2 + 0.0014, w / 2 - 0.0014].map((cx, idx) => (
              <mesh key={`chk-${idx}`} position={[cx, 0, 0.002]} castShadow>
                <boxGeometry args={[0.0026, 0.0175, 0.017]} />
                <meshStandardMaterial color={sideHex} roughness={0.38} />
              </mesh>
            ))}

            {/* Invisible generous click hitbox covering full toggle pocket so clicks never miss */}
            {!wiringMode && (
              <mesh
                position={[0, 0, 0.014]}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setToggleHover(true);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  setToggleHover(false);
                  document.body.style.cursor = 'auto';
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle();
                }}
              >
                <boxGeometry args={[w - 0.001, 0.024, 0.026]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
            )}

            {/* Pivoting Barrel-and-Paddle Toggle */}
            <group ref={togglePivotRef} position={[0, 0, 0.002]}>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.0078, 0.0078, w - 0.0048, 16]} />
                <meshStandardMaterial
                  color={paddleHex}
                  roughness={0.3}
                  metalness={0.06}
                  emissive={toggleHover ? paddleHex : '#000000'}
                  emissiveIntensity={toggleHover ? 0.35 : 0}
                />
              </mesh>
              <Text
                position={[0, 0.0052, 0.0062]}
                rotation={[-0.65, 0, 0]}
                fontSize={0.0036}
                color={tpl.vendor === 'IEK' ? '#0f172a' : '#ffffff'}
                anchorX="center"
                anchorY="middle"
              >
                {mod.isOn ? 'I' : 'O'}
              </Text>
              <mesh position={[0, -0.001, 0.0115]} rotation={[0.18, 0, 0]} castShadow>
                <boxGeometry args={[w - 0.0026, 0.0055, 0.0135]} />
                <meshStandardMaterial
                  color={paddleHex}
                  roughness={0.28}
                  metalness={0.08}
                  emissive={toggleHover ? paddleHex : '#000000'}
                  emissiveIntensity={toggleHover ? 0.35 : 0}
                />
              </mesh>
              <mesh position={[0, -0.0022, 0.0178]}>
                <boxGeometry args={[w - 0.0022, 0.0068, 0.0028]} />
                <meshStandardMaterial color={paddleHex} roughness={0.35} />
              </mesh>
            </group>
          </group>
        )}

        {/* Cross-module internal brass bars */}
        {isCross &&
          [-0.016, -0.0055, 0.0055, 0.016].map((by, i) => (
            <mesh key={`br-${i}`} position={[0, by, backDepth * 0.72]}>
              <boxGeometry args={[w - 0.008, 0.0045, 0.014]} />
              <meshStandardMaterial color="#d97706" roughness={0.25} metalness={0.88} />
            </mesh>
          ))}

        {/* RKN Live Glowing Digital LED Voltmeter Screen */}
        {isRkn && (
          <group position={[0, -0.009, frontZ - 0.006]}>
            <mesh>
              <boxGeometry args={[w * 0.84, 0.016, 0.005]} />
              <meshStandardMaterial color="#090d14" roughness={0.2} />
            </mesh>
            <Text
              position={[0, 0, 0.003]}
              fontSize={0.0066}
              color={rknTripped ? '#ef4444' : voltageV > 255 ? '#ef4444' : '#22c55e'}
              anchorX="center"
              anchorY="middle"
            >
              {rknTripped ? 'OFF!' : `${voltageV}V`}
            </Text>
          </group>
        )}

        {/* Electricity Meter (Меркурий / Энергомера / НЕВА / SE iEM) LCD & Pulse LED */}
        {tpl.kind === 'meter' && (
          <group position={[0, -0.009, frontZ - 0.005]}>
            <mesh>
              <boxGeometry args={[w * 0.86, 0.022, 0.005]} />
              <meshStandardMaterial color="#1e293b" roughness={0.3} />
            </mesh>
            {/* LCD / Mechanical drum readout window */}
            <mesh position={[-w * 0.06, 0.002, 0.0028]}>
              <boxGeometry args={[w * 0.62, 0.0105, 0.001]} />
              <meshBasicMaterial color={isEnergized ? '#cbd5e1' : '#64748b'} />
            </mesh>
            <Text
              position={[-w * 0.06, 0.002, 0.0038]}
              fontSize={Math.min(0.0054, w * 0.095)}
              color="#0f172a"
              fontWeight="bold"
              anchorX="center"
              anchorY="middle"
            >
              {liveA > 0 ? `${(liveA * 0.23).toFixed(1)} kW` : '00142.8'}
            </Text>
            <Text
              position={[-w * 0.06, -0.0065, 0.0034]}
              fontSize={0.0034}
              color="#94a3b8"
              anchorX="center"
              anchorY="middle"
            >
              {tpl.poles >= 3 ? '3×230/400В · кВт·ч' : '230В · кВт·ч'}
            </Text>
            {/* Red impulse LED on the right side */}
            <mesh position={[w * 0.33, 0.002, 0.0034]}>
              <sphereGeometry args={[0.0024, 10, 10]} />
              <meshBasicMaterial color={isEnergized ? '#ef4444' : '#450a0a'} />
            </mesh>
          </group>
        )}

        {/* ATS (АВР) & Transfer Switch (I-0-II) Live Dual-Source Illuminated LEDs + Rotary Selector */}
        {(isAts || isAtsCtrl) && (() => {
          const isManual = tpl.kind === 'transfer-switch' || atsMode === 'manual';
          const activeSrc = isManual
            ? (mod.atsManualPosition ?? 1)
            : (atsState?.activeSource ?? 1);
          const inputBreaker = allModules.find((m) => {
            const k = resolveDinTemplate(m.templateId)?.kind;
            return (
              (k === 'mcb' || k === 'load-switch') &&
              (m.zone === 'Ввод' ||
                m.label.toLowerCase().includes('ввод') ||
                (m.railIndex === 0 && m.slotM === 0))
            );
          });
          const in1Ok =
            (atsState?.input1Status ?? 'ok') === 'ok' &&
            (inputBreaker ? inputBreaker.isOn : true);
          const in2Ok = (atsState?.input2Status ?? 'ok') === 'ok';
          const phase = atsState?.phase ?? 'idle';
          const rotZ = activeSrc === 1 ? 0.68 : activeSrc === 2 ? -0.68 : 0;

          // Bright, clearly readable industrial pilot lamps (visible even through smoked door!)
          const led1Color = !in1Ok
            ? '#ef4444'
            : activeSrc === 1
              ? '#22c55e'
              : '#eab308';
          const led1Bright = !in1Ok || activeSrc === 1;
          const led2Color = !in2Ok
            ? '#ef4444'
            : phase === 'gen-starting' || phase === 'gen-cooldown'
              ? '#f59e0b'
              : activeSrc === 2
                ? '#22c55e'
                : '#eab308';
          const led2Bright = !in2Ok || activeSrc === 2 || phase === 'gen-starting';

          const statusShort =
            phase === 'confirm-loss'
              ? `АВР ${atsState?.countdownSec.toFixed(1)}с`
              : phase === 'gen-starting'
                ? `ГЕН ${atsState?.countdownSec.toFixed(1)}с`
                : phase === 'switching-zero'
                  ? 'ПАУЗА 0'
                  : phase === 'return-wait'
                    ? `ВОЗВР ${atsState?.countdownSec.toFixed(1)}с`
                    : activeSrc === 1
                      ? 'ВВОД I'
                      : activeSrc === 2
                        ? 'ВВОД II'
                        : 'ОТКЛ (0)';

          return (
            <group position={[0, -0.009, frontZ - 0.001]}>
              <mesh>
                <boxGeometry args={[w * 0.92, 0.025, 0.005]} />
                <meshStandardMaterial color="#0b111b" roughness={0.25} />
              </mesh>

              {/* Input 1 Pilot Lamp (metallic bezel + glowing lens + soft halo!) */}
              <group position={[-w * 0.31, 0.0035, 0.0036]}>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.0054, 0.0054, 0.0018, 16]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.85} />
                </mesh>
                <mesh position={[0, 0, 0.0012]}>
                  <sphereGeometry args={[0.0042, 14, 14]} />
                  <meshBasicMaterial color={led1Color} />
                </mesh>
                {led1Bright && (
                  <mesh position={[0, 0, 0.0016]}>
                    <ringGeometry args={[0.0044, 0.0064, 20]} />
                    <meshBasicMaterial
                      color={led1Color}
                      transparent
                      opacity={0.38}
                      side={THREE.DoubleSide}
                      depthWrite={false}
                    />
                  </mesh>
                )}
              </group>
              <Text
                position={[-w * 0.31, -0.0075, 0.0034]}
                fontSize={0.0042}
                color={led1Bright ? led1Color : '#94a3b8'}
                fontWeight="bold"
                anchorX="center"
              >
                ВВОД I
              </Text>

              {/* Input 2 Pilot Lamp (metallic bezel + glowing lens + soft halo!) */}
              <group position={[w * 0.31, 0.0035, 0.0036]}>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.0054, 0.0054, 0.0018, 16]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.85} />
                </mesh>
                <mesh position={[0, 0, 0.0012]}>
                  <sphereGeometry args={[0.0042, 14, 14]} />
                  <meshBasicMaterial color={led2Color} />
                </mesh>
                {led2Bright && (
                  <mesh position={[0, 0, 0.0016]}>
                    <ringGeometry args={[0.0044, 0.0064, 20]} />
                    <meshBasicMaterial
                      color={led2Color}
                      transparent
                      opacity={0.38}
                      side={THREE.DoubleSide}
                      depthWrite={false}
                    />
                  </mesh>
                )}
              </group>
              <Text
                position={[w * 0.31, -0.0075, 0.0034]}
                fontSize={0.0042}
                color={led2Bright ? led2Color : '#94a3b8'}
                fontWeight="bold"
                anchorX="center"
              >
                ВВОД II
              </Text>

              {/* Central Rotary I-0-II Selector Knob (clickable in Manual / Transfer Switch mode!) */}
              {isAts && (
                <group
                  position={[0, 0.002, 0.0055]}
                  rotation={[0, 0, rotZ]}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    if (wiringMode) return;
                    e.stopPropagation();
                    onCycleAtsPosition?.();
                  }}
                >
                  <mesh rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.0072, 0.0078, 0.006, 16]} />
                    <meshStandardMaterial color={tpl.accentColor} roughness={0.32} />
                  </mesh>
                  <mesh position={[0, 0.003, 0.0034]}>
                    <boxGeometry args={[0.0026, 0.013, 0.0032]} />
                    <meshStandardMaterial color="#f8fafc" roughness={0.28} />
                  </mesh>
                </group>
              )}

              {/* Scale marks I - 0 - II around rotary selector knob */}
              {isAts && (
                <>
                  <Text
                    position={[0, 0.0115, 0.0034]}
                    fontSize={0.0038}
                    color={activeSrc === 0 ? '#facc15' : '#cbd5e1'}
                    fontWeight="bold"
                    anchorX="center"
                    anchorY="middle"
                  >
                    0
                  </Text>
                  <Text
                    position={[-0.0115, 0.0075, 0.0034]}
                    fontSize={0.0034}
                    color={activeSrc === 1 ? '#22c55e' : '#94a3b8'}
                    fontWeight="bold"
                    anchorX="center"
                    anchorY="middle"
                  >
                    I
                  </Text>
                  <Text
                    position={[0.0115, 0.0075, 0.0034]}
                    fontSize={0.0034}
                    color={activeSrc === 2 ? '#22c55e' : '#94a3b8'}
                    fontWeight="bold"
                    anchorX="center"
                    anchorY="middle"
                  >
                    II
                  </Text>
                </>
              )}

              {/* Clickable AUTO / MANUAL mode badge raised cleanly above the selector */}
              {tpl.kind === 'ats' && (
                <group
                  position={[0, 0.022, 0.0045]}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    if (wiringMode) return;
                    e.stopPropagation();
                    onToggleAtsMode?.();
                  }}
                >
                  <mesh>
                    <boxGeometry args={[0.024, 0.0068, 0.002]} />
                    <meshBasicMaterial color={isManual ? '#d97706' : '#15803d'} />
                  </mesh>
                  <Text
                    position={[0, 0, 0.0014]}
                    fontSize={0.0036}
                    color="#ffffff"
                    fontWeight="bold"
                    anchorX="center"
                    anchorY="middle"
                  >
                    {isManual ? 'РУЧН' : 'АВТО'}
                  </Text>
                </group>
              )}

              {/* Live Digital Status Readout */}
              <Text
                position={[0, isAtsCtrl ? 0.001 : -0.0085, 0.0034]}
                fontSize={isAtsCtrl ? 0.0048 : 0.0038}
                color={
                  activeSrc === 0
                    ? '#f59e0b'
                    : activeSrc === 2
                      ? '#22d3ee'
                      : '#22c55e'
                }
                fontWeight="bold"
                anchorX="center"
                anchorY="middle"
              >
                {statusShort}
              </Text>

              {/* Floating live ATS transition banner above module during switch / on reserve */}
              {(phase !== 'idle' || activeSrc !== 1) && (
                <Html
                  position={[0, MOD_H / 2 + 0.028, 0.012]}
                  center
                  zIndexRange={[17, 1]}
                  style={{ pointerEvents: 'none' }}
                >
                  <div
                    className={`elec-3d-live-tag ${activeSrc === 0 ? 'warn' : ''}`}
                    style={
                      activeSrc === 2
                        ? { background: '#0f766e', borderColor: '#2dd4bf', color: '#ffffff' }
                        : undefined
                    }
                  >
                    {atsState?.statusText ?? statusShort}
                  </div>
                </Html>
              )}
            </group>
          );
        })()}

        {/* Smart Home Controller (Wiren Board 8) & Multi-Channel Relay / Dimmer Live LEDs */}
        {(isSmartCtrl || isSmartRelay) && (() => {
          const channels =
            mod.smartChannelsOn ??
            (isSmartCtrl ? [true, true, true, false] : [true, true, false, true, false, false]);
          const chCount = channels.length;
          const span = Math.min(w * 0.82, chCount * 0.007);
          return (
            <group position={[0, -0.009, frontZ - 0.004]}>
              <mesh>
                <boxGeometry args={[w * 0.88, 0.019, 0.004]} />
                <meshStandardMaterial color="#090d14" roughness={0.3} />
              </mesh>
              {/* Accent top strip */}
              <mesh position={[0, 0.008, 0.0022]}>
                <boxGeometry args={[w * 0.86, 0.0022, 0.001]} />
                <meshBasicMaterial color={tpl.accentColor} />
              </mesh>
              {channels.map((chOn, idx) => {
                const lx =
                  chCount > 1 ? -span / 2 + (idx / (chCount - 1)) * span : 0;
                const ledCol = isEnergized
                  ? chOn
                    ? '#22c55e'
                    : '#ef4444'
                  : '#334155';
                return (
                  <group
                    key={`wb-led-${idx}`}
                    position={[lx, -0.001, 0.0026]}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      if (wiringMode) return;
                      e.stopPropagation();
                      onToggleSmartChannel?.(idx);
                    }}
                  >
                    <mesh>
                      <sphereGeometry args={[0.0019, 10, 10]} />
                      <meshStandardMaterial
                        color={ledCol}
                        emissive={ledCol}
                        emissiveIntensity={isEnergized ? (chOn ? 1.6 : 0.7) : 0}
                      />
                    </mesh>
                    <mesh position={[0, 0, 0.001]}>
                      <boxGeometry args={[0.0055, 0.012, 0.004]} />
                      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                    </mesh>
                  </group>
                );
              })}
            </group>
          );
        })()}

        {/* DIN Pass-Through Terminal Block visual colored slices (L / N / PE or Al-Cu) */}
        {isDinTerminal && (
          <group position={[0, -0.008, frontZ - 0.006]}>
            {(mod.templateId === 'din-term-alcu-35'
              ? ['#94a3b8', '#f59e0b', '#94a3b8']
              : ['#94a3b8', '#94a3b8', '#2563eb', '#84cc16']
            ).map((col, idx, arr) => {
              const sw = (w - 0.003) / arr.length;
              const sx = -(w - 0.003) / 2 + (idx + 0.5) * sw;
              return (
                <mesh key={`term-sl-${idx}`} position={[sx, 0, 0]}>
                  <boxGeometry args={[sw - 0.0006, 0.022, 0.006]} />
                  <meshStandardMaterial color={col} roughness={0.42} metalness={0.18} />
                </mesh>
              );
            })}
          </group>
        )}

        {/* Yellow Systemic Designation Tag under module (QF1, QFD1, KM1, A1, ATS1...) */}
        {mod.sysCode && (
          <group position={[0, -MOD_H / 2 - 0.0065, frontZ - 0.014]}>
            <mesh>
              <boxGeometry args={[Math.min(w - 0.001, 0.024), 0.0085, 0.002]} />
              <meshStandardMaterial color="#facc15" roughness={0.35} />
            </mesh>
            <Text
              position={[0, 0, 0.0014]}
              fontSize={0.0044}
              color="#0f172a"
              fontWeight="bold"
              anchorX="center"
              anchorY="middle"
            >
              {mod.sysCode}
            </Text>
          </group>
        )}

        {/* Working Clickable RCD / RCBO Yellow "T" (Test) Button! */}
        {isRcdOrRcbo && (
          <group
            position={[w * 0.27, 0.005, frontZ + 0.002]}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerOver={(e) => {
              if (wiringMode) return;
              e.stopPropagation();
              setTestBtnHover(true);
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={(e) => {
              if (wiringMode) return;
              e.stopPropagation();
              setTestBtnHover(false);
              document.body.style.cursor = 'auto';
            }}
            onClick={(e) => {
              if (wiringMode) return;
              e.stopPropagation();
              onTestRcd();
            }}
          >
            <mesh castShadow>
              <boxGeometry args={[0.0072, 0.0058, 0.0042]} />
              <meshStandardMaterial
                color="#facc15"
                roughness={0.26}
                emissive={testBtnHover ? '#facc15' : '#000000'}
                emissiveIntensity={testBtnHover ? 0.5 : 0}
              />
            </mesh>
            <Text
              position={[0, 0, 0.0025]}
              fontSize={0.0034}
              color="#0f172a"
              anchorX="center"
              anchorY="middle"
            >
              T
            </Text>
            {/* Slightly larger click hitbox around "T" button */}
            <mesh position={[0, 0, 0.002]}>
              <boxGeometry args={[0.011, 0.009, 0.008]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        )}

        {/* Recessed Top & Bottom Screw Terminals per pole */}
        {Array.from({ length: tpl.widthM }, (_, pIdx) => {
          const px = -w / 2 + (pIdx + 0.5) * (w / tpl.widthM);
          const topId = `top-${pIdx}`;
          const botId = `bot-${pIdx}`;
          const topRef: DinTerminalRef = { moduleId: mod.id, terminalId: topId };
          const botRef: DinTerminalRef = { moduleId: mod.id, terminalId: botId };
          const topRole = resolveTerminalRole(topRef, allModules);
          const botRole = resolveTerminalRole(botRef, allModules);
          const topPending =
            pendingTerminal?.moduleId === mod.id && pendingTerminal?.terminalId === topId;
          const botPending =
            pendingTerminal?.moduleId === mod.id && pendingTerminal?.terminalId === botId;
          const topBlocked =
            Boolean(pendingTerminal) &&
            !topPending &&
            !checkTerminalCompatibility(pendingTerminal!, topRef, allModules).ok;
          const botBlocked =
            Boolean(pendingTerminal) &&
            !botPending &&
            !checkTerminalCompatibility(pendingTerminal!, botRef, allModules).ok;

          return (
            <group key={`poles-${pIdx}`}>
              <ScrewTerminal3D
                position={[px, MOD_H / 2 - 0.008, backDepth + 0.0005]}
                isTop={true}
                wiringMode={wiringMode}
                isPending={topPending}
                isBlocked={topBlocked}
                roleColor={WIRE_ROLE_COLORS[topRole]}
                onClick={() => onClickTerminal(topRef)}
              />
              <ScrewTerminal3D
                position={[px, -MOD_H / 2 + 0.008, backDepth + 0.0005]}
                isTop={false}
                wiringMode={wiringMode}
                isPending={botPending}
                isBlocked={botBlocked}
                roleColor={WIRE_ROLE_COLORS[botRole]}
                onClick={() => onClickTerminal(botRef)}
              />
            </group>
          );
        })}

        {/* Thermal bimetallic load bar when Test Bench is active */}
        {simActive && thermalPct > 5 && (
          <mesh position={[0, -0.0215, backDepth + noseDepth * 0.75]}>
            <boxGeometry args={[(w - 0.003) * (thermalPct / 100), 0.0032, 0.0015]} />
            <meshBasicMaterial color={thermalPct > 70 ? '#ef4444' : '#f59e0b'} />
          </mesh>
        )}

        {/* Overheat glow ring directly on bottom pole terminal ONLY during active Test Bench overload */}
        {simActive && (isOverheating || isFire) && (
          <mesh position={[-w / 2 + (0.5 * w) / tpl.widthM, -MOD_H / 2 - 0.004, backDepth - 0.006]}>
            <sphereGeometry args={[0.0055, 12, 12]} />
            <meshStandardMaterial
              color={cableColor}
              emissive={isFire ? '#ef4444' : '#f97316'}
              emissiveIntensity={isFire ? 2.2 : 1.1}
              transparent
              opacity={0.85}
            />
          </mesh>
        )}

        {/* Clean Selection, Circuit Trace (Upstream/Downstream), or Error Frame */}
        {(isSelected || traceRelation || hasError) && (
          <mesh position={[0, 0, MOD_D / 2]}>
            <boxGeometry args={[w + 0.0024, MOD_H + 0.0024, MOD_D + 0.003]} />
            <meshBasicMaterial
              color={
                hasError
                  ? '#ef4444'
                  : isSelected
                    ? '#3b82f6'
                    : traceRelation === 'upstream'
                      ? '#f59e0b'
                      : '#10b981'
              }
              wireframe
              transparent
              opacity={0.92}
            />
          </mesh>
        )}

        {/* Compact 3D Circuit Trace Role Tag on Direct Upstream / Downstream Neighbor */}
        {traceRelation && !simActive && (
          <Html
            position={[0, MOD_H / 2 + 0.015, frontZ + 0.012]}
            center
            zIndexRange={[18, 1]}
            style={{ pointerEvents: 'none' }}
          >
            <div className={`elec-3d-trace-tag ${traceRelation}`}>
              {traceRelation === 'upstream' ? '↓ Питает' : '↑ Питается'}
            </div>
          </Html>
        )}

        {/* Subtle dimming overlay when circuit is de-energized */}
        {!isEnergized && (
          <mesh position={[0, 0.0135, frontZ + 0.001]}>
            <planeGeometry args={[w - 0.0008, 0.029]} />
            <meshBasicMaterial color="#0f172a" transparent opacity={0.34} />
          </mesh>
        )}

        {/* Live 3D floating tag during Test Bench */}
        {simActive && (liveA > 0 || isFire) && (
          <Html
            position={[0, isFire ? -MOD_H / 2 - 0.024 : MOD_H / 2 + 0.016, frontZ + 0.01]}
            center
            zIndexRange={[16, 1]}
            style={{ pointerEvents: 'none' }}
          >
            <div
              className={`elec-3d-live-tag ${isFire ? 'fire' : isOverheating ? 'warn' : ''}`}
            >
              {isFire
                ? `ПОЖАР ${cableTempC.toFixed(0)}°C! (${liveA}А)`
                : `${liveA}А${cableTempC >= 40 ? ` · ${cableTempC.toFixed(0)}°C` : ''}`}
            </div>
          </Html>
        )}
      </group>
    );
  }
);

/** Crisp Orthogonal 90° (ВВГнг) or Smooth Waterfall (ПуГВ) Wire Mesh with NSHVI Crimp Ferrules */
const OrthogonalWire3D: React.FC<{
  wire: DinWire;
  points: THREE.Vector3[];
  cornerRadius: number;
  isSelected: boolean;
  isTraceHighlighted: boolean;
  isDimmed: boolean;
  onSelect: () => void;
}> = React.memo(
  ({ wire, points, cornerRadius, isSelected, isTraceHighlighted, isDimmed, onSelect }) => {
    const [hovered, setHovered] = useState(false);

    const { geom, startPt, endPt } = useMemo(() => {
      const curvePath = buildRoundedOrthogonalPath(points, cornerRadius);
      const baseRadius = Math.min(0.0024, 0.0014 + (wire.gaugeMm2 || 6) * 0.00012);
      const radius = isTraceHighlighted || isSelected ? baseRadius * 1.28 : baseRadius;
      const segs = Math.max(28, points.length * 14);
      const g = new THREE.TubeGeometry(curvePath, segs, radius, 8, false);
      return { geom: g, startPt: points[0], endPt: points[points.length - 1] };
    }, [points, cornerRadius, wire.gaugeMm2, isTraceHighlighted, isSelected]);

  useEffect(() => {
    return () => geom.dispose();
  }, [geom]);

  const wireHex = WIRE_ROLE_COLORS[wire.role] || wire.color;

  return (
    <group>
      <mesh
        geometry={geom}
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
          onSelect();
        }}
      >
        <meshStandardMaterial
          color={wireHex}
          roughness={0.38}
          metalness={0.06}
          emissive={
            isSelected || isTraceHighlighted || hovered
              ? isTraceHighlighted
                ? '#fbbf24'
                : wireHex
              : '#000000'
          }
          emissiveIntensity={isSelected ? 0.95 : isTraceHighlighted ? 0.85 : hovered ? 0.45 : 0}
          transparent={isDimmed}
          opacity={isDimmed ? 0.22 : 1}
        />
      </mesh>
      {[startPt, endPt].map((pt, idx) => (
        <mesh key={idx} position={[pt.x, pt.y, pt.z]}>
          <cylinderGeometry args={[0.0023, 0.0023, 0.0055, 8]} />
          <meshStandardMaterial
            color="#cbd5e1"
            roughness={0.22}
            metalness={0.88}
            transparent={isDimmed}
            opacity={isDimmed ? 0.25 : 1}
          />
        </mesh>
      ))}
    </group>
  );
});

type DinSlotProjectFn = (
  clientX: number,
  clientY: number,
  widthM: number
) => { railIndex: number; slotM: number } | null;

const ElecCameraRig: React.FC<{
  boxW: number;
  boxH: number;
  preset: ElecCameraPreset;
  trigger: number;
  controlsDisabled: boolean;
  activeOffsetX: number;
  enclosure: EnclosureConfig;
  dims: EnclosureDims;
  projectRef: React.MutableRefObject<DinSlotProjectFn | null>;
}> = ({
  boxW,
  boxH,
  preset,
  trigger,
  controlsDisabled,
  activeOffsetX,
  enclosure,
  dims,
  projectRef,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, gl, invalidate } = useThree();
  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const orbitButtons = useOrbitMouseButtons(mouseConfig);
  const targetPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.mouseButtons = orbitButtons as unknown as OrbitControlsImpl['mouseButtons'];
    }
  }, [orbitButtons]);

  // Register exact screen-to-DIN-rail slot raycaster for 3D catalog drag-and-drop & module moving
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(dims.modZBase + 0.024));
    const hit = new THREE.Vector3();

    projectRef.current = (clientX, clientY, widthM) => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;

      const localX = hit.x - activeOffsetX;
      const localY = hit.y;
      if (Math.abs(localX) > dims.railSpanW / 2 + 0.048) return null;

      // Pick nearest DIN rail within generous ±70mm vertical capture window
      let bestRail = -1;
      let bestDy = 0.072;
      for (let r = 0; r < enclosure.railsCount; r++) {
        const ry = dims.topRailCenterY - r * RAIL_PITCH_Y;
        const dy = Math.abs(localY - ry);
        if (dy < bestDy) {
          bestDy = dy;
          bestRail = r;
        }
      }
      if (bestRail < 0) return null;

      const rawSlot = Math.round((localX + dims.railSpanW / 2) / MOD_W - widthM / 2);
      const slotM = Math.max(0, Math.min(enclosure.modulesPerRail - widthM, rawSlot));
      return { railIndex: bestRail, slotM };
    };

    return () => {
      projectRef.current = null;
    };
  }, [camera, gl, activeOffsetX, enclosure.railsCount, enclosure.modulesPerRail, dims, projectRef]);

  useEffect(() => {
    const span = Math.max(boxW, boxH);
    const dist = Math.max(0.64, span * 1.58);
    const look = new THREE.Vector3(0, 0, 0.04);
    let pos: THREE.Vector3;
    switch (preset) {
      case 'front':
        pos = new THREE.Vector3(0, 0, dist);
        break;
      case 'closeup':
        pos = new THREE.Vector3(0, boxH * 0.06, dist * 0.58);
        break;
      case 'side':
        pos = new THREE.Vector3(dist * 0.72, dist * 0.14, dist * 0.76);
        break;
      case 'iso':
      default:
        pos = new THREE.Vector3(dist * 0.36, dist * 0.16, dist * 0.94);
        break;
    }
    targetPosRef.current = pos;
    targetLookRef.current = look;
    invalidate();
  }, [preset, trigger, boxW, boxH, invalidate]);

  useFrame((_, delta) => {
    if (!targetPosRef.current || !targetLookRef.current || !controlsRef.current) return;
    const speed = Math.min(1, delta * 7);
    camera.position.lerp(targetPosRef.current, speed);
    controlsRef.current.target.lerp(targetLookRef.current, speed);
    controlsRef.current.update();
    if (camera.position.distanceTo(targetPosRef.current) < 0.005) {
      targetPosRef.current = null;
      targetLookRef.current = null;
    } else {
      invalidate();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!controlsDisabled}
      mouseButtons={orbitButtons as unknown as OrbitControlsImpl['mouseButtons']}
      enableDamping
      dampingFactor={0.09}
      zoomToCursor
      minDistance={0.18}
      maxDistance={Math.max(2.6, boxW * 2.8)}
      onStart={() => {
        targetPosRef.current = null;
        targetLookRef.current = null;
      }}
    />
  );
};

/**
 * Realistic Flat ВВГнг-LS Cable in Cross-Section:
 * - Rounded flat black PVC jacket passing through an oval rubber gland in the enclosure wall.
 * - Cleanly cut flat interior cross-section showing inner bedding, individual colored conductor
 *   insulations, and shiny copper cores — every conductor in the cut face is an active 3D terminal!
 */
const FlatCableEntry3D: React.FC<{
  position: [number, number, number];
  side: 'top' | 'bottom';
  moduleId: string;
  cores: { id: string; role: WireRole }[];
  material?: ConductorMaterial;
  allModules: PlacedDinModule[];
  wiringMode: boolean;
  pendingTerminal: DinTerminalRef | null;
  isHot?: boolean;
  isFire?: boolean;
  showFuturePeCap?: boolean;
  interactive?: boolean;
  onClickTerminal?: (ref: DinTerminalRef) => void;
  onClickBody?: () => void;
  labelNode?: React.ReactNode;
}> = React.memo(
  ({
    position,
    side,
    moduleId,
    cores,
    material = 'cu',
    allModules,
    wiringMode,
    pendingTerminal,
    isHot,
    isFire,
    showFuturePeCap,
    interactive = true,
    onClickTerminal,
    onClickBody,
    labelNode,
  }) => {
    const [hoveredCoreId, setHoveredCoreId] = useState<string | null>(null);
    const [bodyHover, setBodyHover] = useState(false);

    const dir = side === 'bottom' ? -1 : 1;
    const totalVisCores = cores.length + (showFuturePeCap ? 1 : 0);
    const cableT = 0.0074; // 7.4 mm flat cable thickness
    const cableW = Math.max(0.014, totalVisCores * FLAT_CORE_PITCH + 0.0044);
    const flatMidW = Math.max(0.004, cableW - cableT);
    const outerProtrude = 0.032;
    const innerDepth = 0.015;
    const jacketLen = outerProtrude + innerDepth;
    const jacketCenterY = dir * ((outerProtrude - innerDepth) / 2);
    const cutFaceY = -dir * innerDepth;

    const jacketColor = isFire
      ? '#ef4444'
      : isHot
        ? '#f97316'
        : bodyHover
          ? '#334155'
          : '#181e27';

    return (
      <group position={position}>
        {/* Oval dark-slate rubber gland grommet seated in the enclosure wall */}
        <group position={[0, dir * 0.001, 0]}>
          <mesh>
            <boxGeometry args={[flatMidW + 0.002, 0.014, cableT + 0.0046]} />
            <meshStandardMaterial color="#475569" roughness={0.44} metalness={0.28} />
          </mesh>
          {[-flatMidW / 2 - 0.001, flatMidW / 2 + 0.001].map((ex, i) => (
            <mesh key={`gl-cap-${i}`} position={[ex, 0, 0]}>
              <cylinderGeometry
                args={[(cableT + 0.0046) / 2, (cableT + 0.0046) / 2, 0.014, 10]}
              />
              <meshStandardMaterial color="#475569" roughness={0.44} metalness={0.28} />
            </mesh>
          ))}
        </group>

        {/* Rounded Flat Black ВВГнг-LS Outer Jacket */}
        <group
          position={[0, jacketCenterY, 0]}
          onPointerOver={(e) => {
            if (!interactive || !onClickBody) return;
            e.stopPropagation();
            setBodyHover(true);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={(e) => {
            if (!interactive || !onClickBody) return;
            e.stopPropagation();
            setBodyHover(false);
            document.body.style.cursor = 'auto';
          }}
          onClick={(e) => {
            if (!interactive || !onClickBody) return;
            e.stopPropagation();
            onClickBody();
          }}
        >
          <mesh castShadow>
            <boxGeometry args={[flatMidW, jacketLen, cableT]} />
            <meshStandardMaterial
              color={jacketColor}
              emissive={isFire ? '#ef4444' : isHot ? '#f97316' : '#000000'}
              emissiveIntensity={isFire ? 1.4 : isHot ? 0.65 : 0}
              roughness={0.54}
            />
          </mesh>
          {[-flatMidW / 2, flatMidW / 2].map((ex, i) => (
            <mesh key={`jk-edge-${i}`} position={[ex, 0, 0]} castShadow>
              <cylinderGeometry args={[cableT / 2, cableT / 2, jacketLen, 10]} />
              <meshStandardMaterial
                color={jacketColor}
                emissive={isFire ? '#ef4444' : isHot ? '#f97316' : '#000000'}
                emissiveIntensity={isFire ? 1.4 : isHot ? 0.65 : 0}
                roughness={0.54}
              />
            </mesh>
          ))}
        </group>

        {/* Clean Inner Cross-Section Cut Face (Light PVC Bedding + Individual Conductor Cores!) */}
        <group position={[0, cutFaceY, 0]}>
          {/* Inner white-gray PVC bedding showing the clean flat cable slice */}
          <mesh position={[0, -dir * 0.0005, 0]}>
            <boxGeometry args={[Math.max(0.003, flatMidW - 0.0008), 0.0014, cableT - 0.0022]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.65} />
          </mesh>
          {[-Math.max(0.0015, (flatMidW - 0.0008) / 2), Math.max(0.0015, (flatMidW - 0.0008) / 2)].map(
            (ex, i) => (
              <mesh key={`bed-${i}`} position={[ex, -dir * 0.0005, 0]}>
                <cylinderGeometry
                  args={[(cableT - 0.0022) / 2, (cableT - 0.0022) / 2, 0.0014, 10]}
                />
                <meshStandardMaterial color="#cbd5e1" roughness={0.65} />
              </mesh>
            )
          )}

          {/* Individual Colored Conductor Cross-Sections = Active Clickable Connection Points */}
          {cores.map((core, cIdx) => {
            const ox = (cIdx - (totalVisCores - 1) / 2) * FLAT_CORE_PITCH;
            const ref: DinTerminalRef = { moduleId, terminalId: core.id };
            const isPend =
              pendingTerminal?.moduleId === moduleId &&
              pendingTerminal?.terminalId === core.id;
            const isBlocked =
              Boolean(pendingTerminal) &&
              !isPend &&
              !checkTerminalCompatibility(pendingTerminal!, ref, allModules).ok;
            const isCoreHover = hoveredCoreId === core.id;

            return (
              <group key={core.id} position={[ox, -dir * 0.0026, 0]}>
                {/* Colored conductor insulation ring protruding slightly from the cut */}
                <mesh>
                  <cylinderGeometry args={[0.00215, 0.00215, 0.0052, 12]} />
                  <meshStandardMaterial
                    color={WIRE_ROLE_COLORS[core.role]}
                    roughness={0.34}
                    emissive={
                      isPend
                        ? '#f59e0b'
                        : isCoreHover && wiringMode && !isBlocked
                          ? '#ffffff'
                          : '#000000'
                    }
                    emissiveIntensity={isPend ? 0.9 : isCoreHover ? 0.55 : 0}
                  />
                </mesh>
                {/* Shiny bare copper (Cu) OR silver-matte aluminum (Al) conductor core inside the cut cross-section */}
                <mesh position={[0, -dir * 0.0008, 0]}>
                  <cylinderGeometry args={[0.0011, 0.0011, 0.0054, 10]} />
                  <meshStandardMaterial
                    color={material === 'al' ? '#d1d5db' : '#d97706'}
                    roughness={material === 'al' ? 0.32 : 0.2}
                    metalness={material === 'al' ? 0.85 : 0.92}
                  />
                </mesh>

                {/* Active clickable terminal point & glowing ring in Wiring Mode */}
                {interactive && (wiringMode || isPend) && onClickTerminal && (
                  <>
                    <mesh
                      position={[0, -dir * 0.0016, 0.0024]}
                      onPointerOver={(e) => {
                        e.stopPropagation();
                        setHoveredCoreId(core.id);
                        document.body.style.cursor = isBlocked ? 'not-allowed' : 'crosshair';
                      }}
                      onPointerOut={(e) => {
                        e.stopPropagation();
                        setHoveredCoreId(null);
                        document.body.style.cursor = 'auto';
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClickTerminal(ref);
                      }}
                    >
                      <sphereGeometry args={[0.0036, 10, 10]} />
                      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                    </mesh>
                    <mesh position={[0, -dir * 0.002, 0.0026]}>
                      <ringGeometry args={[0.0024, 0.004, 16]} />
                      <meshBasicMaterial
                        color={
                          isPend
                            ? '#f59e0b'
                            : isBlocked
                              ? '#ef4444'
                              : isCoreHover
                                ? '#ffffff'
                                : WIRE_ROLE_COLORS[core.role]
                        }
                        transparent
                        opacity={isBlocked ? 0.35 : 0.96}
                        side={THREE.DoubleSide}
                      />
                    </mesh>
                  </>
                )}
              </group>
            );
          })}

          {/* Optional capped 3rd PE core for TN-C "3 жилы на вырост" (isolated in black cap) */}
          {showFuturePeCap && (
            <group
              position={[
                (cores.length - (totalVisCores - 1) / 2) * FLAT_CORE_PITCH,
                -dir * 0.003,
                0,
              ]}
            >
              <mesh>
                <cylinderGeometry args={[0.002, 0.002, 0.0048, 10]} />
                <meshStandardMaterial color="#84cc16" roughness={0.4} />
              </mesh>
              <mesh position={[0, -dir * 0.0032, 0]}>
                <cylinderGeometry args={[0.0024, 0.0024, 0.0045, 10]} />
                <meshStandardMaterial color="#0f172a" roughness={0.62} />
              </mesh>
            </group>
          )}
        </group>

        {labelNode}
      </group>
    );
  }
);

/** Free Gray Rubber Membrane Knockout Gland Plug on Top/Bottom Enclosure Wall */
const FreeGlandKnockout3D: React.FC<{
  slot: GlandSlotSpec;
  wallY: number;
  z: number;
  onAdd: () => void;
}> = React.memo(({ slot, wallY, z, onAdd }) => {
  const [hovered, setHovered] = useState(false);
  const dir = slot.side === 'bottom' ? -1 : 1;

  return (
    <group
      position={[slot.x, wallY, z]}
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
        onAdd();
      }}
    >
      {/* Oval rubber knockout membrane seated flush in enclosure wall */}
      <mesh>
        <boxGeometry args={[0.015, 0.0155, 0.01]} />
        <meshStandardMaterial
          color={hovered ? '#38bdf8' : '#64748b'}
          emissive={hovered ? '#0284c7' : '#000000'}
          emissiveIntensity={hovered ? 0.55 : 0}
          roughness={0.5}
        />
      </mesh>
      {[-0.0075, 0.0075].map((ex, i) => (
        <mesh key={`ko-end-${i}`} position={[ex, 0, 0]}>
          <cylinderGeometry args={[0.005, 0.005, 0.0155, 10]} />
          <meshStandardMaterial
            color={hovered ? '#38bdf8' : '#64748b'}
            emissive={hovered ? '#0284c7' : '#000000'}
            emissiveIntensity={hovered ? 0.55 : 0}
            roughness={0.5}
          />
        </mesh>
      ))}
      {/* Inner recessed slit dot on outer face */}
      <mesh position={[0, dir * 0.0082, 0]}>
        <boxGeometry args={[0.012, 0.0012, 0.0022]} />
        <meshBasicMaterial color={hovered ? '#ffffff' : '#1e293b'} />
      </mesh>

      {hovered && (
        <Html
          position={[0, dir * 0.026, 0]}
          center
          zIndexRange={[18, 1]}
          style={{ pointerEvents: 'none' }}
        >
          <div className="elec-3d-gland-hint">
            + Кабель ({slot.side === 'top' ? 'верх' : 'низ'},{' '}
            {slot.row === 0 ? 'задний ряд' : 'передний ряд'})
          </div>
        </Html>
      )}
    </group>
  );
});

/** Thick Inter-Panel Feeder Cable arching cleanly from Source Panel to Target Panel ВВОД */
const InterPanelFeeder3D: React.FC<{
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  label: string;
}> = React.memo(({ fromPos, toPos, label }) => {
  const { geom, midPt } = useMemo(() => {
    const peakY = Math.max(fromPos.y, toPos.y) + 0.075;
    const pts = [
      fromPos.clone(),
      new THREE.Vector3(fromPos.x, peakY, fromPos.z),
      new THREE.Vector3(toPos.x, peakY, toPos.z),
      toPos.clone(),
    ];
    const curve = buildRoundedOrthogonalPath(pts, 0.022);
    return {
      geom: new THREE.TubeGeometry(curve, 36, 0.0068, 10, false),
      midPt: new THREE.Vector3((fromPos.x + toPos.x) / 2, peakY + 0.022, (fromPos.z + toPos.z) / 2),
    };
  }, [fromPos, toPos]);

  useEffect(() => () => geom.dispose(), [geom]);

  return (
    <group>
      <mesh geometry={geom} castShadow>
        <meshStandardMaterial color="#181e27" roughness={0.48} />
      </mesh>
      <Html position={[midPt.x, midPt.y, midPt.z]} center zIndexRange={[14, 1]} style={{ pointerEvents: 'none' }}>
        <div className="elec-3d-feed-tag">{label}</div>
      </Html>
    </group>
  );
});

/** Inactive Sibling Electrical Panel rendered side-by-side in 3D (click to focus & edit!) */
const SiblingPanel3D: React.FC<{
  panel: ElectricalPanelEntry;
  offsetX: number;
  showDoor: boolean;
  doorOpen: boolean;
  showOutgoingCables: boolean;
  onSelect: () => void;
}> = React.memo(({ panel, offsetX, showDoor, doorOpen, showOutgoingCables, onSelect }) => {
  const dims = useMemo(() => computeEnclosureDims(panel.enclosure), [panel.enclosure]);
  const glandLayout = useMemo(
    () => mapOutgoingCablesToGlands(panel.enclosure, panel.outgoingCables),
    [panel.enclosure, panel.outgoingCables]
  );
  const inFeedSlot = glandLayout.slots.find((s) => s.reservedForFeed);
  const inFeedCores = useMemo(() => getFeedCoresForEnclosure(panel.enclosure), [panel.enclosure]);
  const bodyHex = dims.isNku ? '#cbd5e1' : '#f1f5f9';
  const interiorHex = dims.isNku ? '#64748b' : '#cbd5e1';
  const getRailY = (railIndex: number) => dims.topRailCenterY - railIndex * RAIL_PITCH_Y;
  const getModX = (slotM: number, widthM: number) =>
    -dims.railSpanW / 2 + (slotM + widthM / 2) * MOD_W;

  return (
    <group
      position={[offsetX, 0, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Enclosure box */}
      <mesh position={[0, 0, dims.backWallZ / 2]} castShadow receiveShadow>
        <boxGeometry args={[dims.boxW, dims.boxH, dims.backWallZ]} />
        <meshStandardMaterial color={bodyHex} roughness={0.44} metalness={dims.isNku ? 0.45 : 0.1} />
      </mesh>
      <mesh position={[0, dims.boxH / 2 - 0.007, dims.boxD / 2]} castShadow>
        <boxGeometry args={[dims.boxW, 0.014, dims.boxD]} />
        <meshStandardMaterial color={bodyHex} roughness={0.4} />
      </mesh>
      <mesh position={[0, -dims.boxH / 2 + 0.007, dims.boxD / 2]} castShadow>
        <boxGeometry args={[dims.boxW, 0.014, dims.boxD]} />
        <meshStandardMaterial color={bodyHex} roughness={0.4} />
      </mesh>
      <mesh position={[-dims.boxW / 2 + 0.007, 0, dims.boxD / 2]} castShadow>
        <boxGeometry args={[0.014, dims.boxH - 0.028, dims.boxD]} />
        <meshStandardMaterial color={bodyHex} roughness={0.4} />
      </mesh>
      <mesh position={[dims.boxW / 2 - 0.007, 0, dims.boxD / 2]} castShadow>
        <boxGeometry args={[0.014, dims.boxH - 0.028, dims.boxD]} />
        <meshStandardMaterial color={bodyHex} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, dims.backWallZ + 0.002]}>
        <boxGeometry args={[dims.boxW - 0.028, dims.boxH - 0.028, 0.003]} />
        <meshStandardMaterial color={interiorHex} roughness={0.52} metalness={0.35} />
      </mesh>

      {/* DIN rails */}
      {Array.from({ length: panel.enclosure.railsCount }, (_, rIdx) => (
        <mesh key={`s-din-${rIdx}`} position={[0, getRailY(rIdx), dims.railZ]}>
          <boxGeometry args={[dims.railSpanW + 0.024, 0.035, 0.005]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.85} />
        </mesh>
      ))}

      {/* Installed DIN modules (read-only visual preview) */}
      {panel.modules.map((mod) => {
        const tpl = resolveDinTemplate(mod.templateId);
        if (!tpl) return null;
        return (
          <DinModule3D
            key={mod.id}
            mod={mod}
            allModules={panel.modules}
            x={getModX(mod.slotM, tpl.widthM)}
            y={getRailY(mod.railIndex)}
            zBase={dims.modZBase}
            isSelected={false}
            traceRelation={null}
            isEnergized={true}
            hasError={false}
            wiringMode={false}
            pendingTerminal={null}
            liveA={0}
            cableTempC={24}
            thermalPct={0}
            simActive={false}
            voltageV={230}
            rknTripped={false}
            onSelect={onSelect}
            onToggle={onSelect}
            onTestRcd={onSelect}
            onClickTerminal={() => {}}
          />
        );
      })}

      {/* Flat incoming feeder */}
      {inFeedSlot && (
        <FlatCableEntry3D
          position={[inFeedSlot.x, dims.boxH / 2, dims.railZ + inFeedSlot.zOffset]}
          side="top"
          moduleId={IN_FEED_ID}
          cores={inFeedCores}
          allModules={panel.modules}
          wiringMode={false}
          pendingTerminal={null}
          interactive={false}
        />
      )}

      {/* Flat outgoing cables */}
      {showOutgoingCables &&
        panel.outgoingCables.map((cab) => {
          const slot = glandLayout.cableToSlot.get(cab.id);
          if (!slot) return null;
          return (
            <FlatCableEntry3D
              key={cab.id}
              position={[
                slot.x,
                slot.side === 'bottom' ? -dims.boxH / 2 : dims.boxH / 2,
                dims.railZ + slot.zOffset,
              ]}
              side={slot.side}
              moduleId={makeOutgoingCableModuleId(cab.id)}
              cores={getOutgoingCoresForCable(cab, panel.enclosure)}
              allModules={panel.modules}
              wiringMode={false}
              pendingTerminal={null}
              interactive={false}
            />
          );
        })}

      {/* Bottom N & PE blocks */}
      <mesh position={[dims.busNX, dims.busBarY, dims.busBarZ]}>
        <boxGeometry args={[dims.busHalfW * 2 + 0.012, 0.022, 0.018]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.34} />
      </mesh>
      {panel.enclosure.earthing !== 'tn-c' && (
        <mesh position={[dims.busPEX, dims.busBarY, dims.busBarZ]}>
          <boxGeometry args={[dims.busHalfW * 2 + 0.012, 0.022, 0.018]} />
          <meshStandardMaterial color="#15803d" roughness={0.35} />
        </mesh>
      )}

      {showDoor && (
        <HingedDoor3D
          boxW={dims.boxW}
          boxH={dims.boxH}
          boxD={dims.boxD}
          doorType={panel.enclosure.doorType}
          doorOpen={doorOpen}
          isNku={dims.isNku}
        />
      )}

      {/* Clickable Overhead Panel Code Badge */}
      <Html
        position={[0, dims.boxH / 2 + 0.095, dims.boxD * 0.4]}
        center
        zIndexRange={[16, 1]}
        style={{ pointerEvents: 'auto' }}
      >
        <button
          type="button"
          className="elec-3d-panel-badge"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          <strong>{panel.code}</strong>
          <span>{panel.enclosure.totalModules}М · клик для выбора</span>
        </button>
      </Html>
    </group>
  );
});

/** Hinged 3D transparent, smoked tinted glass, or solid front door with metallic hinges */
const HingedDoor3D: React.FC<{
  boxW: number;
  boxH: number;
  boxD: number;
  doorType: EnclosureConfig['doorType'];
  doorOpen: boolean;
  isNku: boolean;
  frameColorOverride?: string;
}> = ({ boxW, boxH, boxD, doorType, doorOpen, isNku, frameColorOverride }) => {
  const hingeRef = useRef<THREE.Group | null>(null);
  useFrame((_, delta) => {
    if (!hingeRef.current) return;
    const targetY = doorOpen ? -Math.PI * 0.64 : 0;
    hingeRef.current.rotation.y = THREE.MathUtils.lerp(
      hingeRef.current.rotation.y,
      targetY,
      Math.min(1, delta * 8)
    );
  });

  if (doorType === 'none') return null;

  const isTransparent = doorType === 'transparent';
  const isSmoked = doorType === 'smoked-glass';
  const isGlass = isTransparent || isSmoked;
  const frameColor = frameColorOverride ?? (isNku ? '#cbd5e1' : '#f4f6f8');

  return (
    <group ref={hingeRef} position={[-boxW / 2 + 0.006, 0, boxD + 0.006]}>
      {/* Two metallic door hinges */}
      {[boxH * 0.34, -boxH * 0.34].map((hy, i) => (
        <mesh key={`hinge-${i}`} position={[0.004, hy, -0.003]}>
          <boxGeometry args={[0.012, 0.022, 0.01]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.82} />
        </mesh>
      ))}
      <group position={[boxW / 2 - 0.006, 0, 0]}>
        <mesh position={[0, boxH / 2 - 0.014, 0]} castShadow>
          <boxGeometry args={[boxW - 0.004, 0.028, 0.012]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={isNku ? 0.38 : 0.06} />
        </mesh>
        <mesh position={[0, -boxH / 2 + 0.014, 0]} castShadow>
          <boxGeometry args={[boxW - 0.004, 0.028, 0.012]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={isNku ? 0.38 : 0.06} />
        </mesh>
        <mesh position={[-boxW / 2 + 0.014, 0, 0]} castShadow>
          <boxGeometry args={[0.028, boxH - 0.056, 0.012]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={isNku ? 0.38 : 0.06} />
        </mesh>
        <mesh position={[boxW / 2 - 0.014, 0, 0]} castShadow>
          <boxGeometry args={[0.028, boxH - 0.056, 0.012]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={isNku ? 0.38 : 0.06} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[boxW - 0.056, boxH - 0.056, 0.005]} />
          <meshStandardMaterial
            color={isSmoked ? '#070b14' : isTransparent ? '#334155' : frameColor}
            transparent={isGlass}
            opacity={isSmoked ? 0.44 : isTransparent ? 0.22 : 0.96}
            roughness={isGlass ? 0.06 : 0.38}
            metalness={isSmoked ? 0.28 : isTransparent ? 0.15 : isNku ? 0.32 : 0.05}
            depthWrite={!isGlass}
          />
        </mesh>
        <mesh position={[boxW / 2 - 0.018, 0, 0.01]}>
          <boxGeometry args={[0.011, 0.044, 0.008]} />
          <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.75} />
        </mesh>
      </group>
    </group>
  );
};

export const ElectricalScene3D: React.FC<ElectricalScene3DProps> = ({
  panels,
  activePanelId,
  enclosure,
  modules,
  wires,
  outgoingCables,
  editingCableId,
  selectedModuleId,
  selectedWireId,
  movingModuleId,
  wiringMode,
  pendingTerminal,
  energizedMap,
  moduleIssueMap,
  sim,
  showDoor,
  doorOpen,
  showPlastron,
  showInternalWires,
  showOutgoingCables,
  hiddenWireIds,
  highlightedWireIds,
  theme,
  canvasBgColor,
  cameraPreset,
  cameraTrigger,
  onRegisterDragDrop,
  onSelectPanel,
  onSelectModule,
  onSelectWire,
  onOpenWireDialog,
  onToggleSwitch,
  onTestRcd,
  onCycleAtsPosition,
  onToggleAtsMode,
  onToggleSmartChannel,
  onClickTerminal,
  onOpenCableDialog,
  onOpenIncomingDialog,
  onAddOutgoingCable,
  onAddCableAtSlot,
  onDropTemplateAt,
  onMoveModuleAt,
  onModuleContextMenu,
  onCancelMove,
}) => {
  const bgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const isLight = isLightHexColor(bgColor);

  const projectRef = useRef<DinSlotProjectFn | null>(null);
  const [dragGhost, setDragGhost] = useState<DinGhostPreview | null>(null);
  const dragGhostRef = useRef<DinGhostPreview | null>(null);
  const [grabLock, setGrabLock] = useState(false);
  const [draggingModuleId, setDraggingModuleId] = useState<string | null>(null);
  const [holdRing, setHoldRing] = useState<{ x: number; y: number; label: string } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const grabRef = useRef<{
    moduleId: string;
    widthM: number;
    label: string;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    active: boolean;
  } | null>(null);

  const cancelHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldRing(null);
  };

  const updateGhost = (next: DinGhostPreview | null) => {
    dragGhostRef.current = next;
    setDragGhost(next);
  };

  // Register HTML5 catalog drag-and-drop handlers onto 3D DIN rails
  useEffect(() => {
    if (!onRegisterDragDrop) return;
    onRegisterDragDrop({
      onDragOverPoint: (clientX, clientY, templateId) => {
        const tpl = resolveDinTemplate(templateId);
        if (!tpl || !projectRef.current) {
          updateGhost(null);
          return;
        }
        const hit = projectRef.current(clientX, clientY, tpl.widthM);
        if (!hit) {
          updateGhost(null);
          return;
        }
        const valid = canPlaceDinModule(
          modules,
          enclosure,
          hit.railIndex,
          hit.slotM,
          tpl.widthM
        );
        updateGhost({
          railIndex: hit.railIndex,
          slotM: hit.slotM,
          widthM: tpl.widthM,
          valid,
          label: tpl.shortName,
        });
      },
      onDragLeave: () => {
        updateGhost(null);
      },
      onDropPoint: (clientX, clientY, templateId) => {
        const tpl = resolveDinTemplate(templateId);
        const hit = tpl && projectRef.current ? projectRef.current(clientX, clientY, tpl.widthM) : null;
        updateGhost(null);
        if (tpl && hit) {
          onDropTemplateAt(templateId, hit.railIndex, hit.slotM);
        }
      },
    });
  }, [onRegisterDragDrop, modules, enclosure, onDropTemplateAt]);

  // Direct 3D LMB long-press (450 ms) grab-and-drag of already-installed DIN modules + Inspector "Переместить" mode
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (grabRef.current) {
        const g = grabRef.current;
        g.curX = e.clientX;
        g.curY = e.clientY;
        // If user moves mouse > 7px BEFORE the 450 ms hold completes, treat as camera orbit (cancel drag!)
        if (!g.active && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 7) {
          cancelHoldTimer();
          grabRef.current = null;
          setGrabLock(false);
          return;
        }
        if (g.active && projectRef.current) {
          const hit = projectRef.current(e.clientX, e.clientY, g.widthM);
          if (!hit) {
            updateGhost(null);
          } else {
            const valid = canPlaceDinModule(
              modules,
              enclosure,
              hit.railIndex,
              hit.slotM,
              g.widthM,
              g.moduleId
            );
            updateGhost({
              railIndex: hit.railIndex,
              slotM: hit.slotM,
              widthM: g.widthM,
              valid,
              label: g.label,
            });
          }
        }
        return;
      }

      if (movingModuleId && projectRef.current) {
        const mod = modules.find((m) => m.id === movingModuleId);
        const tpl = mod ? resolveDinTemplate(mod.templateId) : null;
        if (!mod || !tpl) return;
        const hit = projectRef.current(e.clientX, e.clientY, tpl.widthM);
        if (!hit) {
          updateGhost(null);
        } else {
          const valid = canPlaceDinModule(
            modules,
            enclosure,
            hit.railIndex,
            hit.slotM,
            tpl.widthM,
            mod.id
          );
          updateGhost({
            railIndex: hit.railIndex,
            slotM: hit.slotM,
            widthM: tpl.widthM,
            valid,
            label: mod.label,
          });
        }
      }
    };

    const onPointerUp = () => {
      if (grabRef.current) {
        const g = grabRef.current;
        const ghost = dragGhostRef.current;
        cancelHoldTimer();
        grabRef.current = null;
        setGrabLock(false);
        setDraggingModuleId(null);
        updateGhost(null);
        document.body.style.cursor = 'auto';
        if (g.active && ghost && ghost.valid) {
          onMoveModuleAt(g.moduleId, ghost.railIndex, ghost.slotM);
        }
        return;
      }

      if (movingModuleId && dragGhostRef.current?.valid) {
        const ghost = dragGhostRef.current;
        updateGhost(null);
        onMoveModuleAt(movingModuleId, ghost.railIndex, ghost.slotM);
        onCancelMove?.();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (grabRef.current) {
          cancelHoldTimer();
          grabRef.current = null;
          setGrabLock(false);
          setDraggingModuleId(null);
          updateGhost(null);
          document.body.style.cursor = 'auto';
        }
        if (movingModuleId) {
          updateGhost(null);
          onCancelMove?.();
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modules, enclosure, movingModuleId, onMoveModuleAt, onCancelMove]);

  const dims = useMemo(() => computeEnclosureDims(enclosure), [enclosure]);
  const {
    isNku,
    railSpanW,
    sidePad,
    boxW,
    boxH,
    boxD,
    backWallZ,
    railZ,
    modZBase,
    wireEntryZ,
    topRailCenterY,
    busBarY,
    busBarZ,
    busPEX,
    busNX,
    busHalfW,
  } = dims;

  const getRailY = (railIndex: number) => topRailCenterY - railIndex * RAIL_PITCH_Y;
  const getModuleCenterX = (slotM: number, widthM: number) =>
    -railSpanW / 2 + (slotM + widthM / 2) * MOD_W;
  const busTerminalsCount = 10;

  // Compute side-by-side layout for multi-panel projects
  const panelLayout = useMemo(() => {
    const gap = 0.095;
    const list =
      panels.length > 0
        ? panels
        : [
            {
              id: activePanelId,
              code: 'ЩР-1',
              enclosure,
              modules,
              wires,
              outgoingCables,
            },
          ];
    const entryDims = list.map((p) =>
      p.id === activePanelId ? dims : computeEnclosureDims(p.enclosure)
    );
    const totalW =
      entryDims.reduce((sum, d) => sum + d.boxW, 0) + Math.max(0, list.length - 1) * gap;
    const maxH = Math.max(...entryDims.map((d) => d.boxH));

    let cursorX = -totalW / 2;
    const placed = list.map((panel, i) => {
      const d = entryDims[i];
      const offsetX = cursorX + d.boxW / 2;
      cursorX += d.boxW + gap;
      return { panel, dims: d, offsetX };
    });

    const activeEntry = placed.find((x) => x.panel.id === activePanelId) ?? placed[0];
    const placedById = new Map(placed.map((x) => [x.panel.id, x]));

    // Build inter-panel feeder connections
    const feeders: { id: string; fromPos: THREE.Vector3; toPos: THREE.Vector3; label: string }[] = [];
    for (const item of placed) {
      if (!item.panel.feedFromPanelId) continue;
      const src = placedById.get(item.panel.feedFromPanelId);
      if (!src) continue;
      const srcSlots = mapOutgoingCablesToGlands(src.panel.enclosure, src.panel.outgoingCables).slots;
      const dstSlots = mapOutgoingCablesToGlands(item.panel.enclosure, item.panel.outgoingCables).slots;
      const srcFeedOut = srcSlots.filter((s) => s.side === 'top' && s.row === 0).slice(-1)[0];
      const dstFeedIn = dstSlots.find((s) => s.reservedForFeed);
      const fromPos = new THREE.Vector3(
        src.offsetX + (srcFeedOut?.x ?? src.dims.boxW / 2 - 0.05),
        src.dims.boxH / 2 + 0.025,
        src.dims.railZ + (srcFeedOut?.zOffset ?? -0.028)
      );
      const toPos = new THREE.Vector3(
        item.offsetX + (dstFeedIn?.x ?? -item.dims.boxW / 2 + 0.044),
        item.dims.boxH / 2 + 0.025,
        item.dims.railZ + (dstFeedIn?.zOffset ?? -0.028)
      );
      feeders.push({
        id: `feed-${src.panel.id}-${item.panel.id}`,
        fromPos,
        toPos,
        label: `Питание ${src.panel.code} → ${item.panel.code}`,
      });
    }

    return {
      placed,
      activeOffsetX: activeEntry?.offsetX ?? 0,
      activeCode: activeEntry?.panel.code ?? 'ЩР-1',
      totalSpanW: totalW,
      maxBoxH: maxH,
      feeders,
    };
  }, [panels, activePanelId, enclosure, modules, wires, outgoingCables, dims]);

  // 2-row staggered (chessboard) gland matrix on TOP & BOTTOM walls
  const hasReserveFeed = useMemo(() => panelHasReserveFeed(modules), [modules]);
  const glandLayout = useMemo(
    () => mapOutgoingCablesToGlands(enclosure, outgoingCables, hasReserveFeed),
    [enclosure, outgoingCables, hasReserveFeed]
  );

  const inFeedSlot = useMemo(
    () => glandLayout.slots.find((s) => s.reservedForFeed) ?? glandLayout.slots[0],
    [glandLayout]
  );

  const reserveFeedSlot = useMemo(
    () => glandLayout.slots.find((s) => s.reservedForReserveFeed) ?? null,
    [glandLayout]
  );

  const inFeedCores = useMemo(() => getFeedCoresForEnclosure(enclosure), [enclosure]);

  const showFuturePeCap =
    enclosure.earthing === 'tn-c' && enclosure.cableCoresMode === '3-wire-future-pe';

  const resolveTerminal3D = (
    ref: DinTerminalRef
  ): { pos: THREE.Vector3; dirY: number; railIndex: number; isGland?: boolean; glandRow?: 0 | 1 } | null => {
    if (ref.moduleId === IN_FEED_ID || ref.moduleId === IN_RESERVE_FEED_ID) {
      const targetSlot = ref.moduleId === IN_RESERVE_FEED_ID ? reserveFeedSlot : inFeedSlot;
      if (!targetSlot) return null;
      const cIdx = Math.max(
        0,
        inFeedCores.findIndex((c) => c.id === ref.terminalId)
      );
      const slotX = targetSlot.x;
      const slotZ = railZ + targetSlot.zOffset;
      const x = slotX + (cIdx - (inFeedCores.length - 1) / 2) * FLAT_CORE_PITCH;
      const isBot = targetSlot.side === 'bottom';
      return {
        pos: new THREE.Vector3(x, isBot ? -boxH / 2 + 0.0175 : boxH / 2 - 0.0175, slotZ),
        dirY: isBot ? 1 : -1,
        railIndex: isBot ? enclosure.railsCount : -1,
        isGland: true,
        glandRow: 0,
      };
    }

    if (isOutgoingCableRef(ref.moduleId)) {
      const cabId = getOutgoingCableId(ref.moduleId);
      const cab = outgoingCables.find((c) => c.id === cabId);
      if (!cab) return null;
      const slot = glandLayout.cableToSlot.get(cab.id);
      if (!slot) return null;
      const cores = getOutgoingCoresForCable(cab, enclosure);
      const totalVisCores = cores.length + (showFuturePeCap ? 1 : 0);
      const cIdx = Math.max(
        0,
        cores.findIndex((c) => c.id === ref.terminalId)
      );
      const x = slot.x + (cIdx - (totalVisCores - 1) / 2) * FLAT_CORE_PITCH;
      const isBottom = slot.side === 'bottom';
      const y = isBottom ? -boxH / 2 + 0.0175 : boxH / 2 - 0.0175;
      return {
        pos: new THREE.Vector3(x, y, railZ + slot.zOffset),
        dirY: isBottom ? 1 : -1,
        railIndex: isBottom ? enclosure.railsCount : -1,
        isGland: true,
        glandRow: slot.row,
      };
    }

    if (ref.moduleId === BUS_N_ID || ref.moduleId === BUS_PE_ID) {
      const idx = Math.min(
        busTerminalsCount - 1,
        Math.max(0, parseInt(ref.terminalId.split('-')[1] ?? '0', 10) || 0)
      );
      const cx = ref.moduleId === BUS_N_ID ? busNX : busPEX;
      const x = cx - busHalfW + ((idx + 0.5) / busTerminalsCount) * (busHalfW * 2);
      return {
        pos: new THREE.Vector3(x, busBarY + 0.011, busBarZ + 0.004),
        dirY: 1,
        railIndex: enclosure.railsCount,
        isGland: true,
      };
    }

    const mod = modules.find((m) => m.id === ref.moduleId);
    if (!mod) return null;
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) return null;
    const isTop = ref.terminalId.startsWith('top');
    const poleIdx = Math.min(
      tpl.widthM - 1,
      Math.max(0, parseInt(ref.terminalId.split('-')[1] ?? '0', 10) || 0)
    );
    const w = tpl.widthM * MOD_W - 0.0007;
    const modCx = getModuleCenterX(mod.slotM, tpl.widthM);
    const px = modCx - w / 2 + (poleIdx + 0.5) * (w / tpl.widthM);
    const py = getRailY(mod.railIndex) + (isTop ? MOD_H / 2 : -MOD_H / 2);
    return {
      pos: new THREE.Vector3(px, py, wireEntryZ),
      dirY: isTop ? 1 : -1,
      railIndex: mod.railIndex,
    };
  };

  // Separate solid PIN Comb Busbars from flexible orthogonal PuGV wires
  const { combBars, routedPuGVWires, cableTies } = useMemo(() => {
    if (!showInternalWires) {
      return { combBars: [], routedPuGVWires: [], cableTies: [] };
    }

    // 1. Merge contiguous 'comb' wires on the same rail into unified realistic CombBusbar3D rails!
    interface CombCluster {
      railIndex: number;
      yTop: number;
      wireIds: string[];
      pinXs: number[];
    }
    const combClusters: CombCluster[] = [];
    const regularWires: DinWire[] = [];

    for (const w of wires) {
      if (hiddenWireIds?.has(w.id)) continue;
      if (w.kind === 'comb') {
        const a = resolveTerminal3D(w.from);
        const b = resolveTerminal3D(w.to);
        if (a && b && a.railIndex === b.railIndex && a.railIndex >= 0 && a.dirY === 1) {
          const minX = Math.min(a.pos.x, b.pos.x);
          const maxX = Math.max(a.pos.x, b.pos.x);
          const existing = combClusters.find(
            (c) =>
              c.railIndex === a.railIndex &&
              c.pinXs.some((px) => Math.abs(px - minX) < MOD_W * 1.4 || Math.abs(px - maxX) < MOD_W * 1.4)
          );
          if (existing) {
            existing.wireIds.push(w.id);
            if (!existing.pinXs.some((px) => Math.abs(px - a.pos.x) < 0.002)) existing.pinXs.push(a.pos.x);
            if (!existing.pinXs.some((px) => Math.abs(px - b.pos.x) < 0.002)) existing.pinXs.push(b.pos.x);
          } else {
            combClusters.push({
              railIndex: a.railIndex,
              yTop: a.pos.y,
              wireIds: [w.id],
              pinXs: [a.pos.x, b.pos.x],
            });
          }
          continue;
        }
      }
      regularWires.push(w);
    }

    const combBarList = combClusters.map((c) => {
      const sortedPins = [...c.pinXs].sort((x1, x2) => x1 - x2);
      return {
        wireIds: c.wireIds,
        xStart: sortedPins[0],
        xEnd: sortedPins[sortedPins.length - 1],
        pinXs: sortedPins,
        yTop: c.yTop,
      };
    });

    // 2. Route every wire cleanly inside the 35mm rear cavity BEHIND the DIN rails:
    //    - Solid-core ВВГнг (incoming/outgoing cables): strictly straight vertical/horizontal runs along the backplate (crisp r = 4.2mm)
    //    - Soft internal PuGV jumpers (between DIN modules & busbars): smooth "waterfall" arcs (r = 11.5mm) diving behind the DIN rails!
    const wirePaths: { wire: DinWire; points: THREE.Vector3[]; cornerRadius: number }[] = [];
    const bayLaneCounter = new Map<number, number>();
    const glandLaneCounter = new Map<string, number>();

    const getTerminalBay = (railIdx: number, dirY: number): number => {
      if (railIdx < 0) return 0;
      if (railIdx >= enclosure.railsCount) return enclosure.railsCount;
      return dirY > 0 ? railIdx : railIdx + 1;
    };

    const nextBayY = (bay: number): number => {
      const lane = bayLaneCounter.get(bay) ?? 0;
      bayLaneCounter.set(bay, lane + 1);
      const slot = lane % 7;
      if (bay <= 0) {
        return boxH / 2 - 0.036 - slot * 0.0042;
      }
      if (bay >= enclosure.railsCount) {
        return busBarY + 0.026 + slot * 0.0042;
      }
      const midY = (getRailY(bay - 1) + getRailY(bay)) / 2;
      return midY + (slot - 3) * 0.004;
    };

    const nextGlandY = (isTop: boolean): number => {
      const key = isTop ? 'top' : 'bot';
      const lane = glandLaneCounter.get(key) ?? 0;
      glandLaneCounter.set(key, lane + 1);
      const slot = lane % 6;
      return isTop ? boxH / 2 - 0.031 - slot * 0.004 : -boxH / 2 + 0.031 + slot * 0.004;
    };

    // Z planes strictly inside the 35mm cavity BEHIND railZ (0.048):
    // Backplate = 0.013 | ВВГнг straight plane = 0.017..0.024 | ПуГВ rear plane = 0.028..0.039 | DIN rail = 0.048
    const backPlateBaseZ = backWallZ + 0.007; // 0.017m
    const pugvRearBaseZ = backWallZ + 0.018;  // 0.028m
    const leftChannelX = -boxW / 2 + 0.024;
    const rightChannelX = boxW / 2 - 0.024;
    const useSideChannelsForPeN = enclosure.wireRoutingStyle === 'side-channels';
    let peSideLane = 0;
    let nSideLane = 0;

    regularWires.forEach((wire, idx) => {
      if (
        !showOutgoingCables &&
        (isOutgoingCableRef(wire.from.moduleId) || isOutgoingCableRef(wire.to.moduleId))
      ) {
        return;
      }
      const a = resolveTerminal3D(wire.from);
      const b = resolveTerminal3D(wire.to);
      if (!a || !b) return;

      const fromIsCable =
        wire.from.moduleId === IN_FEED_ID ||
        wire.from.moduleId === IN_RESERVE_FEED_ID ||
        isOutgoingCableRef(wire.from.moduleId);
      const toIsCable =
        wire.to.moduleId === IN_FEED_ID ||
        wire.to.moduleId === IN_RESERVE_FEED_ID ||
        isOutgoingCableRef(wire.to.moduleId);
      const isVvgCable = fromIsCable || toIsCable;
      const isPeWire =
        wire.role === 'PE' ||
        wire.from.moduleId === BUS_PE_ID ||
        wire.to.moduleId === BUS_PE_ID;
      const isNWire =
        !isPeWire &&
        (wire.role === 'N' ||
          wire.from.moduleId === BUS_N_ID ||
          wire.to.moduleId === BUS_N_ID);

      const aEntryZ = a.isGland ? a.pos.z : wireEntryZ;
      const bEntryZ = b.isGland ? b.pos.z : wireEntryZ;

      // === STYLE 0 (Optional 'side-channels'): Route PE cleanly in LEFT rear trunk & N in RIGHT rear trunk behind DIN rails! ===
      if (useSideChannelsForPeN && (isPeWire || isNWire)) {
        const lane = isPeWire ? peSideLane++ : nSideLane++;
        const chanX = isPeWire
          ? leftChannelX + ((lane % 3) - 1) * 0.0038
          : rightChannelX + ((lane % 3) - 1) * 0.0038;
        const zChan = (isVvgCable ? backPlateBaseZ : pugvRearBaseZ) + (lane % 4) * 0.0032;
        const yTurnA = a.isGland
          ? a.railIndex < 0
            ? nextGlandY(true)
            : a.pos.y + 0.016 + (lane % 3) * 0.0035
          : a.pos.y + a.dirY * (0.016 + (lane % 3) * 0.0035);
        const yTurnB = b.isGland
          ? b.railIndex < 0
            ? nextGlandY(true)
            : b.pos.y + 0.016 + (lane % 3) * 0.0035
          : b.pos.y + b.dirY * (0.016 + (lane % 3) * 0.0035);

        const pts: THREE.Vector3[] = [
          a.pos.clone(),
          new THREE.Vector3(a.pos.x, yTurnA, aEntryZ),
          new THREE.Vector3(a.pos.x, yTurnA, zChan),
          new THREE.Vector3(chanX, yTurnA, zChan),
          new THREE.Vector3(chanX, yTurnB, zChan),
          new THREE.Vector3(b.pos.x, yTurnB, zChan),
          new THREE.Vector3(b.pos.x, yTurnB, bEntryZ),
          b.pos.clone(),
        ];

        wirePaths.push({
          wire,
          points: pts,
          cornerRadius: isVvgCable ? 0.005 : 0.0095,
        });
        return;
      }

      // === STYLE 1: Solid-Core ВВГнг (Incoming / Outgoing Cables) — Dead-Straight Along Backplate Behind DIN Rails! ===
      if (isVvgCable) {
        const zWall = backPlateBaseZ + (idx % 3) * 0.0036; // 0.017..0.0242m right against backplate!
        const glandEnd = fromIsCable ? a : b;
        const targetEnd = fromIsCable ? b : a;
        const targetEntryZ = fromIsCable ? bEntryZ : aEntryZ;
        const glandIsTop = glandEnd.railIndex < 0;
        const yGland = nextGlandY(glandIsTop);
        const yTargetTurn =
          targetEnd.pos.y + targetEnd.dirY * (0.014 + (idx % 4) * 0.0034);

        const pts: THREE.Vector3[] = [
          glandEnd.pos.clone(),
          new THREE.Vector3(glandEnd.pos.x, yGland, glandEnd.pos.z),
          new THREE.Vector3(glandEnd.pos.x, yGland, zWall),
        ];

        // Crisp 90° horizontal alignment along backplate at gland level -> then dead-straight vertical run behind DIN rails!
        if (Math.abs(glandEnd.pos.x - targetEnd.pos.x) > 0.002) {
          pts.push(new THREE.Vector3(targetEnd.pos.x, yGland, zWall));
        }

        pts.push(
          new THREE.Vector3(targetEnd.pos.x, yTargetTurn, zWall),
          new THREE.Vector3(targetEnd.pos.x, yTargetTurn, targetEntryZ),
          targetEnd.pos.clone()
        );

        wirePaths.push({
          wire,
          points: fromIsCable ? pts : pts.reverse(),
          cornerRadius: 0.0042, // Crisp rigid solid-core bend
        });
        return;
      }

      // === STYLE 2: Soft Multi-Strand PuGV (Internal Panel Jumpers) — Smooth "Waterfall" Behind DIN Rails! ===
      const zRear = pugvRearBaseZ + (idx % 4) * 0.0034; // 0.028..0.0382m (cleanly BEHIND railZ = 0.048!)
      const bayA = getTerminalBay(a.railIndex, a.dirY);
      const bayB = getTerminalBay(b.railIndex, b.dirY);

      // Case 2A: Same open horizontal bay -> graceful waterfall arc in open bay (zero unnecessary depth dive)
      if (bayA === bayB) {
        const yRun = nextBayY(bayA);
        const bayZ = railZ + 0.012 + (idx % 3) * 0.0034;
        if (Math.abs(a.pos.x - b.pos.x) < 0.003) {
          wirePaths.push({
            wire,
            points: [
              a.pos.clone(),
              new THREE.Vector3(a.pos.x, yRun, aEntryZ),
              new THREE.Vector3(b.pos.x, yRun, bEntryZ),
              b.pos.clone(),
            ],
            cornerRadius: 0.011,
          });
        } else {
          wirePaths.push({
            wire,
            points: [
              a.pos.clone(),
              new THREE.Vector3(a.pos.x, yRun, aEntryZ),
              new THREE.Vector3(a.pos.x, yRun, bayZ),
              new THREE.Vector3(b.pos.x, yRun, bayZ),
              new THREE.Vector3(b.pos.x, yRun, bEntryZ),
              b.pos.clone(),
            ],
            cornerRadius: 0.011,
          });
        }
        return;
      }

      // Case 2B: Behind-DIN-Rail Waterfall Jumper (e.g. Input MCB bottom -> adjacent MCB top, or Rail 0 -> Rail 1/2/Busbar!)
      // Drops gracefully ("waterfall") out of terminal A -> curves BEHIND DIN rail to zRear -> runs straight behind breakers ->
      // curves smoothly forward ("waterfall") into terminal B!
      const yA = a.pos.y + a.dirY * (0.018 + (idx % 3) * 0.0036);
      const yB = b.pos.y + b.dirY * (0.018 + (idx % 3) * 0.0036);

      const pts: THREE.Vector3[] = [
        a.pos.clone(),
        new THREE.Vector3(a.pos.x, yA, aEntryZ),
        new THREE.Vector3(a.pos.x, yA, zRear),
      ];

      if (Math.abs(a.pos.x - b.pos.x) > 0.002) {
        pts.push(new THREE.Vector3(b.pos.x, yA, zRear));
      }

      pts.push(
        new THREE.Vector3(b.pos.x, yB, zRear),
        new THREE.Vector3(b.pos.x, yB, bEntryZ),
        b.pos.clone()
      );

      wirePaths.push({
        wire,
        points: pts,
        cornerRadius: 0.0115, // Lush soft PuGV waterfall arc like real cabinet photo #2!
      });
    });

    // 3. Place compact rear cable-routing clips ONLY where >= 2 parallel wires share a vertical run on the backplate
    const ties: { pos: [number, number, number] }[] = [];
    const verticalClusters = new Map<number, [number, number][]>();
    for (const wp of wirePaths) {
      for (let i = 0; i < wp.points.length - 1; i++) {
        const p1 = wp.points[i];
        const p2 = wp.points[i + 1];
        if (
          Math.abs(p1.x - p2.x) < 0.002 &&
          Math.abs(p1.z - p2.z) < 0.002 &&
          Math.abs(p1.y - p2.y) > 0.07 &&
          p1.z < railZ - 0.005
        ) {
          const bucket = Math.round(p1.x / 0.018);
          const list = verticalClusters.get(bucket) ?? [];
          list.push([Math.min(p1.y, p2.y), Math.max(p1.y, p2.y)]);
          verticalClusters.set(bucket, list);
        }
      }
    }
    verticalClusters.forEach((ranges, bucket) => {
      if (ranges.length < 2) return;
      const cx = bucket * 0.018;
      const maxY = Math.max(...ranges.map((r) => r[1])) - 0.018;
      const minY = Math.min(...ranges.map((r) => r[0])) + 0.018;
      for (let ty = maxY; ty >= minY; ty -= 0.07) {
        const countHere = ranges.filter(([a, b]) => ty >= a && ty <= b).length;
        if (countHere >= 2) {
          ties.push({ pos: [cx, ty, backPlateBaseZ + 0.005] });
        }
      }
    });

    return { combBars: combBarList, routedPuGVWires: wirePaths, cableTies: ties };
  }, [
    showInternalWires,
    showOutgoingCables,
    wires,
    modules,
    outgoingCables,
    glandLayout,
    inFeedSlot,
    showFuturePeCap,
    enclosure.railsCount,
    enclosure.earthing,
    enclosure.supplyType,
    enclosure.wireRoutingStyle,
    hiddenWireIds,
    railSpanW,
    boxW,
    boxH,
    topRailCenterY,
    busBarY,
    busNX,
    busPEX,
  ]);

  // Direct circuit trace for selected module: connected wires + direct upstream (feeding) & downstream (fed) breakers
  const circuitTrace = useMemo(() => {
    const wireIds = new Set<string>();
    const upstreamIds = new Set<string>();
    const downstreamIds = new Set<string>();

    if (!selectedModuleId) {
      return { active: false, wireIds, upstreamIds, downstreamIds };
    }

    for (const w of wires) {
      const fromIsSel = w.from.moduleId === selectedModuleId;
      const toIsSel = w.to.moduleId === selectedModuleId;
      if (!fromIsSel && !toIsSel) continue;

      wireIds.add(w.id);
      const myRef = fromIsSel ? w.from : w.to;
      const peerRef = fromIsSel ? w.to : w.from;

      if (peerRef.moduleId === BUS_N_ID || peerRef.moduleId === BUS_PE_ID) continue;

      if (w.kind === 'comb') {
        if (toIsSel) upstreamIds.add(peerRef.moduleId);
        else downstreamIds.add(peerRef.moduleId);
      } else if (myRef.terminalId.startsWith('top')) {
        upstreamIds.add(peerRef.moduleId);
      } else if (myRef.terminalId.startsWith('bot')) {
        downstreamIds.add(peerRef.moduleId);
      } else if (toIsSel) {
        upstreamIds.add(peerRef.moduleId);
      } else {
        downstreamIds.add(peerRef.moduleId);
      }
    }

    return {
      active: wireIds.size > 0,
      wireIds,
      upstreamIds,
      downstreamIds,
    };
  }, [selectedModuleId, wires]);

  const palette = useMemo(() => resolveEnclosurePalette(enclosure), [enclosure]);
  const bodyHex = palette.bodyHex;
  const interiorHex = palette.interiorHex;
  const ledHex = LED_BACKLIGHT_HEX[enclosure.ledBacklightColor ?? 'cyan'];
  const acrylicHexTex = useMemo(
    () => (enclosure.plastronStyle === 'acrylic-hex' ? getAcrylicHexTexture() : null),
    [enclosure.plastronStyle]
  );
  const effectiveShowPlastron =
    showPlastron || enclosure.plastronStyle === 'solid' || enclosure.plastronStyle === 'acrylic-hex';
  const isAcrylicPlastron = enclosure.plastronStyle === 'acrylic-hex';

  return (
    <>
    <Canvas
      frameloop="always"
      shadows
      dpr={[1, 1.5]}
      gl={{
        powerPreference: 'high-performance',
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: isLight ? 1.05 : 1.02,
      }}
      camera={{ position: [0.32, 0.16, 0.72], fov: 38, near: 0.02, far: 18 }}
      onPointerMissed={() => {
        onSelectModule(null);
        onSelectWire(null);
      }}
    >
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, 3.2, 9]} />

      <Environment resolution={256} frames={1} environmentIntensity={isLight ? 0.65 : 0.56}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#ffffff"
          position={[0, 4, 3]}
          rotation={[Math.PI / 4, 0, 0]}
          scale={[5, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.3}
          color="#dbeafe"
          position={[4, 1, 2]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[4, 3, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.0}
          color="#f8fafc"
          position={[-4, 1.5, -2]}
          rotation={[0, (2 * Math.PI) / 3, 0]}
          scale={[4, 3, 1]}
        />
      </Environment>

      <ambientLight intensity={isLight ? 0.78 : 0.56} />
      <directionalLight position={[1.6, 2.5, 2.8]} intensity={isLight ? 1.5 : 1.38} castShadow />
      <directionalLight position={[-1.8, 1.2, 1.5]} intensity={0.78} color="#dbeafe" />
      {/* Subtle warm top interior cabinet work-light OR Designer LED Backlight */}
      <pointLight
        position={[0, boxH / 2 - 0.03, boxD * 0.65]}
        intensity={enclosure.ledBacklightEnabled ? 1.1 : 0.35}
        distance={Math.max(0.9, boxH * 1.4)}
        color={enclosure.ledBacklightEnabled ? ledHex : '#fff7ed'}
      />
      {enclosure.ledBacklightEnabled && (
        <pointLight
          position={[0, -boxH * 0.1, boxD * 0.72]}
          intensity={0.75}
          distance={Math.max(0.9, boxH * 1.3)}
          color={ledHex}
        />
      )}

      <group name="electrical-enclosure-3d" position={[panelLayout.activeOffsetX, 0, 0]}>
        {panelLayout.placed.length > 1 && (
          <Html
            position={[0, boxH / 2 + 0.105, boxD * 0.4]}
            center
            zIndexRange={[16, 1]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="elec-3d-panel-badge active">
              <strong>{panelLayout.activeCode}</strong>
              <span>Активный щит · {enclosure.totalModules}М</span>
            </div>
          </Html>
        )}
        {/* Backplate & Deep Enclosure Box */}
        <mesh position={[0, 0, backWallZ / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, boxH, backWallZ]} />
          <meshStandardMaterial color={bodyHex} roughness={0.44} metalness={isNku ? 0.45 : 0.1} />
        </mesh>
        <mesh position={[0, boxH / 2 - 0.007, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, 0.014, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.4} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[0, -boxH / 2 + 0.007, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, 0.014, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.4} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[-boxW / 2 + 0.007, 0, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.014, boxH - 0.028, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.4} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[boxW / 2 - 0.007, 0, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.014, boxH - 0.028, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.4} metalness={isNku ? 0.4 : 0.08} />
        </mesh>

        {/* Recessed Front Outer Bezel Frame */}
        {[
          { pos: [0, boxH / 2 + 0.008, boxD - 0.004] as [number, number, number], size: [boxW + 0.032, 0.018, 0.012] as [number, number, number] },
          { pos: [0, -boxH / 2 - 0.008, boxD - 0.004] as [number, number, number], size: [boxW + 0.032, 0.018, 0.012] as [number, number, number] },
          { pos: [-boxW / 2 - 0.008, 0, boxD - 0.004] as [number, number, number], size: [0.018, boxH, 0.012] as [number, number, number] },
          { pos: [boxW / 2 + 0.008, 0, boxD - 0.004] as [number, number, number], size: [0.018, boxH, 0.012] as [number, number, number] },
        ].map((fl, i) => (
          <mesh key={`flange-${i}`} position={fl.pos} castShadow>
            <boxGeometry args={fl.size} />
            <meshStandardMaterial color={palette.flangeHex} roughness={0.34} metalness={palette.metalness} />
          </mesh>
        ))}

        {/* Designer Internal LED Perimeter Strip Lighting */}
        {enclosure.ledBacklightEnabled && (
          <group name="cabinet-led-strips">
            {[-boxW / 2 + 0.016, boxW / 2 - 0.016].map((lx, idx) => (
              <mesh key={`led-v-${idx}`} position={[lx, 0, boxD - 0.022]}>
                <boxGeometry args={[0.004, boxH - 0.044, 0.004]} />
                <meshStandardMaterial
                  color={ledHex}
                  emissive={ledHex}
                  emissiveIntensity={2.2}
                />
              </mesh>
            ))}
            <mesh position={[0, boxH / 2 - 0.016, boxD - 0.022]}>
              <boxGeometry args={[boxW - 0.04, 0.004, 0.004]} />
              <meshStandardMaterial color={ledHex} emissive={ledHex} emissiveIntensity={2.2} />
            </mesh>
          </group>
        )}

        {/* Top Branded Shield Plate + Decorative 3D Hexagons (Smart Home Cabinets) */}
        {(enclosure.brandPlateText?.trim() || enclosure.showHexDecor) && (
          <group position={[0, boxH / 2 + 0.008, boxD + 0.003]}>
            {enclosure.brandPlateText?.trim() && (
              <>
                <mesh>
                  <boxGeometry args={[Math.min(boxW * 0.65, 0.24), 0.016, 0.003]} />
                  <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.6} />
                </mesh>
                <Text
                  position={[0, 0, 0.0022]}
                  fontSize={0.0076}
                  color={enclosure.ledBacklightEnabled ? ledHex : '#f8fafc'}
                  fontWeight="bold"
                  anchorX="center"
                  anchorY="middle"
                  maxWidth={Math.min(boxW * 0.6, 0.22)}
                >
                  {enclosure.brandPlateText.trim()}
                </Text>
              </>
            )}
            {enclosure.showHexDecor &&
              [-1, 1].map((sideSign) =>
                [0, 1, 2].map((hIdx) => (
                  <mesh
                    key={`hex-${sideSign}-${hIdx}`}
                    position={[
                      sideSign * (boxW / 2 - 0.022 - hIdx * 0.016),
                      hIdx % 2 === 0 ? 0.001 : -0.002,
                      0.0015,
                    ]}
                    rotation={[Math.PI / 2, 0, 0]}
                  >
                    <cylinderGeometry args={[0.0055, 0.0055, 0.002, 6]} />
                    <meshStandardMaterial
                      color={enclosure.ledBacklightEnabled ? ledHex : '#64748b'}
                      emissive={enclosure.ledBacklightEnabled ? ledHex : '#000000'}
                      emissiveIntensity={enclosure.ledBacklightEnabled ? 1.1 : 0}
                      roughness={0.35}
                      metalness={0.7}
                    />
                  </mesh>
                ))
              )}
          </group>
        )}

        {/* Inner Galvanized Chassis Plate */}
        <mesh position={[0, 0, backWallZ + 0.002]} receiveShadow>
          <boxGeometry args={[boxW - 0.028, boxH - 0.028, 0.003]} />
          <meshStandardMaterial color={interiorHex} roughness={0.52} metalness={0.35} />
        </mesh>

        {/* Left & Right Deep Steel DIN Mounting Frame Uprights + Standoff Brackets (outer edges, zero cable collisions!) */}
        {[-boxW / 2 + 0.02, boxW / 2 - 0.02].map((ux, i) => (
          <group key={`upright-${i}`}>
            {/* Front steel DIN mounting rail vertical bar */}
            <mesh position={[ux, 0, railZ - 0.004]}>
              <boxGeometry args={[0.01, boxH - 0.056, 0.008]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.82} />
            </mesh>
            {/* Top & bottom steel standoff legs holding DIN frame 35mm proud of backplate */}
            {[boxH / 2 - 0.036, -boxH / 2 + 0.036].map((ly, j) => (
              <mesh key={`leg-${j}`} position={[ux, ly, (backWallZ + railZ) / 2]}>
                <boxGeometry args={[0.01, 0.014, railZ - backWallZ]} />
                <meshStandardMaterial color="#64748b" roughness={0.36} metalness={0.8} />
              </mesh>
            ))}
          </group>
        ))}

        {/* === Incoming Feeder #1 Flat Cable in Cross-Section (Top OR Bottom Entry, Cu or Al!) === */}
        {inFeedSlot && (() => {
          const isBot = inFeedSlot.side === 'bottom';
          const feedY = isBot ? -boxH / 2 : boxH / 2;
          const dir = isBot ? -1 : 1;
          const inMat = enclosure.incomingCableMaterial ?? 'cu';
          const inType = enclosure.incomingCableType ?? (inMat === 'al' ? 'AVVGng-LS' : 'VVGng-LS');
          return (
            <FlatCableEntry3D
              position={[inFeedSlot.x, feedY, railZ + inFeedSlot.zOffset]}
              side={inFeedSlot.side}
              moduleId={IN_FEED_ID}
              cores={inFeedCores}
              material={inMat}
              allModules={modules}
              wiringMode={wiringMode}
              pendingTerminal={pendingTerminal}
              onClickTerminal={onClickTerminal}
              onClickBody={onOpenIncomingDialog ? () => onOpenIncomingDialog('main') : undefined}
              labelNode={
                <Html
                  position={[0, dir * 0.056, 0]}
                  center
                  zIndexRange={[15, 1]}
                  style={{ pointerEvents: 'auto' }}
                >
                  <button
                    type="button"
                    className="elec-3d-feed-tag"
                    style={{ cursor: 'pointer' }}
                    title="Клик — настроить вводной кабель (Cu/Al, марка, сечение, верх/низ)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenIncomingDialog?.('main');
                    }}
                  >
                    {hasReserveFeed ? 'ВВОД 1 ' : 'ВВОД '}
                    {enclosure.supplyType === '3p-400' ? '380В' : '230В'} ·{' '}
                    {inMat === 'al' ? 'Al' : 'Cu'} {enclosure.incomingCableMm2}мм² ({inType})
                  </button>
                </Html>
              }
            />
          );
        })()}

        {/* === Incoming Reserve Feeder #2 (when ATS / Transfer Switch is installed!) === */}
        {hasReserveFeed && reserveFeedSlot && (() => {
          const isBot = reserveFeedSlot.side === 'bottom';
          const feedY = isBot ? -boxH / 2 : boxH / 2;
          const dir = isBot ? -1 : 1;
          const resMat = enclosure.reserveCableMaterial ?? enclosure.incomingCableMaterial ?? 'cu';
          const resMm2 = enclosure.reserveCableMm2 ?? enclosure.incomingCableMm2;
          const isGen = enclosure.atsReserveKind === 'generator';
          return (
            <FlatCableEntry3D
              position={[reserveFeedSlot.x, feedY, railZ + reserveFeedSlot.zOffset]}
              side={reserveFeedSlot.side}
              moduleId={IN_RESERVE_FEED_ID}
              cores={inFeedCores}
              material={resMat}
              allModules={modules}
              wiringMode={wiringMode}
              pendingTerminal={pendingTerminal}
              onClickTerminal={onClickTerminal}
              onClickBody={onOpenIncomingDialog ? () => onOpenIncomingDialog('reserve') : undefined}
              labelNode={
                <Html
                  position={[0, dir * 0.082, 0]}
                  center
                  zIndexRange={[15, 1]}
                  style={{ pointerEvents: 'auto' }}
                >
                  <button
                    type="button"
                    className="elec-3d-feed-tag"
                    style={{ background: '#0f766e', borderColor: '#2dd4bf', cursor: 'pointer' }}
                    title="Клик — настроить резервный ввод 2 (АВР)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenIncomingDialog?.('reserve');
                    }}
                  >
                    ВВОД 2 ({isGen ? 'ГЕН' : 'РЕЗ'}) · {resMat === 'al' ? 'Al' : 'Cu'} {resMm2}мм²
                  </button>
                </Html>
              }
            />
          );
        })()}

        {/* === 2-Row Staggered Free Rubber Knockout Gland Plugs (Top & Bottom Walls) === */}
        {showOutgoingCables &&
          glandLayout.slots
            .filter((slot) => !glandLayout.occupiedSlotIds.has(slot.id))
            .map((slot) => (
              <FreeGlandKnockout3D
                key={slot.id}
                slot={slot}
                wallY={slot.side === 'bottom' ? -boxH / 2 : boxH / 2}
                z={railZ + slot.zOffset}
                onAdd={() => onAddCableAtSlot(slot.side, slot.id)}
              />
            ))}

        {/* === Configurable Outgoing Flat Cables in Cross-Section (2-Row Staggered Glands) === */}
        {showOutgoingCables &&
          outgoingCables.map((cab) => {
            const slot = glandLayout.cableToSlot.get(cab.id);
            if (!slot) return null;
            const isBot = slot.side === 'bottom';
            const wallY = isBot ? -boxH / 2 : boxH / 2;
            const dir = isBot ? -1 : 1;
            const cores = getOutgoingCoresForCable(cab, enclosure);
            const cabModId = makeOutgoingCableModuleId(cab.id);
            const activeW = cab.appliances
              .filter((a) => a.active)
              .reduce((s, a) => s + a.powerW, 0);
            const linkedTemp = cab.linkedModuleId
              ? sim.cableTempC[cab.linkedModuleId] ?? 24
              : 24;
            const isHot = sim.active && linkedTemp >= 58;
            const isFire = sim.active && linkedTemp >= 70;
            const pillHeight = slot.row === 1 ? 0.044 : 0.068;

            return (
              <FlatCableEntry3D
                key={cab.id}
                position={[slot.x, wallY, railZ + slot.zOffset]}
                side={slot.side}
                moduleId={cabModId}
                cores={cores}
                material={cab.material ?? 'cu'}
                allModules={modules}
                wiringMode={wiringMode}
                pendingTerminal={pendingTerminal}
                isHot={isHot}
                isFire={isFire}
                showFuturePeCap={showFuturePeCap}
                onClickTerminal={onClickTerminal}
                onClickBody={() => onOpenCableDialog(cab.id)}
                labelNode={
                  <Html
                    position={[0, dir * pillHeight, 0]}
                    center
                    zIndexRange={[14, 1]}
                    style={{ pointerEvents: 'auto' }}
                  >
                    <button
                      type="button"
                      className={`elec-3d-cable-pill ${editingCableId === cab.id ? 'editing' : ''} ${isFire ? 'fire' : ''}`}
                      title={`${cab.name} (${cab.gaugeMm2} мм², ${slot.row === 0 ? 'задний' : 'передний'} ряд) — клик для настройки нагрузок`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCableDialog(cab.id);
                      }}
                    >
                      <strong>{cab.name}</strong>
                      <span>
                        {activeW > 0
                          ? `${(activeW / 1000).toFixed(1)} кВт`
                          : `${cab.material === 'al' ? 'Al ' : ''}${cab.gaugeMm2}мм²`}
                      </span>
                    </button>
                  </Html>
                }
              />
            );
          })}

        {/* Direct "+" Button on top-right rim of the 3D shield to add a new Outgoing Cable */}
        {showOutgoingCables && (
          <Html
            position={[boxW / 2 - 0.025, boxH / 2 + 0.056, railZ - 0.012]}
            center
            zIndexRange={[15, 1]}
            style={{ pointerEvents: 'auto' }}
          >
            <button
              type="button"
              className="elec-3d-add-cable-btn"
              title="Добавить новый отходящий кабель (или кликните по любой серой заглушке ввода)"
              onClick={(e) => {
                e.stopPropagation();
                onAddOutgoingCable();
              }}
            >
              + Кабель
            </button>
          </Html>
        )}

        {/* Bottom DIN Carrier Bar for N & PE Terminal Blocks (bolted flush to outer uprights) */}
        <mesh position={[0, busBarY, railZ]}>
          <boxGeometry args={[boxW - 0.04, 0.024, 0.005]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.82} />
        </mesh>

        {/* Bottom Insulated Blue Neutral Block (N) with 10 clickable screw terminals */}
        <group position={[busNX, busBarY, busBarZ]}>
          <mesh
            castShadow
            onDoubleClick={(e) => {
              if (wiringMode) return;
              e.stopPropagation();
              onSelectModule(selectedModuleId === BUS_N_ID ? null : BUS_N_ID);
            }}
          >
            <boxGeometry args={[busHalfW * 2 + 0.012, 0.024, 0.018]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.32} />
          </mesh>
          <mesh position={[0, 0, 0.004]}>
            <boxGeometry args={[busHalfW * 2, 0.009, 0.014]} />
            <meshStandardMaterial color="#ca8a04" roughness={0.24} metalness={0.9} />
          </mesh>
          <Text
            position={[0, -0.017, 0.006]}
            fontSize={0.0062}
            color="#38bdf8"
            anchorX="center"
            anchorY="middle"
          >
            Шина N (Ноль)
          </Text>
          {selectedModuleId === BUS_N_ID && (
            <mesh>
              <boxGeometry args={[busHalfW * 2 + 0.018, 0.03, 0.024]} />
              <meshBasicMaterial color="#38bdf8" wireframe />
            </mesh>
          )}
          {Array.from({ length: busTerminalsCount }, (_, idx) => {
            const sx = -busHalfW + ((idx + 0.5) / busTerminalsCount) * (busHalfW * 2);
            const tId = `n-${idx}`;
            const nRef: DinTerminalRef = { moduleId: BUS_N_ID, terminalId: tId };
            const isPend =
              pendingTerminal?.moduleId === BUS_N_ID &&
              pendingTerminal?.terminalId === tId;
            const isBlocked =
              Boolean(pendingTerminal) &&
              !isPend &&
              !checkTerminalCompatibility(pendingTerminal!, nRef, modules).ok;
            return (
              <BusbarTerminal3D
                key={tId}
                position={[sx, 0, 0.012]}
                wiringMode={wiringMode}
                isPending={isPend}
                isBlocked={isBlocked}
                roleColor="#38bdf8"
                screwMetalHex="#e2e8f0"
                onClick={() => onClickTerminal(nRef)}
              />
            );
          })}
        </group>

        {/* Bottom Brass Ground Terminal Block (PE) with 10 clickable screw terminals — Hidden in 2-wire TN-C! */}
        {enclosure.earthing !== 'tn-c' && (
          <group position={[busPEX, busBarY, busBarZ]}>
            <mesh
              castShadow
              onDoubleClick={(e) => {
                if (wiringMode) return;
                e.stopPropagation();
                onSelectModule(selectedModuleId === BUS_PE_ID ? null : BUS_PE_ID);
              }}
            >
              <boxGeometry args={[busHalfW * 2 + 0.012, 0.024, 0.018]} />
              <meshStandardMaterial color="#15803d" roughness={0.35} />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <boxGeometry args={[busHalfW * 2, 0.009, 0.014]} />
              <meshStandardMaterial color="#d97706" roughness={0.22} metalness={0.92} />
            </mesh>
            <Text
              position={[0, -0.017, 0.006]}
              fontSize={0.0062}
              color="#84cc16"
              anchorX="center"
              anchorY="middle"
            >
              Шина PE (Земля)
            </Text>
            {selectedModuleId === BUS_PE_ID && (
              <mesh>
                <boxGeometry args={[busHalfW * 2 + 0.018, 0.03, 0.024]} />
                <meshBasicMaterial color="#84cc16" wireframe />
              </mesh>
            )}
            {Array.from({ length: busTerminalsCount }, (_, idx) => {
              const sx = -busHalfW + ((idx + 0.5) / busTerminalsCount) * (busHalfW * 2);
              const tId = `pe-${idx}`;
              const peRef: DinTerminalRef = { moduleId: BUS_PE_ID, terminalId: tId };
              const isPend =
                pendingTerminal?.moduleId === BUS_PE_ID &&
                pendingTerminal?.terminalId === tId;
              const isBlocked =
                Boolean(pendingTerminal) &&
                !isPend &&
                !checkTerminalCompatibility(pendingTerminal!, peRef, modules).ok;
              return (
                <BusbarTerminal3D
                  key={tId}
                  position={[sx, 0, 0.012]}
                  wiringMode={wiringMode}
                  isPending={isPend}
                  isBlocked={isBlocked}
                  roleColor="#84cc16"
                  screwMetalHex="#facc15"
                  onClick={() => onClickTerminal(peRef)}
                />
              );
            })}
          </group>
        )}

        {/* 35 mm Galvanized Steel DIN Rails (bolted cleanly onto outer frame uprights) */}
        {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
          const ry = getRailY(rIdx);
          return (
            <group key={`din3d-${rIdx}`} position={[0, ry, railZ]}>
              <mesh receiveShadow>
                <boxGeometry args={[boxW - 0.04, 0.035, 0.004]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.85} />
              </mesh>
              <mesh position={[0, 0, 0.004]}>
                <boxGeometry args={[boxW - 0.04, 0.024, 0.006]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.88} />
              </mesh>
            </group>
          );
        })}

        {/* Solid 3D PIN Comb Busbars (Шины-гребёнки, like photo #1!) */}
        <group name="din-comb-busbars">
          {combBars.map((cb, idx) => {
            const hasGroupHighlight = Boolean(highlightedWireIds && highlightedWireIds.size > 0);
            const highlighted =
              cb.wireIds.some((id) => circuitTrace.wireIds.has(id)) ||
              (hasGroupHighlight && cb.wireIds.some((id) => highlightedWireIds!.has(id)));
            const dimmed = (circuitTrace.active || hasGroupHighlight) && !highlighted;
            return (
              <CombBusbar3D
                key={`combbar-${idx}`}
                wireIds={cb.wireIds}
                xStart={cb.xStart}
                xEnd={cb.xEnd}
                pinXs={cb.pinXs}
                yTop={cb.yTop}
                zClamp={wireEntryZ}
                isSelected={Boolean(selectedWireId && cb.wireIds.includes(selectedWireId))}
                isTraceHighlighted={highlighted}
                isDimmed={dimmed}
                onSelect={() => {
                  onSelectWire(cb.wireIds[0]);
                  onOpenWireDialog?.(cb.wireIds[0]);
                }}
              />
            );
          })}
        </group>

        {/* Orthogonal ВВГнг (backplate) + Waterfall PuGV (behind DIN rails) Wiring Harnesses */}
        <group name="din-internal-wires">
          {routedPuGVWires.map(({ wire, points, cornerRadius }) => {
            const hasGroupHighlight = Boolean(highlightedWireIds && highlightedWireIds.size > 0);
            const highlighted =
              circuitTrace.wireIds.has(wire.id) ||
              (hasGroupHighlight && highlightedWireIds!.has(wire.id));
            const dimmed = (circuitTrace.active || hasGroupHighlight) && !highlighted;
            return (
              <OrthogonalWire3D
                key={wire.id}
                wire={wire}
                points={points}
                cornerRadius={cornerRadius}
                isSelected={selectedWireId === wire.id}
                isTraceHighlighted={highlighted}
                isDimmed={dimmed}
                onSelect={() => {
                  onSelectWire(wire.id);
                  onOpenWireDialog?.(wire.id);
                }}
              />
            );
          })}

          {/* Black nylon cable ties (стяжки) holding vertical side wire harnesses */}
          {cableTies.map((t, i) => (
            <mesh key={`tie-${i}`} position={t.pos}>
              <boxGeometry args={[0.017, 0.0042, 0.014]} />
              <meshStandardMaterial color="#0f172a" roughness={0.62} />
            </mesh>
          ))}
        </group>

        {/* Installed Realistic 3D DIN Modules (LMB drag body to move anywhere on DIN rails, even with gaps!) */}
        {modules.map((mod) => {
          const tpl = resolveDinTemplate(mod.templateId);
          if (!tpl) return null;
          const x = getModuleCenterX(mod.slotM, tpl.widthM);
          const y = getRailY(mod.railIndex);
          return (
            <DinModule3D
              key={mod.id}
              mod={mod}
              allModules={modules}
              x={x}
              y={y}
              zBase={modZBase}
              isSelected={selectedModuleId === mod.id}
              isBeingDragged={draggingModuleId === mod.id || movingModuleId === mod.id}
              traceRelation={
                circuitTrace.upstreamIds.has(mod.id)
                  ? 'upstream'
                  : circuitTrace.downstreamIds.has(mod.id)
                    ? 'downstream'
                    : null
              }
              isEnergized={energizedMap.get(mod.id) ?? true}
              hasError={moduleIssueMap.get(mod.id) === 'error'}
              wiringMode={wiringMode}
              pendingTerminal={pendingTerminal}
              liveA={sim.liveCurrentA[mod.id] ?? 0}
              cableTempC={sim.cableTempC[mod.id] ?? 24}
              thermalPct={sim.thermalTripPct[mod.id] ?? 0}
              simActive={sim.active}
              voltageV={sim.supplyVoltageV}
              rknTripped={sim.rknTripped}
              atsState={sim.ats}
              atsMode={enclosure.atsMode}
              onSelect={() => onSelectModule(mod.id)}
              onToggle={() => onToggleSwitch(mod.id)}
              onTestRcd={() => onTestRcd(mod.id)}
              onCycleAtsPosition={
                onCycleAtsPosition ? () => onCycleAtsPosition(mod.id) : undefined
              }
              onToggleAtsMode={onToggleAtsMode}
              onToggleSmartChannel={
                onToggleSmartChannel
                  ? (chIdx) => onToggleSmartChannel(mod.id, chIdx)
                  : undefined
              }
              onClickTerminal={onClickTerminal}
              onContextMenu={
                onModuleContextMenu
                  ? (cx, cy) => onModuleContextMenu(mod.id, cx, cy)
                  : undefined
              }
              onStartGrab={(clientX, clientY) => {
                if (movingModuleId) return;
                cancelHoldTimer();
                grabRef.current = {
                  moduleId: mod.id,
                  widthM: tpl.widthM,
                  label: mod.label,
                  startX: clientX,
                  startY: clientY,
                  curX: clientX,
                  curY: clientY,
                  active: false,
                };
                setHoldRing({ x: clientX, y: clientY, label: mod.label });
                holdTimerRef.current = window.setTimeout(() => {
                  const g = grabRef.current;
                  if (!g || g.moduleId !== mod.id) return;
                  g.active = true;
                  setHoldRing(null);
                  setGrabLock(true);
                  setDraggingModuleId(g.moduleId);
                  document.body.style.cursor = 'grabbing';
                  if (projectRef.current) {
                    const hit = projectRef.current(g.curX, g.curY, g.widthM);
                    if (hit) {
                      const valid = canPlaceDinModule(
                        modules,
                        enclosure,
                        hit.railIndex,
                        hit.slotM,
                        g.widthM,
                        g.moduleId
                      );
                      updateGhost({
                        railIndex: hit.railIndex,
                        slotM: hit.slotM,
                        widthM: g.widthM,
                        valid,
                        label: g.label,
                      });
                    }
                  }
                }, LONG_PRESS_DRAG_MS);
              }}
            />
          );
        })}

        {/* Live 3D Drag-and-Drop / Move Ghost Preview on DIN Rail */}
        {dragGhost && (
          <group
            position={[
              getModuleCenterX(dragGhost.slotM, dragGhost.widthM),
              getRailY(dragGhost.railIndex),
              modZBase,
            ]}
          >
            <mesh position={[0, 0, MOD_D / 2]}>
              <boxGeometry
                args={[dragGhost.widthM * MOD_W - 0.001, MOD_H + 0.002, MOD_D + 0.004]}
              />
              <meshStandardMaterial
                color={dragGhost.valid ? '#10b981' : '#ef4444'}
                emissive={dragGhost.valid ? '#059669' : '#dc2626'}
                emissiveIntensity={0.6}
                transparent
                opacity={0.42}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0, 0, MOD_D / 2]}>
              <boxGeometry
                args={[dragGhost.widthM * MOD_W + 0.001, MOD_H + 0.004, MOD_D + 0.006]}
              />
              <meshBasicMaterial
                color={dragGhost.valid ? '#34d399' : '#f87171'}
                wireframe
              />
            </mesh>
            <Html
              position={[0, MOD_H / 2 + 0.02, MOD_D]}
              center
              zIndexRange={[20, 1]}
              style={{ pointerEvents: 'none' }}
            >
              <div
                className={`elec-3d-trace-tag ${dragGhost.valid ? 'downstream' : 'upstream'}`}
                style={
                  !dragGhost.valid
                    ? { background: '#dc2626', color: '#ffffff' }
                    : undefined
                }
              >
                {dragGhost.valid
                  ? `${dragGhost.label} · Рейка ${dragGhost.railIndex + 1}, слот ${dragGhost.slotM + 1}`
                  : 'Слот занят'}
              </div>
            </Html>
          </group>
        )}

        {/* Optional Front Plastron Mask (Solid OR Transparent Acrylic with Engraved Hexagons) */}
        {effectiveShowPlastron && (
          <group name="plastron-mask" position={[0, 0, modZBase + 0.044]}>
            <mesh position={[0, (getRailY(0) + 0.024 + boxH / 2 - 0.014) / 2, 0]}>
              <boxGeometry
                args={[
                  boxW - 0.026,
                  Math.max(0.02, boxH / 2 - 0.014 - (getRailY(0) + 0.024)),
                  0.004,
                ]}
              />
              <meshStandardMaterial
                color={isAcrylicPlastron ? '#94a3b8' : bodyHex}
                map={isAcrylicPlastron ? acrylicHexTex : null}
                transparent={isAcrylicPlastron}
                opacity={isAcrylicPlastron ? 0.34 : 1}
                roughness={isAcrylicPlastron ? 0.12 : 0.36}
                depthWrite={!isAcrylicPlastron}
              />
            </mesh>
            {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
              const curBot = getRailY(rIdx) - 0.024;
              const nextTop =
                rIdx < enclosure.railsCount - 1
                  ? getRailY(rIdx + 1) + 0.024
                  : -boxH / 2 + 0.014;
              const stripH = Math.max(0.018, curBot - nextTop);
              const cy = (curBot + nextTop) / 2;
              return (
                <mesh key={`pl-strip-${rIdx}`} position={[0, cy, 0]}>
                  <boxGeometry args={[boxW - 0.026, stripH, 0.004]} />
                  <meshStandardMaterial
                    color={isAcrylicPlastron ? '#94a3b8' : bodyHex}
                    map={isAcrylicPlastron ? acrylicHexTex : null}
                    transparent={isAcrylicPlastron}
                    opacity={isAcrylicPlastron ? 0.34 : 1}
                    roughness={isAcrylicPlastron ? 0.12 : 0.36}
                    depthWrite={!isAcrylicPlastron}
                  />
                </mesh>
              );
            })}
            {[-1, 1].map((side) => (
              <mesh
                key={`pl-side-${side}`}
                position={[side * (railSpanW / 2 + (sidePad - 0.013) / 2), 0, 0]}
              >
                <boxGeometry args={[Math.max(0.01, sidePad - 0.013), boxH - 0.028, 0.004]} />
                <meshStandardMaterial
                  color={isAcrylicPlastron ? '#94a3b8' : bodyHex}
                  map={isAcrylicPlastron ? acrylicHexTex : null}
                  transparent={isAcrylicPlastron}
                  opacity={isAcrylicPlastron ? 0.34 : 1}
                  roughness={isAcrylicPlastron ? 0.12 : 0.36}
                  depthWrite={!isAcrylicPlastron}
                />
              </mesh>
            ))}
            {modules.map((mod) => {
              const tpl = resolveDinTemplate(mod.templateId);
              if (!tpl) return null;
              const x = getModuleCenterX(mod.slotM, tpl.widthM);
              const y = getRailY(mod.railIndex) - 0.033;
              return (
                <Text
                  key={`pl-lbl-${mod.id}`}
                  position={[x, y, 0.003]}
                  fontSize={0.0048}
                  color={palette.labelHex}
                  anchorX="center"
                  anchorY="middle"
                  maxWidth={tpl.widthM * MOD_W - 0.001}
                >
                  {mod.label.slice(0, tpl.widthM * 6)}
                </Text>
              );
            })}
          </group>
        )}

        {/* Hinged Front Door */}
        {showDoor && (
          <HingedDoor3D
            boxW={boxW}
            boxH={boxH}
            boxD={boxD}
            doorType={enclosure.doorType}
            doorOpen={doorOpen}
            isNku={isNku}
            frameColorOverride={palette.frameHex}
          />
        )}
      </group>

      {/* Sibling Secondary Panels Standing Side-by-Side in 3D */}
      {panelLayout.placed
        .filter((x) => x.panel.id !== activePanelId)
        .map((x) => (
          <SiblingPanel3D
            key={x.panel.id}
            panel={x.panel}
            offsetX={x.offsetX}
            showDoor={showDoor}
            doorOpen={doorOpen}
            showOutgoingCables={showOutgoingCables}
            onSelect={() => onSelectPanel(x.panel.id)}
          />
        ))}

      {/* Inter-Panel Feeder Cables (e.g. ЩР-1 → ЩР-2) */}
      {panelLayout.feeders.map((f) => (
        <InterPanelFeeder3D
          key={f.id}
          fromPos={f.fromPos}
          toPos={f.toPos}
          label={f.label}
        />
      ))}

      {/* Studio Floor Grid matching RackScene */}
      <Grid
        position={[0, -panelLayout.maxBoxH / 2 - 0.08, 0]}
        args={[8, 8]}
        cellSize={0.12}
        cellThickness={0.5}
        cellColor={isLight ? '#cbd5e1' : '#222a36'}
        sectionSize={0.6}
        sectionThickness={0.9}
        sectionColor={isLight ? '#94a3b8' : '#313d4f'}
        fadeDistance={5.5}
        fadeStrength={1.6}
      />

      <ContactShadows
        frames={1}
        resolution={256}
        position={[0, -panelLayout.maxBoxH / 2 - 0.079, 0.04]}
        opacity={isLight ? 0.25 : 0.42}
        scale={Math.max(2.2, panelLayout.totalSpanW * 2.4)}
        blur={2}
        far={1.2}
      />

      <ElecCameraRig
        boxW={panelLayout.totalSpanW}
        boxH={panelLayout.maxBoxH}
        preset={cameraPreset}
        trigger={cameraTrigger}
        controlsDisabled={grabLock || Boolean(movingModuleId)}
        activeOffsetX={panelLayout.activeOffsetX}
        enclosure={enclosure}
        dims={dims}
        projectRef={projectRef}
      />

      <GizmoHelper alignment="top-right" margin={[54, 54]}>
        <GizmoViewport
          axisColors={['#f43f5e', '#84cc16', '#3b82f6']}
          labelColor="#ffffff"
        />
      </GizmoHelper>
    </Canvas>
    {holdRing && <LongPressRing x={holdRing.x} y={holdRing.y} label={holdRing.label} />}
    </>
  );
};
