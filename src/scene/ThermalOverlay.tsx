import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import {
  CHASSIS_WIDTH,
  getDeviceWorldCenter,
  getRackDepthMeters,
  getRackTotalHeight,
  getUnitCenterY,
  PANEL_WIDTH,
  U_HEIGHT,
} from '../utils/geometry';
import { computeRackThermalAnalysis } from '../utils/thermal';

/** Single animated 3D airflow arrow (shaft + cone tip) */
const AirflowArrow: React.FC<{
  basePosition: [number, number, number];
  direction: [number, number, number];
  length: number;
  color: string;
  phase: number;
  amplitude?: number;
}> = ({ basePosition, direction, length, color, phase, amplitude = 0.035 }) => {
  const groupRef = useRef<THREE.Group | null>(null);

  const dirVec = useMemo(
    () => new THREE.Vector3(direction[0], direction[1], direction[2]).normalize(),
    [direction]
  );

  const quaternion = useMemo(() => {
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
    return q;
  }, [dirVec]);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = (clock.getElapsedTime() * 1.35 + phase) % 1;
    const offset = (t - 0.5) * amplitude * 2;
    groupRef.current.position.set(
      basePosition[0] + dirVec.x * offset,
      basePosition[1] + dirVec.y * offset,
      basePosition[2] + dirVec.z * offset
    );
  });

  const shaftLen = Math.max(0.02, length - 0.042);

  return (
    <group ref={groupRef} position={basePosition} quaternion={quaternion}>
      <mesh position={[0, -0.018, 0]}>
        <cylinderGeometry args={[0.006, 0.006, shaftLen, 10]} />
        <meshBasicMaterial color={color} transparent opacity={0.82} />
      </mesh>
      <mesh position={[0, shaftLen / 2, 0]}>
        <coneGeometry args={[0.018, 0.042, 12]} />
        <meshBasicMaterial color={color} transparent opacity={0.92} />
      </mesh>
    </group>
  );
};

