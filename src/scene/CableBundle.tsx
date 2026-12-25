import React, { useMemo, useState } from 'react';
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

const SingleCable: React.FC<{ cable: CableConnection; slots: CableSlotAssignment }> = ({
  cable,
  slots,
}) => {
  const [hovered, setHovered] = useState(false);
  const rack = useRackStore((s) => s.rack);
  const mode = useRackStore((s) => s.mode);
  const devices = useRackStore((s) => s.devices);
  const selectedCableId = useRackStore((s) => s.selectedCableId);
  const selectCable = useRackStore((s) => s.selectCable);

  const isSelected = selectedCableId === cable.id;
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
    const tubeGeo = new THREE.TubeGeometry(curve, 96, radius, 10, false);

    return { tubeGeo, fromTf, toTf, radius };
  }, [devices, rack, cable, slots]);

  if (!geometryData) return null;

  const { tubeGeo, fromTf, toTf, radius } = geometryData;

  return (
    <group>
      {/* Cable jacket tube */}
      <mesh
        geometry={tubeGeo}
        castShadow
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
          roughness={cable.type === 'fiber' ? 0.24 : 0.42}
          metalness={0.08}
          emissive={isSelected || hovered || isXray ? cable.color : '#000000'}
          emissiveIntensity={isSelected ? 0.65 : hovered ? 0.45 : isXray ? 0.22 : 0}
        />
      </mesh>

      {/* Detailed multi-part connector plugs & strain-relief boots at both ends */}
      {[fromTf, toTf].map((tf, i) => {
        const plugPos = tf.position.clone().addScaledVector(tf.normal, 0.006);
        const bootPos = tf.position.clone().addScaledVector(tf.normal, 0.0175);
        const isPower = cable.type === 'power';
        const isFiber = cable.type === 'fiber';

        return (
          <group key={`plug-${i}`}>
            {/* Main molded plug body */}
            <mesh position={[plugPos.x, plugPos.y, plugPos.z]}>
              <boxGeometry
                args={[
                  isPower ? 0.019 : isFiber ? 0.011 : 0.0096,
                  isPower ? 0.014 : isFiber ? 0.007 : 0.0082,
                  isPower ? 0.019 : 0.013,
                ]}
              />
              <meshStandardMaterial
                color={isPower ? '#151a22' : isFiber ? '#0ea5e9' : '#cbd5e1'}
                roughness={isPower ? 0.45 : 0.28}
                metalness={isPower ? 0.15 : 0.35}
              />
            </mesh>
            {/* Strain-relief boot collar */}
            <mesh position={[bootPos.x, bootPos.y, bootPos.z]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry
                args={[
                  radius * 1.35,
                  radius * 1.75,
                  isPower ? 0.012 : 0.01,
                  8,
                ]}
              />
              <meshStandardMaterial
                color={isPower ? '#1e2530' : cable.color}
                roughness={0.48}
                metalness={0.08}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};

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
