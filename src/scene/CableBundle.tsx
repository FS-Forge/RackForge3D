import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { CableConnection } from '../types/rack';
import {
  buildCableCurve,
  CableSlotAssignment,
  computeCableSlotAssignments,
  getPortWorldTransform,
} from '../utils/geometry';

// Shared plug geometries & materials (avoid recreating per cable endpoint)
const PLUG_GEO_POWER = new THREE.BoxGeometry(0.019, 0.014, 0.019);
const PLUG_GEO_FIBER = new THREE.BoxGeometry(0.011, 0.007, 0.013);
const PLUG_GEO_UTP = new THREE.BoxGeometry(0.0096, 0.0082, 0.013);

const BOOT_GEO_POWER = new THREE.CylinderGeometry(0.0049, 0.0063, 0.012, 6);
const BOOT_GEO_FIBER = new THREE.CylinderGeometry(0.0023, 0.003, 0.01, 6);
const BOOT_GEO_UTP = new THREE.CylinderGeometry(0.0034, 0.0044, 0.01, 6);

const PLUG_MAT_POWER = new THREE.MeshStandardMaterial({
  color: '#151a22',
  roughness: 0.45,
  metalness: 0.15,
});
const PLUG_MAT_FIBER = new THREE.MeshStandardMaterial({
  color: '#0ea5e9',
  roughness: 0.28,
  metalness: 0.35,
});
const PLUG_MAT_UTP = new THREE.MeshStandardMaterial({
  color: '#cbd5e1',
  roughness: 0.28,
  metalness: 0.35,
});
const BOOT_MAT_POWER = new THREE.MeshStandardMaterial({
  color: '#1e2530',
  roughness: 0.48,
  metalness: 0.08,
});

const SingleCable: React.FC<{ cable: CableConnection; slots: CableSlotAssignment }> = React.memo(
  ({ cable, slots }) => {
    const [hovered, setHovered] = useState(false);
    const rack = useRackStore((s) => s.rack);
    const mode = useRackStore((s) => s.mode);
    const devices = useRackStore((s) => s.devices);
    const isSelected = useRackStore((s) => s.selectedCableId === cable.id);
    const selectCable = useRackStore((s) => s.selectCable);

    const isXray = mode === 'cable';

    const geometryData = useMemo(() => {
      const fromDev = devices.find((d) => d.instanceId === cable.fromDeviceId);
      const toDev = devices.find((d) => d.instanceId === cable.toDeviceId);
      if (!fromDev || !toDev) return null;

      const fromTpl = resolveDeviceTemplate(fromDev);
      const toTpl = resolveDeviceTemplate(toDev);
      const fromPort = fromTpl?.ports.find((p) => p.id === cable.fromPortId);
      const toPort = toTpl?.ports.find((p) => p.id === cable.toPortId);
      if (!fromTpl || !toTpl || !fromPort || !toPort) return null;

      const fromTf = getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices);
      const toTf = getPortWorldTransform(toDev, toTpl, toPort, rack, devices);
      const curve = buildCableCurve(fromTf, toTf, rack, devices, cable, slots);

      const radius =
        cable.type === 'power' ? 0.0036 : cable.type === 'fiber' ? 0.0017 : 0.0025;
      // Optimized lightweight cable geometry (48 tubular x 6 radial segments, no shadow pass)
      const tubeGeo = new THREE.TubeGeometry(curve, 48, radius, 6, false);

      return { tubeGeo, fromTf, toTf };
    }, [devices, rack, cable, slots]);

    useEffect(() => {
      const geo = geometryData?.tubeGeo;
      return () => {
        geo?.dispose();
      };
    }, [geometryData]);

    if (!geometryData) return null;

    const { tubeGeo, fromTf, toTf } = geometryData;
    const isPower = cable.type === 'power';
    const isFiber = cable.type === 'fiber';
    const plugGeo = isPower ? PLUG_GEO_POWER : isFiber ? PLUG_GEO_FIBER : PLUG_GEO_UTP;
    const plugMat = isPower ? PLUG_MAT_POWER : isFiber ? PLUG_MAT_FIBER : PLUG_MAT_UTP;
    const bootGeo = isPower ? BOOT_GEO_POWER : isFiber ? BOOT_GEO_FIBER : BOOT_GEO_UTP;

    return (
      <group>
        {/* Lightweight cable jacket tube (no castShadow for smooth 60 FPS on 47U racks) */}
        <mesh
          geometry={tubeGeo}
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
            selectCable(cable.id);
          }}
        >
          <meshStandardMaterial
            color={cable.color}
            roughness={isFiber ? 0.24 : 0.42}
            metalness={0.08}
            emissive={isSelected || hovered || isXray ? cable.color : '#000000'}
            emissiveIntensity={isSelected ? 0.65 : hovered ? 0.45 : isXray ? 0.22 : 0}
          />
        </mesh>

        {/* Shared-geometry connector plugs & strain-relief boots at both ends */}
        {[fromTf, toTf].map((tf, i) => {
          const plugPos = tf.position.clone().addScaledVector(tf.normal, 0.006);
          const bootPos = tf.position.clone().addScaledVector(tf.normal, 0.0175);

          return (
            <group key={`plug-${i}`}>
              <mesh
                position={[plugPos.x, plugPos.y, plugPos.z]}
                geometry={plugGeo}
                material={plugMat}
              />
              <mesh
                position={[bootPos.x, bootPos.y, bootPos.z]}
                rotation={[Math.PI / 2, 0, 0]}
                geometry={bootGeo}
                material={isPower ? BOOT_MAT_POWER : undefined}
              >
                {!isPower && (
                  <meshStandardMaterial color={cable.color} roughness={0.48} metalness={0.08} />
                )}
              </mesh>
            </group>
          );
        })}
      </group>
    );
  }
);

export const CableBundle: React.FC = () => {
  const showCables = useRackStore((s) => s.rack.showCables);
  const mode = useRackStore((s) => s.mode);
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);

  const slotMap = useMemo(
    () => computeCableSlotAssignments(cables, devices, rack),
    [cables, devices, rack]
  );

  if (!showCables && mode !== 'cable') return null;

  return (
    <group name="cable-bundle">
      {cables.map((cable, idx) => (
        <SingleCable
          key={cable.id}
          cable={cable}
          slots={
            slotMap[cable.id] ?? {
              loomSlot: idx,
              fromHorizSlot: 0,
              fromHorizCount: 1,
              toHorizSlot: 0,
              toHorizCount: 1,
            }
          }
        />
      ))}
    </group>
  );
};
