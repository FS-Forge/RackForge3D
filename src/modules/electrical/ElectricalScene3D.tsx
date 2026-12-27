import React, { useMemo, useRef, useState } from 'react';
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
import { SimulationState } from './simulatorEngine';
import { EnclosureConfig, PhaseId, PlacedDinModule } from './types';

export type ElecCameraPreset = 'iso' | 'front' | 'side';

interface ElectricalScene3DProps {
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  selectedModuleId: string | null;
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
  onToggleSwitch: (id: string) => void;
}

const MOD_W = DIN_MODULE_WIDTH_MM / 1000; // 0.0175 m (17.5 mm)
const MOD_H = 0.085; // 85 mm standard DIN module height
const MOD_D = 0.068; // 68 mm depth
const RAIL_PITCH_Y = 0.132; // 132 mm vertical distance between DIN rails

const PHASE_HEX: Record<PhaseId, string> = {
  L1: '#eab308',
  L2: '#22c55e',
  L3: '#ef4444',
  '3P': '#6366f1',
};

/** Realistic 3D DIN Module with interactive animated toggle lever, terminals, LED voltmeter & overheat glow */
const DinModule3D: React.FC<{
  mod: PlacedDinModule;
  x: number;
  y: number;
  zBase: number;
  isSelected: boolean;
  isEnergized: boolean;
  hasError: boolean;
  liveA: number;
  cableTempC: number;
  thermalPct: number;
  simActive: boolean;
  voltageV: number;
  rknTripped: boolean;
  onSelect: () => void;
  onToggle: () => void;
}> = React.memo(
  ({
    mod,
    x,
    y,
    zBase,
    isSelected,
    isEnergized,
    hasError,
    liveA,
    cableTempC,
    thermalPct,
    simActive,
    voltageV,
    rknTripped,
    onSelect,
    onToggle,
  }) => {
    const tpl = resolveDinTemplate(mod.templateId);
    const togglePivotRef = useRef<THREE.Group | null>(null);
    const [hovered, setHovered] = useState(false);

    // Smoothly animate toggle lever rotation (+0.48 rad UP = ON, -0.48 rad DOWN = OFF)
    useFrame((_, delta) => {
      if (!togglePivotRef.current) return;
      const targetRot = mod.isOn ? -0.48 : 0.48;
      togglePivotRef.current.rotation.x = THREE.MathUtils.lerp(
        togglePivotRef.current.rotation.x,
        targetRot,
        Math.min(1, delta * 16)
      );
    });

    if (!tpl) return null;

    const w = tpl.widthM * MOD_W - 0.0008;
    const isRkn = tpl.kind === 'voltage-relay';
    const isCross = tpl.kind === 'cross-module';
    const isRcdOrRcbo = tpl.kind === 'rcd' || tpl.kind === 'rcbo';
    const isLoadSwitch = tpl.kind === 'load-switch';
    const isBus = tpl.kind === 'busbar-n' || tpl.kind === 'busbar-pe';
    const hasSwitch = !isCross && !isBus && tpl.kind !== 'meter' && tpl.kind !== 'spd' && tpl.kind !== 'din-psu';

    const ratingLabel =
      tpl.kind === 'mcb'
        ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
        : tpl.kind === 'rcd'
          ? `${tpl.ratedA}/${tpl.diffMa}`
          : tpl.kind === 'rcbo'
            ? `C${tpl.ratedA}/${tpl.diffMa}`
            : tpl.shortName.slice(0, 8);

    const isOverheating = cableTempC >= 58;
    const isFire = cableTempC >= 70;
    const cableColor = isFire
      ? '#ef4444'
      : isOverheating
        ? '#f97316'
        : PHASE_HEX[mod.phase];

    const bodyColor = isCross
      ? '#dbeafe'
      : isBus
        ? tpl.bodyColor
        : tpl.bodyColor;

    return (
      <group
        position={[x, y, zBase]}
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
        {/* Main rear DIN housing */}
        <mesh position={[0, 0, MOD_D * 0.34]} castShadow receiveShadow>
          <boxGeometry args={[w, MOD_H, MOD_D * 0.68]} />
          <meshStandardMaterial
            color={bodyColor}
            roughness={0.42}
            metalness={0.08}
            transparent={isCross}
            opacity={isCross ? 0.72 : 1}
          />
        </mesh>

        {/* Raised front step (standard 45mm DIN cutout nose) */}
        <mesh position={[0, 0, MOD_D * 0.82]} castShadow>
          <boxGeometry args={[w - 0.0005, 0.045, MOD_D * 0.34]} />
          <meshStandardMaterial
            color={bodyColor}
            roughness={0.36}
            metalness={0.08}
            transparent={isCross}
            opacity={isCross ? 0.65 : 1}
          />
        </mesh>

        {/* Cross-module 4 internal brass bars */}
        {isCross &&
          [-0.015, -0.005, 0.005, 0.015].map((by, i) => (
            <mesh key={`br-${i}`} position={[0, by, MOD_D * 0.6]}>
              <boxGeometry args={[w - 0.008, 0.004, 0.014]} />
              <meshStandardMaterial color="#d97706" roughness={0.28} metalness={0.85} />
            </mesh>
          ))}

        {/* Top & Bottom brass screw terminals per pole */}
        {Array.from({ length: tpl.widthM }, (_, pIdx) => {
          const px = -w / 2 + (pIdx + 0.5) * (w / tpl.widthM);
          return (
            <group key={`term-${pIdx}`}>
              <mesh position={[px, MOD_H / 2 - 0.008, MOD_D * 0.52]}>
                <cylinderGeometry args={[0.0032, 0.0032, 0.004, 10]} />
                <meshStandardMaterial color="#ca8a04" roughness={0.25} metalness={0.88} />
              </mesh>
              <mesh position={[px, -MOD_H / 2 + 0.008, MOD_D * 0.52]}>
                <cylinderGeometry args={[0.0032, 0.0032, 0.004, 10]} />
                <meshStandardMaterial color="#ca8a04" roughness={0.25} metalness={0.88} />
              </mesh>
            </group>
          );
        })}

        {/* Top phase color band (ГОСТ 33542) */}
        <mesh position={[0, 0.0205, MOD_D + 0.0004]}>
          <boxGeometry args={[w - 0.002, 0.003, 0.001]} />
          <meshBasicMaterial color={PHASE_HEX[mod.phase]} />
        </mesh>

        {/* Vendor accent stripe */}
        <mesh position={[0, 0.0165, MOD_D + 0.0004]}>
          <boxGeometry args={[w - 0.003, 0.002, 0.001]} />
          <meshBasicMaterial color={tpl.accentColor} />
        </mesh>

        {/* Printed Rating on Front Faceplate */}
        <Text
          position={[0, 0.01, MOD_D + 0.0012]}
          fontSize={tpl.widthM === 1 ? 0.0042 : 0.0052}
          color="#0f172a"
          anchorX="center"
          anchorY="middle"
          maxWidth={w - 0.002}
        >
          {ratingLabel}
        </Text>

        {/* RKN Live LED Voltmeter Display */}
        {isRkn && (
          <group position={[0, -0.002, MOD_D + 0.0008]}>
            <mesh>
              <boxGeometry args={[w * 0.78, 0.014, 0.002]} />
              <meshStandardMaterial color="#090d14" roughness={0.2} />
            </mesh>
            <Text
              position={[0, 0, 0.0014]}
              fontSize={0.0062}
              color={rknTripped ? '#ef4444' : voltageV > 255 ? '#ef4444' : '#22c55e'}
              anchorX="center"
              anchorY="middle"
            >
              {rknTripped ? 'OFF!' : `${voltageV}V`}
            </Text>
          </group>
        )}

        {/* Interactive Animated 3D Toggle Lever (Click directly to flip ON/OFF!) */}
        {hasSwitch && !isRkn && (
          <group position={[0, -0.005, MOD_D - 0.001]}>
            {/* Mechanical ON (red) / OFF (green) indicator window */}
            <mesh position={[0, 0.0085, 0.0014]}>
              <boxGeometry args={[Math.min(0.009, w * 0.5), 0.0032, 0.001]} />
              <meshBasicMaterial color={mod.isOn ? '#ef4444' : '#22c55e'} />
            </mesh>

            {/* Pivoting toggle handle */}
            <group
              ref={togglePivotRef}
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
            >
              <mesh position={[0, 0, 0.008]} castShadow>
                <boxGeometry args={[w * 0.72, 0.0065, 0.015]} />
                <meshStandardMaterial
                  color={isLoadSwitch ? '#dc2626' : tpl.toggleColor}
                  roughness={0.35}
                  metalness={0.18}
                />
              </mesh>
              {/* Tip grip bar */}
              <mesh position={[0, 0, 0.0155]}>
                <boxGeometry args={[w * 0.76, 0.008, 0.0035]} />
                <meshStandardMaterial
                  color={isLoadSwitch ? '#b91c1c' : '#334155'}
                  roughness={0.4}
                />
              </mesh>
            </group>
          </group>
        )}

        {/* RCD / RCBO Test Button ("T") */}
        {isRcdOrRcbo && (
          <mesh position={[w * 0.25, 0.004, MOD_D + 0.0015]}>
            <boxGeometry args={[0.0055, 0.0045, 0.003]} />
            <meshStandardMaterial color="#facc15" roughness={0.3} />
          </mesh>
        )}

        {/* Thermal bimetallic load bar when Test Bench is active & heating */}
        {simActive && thermalPct > 5 && (
          <mesh position={[0, -0.018, MOD_D + 0.0012]}>
            <boxGeometry args={[(w - 0.003) * (thermalPct / 100), 0.003, 0.0012]} />
            <meshBasicMaterial color={thermalPct > 70 ? '#ef4444' : '#f59e0b'} />
          </mesh>
        )}

        {/* Outgoing bottom cable stub (glows orange/red if cable overheats >58°C / >70°C!) */}
        {(tpl.kind === 'mcb' || tpl.kind === 'rcbo') && mod.cableMm2 && (
          <mesh position={[0, -MOD_H / 2 - 0.017, MOD_D * 0.32]}>
            <cylinderGeometry
              args={[
                Math.min(0.0032, 0.0016 + mod.cableMm2 * 0.00022),
                Math.min(0.0032, 0.0016 + mod.cableMm2 * 0.00022),
                0.034,
                8,
              ]}
            />
            <meshStandardMaterial
              color={cableColor}
              emissive={isFire ? '#ef4444' : isOverheating ? '#f97316' : '#000000'}
              emissiveIntensity={isFire ? 1.8 : isOverheating ? 0.85 : 0}
              roughness={0.45}
            />
          </mesh>
        )}

        {/* Selection / Error / Hover Outline */}
        {(isSelected || hasError || hovered) && (
          <mesh position={[0, 0, MOD_D / 2]}>
            <boxGeometry args={[w + 0.002, MOD_H + 0.002, MOD_D + 0.003]} />
            <meshBasicMaterial
              color={hasError ? '#ef4444' : isSelected ? '#3b82f6' : '#38bdf8'}
              wireframe
              transparent
              opacity={hasError || isSelected ? 0.92 : 0.45}
            />
          </mesh>
        )}

        {/* Dimming veil when module is de-energized */}
        {!isEnergized && (
          <mesh position={[0, 0, MOD_D + 0.0009]}>
            <planeGeometry args={[w - 0.001, 0.044]} />
            <meshBasicMaterial color="#0f172a" transparent opacity={0.34} />
          </mesh>
        )}

        {/* Live 3D floating tag during Test Bench (shows A & overheat °C!) */}
        {simActive && (liveA > 0 || isFire) && (
          <Html
            position={[0, isFire ? -MOD_H / 2 - 0.024 : MOD_H / 2 + 0.012, MOD_D + 0.015]}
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

  React.useEffect(() => {
    const span = Math.max(boxW, boxH);
    const dist = Math.max(0.65, span * 1.65);
    const look = new THREE.Vector3(0, 0, 0.04);
    let pos: THREE.Vector3;
    switch (preset) {
      case 'front':
        pos = new THREE.Vector3(0, 0, dist);
        break;
      case 'side':
        pos = new THREE.Vector3(dist * 0.72, dist * 0.18, dist * 0.78);
        break;
      case 'iso':
      default:
        pos = new THREE.Vector3(dist * 0.44, dist * 0.22, dist * 0.96);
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
      minDistance={0.22}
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
        {/* Door perimeter frame */}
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

        {/* Center panel (smoky tinted acrylic glass or solid steel/ABS) */}
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[boxW - 0.048, boxH - 0.048, 0.005]} />
          <meshStandardMaterial
            color={isTransparent ? '#334155' : frameColor}
            transparent={isTransparent}
            opacity={isTransparent ? 0.28 : 0.96}
            roughness={isTransparent ? 0.08 : 0.4}
            metalness={isTransparent ? 0.15 : isNku ? 0.35 : 0.05}
            depthWrite={!isTransparent}
          />
        </mesh>

        {/* Door latch / lock handle */}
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
  selectedModuleId,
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
  onToggleSwitch,
}) => {
  const isNku = enclosure.kind === 'industrial-nku';
  const railSpanW = enclosure.modulesPerRail * MOD_W;
  const sidePad = isNku ? 0.068 : 0.046;
  const topBottomPad = 0.092;

  const boxW = railSpanW + sidePad * 2;
  const boxH = Math.max(0.24, (enclosure.railsCount - 1) * RAIL_PITCH_Y + MOD_H + topBottomPad * 2);
  const boxD = 0.108;
  const backWallZ = 0.008;
  const railZ = backWallZ + 0.014;

  const getRailY = (railIndex: number) => {
    const totalRailsSpan = (enclosure.railsCount - 1) * RAIL_PITCH_Y;
    return totalRailsSpan / 2 - railIndex * RAIL_PITCH_Y;
  };

  const getModuleCenterX = (slotM: number, widthM: number) =>
    -railSpanW / 2 + (slotM + widthM / 2) * MOD_W;

  // Build simplified 3D internal wiring curves (PuGV jumpers & phase comb buses)
  const internalWireGeoms = useMemo(() => {
    if (!showInternalWires || modules.length < 2) return [];
    const wires: { key: string; geom: THREE.TubeGeometry; color: string }[] = [];

    // Sort modules in rail/slot order
    const sorted = [...modules].sort((a, b) =>
      a.railIndex !== b.railIndex ? a.railIndex - b.railIndex : a.slotM - b.slotM
    );

    // 1. Horizontal comb busbar along bottom of adjacent MCBs on the same rail
    for (let r = 0; r < enclosure.railsCount; r++) {
      const railMcbs = sorted.filter((m) => {
        if (m.railIndex !== r) return false;
        const k = resolveDinTemplate(m.templateId)?.kind;
        return k === 'mcb' || k === 'rcbo';
      });
      if (railMcbs.length >= 2) {
        const yRail = getRailY(r);
        for (let i = 0; i < railMcbs.length - 1; i++) {
          const a = railMcbs[i];
          const b = railMcbs[i + 1];
          const wa = resolveDinTemplate(a.templateId)?.widthM ?? 1;
          const wb = resolveDinTemplate(b.templateId)?.widthM ?? 1;
          if (b.slotM - (a.slotM + wa) > 2) continue;
          const x1 = getModuleCenterX(a.slotM, wa);
          const x2 = getModuleCenterX(b.slotM, wb);
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x1, yRail + MOD_H / 2 + 0.004, railZ + 0.022),
            new THREE.Vector3((x1 + x2) / 2, yRail + MOD_H / 2 + 0.011, railZ + 0.026),
            new THREE.Vector3(x2, yRail + MOD_H / 2 + 0.004, railZ + 0.022),
          ]);
          wires.push({
            key: `comb-${r}-${i}`,
            geom: new THREE.TubeGeometry(curve, 12, 0.0018, 6, false),
            color: PHASE_HEX[b.phase],
          });
        }
      }
    }

    // 2. Vertical side feeder trunk from Rail 0 down to lower rails (PuGV L + blue N)
    if (enclosure.railsCount >= 2) {
      const leftChannelX = -railSpanW / 2 - (sidePad * 0.45);
      const yTop = getRailY(0);
      const yBot = getRailY(enclosure.railsCount - 1);

      const lCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-railSpanW / 2 + MOD_W, yTop - MOD_H / 2 - 0.006, railZ + 0.016),
        new THREE.Vector3(leftChannelX, yTop - MOD_H / 2 - 0.01, railZ + 0.012),
        new THREE.Vector3(leftChannelX, yBot + MOD_H / 2 + 0.01, railZ + 0.012),
        new THREE.Vector3(-railSpanW / 2 + MOD_W, yBot + MOD_H / 2 + 0.004, railZ + 0.018),
      ]);
      wires.push({
        key: 'trunk-l',
        geom: new THREE.TubeGeometry(lCurve, 22, 0.0022, 6, false),
        color: '#eab308',
      });

      const nCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-railSpanW / 2 + MOD_W * 1.5, yTop + MOD_H / 2 + 0.018, railZ + 0.01),
        new THREE.Vector3(leftChannelX + 0.007, yTop + MOD_H / 2 + 0.012, railZ + 0.008),
        new THREE.Vector3(leftChannelX + 0.007, yBot + MOD_H / 2 + 0.014, railZ + 0.008),
        new THREE.Vector3(-railSpanW / 2 + MOD_W * 1.5, yBot + MOD_H / 2 + 0.005, railZ + 0.014),
      ]);
      wires.push({
        key: 'trunk-n',
        geom: new THREE.TubeGeometry(nCurve, 22, 0.002, 6, false),
        color: '#2563eb',
      });
    }

    return wires;
  }, [showInternalWires, modules, enclosure.railsCount, railSpanW, sidePad, railZ]);

  // Dispose generated tube geometries on change
  React.useEffect(() => {
    return () => {
      internalWireGeoms.forEach((w) => w.geom.dispose());
    };
  }, [internalWireGeoms]);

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
      camera={{ position: [0.35, 0.18, 0.72], fov: 38, near: 0.02, far: 15 }}
      onPointerMissed={() => onSelectModule(null)}
    >
      <color attach="background" args={[bgColor]} />

      <Environment resolution={256} frames={1} environmentIntensity={0.6}>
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
          intensity={1.2}
          color="#dbeafe"
          position={[4, 1, 2]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[4, 3, 1]}
        />
      </Environment>

      <ambientLight intensity={theme === 'light' ? 0.8 : 0.62} />
      <directionalLight position={[1.5, 2.2, 2.5]} intensity={1.45} castShadow />
      <directionalLight position={[-1.8, 1.2, 1.4]} intensity={0.75} color="#dbeafe" />

      <group name="electrical-enclosure-3d">
        {/* Backplate & Outer Box Walls */}
        <mesh position={[0, 0, backWallZ / 2]} castShadow receiveShadow>
          <boxGeometry args={[boxW, boxH, backWallZ]} />
          <meshStandardMaterial color={bodyHex} roughness={0.45} metalness={isNku ? 0.45 : 0.1} />
        </mesh>
        {/* Top / Bottom / Left / Right enclosure walls */}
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

        {/* Industrial NKU side perforated cable ducts (перфокороба) */}
        {isNku &&
          [-boxW / 2 + 0.026, boxW / 2 - 0.026].map((dx, i) => (
            <mesh key={`duct-${i}`} position={[dx, 0, railZ + 0.018]}>
              <boxGeometry args={[0.024, boxH - 0.05, 0.036]} />
              <meshStandardMaterial color="#64748b" roughness={0.55} />
            </mesh>
          ))}

        {/* Top Insulated Neutral Busbar (Blue N) */}
        <group position={[-boxW * 0.22, boxH / 2 - 0.028, railZ + 0.012]}>
          <mesh>
            <boxGeometry args={[boxW * 0.36, 0.014, 0.016]} />
            <meshStandardMaterial color="#2563eb" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0, 0.004]}>
            <boxGeometry args={[boxW * 0.32, 0.006, 0.012]} />
            <meshStandardMaterial color="#d97706" roughness={0.25} metalness={0.88} />
          </mesh>
        </group>

        {/* Top Ground Busbar (Green/Yellow PE) — Hidden in 2-wire TN-C old fund! */}
        {enclosure.earthing !== 'tn-c' && (
          <group position={[boxW * 0.22, boxH / 2 - 0.028, railZ + 0.012]}>
            <mesh>
              <boxGeometry args={[boxW * 0.36, 0.014, 0.016]} />
              <meshStandardMaterial color="#16a34a" roughness={0.35} />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <boxGeometry args={[boxW * 0.32, 0.006, 0.012]} />
              <meshStandardMaterial color="#ca8a04" roughness={0.25} metalness={0.88} />
            </mesh>
          </group>
        )}

        {/* 35 mm Galvanized Steel DIN Rails */}
        {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
          const ry = getRailY(rIdx);
          return (
            <group key={`din3d-${rIdx}`} position={[0, ry, railZ]}>
              <mesh receiveShadow>
                <boxGeometry args={[railSpanW + 0.024, 0.035, 0.004]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.82} />
              </mesh>
              <mesh position={[0, 0, 0.004]}>
                <boxGeometry args={[railSpanW + 0.024, 0.024, 0.006]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.85} />
              </mesh>
            </group>
          );
        })}

        {/* Internal PuGV Wires & Comb Busbars */}
        {internalWireGeoms.map((w) => (
          <mesh key={w.key} geometry={w.geom}>
            <meshStandardMaterial color={w.color} roughness={0.42} />
          </mesh>
        ))}

        {/* Installed 3D DIN Modules */}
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
              zBase={railZ + 0.007}
              isSelected={selectedModuleId === mod.id}
              isEnergized={energizedMap.get(mod.id) ?? true}
              hasError={moduleIssueMap.get(mod.id) === 'error'}
              liveA={sim.liveCurrentA[mod.id] ?? 0}
              cableTempC={sim.cableTempC[mod.id] ?? 24}
              thermalPct={sim.thermalTripPct[mod.id] ?? 0}
              simActive={sim.active}
              voltageV={sim.supplyVoltageV}
              rknTripped={sim.rknTripped}
              onSelect={() => onSelectModule(mod.id)}
              onToggle={() => onToggleSwitch(mod.id)}
            />
          );
        })}

        {/* Optional Front Plastron Mask (covers wiring, leaves 45mm DIN cutouts + printed labels) */}
        {showPlastron && (
          <group name="plastron-mask" position={[0, 0, railZ + MOD_D * 0.72]}>
            {/* Top strip above Rail 0 */}
            <mesh position={[0, (getRailY(0) + 0.023 + boxH / 2 - 0.012) / 2, 0]}>
              <boxGeometry
                args={[
                  boxW - 0.022,
                  Math.max(0.02, boxH / 2 - 0.012 - (getRailY(0) + 0.023)),
                  0.004,
                ]}
              />
              <meshStandardMaterial color={bodyHex} roughness={0.38} />
            </mesh>
            {/* Strips between rails + bottom strip */}
            {Array.from({ length: enclosure.railsCount }, (_, rIdx) => {
              const curBot = getRailY(rIdx) - 0.023;
              const nextTop =
                rIdx < enclosure.railsCount - 1
                  ? getRailY(rIdx + 1) + 0.023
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
            {/* Left & Right Plastron Side Cheek Strips */}
            {[-1, 1].map((side) => (
              <mesh
                key={`pl-side-${side}`}
                position={[side * (railSpanW / 2 + (sidePad - 0.011) / 2), 0, 0]}
              >
                <boxGeometry args={[Math.max(0.01, sidePad - 0.011), boxH - 0.024, 0.004]} />
                <meshStandardMaterial color={bodyHex} roughness={0.38} />
              </mesh>
            ))}
            {/* Printed circuit labels directly under each DIN module cutout on the Plastron */}
            {modules.map((mod) => {
              const tpl = resolveDinTemplate(mod.templateId);
              if (!tpl) return null;
              const x = getModuleCenterX(mod.slotM, tpl.widthM);
              const y = getRailY(mod.railIndex) - 0.032;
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
