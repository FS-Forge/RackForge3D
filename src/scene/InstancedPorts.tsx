import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { useRackStore } from '../store/useRackStore';
import { DeviceTemplate, PlacedDevice, PortSpec } from '../types/rack';

// Shared unit geometries for GPU-instanced ports (zero per-port geometry allocations)
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

const CAVITY_MAT = new THREE.MeshBasicMaterial({ color: '#070a0f' });
const ACCENT_MAT = new THREE.MeshStandardMaterial({
  color: '#ffffff',
  roughness: 0.28,
  metalness: 0.78,
});
const LED_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff' });

const _obj = new THREE.Object3D();
const _col = new THREE.Color();

function getPortDims(kind: PortSpec['kind'], isXray: boolean): [number, number, number] {
  const scale = isXray ? 1.15 : 1;
  switch (kind) {
    case 'rj45':
    case 'console':
      return [0.0115 * scale, 0.0095 * scale, 0.0048];
    case 'sfp':
      return [0.014 * scale, 0.01 * scale, 0.0052];
    case 'fiber-lc':
      return [0.0145 * scale, 0.0102 * scale, 0.0052];
    case 'power-c13':
    case 'power-c14':
      return [0.023 * scale, 0.016 * scale, 0.0058];
  }
}

interface InstancedPortsProps {
  device: PlacedDevice;
  template: DeviceTemplate;
  connectedPortIds: Set<string>;
  pendingPortId: string | null;
  isXray: boolean;
  isPortCompatible: (kind: PortSpec['kind'], portId: string) => boolean;
}

/**
 * GPU-instanced renderer for all ports on a device.
 * Reduces a 48-port switch from ~430 draw calls down to 4 draw calls while keeping
 * exact per-port hover highlighting, tooltips, X-Ray compatibility colors, and click routing.
 */
