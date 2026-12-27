import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  GizmoHelper,
  GizmoViewport,
  Html,
  Lightformer,
  OrbitControls,
  Text,
} from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { DIN_MODULE_WIDTH_MM, resolveDinTemplate } from './catalog';
import { getDinFaceplateTexture } from './dinTextures';
import { SimulationState } from './simulatorEngine';
import {
  DinTerminalRef,
  DinWire,
  EnclosureConfig,
  PhaseId,
  PlacedDinModule,
} from './types';
import { BUS_N_ID, BUS_PE_ID } from './wireRouting';

export type ElecCameraPreset = 'iso' | 'front' | 'side';

interface ElectricalScene3DProps {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  wires: DinWire[];
  selectedModuleId: string | null;
  selectedWireId: string | null;
  wiringMode: boolean;
  pendingTerminal: DinTerminalRef | null;
  energizedMap: Map<string, boolean>;
  moduleIssueMap: Map<string, 'error' | 'warning' | 'info'>;
  sim: SimulationState;
  showDoor: boolean;
  doorOpen: boolean;
  showPlastron: boolean;
  showInternalWires: boolean;
  theme: 'dark' | 'light';
  cameraPreset: ElecCameraPreset;
  cameraTrigger: number;
  onSelectModule: (id: string | null) => void;
  onSelectWire: (id: string | null) => void;
  onToggleSwitch: (id: string) => void;
  onClickTerminal: (ref: DinTerminalRef) => void;
}

const MOD_W = DIN_MODULE_WIDTH_MM / 1000; // 0.0175 m (17.5 mm)
const MOD_H = 0.084; // 84 mm standard DIN breaker height
const MOD_D = 0.068; // 68 mm depth from DIN rail
const RAIL_PITCH_Y = 0.138; // 138 mm pitch between DIN rails (plenty of wiring space)

const PHASE_HEX: Record<PhaseId, string> = {
  L1: '#eab308',
  L2: '#22c55e',
  L3: '#ef4444',
  '3P': '#6366f1',
};

/** Resolve vendor-authentic toggle paddle color (e.g. iconic IEK yellow like reference photo!) */
function getPaddleColor(vendor: string, kind: string): string {
  if (kind === 'load-switch') return '#dc2626';
  if (kind === 'rcd') return '#0284c7';
  if (kind === 'rcbo') return '#0d9488';
  if (vendor === 'IEK') return '#f59e0b';
  if (vendor === 'EKF') return '#dc2626';
  if (vendor === 'DEKraft') return '#0284c7';
  if (vendor === 'Systeme Electric') return '#10b981';
  return '#1e293b';
}