export const ThermalOverlay: React.FC = () => {
  const thermalMode = useRackStore((s) => s.thermalMode);
  const ambientTempC = useRackStore((s) => s.ambientTempC);
  const roofFansEnabled = useRackStore((s) => s.roofFansEnabled);
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);

  const analysis = useMemo(() => {
    if (!thermalMode) return null;
    return computeRackThermalAnalysis(rack, devices, ambientTempC, roofFansEnabled);
  }, [thermalMode, rack, devices, ambientTempC, roofFansEnabled]);

  // Sample 3..5 vertical heights for intake/exhaust arrows (must run before early return)
  const arrowLevels = useMemo(() => {
    const count = rack.units >= 36 ? 5 : rack.units >= 20 ? 4 : 3;
    const arr: number[] = [];
    for (let i = 0; i < count; i++) {
      const frac = (i + 0.5) / count;
      const u = Math.max(1, Math.min(rack.units, Math.round(frac * rack.units)));
      arr.push(getUnitCenterY(u, 1));
    }
    return arr;
  }, [rack.units]);

  if (!thermalMode || !analysis) return null;

  const depth = getRackDepthMeters(rack.depthMm);
  const totalHeight = getRackTotalHeight(rack.units);
  const innerDepth = Math.max(0.28, depth - 0.12);
  const frontZ = depth / 2 + 0.14;
  const rearZ = -depth / 2 - 0.14;

  const hotspotY = getUnitCenterY(analysis.hotspotUnit, 1);

  return (
    <group name="thermal-heatmap-overlay">
      {/* 1. Layered per-U volumetric thermal column inside the cabinet */}
      {analysis.units.map((uSample) => {
        const y = getUnitCenterY(uSample.unit, 1);
        const heatAlpha = Math.min(
          0.34,
          0.11 + Math.max(0, uSample.tempC - ambientTempC) / 110
        );
        return (
          <mesh key={`th-u-${uSample.unit}`} position={[0, y, 0]}>
            <boxGeometry args={[PANEL_WIDTH - 0.01, U_HEIGHT - 0.002, innerDepth]} />
            <meshBasicMaterial
              color={uSample.color}
              transparent
              opacity={heatAlpha}
              depthWrite={false}
            />
          </mesh>
        );
      })}

      {/* 2. Per-device thermal glow shells (overlays chassis without altering DeviceMesh materials) */}
      {devices.map((dev) => {
        const tpl = resolveDeviceTemplate(dev);
        const sample = analysis.devices[dev.instanceId];
        if (!tpl || !sample || tpl.visualStyle === 'shelf' || tpl.visualStyle === 'blank') {
          return null;
        }
        const center = getDeviceWorldCenter(dev, tpl, rack, devices);
        const hM =
          tpl.formFactor === 'shelf'
            ? (tpl.heightMm ?? 28) / 1000
            : tpl.uHeight * U_HEIGHT - 0.001;
        const wM = tpl.formFactor === 'shelf' ? (tpl.widthMm ?? 120) / 1000 : CHASSIS_WIDTH;
        const dM = tpl.depthMm / 1000;
        const opacity = sample.heatW > 0 ? 0.42 : 0.16;

        return (
          <mesh
            key={`th-dev-${dev.instanceId}`}
            position={[center.x, center.y, center.z]}
          >
            <boxGeometry args={[wM + 0.008, hM + 0.003, dM + 0.008]} />
            <meshBasicMaterial
              color={sample.color}
              transparent
              opacity={opacity}
              depthWrite={false}
            />
          </mesh>
        );
      })}

      {/* 3. Cold front intake airflow arrows (Cold Aisle -> Front) */}
      {arrowLevels.map((y, i) => (
        <React.Fragment key={`intake-${i}`}>
          <AirflowArrow
            basePosition={[-0.14, y, frontZ]}
            direction={[0, 0, -1]}
            length={0.14}
            color="#38bdf8"
            phase={i * 0.22}
          />
          <AirflowArrow
            basePosition={[0.14, y, frontZ]}
            direction={[0, 0, -1]}
            length={0.14}
            color="#38bdf8"
            phase={i * 0.22 + 0.5}
          />
        </React.Fragment>
      ))}

      {/* 4. Hot rear exhaust airflow arrows (Rear -> Hot Aisle) */}
      {arrowLevels.map((y, i) => {
        const idx = Math.min(
          analysis.units.length - 1,
          Math.max(0, Math.round(((i + 0.5) / arrowLevels.length) * analysis.units.length) - 1)
        );
        const exhaustColor = analysis.units[idx]?.color ?? '#f97316';
        return (
          <React.Fragment key={`exhaust-${i}`}>
            <AirflowArrow
              basePosition={[-0.14, y, rearZ]}
              direction={[0, 0.22, -1]}
              length={0.15}
              color={exhaustColor}
              phase={i * 0.25 + 0.15}
            />
            <AirflowArrow
              basePosition={[0.14, y, rearZ]}
              direction={[0, 0.22, -1]}
              length={0.15}
              color={exhaustColor}
              phase={i * 0.25 + 0.65}
            />
          </React.Fragment>
        );
      })}

      {/* 5. Top roof fan vertical exhaust arrows */}
      {(rack.structure === 'cabinet' || rack.structure === 'wall-cabinet') && roofFansEnabled && (
        <>
          {[-0.08, 0.08].map((x, idx) => (
            <AirflowArrow
              key={`roof-up-${idx}`}
              basePosition={[x, totalHeight + 0.11, 0.02]}
              direction={[0, 1, 0]}
              length={0.16}
              color={analysis.units[analysis.units.length - 1]?.color ?? '#ef4444'}
              phase={idx * 0.45}
              amplitude={0.04}
            />
          ))}
        </>
      )}

      {/* 6. Floating hotspot badge on the warmest U */}
      {analysis.totalHeatW > 0 && (
        <Html
          position={[PANEL_WIDTH / 2 + 0.08, hotspotY, depth / 2 * 0.4]}
          center
          zIndexRange={[20, 1]}
          style={{ pointerEvents: 'none' }}
        >
          <div className={`thermal-hotspot-tag ${analysis.status}`}>
            <strong>{analysis.tMaxC.toFixed(1)}°C</strong>
            <span>Пик · {analysis.hotspotUnit}U</span>
          </div>
        </Html>
      )}
    </group>
  );
};