export const InstancedPorts: React.FC<InstancedPortsProps> = React.memo(
  ({ device, template, connectedPortIds, pendingPortId, isXray, isPortCompatible }) => {
    const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
    const clickPort = useRackStore((s) => s.clickPort);
    const batchPorts = useRackStore((s) => s.batchPorts);
    const batchTargetPorts = useRackStore((s) => s.batchTargetPorts);
    const { invalidate } = useThree();

    const batchSrcIds = useMemo(() => {
      const s = new Set<string>();
      for (const b of batchPorts) {
        if (b.deviceId === device.instanceId) s.add(b.portId);
      }
      return s;
    }, [batchPorts, device.instanceId]);

    const batchDstIds = useMemo(() => {
      const s = new Set<string>();
      for (const b of batchTargetPorts) {
        if (b.deviceId === device.instanceId) s.add(b.portId);
      }
      return s;
    }, [batchTargetPorts, device.instanceId]);

    const ports = template.ports;
    const count = ports.length;
    const halfDepth = template.depthMm / 2000;

    const housingRef = useRef<THREE.InstancedMesh | null>(null);
    const cavityRef = useRef<THREE.InstancedMesh | null>(null);
    const accentRef = useRef<THREE.InstancedMesh | null>(null);
    const ledRef = useRef<THREE.InstancedMesh | null>(null);

    // Precompute counts for LEDs & contacts
    const ledCount = useMemo(() => {
      let n = 0;
      for (const p of ports) {
        if (p.kind === 'rj45' || p.kind === 'console') n += 2;
        else if (p.kind === 'sfp') n += 1;
      }
      return Math.max(1, n);
    }, [ports]);

    const accentCount = useMemo(() => {
      let n = 0;
      for (const p of ports) {
        if (p.kind === 'rj45' || p.kind === 'console') n += 1; // gold pin strip
        else if (p.kind === 'power-c13' || p.kind === 'power-c14') n += 3; // 3 IEC pins
        else if (p.kind === 'fiber-lc') n += 1; // center divider
        else if (p.kind === 'sfp') n += 1; // transceiver body when connected
      }
      return Math.max(1, n);
    }, [ports]);

    useLayoutEffect(() => {
      if (count === 0) return;
      const hMesh = housingRef.current;
      const cMesh = cavityRef.current;
      const aMesh = accentRef.current;
      const lMesh = ledRef.current;
      if (!hMesh || !cMesh || !aMesh || !lMesh) return;

      let ledIdx = 0;
      let accIdx = 0;

      for (let i = 0; i < count; i++) {
        const port = ports[i];
        const fSign = port.face === 'front' ? 1 : -1;
        const localZ = fSign * (halfDepth + 0.0025);
        const [w, h, d] = getPortDims(port.kind, isXray);
        const isConnected = connectedPortIds.has(port.id);
        const isPending = pendingPortId === port.id;
        const isHovered = hoveredIdx === i;
        const isPowerPort = port.kind === 'power-c13' || port.kind === 'power-c14';
        const compatible = isPortCompatible(port.kind, port.id);

        // 1. Housing instance transform + color
        _obj.position.set(port.x, port.y, localZ);
        _obj.rotation.set(0, 0, 0);
        _obj.scale.set(w, h, d);
        _obj.updateMatrix();
        hMesh.setMatrixAt(i, _obj.matrix);

        let hex = '#d2dbe6';
        if (batchDstIds.has(port.id)) hex = '#10b981';
        else if (batchSrcIds.has(port.id)) hex = '#38bdf8';
        else if (isPending) hex = '#f59e0b';
        else if (isHovered) hex = '#38bdf8';
        else if (isXray) {
          if (isPowerPort) hex = compatible ? '#f59e0b' : '#475569';
          else if (port.kind === 'sfp' || port.kind === 'fiber-lc')
            hex = compatible ? '#22d3ee' : '#475569';
          else hex = compatible ? (isConnected ? '#34d399' : '#60a5fa') : '#475569';
        } else {
          switch (port.kind) {
            case 'rj45':
              hex = isConnected ? '#e5ecf4' : '#d2dbe6';
              break;
            case 'console':
              hex = '#38bdf8';
              break;
            case 'sfp':
              hex = '#aeb9c7';
              break;
            case 'fiber-lc':
              hex = '#06b6d4';
              break;
            case 'power-c13':
            case 'power-c14':
              hex = '#1b2029';
              break;
          }
        }
        _col.set(hex);
        hMesh.setColorAt(i, _col);

        // 2. Inner dark socket cavity
        _obj.position.set(port.x, port.y - 0.0004, localZ + fSign * (d / 2 - 0.0001));
        _obj.scale.set(w * 0.72, h * 0.62, 0.001);
        _obj.updateMatrix();
        cMesh.setMatrixAt(i, _obj.matrix);

        // 3. Port-specific accent detail (gold contact strip / IEC pins / LC divider / SFP transceiver)
        if (!isXray) {
          if (port.kind === 'rj45' || port.kind === 'console') {
            _obj.position.set(port.x, port.y - h * 0.2, localZ + fSign * (d / 2 + 0.0003));
            _obj.scale.set(w * 0.56, h * 0.18, 0.0006);
            _obj.updateMatrix();
            aMesh.setMatrixAt(accIdx, _obj.matrix);
            aMesh.setColorAt(accIdx, _col.set('#facc15'));
            accIdx++;
          } else if (isPowerPort) {
            const pinColor = port.kind === 'power-c14' ? '#d4af37' : '#334155';
            const pinD = port.kind === 'power-c14' ? 0.003 : 0.0012;
            const pinOffsets: [number, number][] = [
              [-0.0055, -0.0018],
              [0.0055, -0.0018],
              [0, 0.0024],
            ];
            for (const [px, py] of pinOffsets) {
              _obj.position.set(port.x + px, port.y + py, localZ + fSign * (d / 2 + 0.0004));
              _obj.scale.set(0.002, 0.0042, pinD);
              _obj.updateMatrix();
              aMesh.setMatrixAt(accIdx, _obj.matrix);
              aMesh.setColorAt(accIdx, _col.set(pinColor));
              accIdx++;
            }
          } else if (port.kind === 'fiber-lc') {
            _obj.position.set(port.x, port.y, localZ + fSign * (d / 2 + 0.0003));
            _obj.scale.set(0.0012, h * 0.76, 0.001);
            _obj.updateMatrix();
            aMesh.setMatrixAt(accIdx, _obj.matrix);
            aMesh.setColorAt(accIdx, _col.set('#e2e8f0'));
            accIdx++;
          } else if (port.kind === 'sfp' && isConnected) {
            _obj.position.set(port.x, port.y, localZ + fSign * 0.0038);
            _obj.scale.set(w * 0.82, h * 0.78, 0.006);
            _obj.updateMatrix();
            aMesh.setMatrixAt(accIdx, _obj.matrix);
            aMesh.setColorAt(accIdx, _col.set('#cbd5e1'));
            accIdx++;
          }
        }

        // 4. Link / Activity LEDs
        if (port.kind === 'rj45' || port.kind === 'console') {
          // Left Link LED
          _obj.position.set(port.x - w * 0.34, port.y + h * 0.64, localZ + fSign * 0.0015);
          _obj.scale.set(0.0022, 0.0018, 0.001);
          _obj.updateMatrix();
          lMesh.setMatrixAt(ledIdx, _obj.matrix);
          lMesh.setColorAt(ledIdx, _col.set(isConnected ? '#22c55e' : '#475569'));
          ledIdx++;

          // Right Activity LED
          _obj.position.set(port.x + w * 0.34, port.y + h * 0.64, localZ + fSign * 0.0015);
          _obj.scale.set(0.0022, 0.0018, 0.001);
          _obj.updateMatrix();
          lMesh.setMatrixAt(ledIdx, _obj.matrix);
          lMesh.setColorAt(ledIdx, _col.set(isConnected ? '#f59e0b' : '#334155'));
          ledIdx++;
        } else if (port.kind === 'sfp') {
          _obj.position.set(port.x + w * 0.34, port.y + h * 0.64, localZ + fSign * 0.0015);
          _obj.scale.set(0.0024, 0.0018, 0.001);
          _obj.updateMatrix();
          lMesh.setMatrixAt(ledIdx, _obj.matrix);
          lMesh.setColorAt(ledIdx, _col.set(isConnected ? '#22c55e' : '#475569'));
          ledIdx++;
        }
      }

      // Collapse any unused slots in accent/led buffers to zero scale
      _obj.position.set(0, 0, 0);
      _obj.scale.set(0, 0, 0);
      _obj.updateMatrix();
      for (let k = accIdx; k < accentCount; k++) {
        aMesh.setMatrixAt(k, _obj.matrix);
      }
      for (let k = ledIdx; k < ledCount; k++) {
        lMesh.setMatrixAt(k, _obj.matrix);
      }

      hMesh.instanceMatrix.needsUpdate = true;
      if (hMesh.instanceColor) hMesh.instanceColor.needsUpdate = true;
      cMesh.instanceMatrix.needsUpdate = true;
      aMesh.instanceMatrix.needsUpdate = true;
      if (aMesh.instanceColor) aMesh.instanceColor.needsUpdate = true;
      lMesh.instanceMatrix.needsUpdate = true;
      if (lMesh.instanceColor) lMesh.instanceColor.needsUpdate = true;
      hMesh.computeBoundingSphere();
      invalidate();
    }, [
      ports,
      count,
      halfDepth,
      isXray,
      connectedPortIds,
      pendingPortId,
      batchSrcIds,
      batchDstIds,
      hoveredIdx,
      isPortCompatible,
      accentCount,
      ledCount,
      invalidate,
    ]);

    const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (typeof e.instanceId === 'number' && e.instanceId !== hoveredIdx) {
        setHoveredIdx(e.instanceId);
        document.body.style.cursor = 'pointer';
      }
    };

    const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHoveredIdx(null);
      document.body.style.cursor = 'auto';
    };

    const handleClick = (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (typeof e.instanceId === 'number' && ports[e.instanceId]) {
        clickPort(device.instanceId, ports[e.instanceId].id, {
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey || e.metaKey,
        });
      }
    };

    const tooltipPort =
      hoveredIdx !== null
        ? ports[hoveredIdx]
        : pendingPortId && isXray
          ? ports.find((p) => p.id === pendingPortId) ?? null
          : null;

    if (count === 0) return null;

    return (
      <group name="instanced-ports">
        {/* 1. Interactive Port Housings */}
        <instancedMesh
          ref={housingRef}
          args={[UNIT_BOX, undefined, count]}
          frustumCulled={false}
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
          onClick={handleClick}
        >
          <meshStandardMaterial
            color="#ffffff"
            roughness={isXray ? 0.35 : 0.26}
            metalness={isXray ? 0.15 : 0.65}
          />
        </instancedMesh>

        {/* 2. Dark Socket Cavities */}
        <instancedMesh
          ref={cavityRef}
          args={[UNIT_BOX, CAVITY_MAT, count]}
          frustumCulled={false}
          raycast={() => null}
        />

        {/* 3. Gold Pins / IEC Prongs / SFP Transceivers */}
        <instancedMesh
          ref={accentRef}
          args={[UNIT_BOX, ACCENT_MAT, accentCount]}
          frustumCulled={false}
          raycast={() => null}
        />

        {/* 4. Link / Activity LEDs */}
        <instancedMesh
          ref={ledRef}
          args={[UNIT_BOX, LED_MAT, ledCount]}
          frustumCulled={false}
          raycast={() => null}
        />

        {/* Dynamic hover / pending tooltip */}
        {tooltipPort && (() => {
          const fSign = tooltipPort.face === 'front' ? 1 : -1;
          const localZ = fSign * (halfDepth + 0.0025);
          const [, h] = getPortDims(tooltipPort.kind, isXray);
          return (
            <Html
              position={[tooltipPort.x, tooltipPort.y + h + 0.014, localZ + fSign * 0.015]}
              center
              zIndexRange={[20, 1]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="port-tooltip">
                <strong>{tooltipPort.label}</strong>
                <span>{device.label}</span>
              </div>
            </Html>
          );
        })()}
      </group>
    );
  }
);