/** Recessed cylindrical screw terminal well + metallic Phillips screw head + clickable wiring ring */
const ScrewTerminal3D: React.FC<{
  position: [number, number, number];
  isTop: boolean;
  wiringMode: boolean;
  isPending: boolean;
  onClick: () => void;
}> = ({ position, isTop, wiringMode, isPending, onClick }) => {
  const [hovered, setHovered] = useState(false);

  return (
    <group
      position={position}
      onPointerOver={(e) => {
        if (!wiringMode) return;
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'crosshair';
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
      {/* Dark cylindrical screw well cavity facing forward */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0046, 0.0046, 0.0022, 14]} />
        <meshStandardMaterial color="#0b111b" roughness={0.85} />
      </mesh>
      {/* Metallic zinc-plated Phillips screw head seated inside well */}
      <mesh position={[0, 0, 0.0008]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0034, 0.0034, 0.0018, 12]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.88} />
      </mesh>
      {/* Crossed Phillips slot on screw head */}
      <mesh position={[0, 0, 0.002]}>
        <boxGeometry args={[0.0042, 0.0009, 0.0006]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0, 0, 0.002]}>
        <boxGeometry args={[0.0009, 0.0042, 0.0006]} />
        <meshBasicMaterial color="#1e293b" />
      </mesh>
      {/* Top/Bottom wire clamp opening on the upper/lower edge */}
      <mesh position={[0, isTop ? 0.0068 : -0.0068, -0.006]}>
        <boxGeometry args={[0.0082, 0.002, 0.0085]} />
        <meshStandardMaterial color="#0f172a" roughness={0.9} />
      </mesh>

      {/* Interactive glowing ring when in Wiring Mode or selected */}
      {(wiringMode || isPending) && (
        <mesh position={[0, 0, 0.0032]}>
          <ringGeometry args={[0.0044, 0.0062, 18]} />
          <meshBasicMaterial
            color={isPending ? '#f59e0b' : hovered ? '#38bdf8' : '#22c55e'}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
};

/**
 * Realistic stepped 3D DIN Module modeled after real IEK ВА47-29 / EKF / DEKraft / CHINT / SE hardware:
 * - 3-tier stepped polycarbonate chassis with vertical pole seams
 * - Recessed circular screw wells + metallic cross-head screws (clickable in Wiring Mode)
 * - Crisp CanvasTexture faceplate (logo, series stripe, C25, 230/400V~, [4500]/[3], schematic 1->2)
 * - Recessed oval red/green mechanical contact indicator window
 * - Sculpted toggle pocket cheeks + rotating cylindrical drum + flared colored toggle paddle (I / O)
 */
const DinModule3D: React.FC<{
  mod: PlacedDinModule;
  x: number;
  y: number;
  zBase: number;
  isSelected: boolean;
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
  onSelect: () => void;
  onToggle: () => void;
  onClickTerminal: (ref: DinTerminalRef) => void;
}> = React.memo(
  ({
    mod,
    x,
    y,
    zBase,
    isSelected,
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
    onSelect,
    onToggle,
    onClickTerminal,
  }) => {
    const tpl = resolveDinTemplate(mod.templateId);
    const togglePivotRef = useRef<THREE.Group | null>(null);
    const [hovered, setHovered] = useState(false);

    const faceplateTex = useMemo(
      () => (tpl ? getDinFaceplateTexture(tpl) : null),
      [tpl]
    );

    // Smoothly animate toggle barrel + flared paddle (-0.52 rad UP = ON, +0.52 rad DOWN = OFF)
    useFrame((_, delta) => {
      if (!togglePivotRef.current) return;
      const targetRot = mod.isOn ? -0.52 : 0.52;
      togglePivotRef.current.rotation.x = THREE.MathUtils.lerp(
        togglePivotRef.current.rotation.x,
        targetRot,
        Math.min(1, delta * 16)
      );
    });

    if (!tpl) return null;

    const w = tpl.widthM * MOD_W - 0.0007;
    const isRkn = tpl.kind === 'voltage-relay';
    const isCross = tpl.kind === 'cross-module';
    const isRcdOrRcbo = tpl.kind === 'rcd' || tpl.kind === 'rcbo';
    const isBus = tpl.kind === 'busbar-n' || tpl.kind === 'busbar-pe';
    const hasSwitch =
      !isCross &&
      !isBus &&
      !isRkn &&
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
    const frontZ = backDepth + noseDepth; // 0.066 m

    return (
      <group
        position={[x, y, zBase]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          if (!wiringMode) document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
          if (!wiringMode) document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        {/* 1. Full-height rear chassis body (84 mm tall, 42 mm deep) */}
        <mesh position={[0, 0, backDepth / 2]} castShadow receiveShadow>
          <boxGeometry args={[w, MOD_H, backDepth]} />
          <meshStandardMaterial
            color={bodyHex}
            roughness={0.4}
            metalness={0.05}
            transparent={isCross}
            opacity={isCross ? 0.68 : 1}
          />
        </mesh>

        {/* Bottom DIN-rail latch tab */}
        <mesh position={[0, -MOD_H / 2 - 0.0025, 0.008]}>
          <boxGeometry args={[Math.min(w * 0.55, 0.014), 0.005, 0.012]} />
          <meshStandardMaterial color="#64748b" roughness={0.5} />
        </mesh>

        {/* 2. Stepped Upper Front Faceplate Nose (above toggle pocket) */}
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

        {/* High-DPI Printed Faceplate Graphic (IEK logo, yellow ВА47-29 band, C25, 230/400V~, [4500]/[3], schematic) */}
        {faceplateTex && !isCross && !isBus && (
          <mesh position={[0, 0.0135, frontZ + 0.0004]}>
            <planeGeometry args={[w - 0.001, 0.0285]} />
            <meshStandardMaterial map={faceplateTex} roughness={0.42} metalness={0.02} />
          </mesh>
        )}

        {/* Recessed Oval Mechanical Contact Indicator Window (Green = OFF, Red = ON — just like photo!) */}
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

        {/* 3. Lower Front Shoulder Step (below toggle pocket) */}
        <mesh position={[0, -0.022, backDepth + noseDepth * 0.36]} castShadow receiveShadow>
          <boxGeometry args={[w - 0.0004, 0.011, noseDepth * 0.72]} />
          <meshStandardMaterial color={bodyHex} roughness={0.38} metalness={0.05} />
        </mesh>

        {/* 4. Sculpted Toggle Pocket Side Cheeks + Dark Recessed Cavity */}
        {hasSwitch && (
          <group position={[0, -0.0085, backDepth + noseDepth * 0.42]}>
            {/* Dark curved inner cavity behind rotating drum */}
            <mesh position={[0, 0, -0.002]}>
              <boxGeometry args={[w - 0.0036, 0.017, 0.012]} />
              <meshStandardMaterial color="#1e293b" roughness={0.85} />
            </mesh>
            {/* Left & Right protective side cheeks flanking the toggle */}
            {[-w / 2 + 0.0014, w / 2 - 0.0014].map((cx, idx) => (
              <mesh key={`chk-${idx}`} position={[cx, 0, 0.002]} castShadow>
                <boxGeometry args={[0.0026, 0.0175, 0.017]} />
                <meshStandardMaterial color={sideHex} roughness={0.38} />
              </mesh>
            ))}

            {/* 5. Authentic Barrel-and-Flared-Paddle Toggle Lever (pivots UP/DOWN on click!) */}
            <group
              ref={togglePivotRef}
              position={[0, 0, 0.002]}
              onClick={(e) => {
                if (wiringMode) return;
                e.stopPropagation();
                onToggle();
              }}
            >
              {/* Cylindrical rotating drum (like the rounded yellow barrel in photo) */}
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.0078, 0.0078, w - 0.0048, 16]} />
                <meshStandardMaterial color={paddleHex} roughness={0.32} metalness={0.06} />
              </mesh>
              {/* Crisp "O" / "I" marking on the cylindrical drum */}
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
              {/* Ergonomic flared front paddle lip (extends forward for thumb grip) */}
              <mesh position={[0, -0.001, 0.0115]} rotation={[0.18, 0, 0]} castShadow>
                <boxGeometry args={[w - 0.0026, 0.0055, 0.0135]} />
                <meshStandardMaterial color={paddleHex} roughness={0.28} metalness={0.08} />
              </mesh>
              {/* Subtle ribbed front edge on paddle */}
              <mesh position={[0, -0.0022, 0.0178]}>
                <boxGeometry args={[w - 0.0022, 0.0068, 0.0028]} />
                <meshStandardMaterial color={paddleHex} roughness={0.35} />
              </mesh>
            </group>
          </group>
        )}

        {/* Cross-module 4 internal brass bars under translucent blue cover */}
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

        {/* RCD / RCBO Test Button ("T") */}
        {isRcdOrRcbo && (
          <mesh position={[w * 0.28, 0.0045, frontZ + 0.0018]}>
            <boxGeometry args={[0.0055, 0.0045, 0.0032]} />
            <meshStandardMaterial color="#facc15" roughness={0.28} />
          </mesh>
        )}

        {/* Recessed Top & Bottom Screw Terminals per pole (clickable in Wiring Mode!) */}
        {Array.from({ length: tpl.widthM }, (_, pIdx) => {
          const px = -w / 2 + (pIdx + 0.5) * (w / tpl.widthM);
          const topId = `top-${pIdx}`;
          const botId = `bot-${pIdx}`;
          return (
            <group key={`poles-${pIdx}`}>
              <ScrewTerminal3D
                position={[px, MOD_H / 2 - 0.008, backDepth + 0.0005]}
                isTop={true}
                wiringMode={wiringMode}
                isPending={
                  pendingTerminal?.moduleId === mod.id &&
                  pendingTerminal?.terminalId === topId
                }
                onClick={() => onClickTerminal({ moduleId: mod.id, terminalId: topId })}
              />
              <ScrewTerminal3D
                position={[px, -MOD_H / 2 + 0.008, backDepth + 0.0005]}
                isTop={false}
                wiringMode={wiringMode}
                isPending={
                  pendingTerminal?.moduleId === mod.id &&
                  pendingTerminal?.terminalId === botId
                }
                onClick={() => onClickTerminal({ moduleId: mod.id, terminalId: botId })}
              />
            </group>
          );
        })}

        {/* Thermal bimetallic load bar when Test Bench is active & heating */}
        {simActive && thermalPct > 5 && (
          <mesh position={[0, -0.0215, backDepth + noseDepth * 0.75]}>
            <boxGeometry args={[(w - 0.003) * (thermalPct / 100), 0.0032, 0.0015]} />
            <meshBasicMaterial color={thermalPct > 70 ? '#ef4444' : '#f59e0b'} />
          </mesh>
        )}

        {/* Outgoing bottom consumer cable (exits bottom clamp; glows orange/red when overheated!) */}
        {(tpl.kind === 'mcb' || tpl.kind === 'rcbo') && mod.cableMm2 && (
          <group position={[0, -MOD_H / 2 - 0.015, backDepth - 0.006]}>
            {/* Silver NSHVI ferrule crimp tip */}
            <mesh position={[0, 0.013, 0]}>
              <cylinderGeometry args={[0.0024, 0.0024, 0.006, 8]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
            </mesh>
            {/* Insulated outgoing copper cable */}
            <mesh position={[0, -0.004, 0]}>
              <cylinderGeometry
                args={[
                  Math.min(0.0034, 0.0017 + mod.cableMm2 * 0.00022),
                  Math.min(0.0034, 0.0017 + mod.cableMm2 * 0.00022),
                  0.032,
                  8,
                ]}
              />
              <meshStandardMaterial
                color={cableColor}
                emissive={isFire ? '#ef4444' : isOverheating ? '#f97316' : '#000000'}
                emissiveIntensity={isFire ? 1.85 : isOverheating ? 0.9 : 0}
                roughness={0.42}
              />
            </mesh>
          </group>
        )}

        {/* Selection / Error / Hover Outline */}
        {(isSelected || hasError || hovered) && (
          <mesh position={[0, 0, MOD_D / 2]}>
            <boxGeometry args={[w + 0.0022, MOD_H + 0.0022, MOD_D + 0.003]} />
            <meshBasicMaterial
              color={hasError ? '#ef4444' : isSelected ? '#3b82f6' : '#38bdf8'}
              wireframe
              transparent
              opacity={hasError || isSelected ? 0.92 : 0.4}
            />
          </mesh>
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
            position={[0, isFire ? -MOD_H / 2 - 0.024 : MOD_H / 2 + 0.015, frontZ + 0.01]}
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

/** Clickable 3D Internal PuGV Wire or Copper PIN Comb Busbar with NSHVI ferrules */
const DinWireMesh3D: React.FC<{
  wire: DinWire;
  points: THREE.Vector3[];
  isSelected: boolean;
  onSelect: () => void;
}> = React.memo(({ wire, points, isSelected, onSelect }) => {
  const [hovered, setHovered] = useState(false);

  const { geom, startPt, endPt } = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.12);
    const radius =
      wire.kind === 'comb'
        ? 0.0026
        : Math.min(0.0027, 0.0014 + (wire.gaugeMm2 || 6) * 0.00014);
    const g = new THREE.TubeGeometry(curve, Math.max(18, points.length * 6), radius, 7, false);
    return { geom: g, startPt: points[0], endPt: points[points.length - 1] };
  }, [points, wire.kind, wire.gaugeMm2]);

  useEffect(() => {
    return () => geom.dispose();
  }, [geom]);

  return (
    <group>
      {/* Main insulated PuGV wire or copper comb bar */}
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
          color={wire.color}
          roughness={0.38}
          metalness={wire.kind === 'comb' ? 0.35 : 0.06}
          emissive={isSelected || hovered ? wire.color : '#000000'}
          emissiveIntensity={isSelected ? 0.85 : hovered ? 0.45 : 0}
        />
      </mesh>
      {/* NSHVI crimp ferrule sleeves at both ends */}
      {[startPt, endPt].map((pt, idx) => (
        <mesh key={idx} position={[pt.x, pt.y, pt.z]}>
          <cylinderGeometry args={[0.0025, 0.0025, 0.006, 8]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.22} metalness={0.88} />
        </mesh>
      ))}
    </group>
  );
});

const ElecCameraRig: React.FC<{
  boxW: number;
  boxH: number;
  preset: ElecCameraPreset;
  trigger: number;
}> = ({ boxW, boxH, preset, trigger }) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, invalidate } = useThree();
  const targetPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    const span = Math.max(boxW, boxH);
    const dist = Math.max(0.62, span * 1.6);
    const look = new THREE.Vector3(0, 0, 0.04);
    let pos: THREE.Vector3;
    switch (preset) {
      case 'front':
        pos = new THREE.Vector3(0, 0, dist);
        break;
      case 'side':
        pos = new THREE.Vector3(dist * 0.72, dist * 0.16, dist * 0.78);
        break;
      case 'iso':
      default:
        pos = new THREE.Vector3(dist * 0.38, dist * 0.18, dist * 0.94);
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
      enableDamping
      dampingFactor={0.09}
      zoomToCursor
      minDistance={0.18}
      maxDistance={2.5}
      onStart={() => {
        targetPosRef.current = null;
        targetLookRef.current = null;
      }}
    />
  );
};

/** Hinged 3D transparent or solid front door */
const HingedDoor3D: React.FC<{
  boxW: number;
  boxH: number;
  boxD: number;
  doorType: EnclosureConfig['doorType'];
  doorOpen: boolean;
  isNku: boolean;
}> = ({ boxW, boxH, boxD, doorType, doorOpen, isNku }) => {
  const hingeRef = useRef<THREE.Group | null>(null);
  useFrame((_, delta) => {
    if (!hingeRef.current) return;
    const targetY = doorOpen ? -Math.PI * 0.62 : 0;
    hingeRef.current.rotation.y = THREE.MathUtils.lerp(
      hingeRef.current.rotation.y,
      targetY,
      Math.min(1, delta * 8)
    );
  });

  if (doorType === 'none') return null;

  const isTransparent = doorType === 'transparent';
  const frameColor = isNku ? '#cbd5e1' : '#f1f5f9';

  return (
    <group ref={hingeRef} position={[-boxW / 2 + 0.006, 0, boxD + 0.006]}>
      <group position={[boxW / 2 - 0.006, 0, 0]}>
        <mesh position={[0, boxH / 2 - 0.012, 0]} castShadow>
          <boxGeometry args={[boxW - 0.006, 0.024, 0.01]} />
          <meshStandardMaterial color={frameColor} roughness={0.35} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[0, -boxH / 2 + 0.012, 0]} castShadow>
          <boxGeometry args={[boxW - 0.006, 0.024, 0.01]} />
          <meshStandardMaterial color={frameColor} roughness={0.35} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[-boxW / 2 + 0.012, 0, 0]} castShadow>
          <boxGeometry args={[0.024, boxH - 0.048, 0.01]} />
          <meshStandardMaterial color={frameColor} roughness={0.35} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[boxW / 2 - 0.012, 0, 0]} castShadow>
          <boxGeometry args={[0.024, boxH - 0.048, 0.01]} />
          <meshStandardMaterial color={frameColor} roughness={0.35} metalness={isNku ? 0.4 : 0.08} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[boxW - 0.048, boxH - 0.048, 0.005]} />
          <meshStandardMaterial
            color={isTransparent ? '#334155' : frameColor}
            transparent={isTransparent}
            opacity={isTransparent ? 0.24 : 0.96}
            roughness={isTransparent ? 0.08 : 0.4}
            metalness={isTransparent ? 0.15 : isNku ? 0.35 : 0.05}
            depthWrite={!isTransparent}
          />
        </mesh>
        <mesh position={[boxW / 2 - 0.016, 0, 0.009]}>
          <boxGeometry args={[0.01, 0.042, 0.008]} />
          <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.75} />
        </mesh>
      </group>
    </group>
  );
};

export const ElectricalScene3D: React.FC<ElectricalScene3DProps> = ({
  enclosure,
  modules,
  wires,
  selectedModuleId,
  selectedWireId,
  wiringMode,
  pendingTerminal,
  energizedMap,
  moduleIssueMap,
  sim,
  showDoor,
  doorOpen,
  showPlastron,
  showInternalWires,
  theme,
  cameraPreset,
  cameraTrigger,
  onSelectModule,
  onSelectWire,
  onToggleSwitch,
  onClickTerminal,
}) => {
  const isNku = enclosure.kind === 'industrial-nku';
  const railSpanW = enclosure.modulesPerRail * MOD_W;
  const sidePad = isNku ? 0.074 : 0.052;
  const topBottomPad = 0.098;

  const boxW = railSpanW + sidePad * 2;
  const boxH = Math.max(
    0.26,
    (enclosure.railsCount - 1) * RAIL_PITCH_Y + MOD_H + topBottomPad * 2
  );
  const boxD = 0.112;
  const backWallZ = 0.008;
  const railZ = backWallZ + 0.014;
  const modZBase = railZ + 0.007;
  const wireEntryZ = modZBase + 0.036; // enters right behind the front screw well

  const getRailY = (railIndex: number) => {
    const totalRailsSpan = (enclosure.railsCount - 1) * RAIL_PITCH_Y;
    return totalRailsSpan / 2 - railIndex * RAIL_PITCH_Y;
  };

  const getModuleCenterX = (slotM: number, widthM: number) =>
    -railSpanW / 2 + (slotM + widthM / 2) * MOD_W;

  const busBarY = boxH / 2 - 0.03;
  const busBarZ = railZ + 0.018;
  const busNX = -boxW * 0.22;
  const busPEX = boxW * 0.22;
  const busHalfW = boxW * 0.16;

  // Resolves exact 3D world position + exit direction of any module or busbar terminal
  const resolveTerminal3D = (
    ref: DinTerminalRef
  ): { pos: THREE.Vector3; dirY: number; railIndex: number } | null => {
    if (ref.moduleId === BUS_N_ID || ref.moduleId === BUS_PE_ID) {
      const idx = parseInt(ref.terminalId.split('-')[1] ?? '0', 10) || 0;
      const cx = ref.moduleId === BUS_N_ID ? busNX : busPEX;
      const x = cx - busHalfW + ((idx + 0.5) / 8) * (busHalfW * 2);
      return {
        pos: new THREE.Vector3(x, busBarY - 0.008, busBarZ),
        dirY: -1,
        railIndex: -1,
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

  // Build neat orthogonal 3D wire paths routed cleanly in channels & behind DIN rails
  const routedWires = useMemo(() => {
    if (!showInternalWires) return [];
    const list: { wire: DinWire; points: THREE.Vector3[] }[] = [];

    wires.forEach((wire, idx) => {
      const a = resolveTerminal3D(wire.from);
      const b = resolveTerminal3D(wire.to);
      if (!a || !b) return;

      const lane = (idx % 6) - 2.5;
      const laneZ = railZ + 0.011 + (idx % 4) * 0.0028;

      // 1. PIN Comb Busbar (same rail, top-to-top adjacent bridge)
      if (wire.kind === 'comb' && a.railIndex === b.railIndex && a.dirY === b.dirY) {
        const yBar = a.pos.y + a.dirY * 0.009;
        list.push({
          wire,
          points: [
            a.pos.clone(),
            new THREE.Vector3(a.pos.x, yBar, wireEntryZ + 0.002),
            new THREE.Vector3((a.pos.x + b.pos.x) / 2, yBar, wireEntryZ + 0.002),
            new THREE.Vector3(b.pos.x, yBar, wireEntryZ + 0.002),
            b.pos.clone(),
          ],
        });
        return;
      }

      // 2. Short same-rail PuGV jumper (exits into inter-rail wiring channel cleanly)
      if (a.railIndex === b.railIndex && a.railIndex >= 0 && Math.abs(a.pos.x - b.pos.x) < 0.14) {
        const outY1 = a.pos.y + a.dirY * (0.014 + (idx % 3) * 0.003);
        const outY2 = b.pos.y + b.dirY * (0.014 + (idx % 3) * 0.003);
        if (a.dirY === b.dirY) {
          list.push({
            wire,
            points: [
              a.pos.clone(),
              new THREE.Vector3(a.pos.x, outY1, laneZ + 0.006),
              new THREE.Vector3(b.pos.x, outY2, laneZ + 0.006),
              b.pos.clone(),
            ],
          });
          return;
        }
        // Bottom -> Top jumper on same rail: route neatly behind the DIN rail gap!
        const midX = (a.pos.x + b.pos.x) / 2;
        list.push({
          wire,
          points: [
            a.pos.clone(),
            new THREE.Vector3(a.pos.x, outY1, wireEntryZ - 0.008),
            new THREE.Vector3(a.pos.x, outY1, laneZ),
            new THREE.Vector3(midX, outY1, laneZ),
            new THREE.Vector3(midX, outY2, laneZ),
            new THREE.Vector3(b.pos.x, outY2, laneZ),
            new THREE.Vector3(b.pos.x, outY2, wireEntryZ - 0.008),
            b.pos.clone(),
          ],
        });
        return;
      }

      // 3. Long cross-rail or busbar PuGV wire: route neatly through Left / Right side cable duct!
      const useLeftChannel = a.pos.x + b.pos.x <= 0;
      const sideX = useLeftChannel
        ? -railSpanW / 2 - 0.022 + lane * 0.0028
        : railSpanW / 2 + 0.022 + lane * 0.0028;
      const yA = a.pos.y + a.dirY * (0.013 + (idx % 4) * 0.0028);
      const yB = b.pos.y + b.dirY * (0.013 + (idx % 4) * 0.0028);

      list.push({
        wire,
        points: [
          a.pos.clone(),
          new THREE.Vector3(a.pos.x, yA, laneZ),
          new THREE.Vector3(sideX, yA, laneZ),
          new THREE.Vector3(sideX, yB, laneZ),
          new THREE.Vector3(b.pos.x, yB, laneZ),
          b.pos.clone(),
        ],
      });
    });

    return list;
  }, [showInternalWires, wires, modules, enclosure.railsCount, railSpanW, boxW, boxH]);

  const bgColor = theme === 'light' ? '#e2e8f0' : '#0f141c';
  const bodyHex = isNku ? '#cbd5e1' : '#f1f5f9';
  const interiorHex = isNku ? '#94a3b8' : '#e2e8f0';

  return (
    <Canvas
      frameloop="always"
      shadows
      dpr={[1, 1.5]}
      gl={{
        powerPreference: 'high-performance',
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
      }}
      camera={{ position: [0.32, 0.16, 0.68], fov: 38, near: 0.02, far: 15 }}
      onPointerMissed={() => {
        onSelectModule(null);
        onSelectWire(null);
      }}
    >
      <color attach="background" args={[bgColor]} />

      <Environment resolution={256} frames={1} environmentIntensity={0.62}>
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
      </Environment>

      <ambientLight intensity={theme === 'light' ? 0.82 : 0.65} />
      <directionalLight position={[1.5, 2.2, 2.6]} intensity={1.48} castShadow />
      <directionalLight position={[-1.8, 1.2, 1.4]} intensity={0.78} color="#dbeafe" />

      <group name="electrical-enclosure-3d">
        {/* Backplate & Outer Box Walls */}
        <mesh position={[0, 0, backWallZ / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, boxH, backWallZ]} />
          <meshStandardMaterial color={bodyHex} roughness={0.44} metalness={isNku ? 0.45 : 0.1} />
        </mesh>
        <mesh position={[0, boxH / 2 - 0.006, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, 0.012, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.42} metalness={isNku ? 0.42 : 0.08} />
        </mesh>
        <mesh position={[0, -boxH / 2 + 0.006, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, 0.012, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.42} metalness={isNku ? 0.42 : 0.08} />
        </mesh>
        <mesh position={[-boxW / 2 + 0.006, 0, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.012, boxH - 0.024, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.42} metalness={isNku ? 0.42 : 0.08} />
        </mesh>
        <mesh position={[boxW / 2 - 0.006, 0, boxD / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.012, boxH - 0.024, boxD]} />
          <meshStandardMaterial color={bodyHex} roughness={0.42} metalness={isNku ? 0.42 : 0.08} />
        </mesh>

        {/* Mounting back panel */}
        <mesh position={[0, 0, backWallZ + 0.002]} receiveShadow>
          <boxGeometry args={[boxW - 0.024, boxH - 0.024, 0.003]} />
          <meshStandardMaterial color={interiorHex} roughness={0.55} metalness={isNku ? 0.5 : 0.15} />
        </mesh>

        {/* Industrial NKU side perforated cable ducts */}
        {isNku &&
          [-boxW / 2 + 0.026, boxW / 2 - 0.026].map((dx, i) => (
            <mesh key={`duct-${i}`} position={[dx, 0, railZ + 0.018]}>
              <boxGeometry args={[0.024, boxH - 0.05, 0.036]} />
              <meshStandardMaterial color="#64748b" roughness={0.55} />
            </mesh>
          ))}

        {/* Top Insulated Neutral Busbar (Blue N) with 8 clickable brass screws */}
        <group position={[busNX, busBarY, busBarZ]}>
          <mesh>
            <boxGeometry args={[busHalfW * 2 + 0.012, 0.016, 0.016]} />
            <meshStandardMaterial color="#2563eb" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0, 0.004]}>
            <boxGeometry args={[busHalfW * 2, 0.007, 0.012]} />
            <meshStandardMaterial color="#d97706" roughness={0.25} metalness={0.88} />
          </mesh>
          {Array.from({ length: 8 }, (_, idx) => {
            const sx = -busHalfW + ((idx + 0.5) / 8) * (busHalfW * 2);
            const tId = `n-${idx}`;
            const isPend =
              pendingTerminal?.moduleId === BUS_N_ID &&
              pendingTerminal?.terminalId === tId;
            return (
              <mesh
                key={tId}
                position={[sx, 0, 0.011]}
                rotation={[Math.PI / 2, 0, 0]}
                onClick={(e) => {
                  if (!wiringMode) return;
                  e.stopPropagation();
                  onClickTerminal({ moduleId: BUS_N_ID, terminalId: tId });
                }}
              >
                <cylinderGeometry args={[0.0024, 0.0024, 0.003, 10]} />
                <meshStandardMaterial
                  color={isPend ? '#f59e0b' : wiringMode ? '#38bdf8' : '#e2e8f0'}
                  roughness={0.25}
                  metalness={0.85}
                />
              </mesh>
            );
          })}
        </group>

        {/* Top Ground Busbar (Green/Yellow PE) — Hidden in 2-wire TN-C old fund! */}
        {enclosure.earthing !== 'tn-c' && (
          <group position={[busPEX, busBarY, busBarZ]}>
            <mesh>
              <boxGeometry args={[busHalfW * 2 + 0.012, 0.016, 0.016]} />
              <meshStandardMaterial color="#16a34a" roughness={0.35} />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <boxGeometry args={[busHalfW * 2, 0.007, 0.012]} />
              <meshStandardMaterial color="#ca8a04" roughness={0.25} metalness={0.88} />
            </mesh>
            {Array.from({ length: 8 }, (_, idx) => {
              const sx = -busHalfW + ((idx + 0.5) / 8) * (busHalfW * 2);
              const tId = `pe-${idx}`;
              const isPend =
                pendingTerminal?.moduleId === BUS_PE_ID &&
                pendingTerminal?.terminalId === tId;
              return (
                <mesh
                  key={tId}
                  position={[sx, 0, 0.011]}
                  rotation={[Math.PI / 2, 0, 0]}
                  onClick={(e) => {
                    if (!wiringMode) return;
                    e.stopPropagation();
                    onClickTerminal({ moduleId: BUS_PE_ID, terminalId: tId });
                  }}
                >
                  <cylinderGeometry args={[0.0024, 0.0024, 0.003, 10]} />
                  <meshStandardMaterial
                    color={isPend ? '#f59e0b' : wiringMode ? '#4ade80' : '#e2e8f0'}
                    roughness={0.25}
                    metalness={0.85}
                  />
                </mesh>
              );
            })}
          </group>
        )}

        {/* 35 mm Galvanized Steel DIN Rails */}
        {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
          const ry = getRailY(rIdx);
          return (
            <group key={`din3d-${rIdx}`} position={[0, ry, railZ]}>
              <mesh receiveShadow>
                <boxGeometry args={[railSpanW + 0.026, 0.035, 0.004]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.85} />
              </mesh>
              <mesh position={[0, 0, 0.004]}>
                <boxGeometry args={[railSpanW + 0.026, 0.024, 0.006]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.88} />
              </mesh>
            </group>
          );
        })}

        {/* Real 3D Terminal-to-Terminal PuGV Wires & Copper PIN Comb Busbars */}
        <group name="din-internal-wires">
          {routedWires.map(({ wire, points }) => (
            <DinWireMesh3D
              key={wire.id}
              wire={wire}
              points={points}
              isSelected={selectedWireId === wire.id}
              onSelect={() => onSelectWire(wire.id)}
            />
          ))}
        </group>

        {/* Installed Realistic 3D DIN Modules */}
        {modules.map((mod) => {
          const tpl = resolveDinTemplate(mod.templateId);
          if (!tpl) return null;
          const x = getModuleCenterX(mod.slotM, tpl.widthM);
          const y = getRailY(mod.railIndex);
          return (
            <DinModule3D
              key={mod.id}
              mod={mod}
              x={x}
              y={y}
              zBase={modZBase}
              isSelected={selectedModuleId === mod.id}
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
              onSelect={() => onSelectModule(mod.id)}
              onToggle={() => onToggleSwitch(mod.id)}
              onClickTerminal={onClickTerminal}
            />
          );
        })}

        {/* Optional Front Plastron Mask */}
        {showPlastron && (
          <group name="plastron-mask" position={[0, 0, modZBase + 0.044]}>
            <mesh position={[0, (getRailY(0) + 0.024 + boxH / 2 - 0.012) / 2, 0]}>
              <boxGeometry
                args={[
                  boxW - 0.022,
                  Math.max(0.02, boxH / 2 - 0.012 - (getRailY(0) + 0.024)),
                  0.004,
                ]}
              />
              <meshStandardMaterial color={bodyHex} roughness={0.38} />
            </mesh>
            {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
              const curBot = getRailY(rIdx) - 0.024;
              const nextTop =
                rIdx < enclosure.railsCount - 1
                  ? getRailY(rIdx + 1) + 0.024
                  : -boxH / 2 + 0.012;
              const stripH = Math.max(0.018, curBot - nextTop);
              const cy = (curBot + nextTop) / 2;
              return (
                <mesh key={`pl-strip-${rIdx}`} position={[0, cy, 0]}>
                  <boxGeometry args={[boxW - 0.022, stripH, 0.004]} />
                  <meshStandardMaterial color={bodyHex} roughness={0.38} />
                </mesh>
              );
            })}
            {[-1, 1].map((side) => (
              <mesh
                key={`pl-side-${side}`}
                position={[side * (railSpanW / 2 + (sidePad - 0.011) / 2), 0, 0]}
              >
                <boxGeometry args={[Math.max(0.01, sidePad - 0.011), boxH - 0.024, 0.004]} />
                <meshStandardMaterial color={bodyHex} roughness={0.38} />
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
                  color="#1e293b"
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
          />
        )}
      </group>

      <ContactShadows
        frames={1}
        resolution={256}
        position={[0, -boxH / 2 - 0.04, 0.05]}
        opacity={0.35}
        scale={2}
        blur={2.2}
        far={1}
      />

      <ElecCameraRig
        boxW={boxW}
        boxH={boxH}
        preset={cameraPreset}
        trigger={cameraTrigger}
      />

      <GizmoHelper alignment="top-right" margin={[50, 50]}>
        <GizmoViewport axisColors={['#f43f5e', '#84cc16', '#3b82f6']} labelColor="#ffffff" />
      </GizmoHelper>
    </Canvas>
  );
};
