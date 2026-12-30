import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Text } from '@react-three/drei';
import {
  checkPortCompatibility,
  DEVICE_CATALOG_MAP,
  formatDriveGb,
  resolveDeviceTemplate,
} from '../data/catalog';
import {
  canPlaceOnShelf,
  SHELF_HALF_USABLE_W,
  SHELF_MIN_Z,
  SHELF_REAR_MARGIN,
  useRackStore,
} from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import { PlacedDevice, PortSpec } from '../types/rack';
import {
  isPatchPanelTemplate,
  isPortCompatibleWithIncomingLine,
} from '../utils/patchPanelLogic';
import { InstancedPorts } from './InstancedPorts';
import {
  CHASSIS_WIDTH,
  getDeviceWorldCenter,
  isDeviceOverDepth,
  PANEL_WIDTH,
  U_HEIGHT,
} from '../utils/geometry';
import {
  createBlankPerforationTexture,
  getBrushedMetalTexture,
  getPowderCoatBumpTexture,
  getVentGrilleTexture,
} from '../utils/textures';

interface DeviceMeshProps {
  device: PlacedDevice;
  onStartLongPressDrag?: (deviceId: string, label: string, clientX: number, clientY: number) => void;
}

/** Rear/chassis cooling fan with housing, 5 blades & protective wire rings */
const ChassisFanGrille: React.FC<{
  position: [number, number, number];
  radius: number;
  facingSign?: 1 | -1;
}> = ({ position, radius, facingSign = -1 }) => {
  const blades = [0, 1, 2, 3, 4];
  const rotY = facingSign < 0 ? Math.PI : 0;
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Fan circular recess */}
      <mesh position={[0, 0, 0.0008]}>
        <circleGeometry args={[radius, 18]} />
        <meshStandardMaterial color="#090c11" roughness={0.85} />
      </mesh>
      {/* Hub */}
      <mesh position={[0, 0, 0.0018]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius * 0.28, radius * 0.28, 0.0024, 12]} />
        <meshStandardMaterial color="#1f2937" roughness={0.5} metalness={0.3} />
      </mesh>
      {/* 5 impeller blades */}
      {blades.map((b) => {
        const ang = (b / blades.length) * Math.PI * 2;
        return (
          <group key={b} rotation={[0, 0, ang]}>
            <mesh position={[radius * 0.56, 0, 0.0016]} rotation={[0.3, 0, 0]}>
              <boxGeometry args={[radius * 0.62, radius * 0.3, 0.0012]} />
              <meshStandardMaterial color="#2c3645" roughness={0.5} metalness={0.2} />
            </mesh>
          </group>
        );
      })}
      {/* Protective guard rings */}
      {[radius * 0.52, radius * 0.94].map((r, i) => (
        <mesh key={i} position={[0, 0, 0.003]}>
          <torusGeometry args={[r, 0.0009, 6, 18]} />
          <meshStandardMaterial color="#64748b" roughness={0.35} metalness={0.78} />
        </mesh>
      ))}
      {[0, Math.PI / 2].map((a, i) => (
        <mesh key={`x-${i}`} position={[0, 0, 0.0032]} rotation={[0, 0, a]}>
          <boxGeometry args={[radius * 1.95, 0.0012, 0.0012]} />
          <meshStandardMaterial color="#64748b" roughness={0.35} metalness={0.78} />
        </mesh>
      ))}
    </group>
  );
};

/** Rear Hot-Swap redundant PSU module visual detail */
const HotSwapPsuBay: React.FC<{
  position: [number, number, number];
  width: number;
  height: number;
  ventTex: THREE.CanvasTexture;
}> = ({ position, width, height, ventTex }) => (
  <group position={position}>
    {/* Recessed steel PSU module frame */}
    <mesh position={[0, 0, -0.001]}>
      <boxGeometry args={[width, height, 0.003]} />
      <meshStandardMaterial color="#2b3340" roughness={0.42} metalness={0.58} />
    </mesh>
    {/* Exhaust honeycomb vent on top half of PSU */}
    <mesh position={[0, height * 0.16, -0.0028]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[width * 0.72, height * 0.32]} />
      <meshStandardMaterial map={ventTex} roughness={0.6} metalness={0.3} />
    </mesh>
    {/* Orange/amber release latch & wire pull handle */}
    <mesh position={[-width / 2 + 0.0045, 0, -0.0042]}>
      <boxGeometry args={[0.0045, height * 0.62, 0.0045]} />
      <meshStandardMaterial color="#ea580c" roughness={0.38} metalness={0.2} />
    </mesh>
    {/* Green PSU OK status LED */}
    <mesh position={[width / 2 - 0.005, height / 2 - 0.0045, -0.003]}>
      <boxGeometry args={[0.0032, 0.0032, 0.0012]} />
      <meshBasicMaterial color="#22c55e" />
    </mesh>
  </group>
);

export const DeviceMesh: React.FC<DeviceMeshProps> = React.memo(({ device, onStartLongPressDrag }) => {
  const [shelfHoverPos, setShelfHoverPos] = useState<{ x: number; z: number } | null>(null);
  const rmbDownRef = useRef<{ x: number; y: number } | null>(null);
  const lmbDownRef = useRef<{ x: number; y: number } | null>(null);
  const select3dTrigger = useWorkspacePrefsStore((s) => s.mouseConfig.select3dTrigger);
  const isMultiSelected = useWorkspacePrefsStore((s) =>
    s.rackMultiSelectedIds.includes(device.instanceId)
  );
  const rack = useRackStore((s) => s.rack);
  const mode = useRackStore((s) => s.mode);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const pendingIncomingLineId = useRackStore((s) => s.pendingIncomingLineId);
  const selectDevice = useRackStore((s) => s.selectDevice);
  const openDeviceContextMenu = useRackStore((s) => s.openDeviceContextMenu);
  const placeDeviceOnShelf = useRackStore((s) => s.placeDeviceOnShelf);
  const moveDeviceOnShelf = useRackStore((s) => s.moveDeviceOnShelf);

  const isXray = mode === 'cable';
  const bodyOpacity = isXray ? 0.16 : 1;

  const powderBump = useMemo(() => getPowderCoatBumpTexture(), []);
  const brushedBump = useMemo(() => getBrushedMetalTexture(), []);
  const ventTex = useMemo(() => getVentGrilleTexture(), []);

  const pendingPortKind = useMemo(() => {
    if (!pendingPort) return null;
    const pDev = devices.find((d) => d.instanceId === pendingPort.deviceId);
    const pTpl = pDev ? resolveDeviceTemplate(pDev) : null;
    return pTpl?.ports.find((p) => p.id === pendingPort.portId)?.kind ?? null;
  }, [pendingPort, devices]);

  const connectedPortIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of cables) {
      if (c.fromDeviceId === device.instanceId) set.add(c.fromPortId);
      if (c.toDeviceId === device.instanceId) set.add(c.toPortId);
    }
    return set;
  }, [cables, device.instanceId]);

  const terminatedByPort = useMemo(() => {
    const map = new Map<string, (typeof incomingLines)[number]>();
    for (const ln of incomingLines) {
      if (ln.patchPanelId === device.instanceId && ln.patchPortId) {
        map.set(ln.patchPortId, ln);
      }
    }
    return map;
  }, [incomingLines, device.instanceId]);

  const pendingIncomingLine = useMemo(
    () =>
      pendingIncomingLineId
        ? incomingLines.find((ln) => ln.id === pendingIncomingLineId) ?? null
        : null,
    [pendingIncomingLineId, incomingLines]
  );

  const template = resolveDeviceTemplate(device);

  const isPortCompatible = useCallback(
    (kind: PortSpec['kind'], portId: string) => {
      if (pendingIncomingLine) {
        if (!isPatchPanelTemplate(template)) return false;
        if (terminatedByPort.has(portId)) return false;
        const pSpec = template?.ports.find((p) => p.id === portId);
        return Boolean(pSpec && isPortCompatibleWithIncomingLine(pSpec, pendingIncomingLine));
      }
      if (!pendingPortKind) return true;
      if (connectedPortIds.has(portId)) return false;
      return checkPortCompatibility(pendingPortKind, kind).ok;
    },
    [pendingIncomingLine, template, terminatedByPort, pendingPortKind, connectedPortIds]
  );

  const blankAlphaMap = useMemo(() => {
    if (!template || template.visualStyle !== 'blank') return null;
    return createBlankPerforationTexture(template.uHeight);
  }, [template]);

  useEffect(() => {
    return () => {
      blankAlphaMap?.dispose();
    };
  }, [blankAlphaMap]);

  if (!template) return null;

  const isSelected = selectedDeviceId === device.instanceId || isMultiSelected;
  const isMoving = movingDeviceId === device.instanceId;
  const overDepth =
    template.formFactor !== 'shelf' &&
    template.formFactor !== 'tower' &&
    (!device.surface || device.surface === 'rack') &&
    isDeviceOverDepth(template, rack);
  const center = getDeviceWorldCenter(device, template, rack, devices);

  const heightM =
    template.formFactor === 'shelf' || template.formFactor === 'tower'
      ? (template.heightMm ?? 28) / 1000
      : template.uHeight * U_HEIGHT - 0.0016;
  const widthM =
    template.formFactor === 'shelf' || template.formFactor === 'tower'
      ? (template.widthMm ?? 120) / 1000
      : CHASSIS_WIDTH;
  const depthM = template.depthMm / 1000;
  const halfDepth = depthM / 2;

  const parentShelf = device.shelfId
    ? devices.find((d) => d.instanceId === device.shelfId)
    : null;
  const effectiveMountSide = parentShelf ? parentShelf.mountSide : device.mountSide;
  const isFreeSurfaceDevice = Boolean(
    device.shelfId ||
      (device.surface && device.surface !== 'rack' && device.surface !== 'floor-side')
  );
  const rotationY =
    (effectiveMountSide === 'rear' ? Math.PI : 0) +
    (isFreeSurfaceDevice ? ((device.rotationYDeg ?? 0) * Math.PI) / 180 : 0);

  const placingTemplate = placingTemplateId ? DEVICE_CATALOG_MAP[placingTemplateId] : null;
  const movingDevice = movingDeviceId
    ? devices.find((d) => d.instanceId === movingDeviceId) ?? null
    : null;
  const movingTemplate = movingDevice ? resolveDeviceTemplate(movingDevice) : null;

  const activeShelfTargetTpl =
    placingTemplate?.formFactor === 'shelf'
      ? placingTemplate
      : movingDevice?.shelfId && movingTemplate?.formFactor === 'shelf'
        ? movingTemplate
        : null;
  const isShelfInteractive =
    template.visualStyle === 'shelf' && activeShelfTargetTpl !== null;

  const handleSingleClick = (e: {
    stopPropagation: () => void;
    nativeEvent?: MouseEvent;
    clientX?: number;
    clientY?: number;
  }) => {
    if (select3dTrigger !== 'click') return;
    const start = lmbDownRef.current;
    const cx = e.nativeEvent?.clientX ?? e.clientX ?? 0;
    const cy = e.nativeEvent?.clientY ?? e.clientY ?? 0;
    if (start && Math.hypot(cx - start.x, cy - start.y) > 6) return;
    e.stopPropagation();
    useWorkspacePrefsStore.getState().setRackMultiSelected([]);
    selectDevice(device.instanceId);
  };

  const handleDoubleClick = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    useWorkspacePrefsStore.getState().setRackMultiSelected([]);
    selectDevice(device.instanceId);
  };

  const handlePointerDown = (e: {
    button: number;
    clientX: number;
    clientY: number;
    shiftKey?: boolean;
    altKey?: boolean;
    stopPropagation?: () => void;
  }) => {
    if (e.button === 2) {
      rmbDownRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button === 0) {
      lmbDownRef.current = { x: e.clientX, y: e.clientY };
    }
    if (
      e.button === 0 &&
      !e.shiftKey &&
      !e.altKey &&
      onStartLongPressDrag &&
      mode === 'build' &&
      template.formFactor !== 'tower' &&
      device.surface !== 'floor-side'
    ) {
      e.stopPropagation?.();
      onStartLongPressDrag(device.instanceId, device.label, e.clientX, e.clientY);
    }
  };

  const handleContextMenu = (e: {
    stopPropagation: () => void;
    nativeEvent: MouseEvent;
  }) => {
    const start = rmbDownRef.current;
    rmbDownRef.current = null;
    const dist = start
      ? Math.hypot(e.nativeEvent.clientX - start.x, e.nativeEvent.clientY - start.y)
      : 0;
    // Open context menu only on short RMB click (preserve RMB drag for 3D camera panning)
    if (dist <= 6) {
      e.stopPropagation();
      e.nativeEvent.preventDefault();
      openDeviceContextMenu(device.instanceId, e.nativeEvent.clientX, e.nativeEvent.clientY);
    }
  };

  // === 1. Perforated Blanking Panels (TSMO FP-1.4 / 2.4 / 3.4 / 4.4) ===
  if (template.visualStyle === 'blank') {
    const earW = 0.032;
    const perfW = PANEL_WIDTH - earW * 2;
    const lipH = 0.0045;
    const perfH = Math.max(0.02, heightM - lipH * 2);
    const panelColor = template.faceplateColor;
    const faceZ = halfDepth - 0.0015;

    return (
      <group position={[center.x, center.y, center.z]} rotation={[0, rotationY, 0]}>
        <group
          onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          <mesh position={[-PANEL_WIDTH / 2 + earW / 2, 0, faceZ]} castShadow={!isXray} receiveShadow>
            <boxGeometry args={[earW, heightM, 0.003]} />
            <meshStandardMaterial
              color={panelColor}
              roughness={0.48}
              metalness={0.24}
              bumpMap={powderBump}
              bumpScale={0.001}
              transparent={isXray}
              opacity={isXray ? 0.18 : 1}
              depthWrite={!isXray}
            />
          </mesh>
          <mesh position={[PANEL_WIDTH / 2 - earW / 2, 0, faceZ]} castShadow={!isXray} receiveShadow>
            <boxGeometry args={[earW, heightM, 0.003]} />
            <meshStandardMaterial
              color={panelColor}
              roughness={0.48}
              metalness={0.24}
              bumpMap={powderBump}
              bumpScale={0.001}
              transparent={isXray}
              opacity={isXray ? 0.18 : 1}
              depthWrite={!isXray}
            />
          </mesh>

          {/* Bent top & bottom stiffening flanges */}
          <mesh position={[0, heightM / 2 - lipH / 2, 0]} castShadow={!isXray} receiveShadow>
            <boxGeometry args={[PANEL_WIDTH - 0.04, lipH, depthM]} />
            <meshStandardMaterial
              color={panelColor}
              roughness={0.5}
              metalness={0.24}
              transparent={isXray}
              opacity={isXray ? 0.18 : 1}
              depthWrite={!isXray}
            />
          </mesh>
          <mesh position={[0, -heightM / 2 + lipH / 2, 0]} castShadow={!isXray} receiveShadow>
            <boxGeometry args={[PANEL_WIDTH - 0.04, lipH, depthM]} />
            <meshStandardMaterial
              color={panelColor}
              roughness={0.5}
              metalness={0.24}
              transparent={isXray}
              opacity={isXray ? 0.18 : 1}
              depthWrite={!isXray}
            />
          </mesh>

          {blankAlphaMap && !isXray && (
            <mesh position={[0, 0, faceZ]} castShadow receiveShadow>
              <planeGeometry args={[perfW, perfH]} />
              <meshStandardMaterial
                color={panelColor}
                alphaMap={blankAlphaMap}
                alphaTest={0.5}
                side={THREE.DoubleSide}
                roughness={0.46}
                metalness={0.28}
              />
            </mesh>
          )}

          {/* M6 screws with washers */}
          {[
            [-PANEL_WIDTH / 2 + 0.009, heightM / 2 - 0.009],
            [-PANEL_WIDTH / 2 + 0.009, -heightM / 2 + 0.009],
            [PANEL_WIDTH / 2 - 0.009, heightM / 2 - 0.009],
            [PANEL_WIDTH / 2 - 0.009, -heightM / 2 + 0.009],
          ].map(([sx, sy], idx) => (
            <group key={`blank-screw-${idx}`} position={[sx, sy, faceZ + 0.0018]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0044, 0.0044, 0.001, 10]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.82} />
              </mesh>
              <mesh position={[0, 0, 0.0012]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0029, 0.0029, 0.0022, 8]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.24} metalness={0.9} />
              </mesh>
            </group>
          ))}
        </group>

        {(isSelected || isMoving) && (
          <mesh>
            <boxGeometry args={[PANEL_WIDTH + 0.006, heightM + 0.004, depthM + 0.006]} />
            <meshBasicMaterial
              color={isMoving ? '#f59e0b' : '#3b82f6'}
              wireframe
              transparent
              opacity={0.9}
            />
          </mesh>
        )}
      </group>
    );
  }

  // === 2. Open-Front 19" Cantilever Shelf (zero front occlusion of ports) ===
  if (template.visualStyle === 'shelf') {
    const trayY = -heightM / 2 + 0.0045;
    const lipH = 0.008;
    const sideWallH = 0.015;
    const earW = 0.021;
    const shelfMatProps = {
      color: template.chassisColor,
      roughness: 0.46,
      metalness: 0.38,
      bumpMap: powderBump,
      bumpScale: 0.001,
      transparent: isXray,
      opacity: isXray ? 0.2 : 1,
      depthWrite: !isXray,
    };

    const computeShelfLocalXZ = (worldPt: THREE.Vector3) => {
      if (!activeShelfTargetTpl) return { x: 0, z: 0.012 };
      const wMm = activeShelfTargetTpl.widthMm ?? 120;
      const dMm = activeShelfTargetTpl.depthMm;
      const halfW = wMm / 2000;
      const dM = dMm / 1000;
      const isRear = device.mountSide === 'rear';
      const localX = isRear ? -worldPt.x : worldPt.x;
      const frontEdgeWorldZ = isRear ? center.z - halfDepth : center.z + halfDepth;
      const inwardDist = isRear
        ? worldPt.z - frontEdgeWorldZ - dM / 2
        : frontEdgeWorldZ - worldPt.z - dM / 2;

      const clampedX = Math.max(
        -SHELF_HALF_USABLE_W + halfW,
        Math.min(SHELF_HALF_USABLE_W - halfW, localX)
      );
      const maxZ = depthM - SHELF_REAR_MARGIN - dM;
      const clampedZ = Math.max(SHELF_MIN_Z, Math.min(maxZ, inwardDist));
      return {
        x: Number(clampedX.toFixed(3)),
        z: Number(clampedZ.toFixed(3)),
      };
    };

    return (
      <group position={[center.x, center.y, center.z]} rotation={[0, rotationY, 0]}>
        <group
          onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          {/* Main perforated steel floor plate */}
          <mesh position={[0, trayY, 0]} castShadow={!isXray} receiveShadow>
            <boxGeometry args={[CHASSIS_WIDTH, 0.0045, depthM]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>

          {/* Ventilation perforation slots across shelf deck */}
          {!isXray &&
            [-0.16, -0.095, -0.032, 0.032, 0.095, 0.16].map((vx, i) =>
              [-depthM * 0.23, depthM * 0.23].map((vz, j) => (
                <mesh key={`svent-${i}-${j}`} position={[vx, trayY + 0.0024, vz]}>
                  <boxGeometry args={[0.044, 0.0005, depthM * 0.36]} />
                  <meshBasicMaterial color="#11161e" />
                </mesh>
              ))
            )}

          {/* Slim 8mm front structural lip strictly below resting devices */}
          <mesh position={[0, trayY - 0.0015, halfDepth - 0.002]} castShadow={!isXray}>
            <boxGeometry args={[CHASSIS_WIDTH, lipH, 0.004]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>

          {/* Side stiffening flanges & rear lip */}
          <mesh position={[-CHASSIS_WIDTH / 2 + 0.0025, trayY + sideWallH / 2, 0]}>
            <boxGeometry args={[0.004, sideWallH, depthM]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>
          <mesh position={[CHASSIS_WIDTH / 2 - 0.0025, trayY + sideWallH / 2, 0]}>
            <boxGeometry args={[0.004, sideWallH, depthM]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>
          {/* Triangular gusset reinforcement brackets near front ears */}
          {!isXray &&
            [-1, 1].map((side) => (
              <mesh
                key={`gusset-${side}`}
                position={[side * (CHASSIS_WIDTH / 2 - 0.003), 0, halfDepth - 0.032]}
              >
                <boxGeometry args={[0.0035, heightM * 0.85, 0.056]} />
                <meshStandardMaterial color={template.chassisColor} roughness={0.45} metalness={0.42} />
              </mesh>
            ))}
          <mesh position={[0, trayY + 0.0055, -halfDepth + 0.0025]}>
            <boxGeometry args={[CHASSIS_WIDTH, 0.011, 0.004]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>

          {/* Left & right 19" rail mounting ears */}
          <mesh position={[-PANEL_WIDTH / 2 + earW / 2, 0, halfDepth - 0.002]} castShadow={!isXray}>
            <boxGeometry args={[earW, heightM, 0.0045]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>
          <mesh position={[PANEL_WIDTH / 2 - earW / 2, 0, halfDepth - 0.002]} castShadow={!isXray}>
            <boxGeometry args={[earW, heightM, 0.0045]} />
            <meshStandardMaterial {...shelfMatProps} />
          </mesh>

          {[
            [-PANEL_WIDTH / 2 + 0.009, heightM / 2 - 0.009],
            [-PANEL_WIDTH / 2 + 0.009, -heightM / 2 + 0.009],
            [PANEL_WIDTH / 2 - 0.009, heightM / 2 - 0.009],
            [PANEL_WIDTH / 2 - 0.009, -heightM / 2 + 0.009],
          ].map(([sx, sy], idx) => (
            <group key={`sh-screw-${idx}`} position={[sx, sy, halfDepth + 0.0012]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0042, 0.0042, 0.001, 10]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.82} />
              </mesh>
              <mesh position={[0, 0, 0.0012]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0029, 0.0029, 0.0022, 8]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.24} metalness={0.9} />
              </mesh>
            </group>
          ))}

          {!isXray && (
            <Text
              position={[-CHASSIS_WIDTH / 2 + 0.01, trayY - 0.0015, halfDepth + 0.0008]}
              fontSize={0.0052}
              color="#cbd5e1"
              anchorX="left"
              anchorY="middle"
              maxWidth={0.22}
            >
              {device.label}
            </Text>
          )}
        </group>

        {isShelfInteractive && activeShelfTargetTpl && (
          <group name="shelf-2d-surface">
            <mesh
              position={[0, trayY + 0.004, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              onPointerMove={(e) => {
                e.stopPropagation();
                setShelfHoverPos(computeShelfLocalXZ(e.point));
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                setShelfHoverPos(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                const pos = computeShelfLocalXZ(e.point);
                if (movingDeviceId && movingDevice?.shelfId) {
                  moveDeviceOnShelf(movingDeviceId, pos.x, pos.z, device.instanceId);
                } else if (placingTemplateId) {
                  placeDeviceOnShelf(placingTemplateId, device.instanceId, pos.x, pos.z);
                }
                setShelfHoverPos(null);
              }}
            >
              <planeGeometry args={[CHASSIS_WIDTH - 0.01, depthM - 0.01]} />
              <meshBasicMaterial
                color="#3b82f6"
                transparent
                opacity={0.16}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>

            {shelfHoverPos &&
              (() => {
                const wMm = activeShelfTargetTpl.widthMm ?? 120;
                const hM = (activeShelfTargetTpl.heightMm ?? 28) / 1000;
                const dM = activeShelfTargetTpl.depthMm / 1000;
                const valid = canPlaceOnShelf(
                  devices,
                  device.instanceId,
                  shelfHoverPos.x,
                  shelfHoverPos.z,
                  wMm,
                  activeShelfTargetTpl.depthMm,
                  template.depthMm,
                  movingDeviceId ?? undefined
                );
                return (
                  <mesh
                    position={[
                      shelfHoverPos.x,
                      trayY + 0.0045 + hM / 2,
                      halfDepth - shelfHoverPos.z - dM / 2,
                    ]}
                  >
                    <boxGeometry args={[wMm / 1000, hM, dM]} />
                    <meshStandardMaterial
                      color={valid ? '#10b981' : '#ef4444'}
                      transparent
                      opacity={0.5}
                      emissive={valid ? '#10b981' : '#ef4444'}
                      emissiveIntensity={0.45}
                      depthWrite={false}
                    />
                  </mesh>
                );
              })()}
          </group>
        )}

        {(isSelected || isMoving) && (
          <mesh>
            <boxGeometry args={[PANEL_WIDTH + 0.006, heightM + 0.004, depthM + 0.006]} />
            <meshBasicMaterial
              color={isMoving ? '#f59e0b' : '#3b82f6'}
              wireframe
              transparent
              opacity={0.85}
            />
          </mesh>
        )}
      </group>
    );
  }

  // === 2.5 Floor-Standing Tower / Rolling UPS (on wheels or feet beside the cabinet) ===
  if (template.formFactor === 'tower' || template.visualStyle === 'ups-tower') {
    const wheelR = 0.022;
    const wheelY = -heightM / 2 - wheelR - 0.002;
    const wx = widthM / 2 - 0.032;
    const wz = depthM / 2 - 0.065;

    return (
      <group position={[center.x, center.y, center.z]}>
        {/* Main heavy tower UPS steel cabinet */}
        <mesh
          castShadow={!isXray}
          receiveShadow
          onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          <boxGeometry args={[widthM, heightM, depthM]} />
          <meshStandardMaterial
            color={template.chassisColor}
            roughness={0.44}
            metalness={0.34}
            bumpMap={powderBump}
            bumpScale={0.001}
            transparent={isXray}
            opacity={bodyOpacity}
            depthWrite={!isXray}
          />
        </mesh>

        {/* Sculpted front bezel faceplate */}
        <mesh position={[0, 0, halfDepth + 0.004]} castShadow={!isXray} receiveShadow>
          <boxGeometry args={[widthM - 0.006, heightM - 0.006, 0.008]} />
          <meshStandardMaterial
            color={template.faceplateColor}
            roughness={0.4}
            metalness={0.3}
            transparent={isXray}
            opacity={isXray ? 0.2 : 1}
            depthWrite={!isXray}
          />
        </mesh>

        {/* Front upper color LCD status screen & control cluster */}
        {!isXray && (
          <group position={[0, heightM * 0.28, halfDepth + 0.009]}>
            <mesh>
              <boxGeometry args={[widthM * 0.62, 0.068, 0.003]} />
              <meshStandardMaterial color="#0b1220" roughness={0.22} metalness={0.3} />
            </mesh>
            <mesh position={[0, 0.004, 0.002]}>
              <planeGeometry args={[widthM * 0.52, 0.044]} />
              <meshBasicMaterial color={template.accentColor} />
            </mesh>
            {/* Brand vertical accent bar */}
            <mesh position={[-widthM * 0.4, -heightM * 0.25, 0.001]}>
              <boxGeometry args={[0.007, heightM * 0.45, 0.002]} />
              <meshStandardMaterial
                color={template.accentColor}
                emissive={template.accentColor}
                emissiveIntensity={0.45}
              />
            </mesh>
            {/* Lower battery bay ventilation louvers */}
            <mesh position={[0, -heightM * 0.36, 0.001]}>
              <planeGeometry args={[widthM * 0.72, heightM * 0.42]} />
              <meshStandardMaterial map={ventTex} roughness={0.6} metalness={0.25} />
            </mesh>
          </group>
        )}

        {/* 4 Heavy-Duty Swivel Caster Wheels (when hasWheels) or Rubber Floor Feet */}
        {template.hasWheels
          ? [
              [-wx, -wz],
              [wx, -wz],
              [-wx, wz],
              [wx, wz],
            ].map(([cx, cz], idx) => (
              <group key={`caster-${idx}`} position={[cx, wheelY, cz]}>
                {/* Steel caster fork bracket */}
                <mesh position={[0, wheelR * 0.65, 0]}>
                  <boxGeometry args={[0.026, 0.022, 0.032]} />
                  <meshStandardMaterial color="#64748b" roughness={0.36} metalness={0.82} />
                </mesh>
                {/* Rubberized swivel wheel */}
                <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                  <cylinderGeometry args={[wheelR, wheelR, 0.018, 16]} />
                  <meshStandardMaterial color="#111827" roughness={0.82} metalness={0.12} />
                </mesh>
                {/* Wheel hub axle */}
                <mesh rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[wheelR * 0.4, wheelR * 0.4, 0.021, 10]} />
                  <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.85} />
                </mesh>
              </group>
            ))
          : [
              [-wx, -wz],
              [wx, -wz],
              [-wx, wz],
              [wx, wz],
            ].map(([cx, cz], idx) => (
              <mesh key={`tfoot-${idx}`} position={[cx, -heightM / 2 - 0.006, cz]}>
                <cylinderGeometry args={[0.016, 0.018, 0.012, 12]} />
                <meshStandardMaterial color="#111827" roughness={0.85} />
              </mesh>
            ))}

        {/* Rear cooling fans */}
        {!isXray && (
          <group position={[0, 0, -halfDepth - 0.001]}>
            <ChassisFanGrille position={[0, -heightM * 0.25, 0]} radius={0.044} />
          </group>
        )}

        {/* Front printed label */}
        <Text
          position={[0, heightM * 0.43, halfDepth + 0.01]}
          fontSize={0.014}
          color="#f8fafc"
          anchorX="center"
          anchorY="middle"
          maxWidth={widthM - 0.02}
        >
          {device.label}
        </Text>

        {/* Selection highlight */}
        {isSelected && (
          <mesh>
            <boxGeometry args={[widthM + 0.012, heightM + 0.012, depthM + 0.012]} />
            <meshBasicMaterial color="#3b82f6" wireframe transparent opacity={0.9} />
          </mesh>
        )}

        {/* Rear clickable power C13 outlets & SNMP port */}
        <InstancedPorts
          device={device}
          template={template}
          connectedPortIds={connectedPortIds}
          pendingPortId={
            pendingPort?.deviceId === device.instanceId ? pendingPort.portId : null
          }
          isXray={isXray}
          isPortCompatible={isPortCompatible}
        />
      </group>
    );
  }

  // === 3. Non-Rackmount Desktop Devices Resting on Cantilever Shelf ===
  if (template.formFactor === 'shelf') {
    const isLightCase =
      template.visualStyle === 'desktop-hex' ||
      template.visualStyle === 'desktop-switch' ||
      template.visualStyle === 'desktop-psu12v';
    const labelColor = isLightCase ? '#1e293b' : '#e2e8f0';

    return (
      <group position={[center.x, center.y, center.z]} rotation={[0, rotationY, 0]}>
        <mesh
          castShadow={!isXray}
          receiveShadow
          onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          <boxGeometry args={[widthM, heightM, depthM]} />
          <meshStandardMaterial
            color={template.chassisColor}
            roughness={0.44}
            metalness={template.visualStyle === 'desktop-psu12v' ? 0.58 : 0.28}
            bumpMap={template.visualStyle === 'desktop-rb5009' ? brushedBump : powderBump}
            bumpScale={0.0008}
            transparent={isXray}
            opacity={bodyOpacity}
            depthWrite={!isXray}
          />
        </mesh>

        {/* Front bezel panel */}
        <mesh
          position={[0, 0, halfDepth - 0.001]}
          onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          <boxGeometry args={[widthM - 0.002, heightM - 0.002, 0.003]} />
          <meshStandardMaterial
            color={template.faceplateColor}
            roughness={0.4}
            metalness={0.26}
            transparent={isXray}
            opacity={isXray ? 0.24 : 1}
            depthWrite={!isXray}
          />
        </mesh>

        {isXray && (
          <mesh>
            <boxGeometry args={[widthM, heightM, depthM]} />
            <meshBasicMaterial color="#64748b" wireframe transparent opacity={0.35} />
          </mesh>
        )}

        {/* Accent stripe on top front edge */}
        <mesh position={[0, heightM / 2 - 0.0018, halfDepth + 0.0008]}>
          <boxGeometry args={[widthM - 0.006, 0.0028, 0.0012]} />
          <meshStandardMaterial color={template.accentColor} roughness={0.32} />
        </mesh>

        {/* RB5009: Heavy aluminum heatsink fins + side ribs + LEDs */}
        {template.visualStyle === 'desktop-rb5009' && !isXray && (
          <group>
            {Array.from({ length: 13 }, (_, idx) => (
              <mesh
                key={`fin-${idx}`}
                position={[-widthM / 2 + 0.014 + idx * 0.016, heightM / 2 + 0.0018, 0]}
              >
                <boxGeometry args={[0.0038, 0.0036, depthM - 0.012]} />
                <meshStandardMaterial color="#181c24" roughness={0.36} metalness={0.62} />
              </mesh>
            ))}
            {/* USB 3.0 blue front port + PWR/USR LEDs */}
            <mesh position={[-widthM / 2 + 0.012, 0, halfDepth + 0.0014]}>
              <boxGeometry args={[0.0055, 0.011, 0.0016]} />
              <meshStandardMaterial color="#2563eb" roughness={0.3} metalness={0.4} />
            </mesh>
            <mesh position={[widthM / 2 - 0.014, 0.004, halfDepth + 0.0015]}>
              <boxGeometry args={[0.0024, 0.0024, 0.001]} />
              <meshBasicMaterial color="#22c55e" />
            </mesh>
          </group>
        )}

        {/* hEX S: Two-tone blue-grey lower base trim + side USB/microSD slot */}
        {template.visualStyle === 'desktop-hex' && !isXray && (
          <group>
            <mesh position={[0, -heightM / 2 + 0.0045, 0]}>
              <boxGeometry args={[widthM + 0.0008, 0.009, depthM + 0.0008]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.48} metalness={0.18} />
            </mesh>
            {/* Status LED bar on top front */}
            {[-0.012, -0.005, 0.002].map((lx, i) => (
              <mesh key={i} position={[lx, heightM / 2 + 0.0008, halfDepth - 0.008]}>
                <boxGeometry args={[0.0026, 0.001, 0.0026]} />
                <meshBasicMaterial color={i === 0 ? '#22c55e' : '#38bdf8'} />
              </mesh>
            ))}
          </group>
        )}

        {/* Media converter: 6-LED diagnostic matrix + side cooling slots */}
        {template.visualStyle === 'desktop-media' && !isXray && (
          <group>
            {[-0.036, -0.03, -0.024].map((lx, col) =>
              [0.0045, -0.0045].map((ly, row) => (
                <mesh key={`mc-led-${col}-${row}`} position={[lx, ly, halfDepth + 0.0015]}>
                  <boxGeometry args={[0.0022, 0.0022, 0.001]} />
                  <meshBasicMaterial
                    color={col === 0 && row === 0 ? '#22c55e' : row === 0 ? '#f59e0b' : '#334155'}
                  />
                </mesh>
              ))
            )}
          </group>
        )}

        {/* 12V 5A Industrial Perforated PSU: Hex vent mesh top + 5-pin screw terminal block + trimpot */}
        {template.visualStyle === 'desktop-psu12v' && !isXray && (
          <group>
            {/* Perforated top mesh cover */}
            <mesh position={[0, heightM / 2 + 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[widthM * 0.84, depthM * 0.78]} />
              <meshStandardMaterial map={ventTex} roughness={0.5} metalness={0.4} />
            </mesh>
            {/* Front 5-pin black screw terminal barrier block */}
            <mesh position={[-0.014, -heightM * 0.14, halfDepth + 0.003]}>
              <boxGeometry args={[0.068, 0.014, 0.006]} />
              <meshStandardMaterial color="#141820" roughness={0.65} metalness={0.1} />
            </mesh>
            {[-0.04, -0.027, -0.014, -0.001, 0.012].map((tx, i) => (
              <mesh
                key={`term-${i}`}
                position={[tx, -heightM * 0.14, halfDepth + 0.0065]}
                rotation={[Math.PI / 2, 0, 0]}
              >
                <cylinderGeometry args={[0.0032, 0.0032, 0.002, 8]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.88} />
              </mesh>
            ))}
            {/* Yellow +V ADJ potentiometer & green power LED */}
            <mesh
              position={[0.036, -heightM * 0.14, halfDepth + 0.0025]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.004, 0.004, 0.003, 10]} />
              <meshStandardMaterial color="#facc15" roughness={0.4} />
            </mesh>
            <mesh position={[0.048, -heightM * 0.14, halfDepth + 0.0025]}>
              <boxGeometry args={[0.0035, 0.0035, 0.0015]} />
              <meshBasicMaterial color="#22c55e" />
            </mesh>
          </group>
        )}

        {/* Rubber feet */}
        {[
          [-widthM / 2 + 0.012, -depthM / 2 + 0.012],
          [widthM / 2 - 0.012, -depthM / 2 + 0.012],
          [-widthM / 2 + 0.012, depthM / 2 - 0.012],
          [widthM / 2 - 0.012, depthM / 2 - 0.012],
        ].map(([fx, fz], idx) => (
          <mesh key={`rfoot-${idx}`} position={[fx, -heightM / 2 - 0.001, fz]}>
            <cylinderGeometry args={[0.004, 0.004, 0.002, 8]} />
            <meshStandardMaterial color="#111317" roughness={0.8} />
          </mesh>
        ))}

        {/* Device label on top front edge */}
        <Text
          position={[0, heightM / 2 + 0.0025, halfDepth - 0.012]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={0.0072}
          color={labelColor}
          anchorX="center"
          anchorY="middle"
          maxWidth={widthM - 0.01}
        >
          {device.label}
        </Text>

        {(isSelected || isMoving) && (
          <mesh>
            <boxGeometry args={[widthM + 0.006, heightM + 0.006, depthM + 0.006]} />
            <meshBasicMaterial
              color={isMoving ? '#f59e0b' : '#3b82f6'}
              wireframe
              transparent
              opacity={0.9}
            />
          </mesh>
        )}

        <InstancedPorts
          device={device}
          template={template}
          connectedPortIds={connectedPortIds}
          pendingPortId={
            pendingPort?.deviceId === device.instanceId ? pendingPort.portId : null
          }
          isXray={isXray}
          isPortCompatible={isPortCompatible}
        />
      </group>
    );
  }

  // === 4. Standard 19" Rackmount Equipment (Switches, Routers, Patch, ODF, Servers, UPS, PDU, Organizer) ===
  const isLightMikrotik =
    template.visualStyle === 'mikrotik-switch' ||
    template.visualStyle === 'mikrotik-sfp' ||
    template.visualStyle === 'mikrotik-router';

  const isDlink = template.visualStyle === 'dlink-switch';

  const isActiveNetwork =
    template.visualStyle === 'switch-8' ||
    template.visualStyle === 'switch-16' ||
    template.visualStyle === 'switch-24' ||
    template.visualStyle === 'switch-48' ||
    template.visualStyle === 'router' ||
    isDlink ||
    isLightMikrotik;

  const isServer =
    template.visualStyle === 'server-1u' ||
    template.visualStyle === 'server-2u' ||
    template.visualStyle === 'custom-server';

  const rearPowerPorts = template.ports.filter(
    (p) => p.face === 'rear' && (p.kind === 'power-c14' || p.kind === 'power-c13')
  );

  const isPatchPanel = template.visualStyle === 'patch-panel';

  return (
    <group position={[center.x, center.y, center.z]} rotation={[0, rotationY, 0]}>
      {/* Main Sheet-Metal Chassis Body (Patch panels use slim front frame + open rear PCB & IDC!) */}
      <mesh
        position={isPatchPanel ? [0, 0, halfDepth - 0.015] : [0, 0, 0]}
        castShadow={!isXray}
        receiveShadow
        onClick={handleSingleClick}
        onDoubleClick={handleDoubleClick}
      >
        <boxGeometry args={[CHASSIS_WIDTH, heightM, isPatchPanel ? 0.03 : depthM]} />
        <meshStandardMaterial
          color={template.chassisColor}
          roughness={0.48}
          metalness={isLightMikrotik ? 0.28 : 0.36}
          bumpMap={powderBump}
          bumpScale={0.0009}
          transparent={isXray}
          opacity={bodyOpacity}
          depthWrite={!isXray}
        />
      </mesh>

      {/* Top Cover Seam Line & Side Cooling Vents for Realistic Hardware Silhouette */}
      {!isXray && depthM >= 0.14 && (
        <group name="chassis-shell-details">
          {/* Subtle top lid seam */}
          <mesh position={[0, heightM / 2 + 0.0004, -0.004]}>
            <boxGeometry args={[CHASSIS_WIDTH - 0.006, 0.0008, depthM - 0.012]} />
            <meshStandardMaterial
              color={isLightMikrotik ? '#dce3ea' : '#19202a'}
              roughness={0.44}
              metalness={0.4}
            />
          </mesh>
          {/* Left & right side cooling honeycomb grilles */}
          {[-1, 1].map((side) => (
            <mesh
              key={`side-vent-${side}`}
              position={[side * (CHASSIS_WIDTH / 2 + 0.0006), 0, 0]}
              rotation={[0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}
            >
              <planeGeometry args={[Math.min(depthM * 0.56, 0.24), heightM * 0.62]} />
              <meshStandardMaterial map={ventTex} roughness={0.62} metalness={0.3} />
            </mesh>
          ))}
        </group>
      )}

      {/* Subtle wireframe ghost silhouette in X-Ray cable tracing mode */}
      {isXray && template.visualStyle !== 'organizer' && (
        <mesh>
          <boxGeometry args={[CHASSIS_WIDTH, heightM, depthM]} />
          <meshBasicMaterial color="#64748b" wireframe transparent opacity={0.28} />
        </mesh>
      )}

      {/* Brushed Anodized Front Faceplate */}
      <mesh
        position={[0, 0, halfDepth - 0.0018]}
        castShadow={!isXray}
        onClick={handleSingleClick}
          onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onContextMenu={handleContextMenu}
      >
        <boxGeometry args={[CHASSIS_WIDTH, heightM, 0.005]} />
        <meshStandardMaterial
          color={template.faceplateColor}
          roughness={0.4}
          metalness={isLightMikrotik ? 0.3 : 0.42}
          bumpMap={brushedBump}
          bumpScale={0.0007}
          transparent={isXray}
          opacity={isXray ? 0.24 : 1}
          depthWrite={!isXray}
        />
      </mesh>

      {/* Top & bottom thin faceplate bevel edges */}
      {!isXray && (
        <>
          <mesh position={[0, heightM / 2 - 0.0008, halfDepth + 0.001]}>
            <boxGeometry args={[CHASSIS_WIDTH, 0.0014, 0.0012]} />
            <meshStandardMaterial
              color={isLightMikrotik ? '#cbd5e1' : '#3b4656'}
              roughness={0.35}
              metalness={0.55}
            />
          </mesh>
          <mesh position={[0, -heightM / 2 + 0.0008, halfDepth + 0.001]}>
            <boxGeometry args={[CHASSIS_WIDTH, 0.0014, 0.0012]} />
            <meshStandardMaterial
              color={isLightMikrotik ? '#cbd5e1' : '#12161d'}
              roughness={0.4}
              metalness={0.45}
            />
          </mesh>
        </>
      )}

      {/* Distinct 19" L-Shaped Metal Rack Mount Ears ("Уши") with Slots, M6 Screws & Pull Handles */}
      {(() => {
        const earW = (PANEL_WIDTH - CHASSIS_WIDTH) / 2;
        const earThick = 0.003;
        const sideLegDepth = Math.min(0.044, depthM * 0.72);
        const earColor = isLightMikrotik ? '#b8c2ce' : '#7b8796';
        const screwYs =
          template.uHeight >= 4
            ? [heightM / 2 - 0.009, heightM / 4, -heightM / 4, -heightM / 2 + 0.009]
            : [heightM / 2 - 0.009, -heightM / 2 + 0.009];
        const hasPullHandles =
          template.visualStyle === 'server-2u' ||
          template.visualStyle === 'custom-server' ||
          template.visualStyle === 'ups-2u';

        return (
          <group name="rack-ears">
            {([-1, 1] as const).map((side) => {
              const frontEarX = side * (CHASSIS_WIDTH / 2 + earW / 2);
              const sideLegX = side * (CHASSIS_WIDTH / 2 + 0.0012);
              const slotX = side * (PANEL_WIDTH / 2 - 0.0095);
              return (
                <group key={`ear-${side}`}>
                  <mesh position={[frontEarX, 0, halfDepth - 0.0015]} castShadow={!isXray}>
                    <boxGeometry args={[earW, heightM - 0.0015, earThick]} />
                    <meshStandardMaterial
                      color={earColor}
                      roughness={0.3}
                      metalness={0.72}
                      bumpMap={brushedBump}
                      bumpScale={0.0005}
                      transparent={isXray}
                      opacity={isXray ? 0.28 : 1}
                      depthWrite={!isXray}
                    />
                  </mesh>

                  <mesh
                    position={[sideLegX, 0, halfDepth - sideLegDepth / 2]}
                    castShadow={!isXray}
                  >
                    <boxGeometry args={[0.0024, heightM * 0.86, sideLegDepth]} />
                    <meshStandardMaterial
                      color={earColor}
                      roughness={0.32}
                      metalness={0.7}
                      transparent={isXray}
                      opacity={isXray ? 0.24 : 1}
                      depthWrite={!isXray}
                    />
                  </mesh>

                  {/* Side bracket chassis rivets */}
                  {!isXray &&
                    [-heightM * 0.24, heightM * 0.24].map((ry, rIdx) => (
                      <mesh
                        key={`rivet-${rIdx}`}
                        position={[side * (CHASSIS_WIDTH / 2 + 0.0026), ry, halfDepth - sideLegDepth * 0.55]}
                        rotation={[0, 0, Math.PI / 2]}
                      >
                        <cylinderGeometry args={[0.002, 0.002, 0.0012, 8]} />
                        <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.88} />
                      </mesh>
                    ))}

                  {screwYs.map((sy, sIdx) => (
                    <group
                      key={`ear-screw-${side}-${sIdx}`}
                      position={[slotX, sy, halfDepth + 0.0005]}
                    >
                      <mesh>
                        <boxGeometry args={[0.009, 0.0046, 0.0012]} />
                        <meshBasicMaterial color="#0f141c" />
                      </mesh>
                      <mesh position={[0, 0, 0.0009]} rotation={[Math.PI / 2, 0, 0]}>
                        <cylinderGeometry args={[0.0042, 0.0042, 0.0012, 10]} />
                        <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.82} />
                      </mesh>
                      <mesh position={[0, 0, 0.0022]} rotation={[Math.PI / 2, 0, 0]}>
                        <cylinderGeometry args={[0.0029, 0.0029, 0.0022, 8]} />
                        <meshStandardMaterial color="#e2e8f0" roughness={0.22} metalness={0.92} />
                      </mesh>
                    </group>
                  ))}

                  {hasPullHandles && !isXray && template.uHeight >= 2 && (
                    <group position={[side * (CHASSIS_WIDTH / 2 + 0.0045), 0, halfDepth + 0.012]}>
                      <mesh>
                        <boxGeometry args={[0.0048, Math.min(0.068, heightM * 0.65), 0.0048]} />
                        <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.78} />
                      </mesh>
                      <mesh position={[0, Math.min(0.032, heightM * 0.31), -0.0065]}>
                        <boxGeometry args={[0.0048, 0.0048, 0.013]} />
                        <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.78} />
                      </mesh>
                      <mesh position={[0, -Math.min(0.032, heightM * 0.31), -0.0065]}>
                        <boxGeometry args={[0.0048, 0.0048, 0.013]} />
                        <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.78} />
                      </mesh>
                    </group>
                  )}
                </group>
              );
            })}
          </group>
        );
      })()}

      {/* Accent brand stripe on left edge of faceplate */}
      <mesh position={[-CHASSIS_WIDTH / 2 + 0.006, 0, halfDepth + 0.001]}>
        <boxGeometry args={[0.004, heightM * 0.72, 0.0015]} />
        <meshStandardMaterial
          color={overDepth ? '#ef4444' : template.accentColor}
          emissive={overDepth ? '#ef4444' : template.accentColor}
          emissiveIntensity={0.45}
        />
      </mesh>

      {/* === Front Detailing: Authentic MikroTik CRS / CCR Series === */}
      {isLightMikrotik && !isXray && (
        <group position={[0, 0, halfDepth + 0.001]}>
          {/* Top thin signature accent strip (deep blue on CCR routers, slate on CRS switches) */}
          <mesh position={[0, heightM / 2 - 0.0024, 0.0005]}>
            <boxGeometry args={[CHASSIS_WIDTH - 0.008, 0.0026, 0.0008]} />
            <meshStandardMaterial
              color={template.visualStyle === 'mikrotik-router' ? '#1d4ed8' : '#334155'}
              roughness={0.32}
              metalness={0.35}
            />
          </mesh>

          {/* Dark recessed port bezel bay (characteristic MikroTik contrast inset) */}
          <mesh position={[0.008, -0.0012, 0.0002]}>
            <boxGeometry args={[0.352, heightM * 0.64, 0.0008]} />
            <meshStandardMaterial color="#1c222c" roughness={0.52} metalness={0.38} />
          </mesh>

          {/* PoE-Out amber header stripe on CRS328-24P */}
          {template.hasPoe && (
            <mesh position={[-0.042, heightM * 0.31, 0.0008]}>
              <boxGeometry args={[0.23, 0.0024, 0.0006]} />
              <meshBasicMaterial color="#f59e0b" />
            </mesh>
          )}

          {/* Left MikroTik control & LED panel (PWR1, PWR2, USR, FAULT + Reset pinhole) */}
          <group position={[-CHASSIS_WIDTH / 2 + 0.015, -0.002, 0.0008]}>
            {[
              { y: 0.0065, col: '#22c55e' },
              { y: 0.0022, col: '#22c55e' },
              { y: -0.0022, col: '#38bdf8' },
              { y: -0.0065, col: '#64748b' },
            ].map((led, i) => (
              <mesh key={`mt-led-${i}`} position={[0, led.y, 0]}>
                <boxGeometry args={[0.0032, 0.0018, 0.001]} />
                <meshBasicMaterial color={led.col} />
              </mesh>
            ))}
          </group>

          {/* Right side: RouterOS OLED status badge (CCR) + USB 3.0 + Front intake vent slits */}
          {template.visualStyle === 'mikrotik-router' ? (
            <group position={[CHASSIS_WIDTH / 2 - 0.024, 0, 0.0008]}>
              <mesh position={[0, 0.004, 0]}>
                <boxGeometry args={[0.026, 0.011, 0.0012]} />
                <meshStandardMaterial color="#0b2942" roughness={0.25} metalness={0.2} />
              </mesh>
              <Text
                position={[0, 0.004, 0.0012]}
                fontSize={0.0036}
                color="#7dd3fc"
                anchorX="center"
                anchorY="middle"
              >
                CCR
              </Text>
              {/* Blue USB 3.0 service port */}
              <mesh position={[-0.006, -0.008, 0]}>
                <boxGeometry args={[0.009, 0.0042, 0.0012]} />
                <meshStandardMaterial color="#2563eb" roughness={0.3} metalness={0.45} />
              </mesh>
              {/* Recessed RESET button */}
              <mesh position={[0.007, -0.008, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0016, 0.0016, 0.001, 8]} />
                <meshBasicMaterial color="#0f172a" />
              </mesh>
            </group>
          ) : (
            <group position={[CHASSIS_WIDTH / 2 - 0.019, -0.001, 0.0007]}>
              {/* Vertical intake vent slits typical of CRS3xx faceplates */}
              {[-0.006, -0.002, 0.002, 0.006].map((vx, i) => (
                <mesh key={`mt-v-${i}`} position={[vx, 0, 0]}>
                  <boxGeometry args={[0.0016, heightM * 0.56, 0.0008]} />
                  <meshBasicMaterial color="#334155" />
                </mesh>
              ))}
            </group>
          )}
        </group>
      )}

      {/* === Front Detailing: Authentic D-Link DGS Series (Cyan/Amber Stripe, LED Mode Button, Port Groups) === */}
      {isDlink && !isXray && (
        <group position={[0, 0, halfDepth + 0.001]}>
          {/* Top D-Link signature stripe (cyan for non-PoE, amber for PoE+) */}
          <mesh position={[0, heightM / 2 - 0.0022, 0.0005]}>
            <boxGeometry args={[CHASSIS_WIDTH - 0.008, 0.0028, 0.0008]} />
            <meshStandardMaterial
              color={template.hasPoe ? '#f59e0b' : '#00a3c4'}
              roughness={0.32}
              metalness={0.25}
            />
          </mesh>

          {/* Left D-Link status module (Power / Link / Fan / PoE Max LEDs + circular LED Mode button) */}
          <group position={[-CHASSIS_WIDTH / 2 + 0.024, -0.002, 0.0006]}>
            <mesh>
              <boxGeometry args={[0.026, heightM * 0.62, 0.0008]} />
              <meshStandardMaterial color="#11161e" roughness={0.45} metalness={0.35} />
            </mesh>
            {[
              { y: 0.007, col: '#22c55e' },
              { y: 0.002, col: '#00a3c4' },
              { y: -0.003, col: template.hasPoe ? '#f59e0b' : '#38bdf8' },
              { y: -0.008, col: '#64748b' },
            ].map((led, i) => (
              <mesh key={`dl-led-${i}`} position={[-0.007, led.y, 0.0008]}>
                <boxGeometry args={[0.0035, 0.002, 0.001]} />
                <meshBasicMaterial color={led.col} />
              </mesh>
            ))}
            {/* Signature silver circular LED Mode button */}
            <mesh position={[0.006, -0.002, 0.001]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0038, 0.0038, 0.0022, 12]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.8} />
            </mesh>
          </group>

          {/* Recessed dark port frame */}
          <mesh position={[0.022, -0.001, 0.0002]}>
            <boxGeometry args={[0.33, heightM * 0.64, 0.0007]} />
            <meshStandardMaterial color="#141922" roughness={0.55} metalness={0.35} />
          </mesh>

          {/* Subtle D-Link right vent perforations */}
          <group position={[CHASSIS_WIDTH / 2 - 0.016, 0, 0.0006]}>
            {[-0.004, 0, 0.004].map((vx, i) => (
              <mesh key={`dl-v-${i}`} position={[vx, 0, 0]}>
                <boxGeometry args={[0.0018, heightM * 0.54, 0.0008]} />
                <meshBasicMaterial color="#0b0f16" />
              </mesh>
            ))}
          </group>
        </group>
      )}

      {/* === Front Detailing: Generic Switches & Routers (Status LED block & Reset button) === */}
      {isActiveNetwork && !isLightMikrotik && !isDlink && !isXray && (
        <group position={[0, 0, halfDepth + 0.0012]}>
          <group position={[-CHASSIS_WIDTH / 2 + 0.017, -0.006, 0]}>
            {[
              { y: 0.0045, col: '#22c55e' },
              { y: 0, col: '#38bdf8' },
              { y: -0.0045, col: '#f59e0b' },
            ].map((led, i) => (
              <mesh key={`sled-${i}`} position={[0, led.y, 0.0008]}>
                <boxGeometry args={[0.0032, 0.002, 0.0012]} />
                <meshBasicMaterial color={led.col} />
              </mesh>
            ))}
          </group>
          <mesh position={[CHASSIS_WIDTH / 2 - 0.014, -0.008, 0.0006]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.0018, 0.0018, 0.001, 10]} />
            <meshBasicMaterial color="#0b0f16" />
          </mesh>
        </group>
      )}

      {/* === Front & Rear Detailing: Patch Panel 24p / 48p / Keystone (Labels + Open PCB + IDC-110 + Rear Support Bar) === */}
      {template.visualStyle === 'patch-panel' && (() => {
        const is48 = template.uHeight >= 2;
        const rowSpecs = is48
          ? [
              { yLabel: 0.0325, yPcb: 0.02, offset: 0 },
              { yLabel: -0.0075, yPcb: -0.02, offset: 24 },
            ]
          : [{ yLabel: 0.0125, yPcb: 0, offset: 0 }];
        const pcbZ = halfDepth - 0.032;
        const idcZ = halfDepth - 0.043;
        const supportBarZ = -halfDepth + 0.006;
        const armLen = Math.max(0.04, halfDepth * 2 - 0.032);
        const armCenterZ = (halfDepth - 0.028 + supportBarZ) / 2;

        return (
          <group>
            {/* Front printable port numbering strips + live category color pips for rear-terminated lines */}
            {!isXray &&
              rowSpecs.map((rs, rIdx) => (
                <group key={`pp-row-${rIdx}`}>
                  {[-0.154, -0.052, 0.051, 0.153].map((lx, idx) => {
                    const startN = rs.offset + idx * 6 + 1;
                    return (
                      <group key={`pp-lbl-${rIdx}-${idx}`} position={[lx, rs.yLabel, halfDepth + 0.0014]}>
                        <mesh>
                          <boxGeometry args={[0.091, 0.0062, 0.001]} />
                          <meshStandardMaterial color="#f1f5f9" roughness={0.65} />
                        </mesh>
                        <Text
                          position={[0, 0, 0.0008]}
                          fontSize={0.004}
                          color="#0f172a"
                          anchorX="center"
                          anchorY="middle"
                        >
                          {`${startN}  ${startN + 1}  ${startN + 2}  ${startN + 3}  ${startN + 4}  ${startN + 5}`}
                        </Text>
                      </group>
                    );
                  })}
                </group>
              ))}

            {/* Small colored termination indicator dot above each port with an incoming rear cable */}
            {template.ports.map((p) => {
              const ln = terminatedByPort.get(p.id);
              if (!ln) return null;
              return (
                <mesh
                  key={`pp-term-pip-${p.id}`}
                  position={[p.x, p.y + 0.0085, halfDepth + 0.0022]}
                >
                  <boxGeometry args={[0.009, 0.0024, 0.001]} />
                  <meshBasicMaterial color={ln.color} />
                </mesh>
              );
            })}

            {/* Rear Open Green PCB Board */}
            <mesh position={[0, 0, pcbZ]}>
              <boxGeometry args={[CHASSIS_WIDTH - 0.024, heightM - 0.006, 0.0026]} />
              <meshStandardMaterial
                color="#14532d"
                roughness={0.45}
                metalness={0.18}
                transparent={isXray}
                opacity={isXray ? 0.52 : 1}
              />
            </mesh>

            {/* Rear 110 / Krone IDC Punch-Down Terminal Blocks (4 blocks × 6 ports per row) */}
            {rowSpecs.map((rs, rIdx) => (
              <group key={`idc-row-${rIdx}`}>
                {[-0.154, -0.052, 0.051, 0.153].map((bx, bIdx) => (
                  <group key={`idc-blk-${rIdx}-${bIdx}`} position={[bx, rs.yPcb, idcZ]}>
                    {/* Dark IDC body */}
                    <mesh>
                      <boxGeometry args={[0.09, 0.022, 0.018]} />
                      <meshStandardMaterial
                        color="#1e293b"
                        roughness={0.5}
                        metalness={0.22}
                        transparent={isXray}
                        opacity={isXray ? 0.6 : 1}
                      />
                    </mesh>
                    {/* T568B color-code reference stripe along IDC top/bottom edge */}
                    <mesh position={[0, 0.0095, -0.0092]}>
                      <boxGeometry args={[0.086, 0.0026, 0.0008]} />
                      <meshBasicMaterial color="#f97316" />
                    </mesh>
                    <mesh position={[0, -0.0095, -0.0092]}>
                      <boxGeometry args={[0.086, 0.0026, 0.0008]} />
                      <meshBasicMaterial color="#22c55e" />
                    </mesh>
                    {/* Individual metallic IDC contact teeth fins */}
                    {Array.from({ length: 6 }, (_, pi) => {
                      const tx = -0.0375 + pi * 0.015;
                      return (
                        <mesh key={`fin-${pi}`} position={[tx, 0, -0.0092]}>
                          <boxGeometry args={[0.004, 0.014, 0.002]} />
                          <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.82} />
                        </mesh>
                      );
                    })}
                  </group>
                ))}
              </group>
            ))}

            {/* Rear Steel Cable Management Support Bar (Удочка / скоба организатора с проушинами Velcro) */}
            <group name="patch-rear-support-bar">
              {/* Side cantilever arms from front flange to rear bar */}
              {[-CHASSIS_WIDTH / 2 + 0.01, CHASSIS_WIDTH / 2 - 0.01].map((ax, i) => (
                <mesh key={`arm-${i}`} position={[ax, 0, armCenterZ]}>
                  <boxGeometry args={[0.005, Math.min(heightM * 0.65, 0.022), armLen]} />
                  <meshStandardMaterial
                    color="#334155"
                    roughness={0.42}
                    metalness={0.62}
                    transparent={isXray}
                    opacity={isXray ? 0.55 : 1}
                  />
                </mesh>
              ))}
              {/* Main rear transverse support bar(s) */}
              {rowSpecs.map((rs, rIdx) => (
                <group key={`bar-${rIdx}`} position={[0, rs.yPcb - 0.006, supportBarZ]}>
                  <mesh>
                    <boxGeometry args={[CHASSIS_WIDTH - 0.016, 0.006, 0.012]} />
                    <meshStandardMaterial
                      color="#475569"
                      roughness={0.38}
                      metalness={0.68}
                      transparent={isXray}
                      opacity={isXray ? 0.65 : 1}
                    />
                  </mesh>
                  {/* Velcro / cable tie retention loops along the bar */}
                  {[-0.18, -0.11, -0.04, 0.04, 0.11, 0.18].map((lx, li) => (
                    <mesh key={`loop-${li}`} position={[lx, 0.0045, 0]}>
                      <boxGeometry args={[0.008, 0.005, 0.014]} />
                      <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.7} />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          </group>
        );
      })()}

      {/* === Front & Rear Detailing: Optical ODF 1U (Knurled Thumbscrews, Laser Warning, PG Glands) === */}
      {template.visualStyle === 'odf' && !isXray && (
        <group>
          {/* Knurled thumbscrews locking sliding splice tray */}
          {[-CHASSIS_WIDTH / 2 + 0.022, CHASSIS_WIDTH / 2 - 0.022].map((tx, i) => (
            <mesh key={`thumb-${i}`} position={[tx, 0, halfDepth + 0.005]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0055, 0.0055, 0.008, 12]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.35} metalness={0.82} />
            </mesh>
          ))}
          {/* Yellow Laser Class 1 safety badge */}
          <mesh position={[CHASSIS_WIDTH / 2 - 0.048, 0.011, halfDepth + 0.0015]}>
            <boxGeometry args={[0.024, 0.008, 0.001]} />
            <meshBasicMaterial color="#eab308" />
          </mesh>
          {/* Rear PG13.5 fiber trunk cable glands */}
          {[-0.12, -0.075, 0.075, 0.12].map((gx, i) => (
            <mesh
              key={`pg-${i}`}
              position={[gx, 0, -halfDepth - 0.008]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.0075, 0.0085, 0.016, 10]} />
              <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.3} />
            </mesh>
          ))}
        </group>
      )}

      {/* === Front Detailing: Servers (Hot-Swap Caddies + Right Control Panel) === */}
      {template.visualStyle === 'server-1u' && (
        <group position={[0, 0, halfDepth + 0.002]}>
          {[-0.152, -0.062, 0.028, 0.118].map((bx, i) => (
            <group key={`bay1u-${i}`} position={[bx, 0, 0]}>
              <mesh>
                <boxGeometry args={[0.082, heightM * 0.76, 0.0045]} />
                <meshStandardMaterial color="#14181f" roughness={0.48} metalness={0.45} />
              </mesh>
              {!isXray && (
                <mesh position={[-0.006, 0, 0.0025]}>
                  <planeGeometry args={[0.052, heightM * 0.56]} />
                  <meshStandardMaterial map={ventTex} roughness={0.6} />
                </mesh>
              )}
              <mesh position={[0.032, 0, 0.003]}>
                <boxGeometry args={[0.008, heightM * 0.6, 0.0025]} />
                <meshStandardMaterial color="#0ea5e9" roughness={0.36} metalness={0.25} />
              </mesh>
              <mesh position={[-0.034, 0.007, 0.0028]}>
                <boxGeometry args={[0.003, 0.003, 0.001]} />
                <meshBasicMaterial color="#10b981" />
              </mesh>
              <mesh position={[-0.034, -0.007, 0.0028]}>
                <boxGeometry args={[0.003, 0.003, 0.001]} />
                <meshBasicMaterial color="#38bdf8" />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {template.visualStyle === 'server-2u' && (
        <group position={[0, 0, halfDepth + 0.002]}>
          {[-0.152, -0.062, 0.028, 0.118].map((bx, col) =>
            [0.019, -0.019].map((by, row) => (
              <group key={`bay2u-${col}-${row}`} position={[bx, by, 0]}>
                <mesh>
                  <boxGeometry args={[0.082, 0.031, 0.0045]} />
                  <meshStandardMaterial color="#14181f" roughness={0.48} metalness={0.45} />
                </mesh>
                {!isXray && (
                  <mesh position={[-0.006, 0, 0.0025]}>
                    <planeGeometry args={[0.052, 0.022]} />
                    <meshStandardMaterial map={ventTex} roughness={0.6} />
                  </mesh>
                )}
                <mesh position={[0.032, 0, 0.003]}>
                  <boxGeometry args={[0.008, 0.023, 0.0025]} />
                  <meshStandardMaterial color="#10b981" roughness={0.36} metalness={0.25} />
                </mesh>
                <mesh position={[-0.034, 0.008, 0.0028]}>
                  <boxGeometry args={[0.003, 0.003, 0.001]} />
                  <meshBasicMaterial color="#22c55e" />
                </mesh>
                <mesh position={[-0.034, -0.007, 0.0028]}>
                  <boxGeometry args={[0.003, 0.003, 0.001]} />
                  <meshBasicMaterial color="#38bdf8" />
                </mesh>
              </group>
            ))
          )}
        </group>
      )}

      {template.visualStyle === 'custom-server' && device.serverConfig && (
        <group position={[0, 0, halfDepth + 0.002]}>
          {(() => {
            const cfg = device.serverConfig;
            const rows = cfg.uHeight;
            const cols = 4;
            const bayW = 0.084;
            const bayH = Math.min(0.031, (heightM - 0.014) / rows - 0.004);
            const colXs = [-0.152, -0.062, 0.028, 0.118];
            const usableH = heightM - 0.016;
            const rowStep = usableH / rows;
            const topRowY = usableH / 2 - rowStep / 2 - 0.002;

            return Array.from({ length: cfg.bayCount }, (_, idx) => {
              const row = Math.floor(idx / cols);
              const col = idx % cols;
              if (row >= rows) return null;
              const bx = colXs[col];
              const by = topRowY - row * rowStep;
              const gb = cfg.drivesGb[idx] ?? 0;
              const hasDrive = gb > 0;
              const latchColor = !hasDrive
                ? '#334155'
                : gb >= 10000
                  ? '#10b981'
                  : gb >= 1000
                    ? '#0ea5e9'
                    : '#38bdf8';

              return (
                <group key={`cbay-${idx}`} position={[bx, by, 0]}>
                  <mesh>
                    <boxGeometry args={[bayW, bayH, 0.0045]} />
                    <meshStandardMaterial
                      color={hasDrive ? '#141921' : '#1b2028'}
                      roughness={0.48}
                      metalness={0.38}
                      transparent={isXray}
                      opacity={isXray ? 0.2 : 1}
                    />
                  </mesh>
                  {!isXray && (
                    <mesh position={[-0.005, 0, 0.0024]}>
                      <planeGeometry args={[bayW * 0.64, bayH * 0.68]} />
                      <meshStandardMaterial map={ventTex} roughness={0.65} />
                    </mesh>
                  )}
                  <mesh position={[bayW / 2 - 0.009, 0, 0.0028]}>
                    <boxGeometry args={[0.007, bayH * 0.74, 0.0024]} />
                    <meshStandardMaterial color={latchColor} roughness={0.35} />
                  </mesh>
                  <mesh position={[-bayW / 2 + 0.007, bayH * 0.24, 0.0028]}>
                    <boxGeometry args={[0.003, 0.003, 0.001]} />
                    <meshBasicMaterial color={hasDrive ? '#22c55e' : '#334155'} />
                  </mesh>
                  {!isXray && (
                    <Text
                      position={[-0.005, 0, 0.0032]}
                      fontSize={Math.min(0.0066, bayH * 0.34)}
                      color={hasDrive ? '#f1f5f9' : '#64748b'}
                      anchorX="center"
                      anchorY="middle"
                    >
                      {hasDrive ? formatDriveGb(gb) : '—'}
                    </Text>
                  )}
                </group>
              );
            });
          })()}
        </group>
      )}

      {/* Server Right-Side Control Panel (Power button, UID blue button, Status LEDs, Front USB) */}
      {isServer && !isXray && (
        <group position={[CHASSIS_WIDTH / 2 - 0.025, 0, halfDepth + 0.0025]}>
          {/* Power button with green illuminated ring */}
          <mesh position={[0, heightM * 0.2, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.0048, 0.0048, 0.0025, 12]} />
            <meshStandardMaterial
              color="#1e293b"
              emissive="#22c55e"
              emissiveIntensity={0.45}
              roughness={0.35}
            />
          </mesh>
          {/* Blue UID rack locator button */}
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[0.007, 0.005, 0.0025]} />
            <meshStandardMaterial
              color="#2563eb"
              emissive="#3b82f6"
              emissiveIntensity={0.5}
              roughness={0.35}
            />
          </mesh>
          {/* Service USB port */}
          <mesh position={[0, -heightM * 0.22, 0]}>
            <boxGeometry args={[0.011, 0.0048, 0.002]} />
            <meshStandardMaterial color="#0f172a" roughness={0.4} metalness={0.6} />
          </mesh>
        </group>
      )}

      {/* === Front Detailing: UPS 2U (Slatted Intake Grille, Framed LCD, 4 Buttons, Load Bar) === */}
      {template.visualStyle === 'ups-2u' && (
        <group position={[0, 0, halfDepth + 0.002]}>
          {/* Multi-slat intake ventilation grille */}
          <mesh position={[-0.115, 0, 0]}>
            <boxGeometry args={[0.17, heightM * 0.74, 0.0025]} />
            <meshStandardMaterial color="#0d1016" roughness={0.75} metalness={0.3} />
          </mesh>
          {!isXray &&
            [-0.022, -0.013, -0.004, 0.005, 0.014, 0.023].map((sy, i) => (
              <mesh key={`slat-${i}`} position={[-0.115, sy, 0.0018]}>
                <boxGeometry args={[0.164, 0.0032, 0.0018]} />
                <meshStandardMaterial color="#242b36" roughness={0.42} metalness={0.45} />
              </mesh>
            ))}

          {/* Beveled LCD frame + glowing display */}
          <mesh position={[0.048, 0.004, 0.0012]}>
            <boxGeometry args={[0.092, 0.042, 0.003]} />
            <meshStandardMaterial color="#11161e" roughness={0.35} metalness={0.45} />
          </mesh>
          <mesh position={[0.048, 0.004, 0.0028]}>
            <boxGeometry args={[0.082, 0.034, 0.001]} />
            <meshBasicMaterial color="#0c4a6e" />
          </mesh>
          <Text
            position={[0.048, 0.009, 0.0036]}
            fontSize={0.0088}
            color="#38bdf8"
            anchorX="center"
            anchorY="middle"
          >
            230V 100%
          </Text>
          <Text
            position={[0.048, -0.003, 0.0036]}
            fontSize={0.0062}
            color="#7dd3fc"
            anchorX="center"
            anchorY="middle"
          >
            ONLINE • 50Hz
          </Text>

          {/* 4 tactile menu buttons beneath LCD */}
          {!isXray &&
            [0.018, 0.038, 0.058, 0.078].map((bx, i) => (
              <mesh key={`ubtn-${i}`} position={[bx, -0.024, 0.0022]}>
                <boxGeometry args={[0.012, 0.0065, 0.0025]} />
                <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.35} />
              </mesh>
            ))}

          {/* 4-segment LED load/battery bar + Power button */}
          {!isXray &&
            [0.014, 0.005, -0.004, -0.013].map((ly, i) => (
              <mesh key={`uload-${i}`} position={[0.122, ly, 0.002]}>
                <boxGeometry args={[0.014, 0.0045, 0.0014]} />
                <meshBasicMaterial color={i === 0 ? '#334155' : '#22c55e'} />
              </mesh>
            ))}
          <mesh position={[0.165, 0, 0.0025]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.0095, 0.0095, 0.0035, 16]} />
            <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={0.42} />
          </mesh>
        </group>
      )}

      {/* === Front Detailing: Cable Organizer 1U (Pass-Through Cutouts + D-Rings) === */}
      {template.visualStyle === 'organizer' && (
        <group>
          {/* Pass-through cable windows punched through the metal panel */}
          {!isXray &&
            [-0.12, -0.04, 0.04, 0.12].map((wx, i) => (
              <mesh key={`org-win-${i}`} position={[wx, 0, halfDepth + 0.0014]}>
                <boxGeometry args={[0.048, 0.022, 0.0012]} />
                <meshBasicMaterial color="#0a0e14" />
              </mesh>
            ))}
          {/* 5 steel cable D-rings with front insertion lip */}
          <group position={[0, 0, halfDepth + 0.026]}>
            {[-0.16, -0.08, 0, 0.08, 0.16].map((rx, idx) => (
              <group key={`ring-${idx}`} position={[rx, 0, 0]}>
                <mesh position={[0, 0.0145, 0]}>
                  <boxGeometry args={[0.007, 0.004, 0.052]} />
                  <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.8} />
                </mesh>
                <mesh position={[0, -0.0145, 0]}>
                  <boxGeometry args={[0.007, 0.004, 0.052]} />
                  <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.8} />
                </mesh>
                <mesh position={[0, 0, 0.024]}>
                  <boxGeometry args={[0.007, 0.033, 0.004]} />
                  <meshStandardMaterial color="#64748b" roughness={0.3} metalness={0.82} />
                </mesh>
              </group>
            ))}
          </group>
        </group>
      )}

      {/* === Front Detailing: PDU 1U (Guarded Rocker Switch + Outlet Numbering 1..8) === */}
      {template.visualStyle === 'pdu' && (
        <group position={[0, 0, halfDepth + 0.002]}>
          {/* Guarded illuminated red rocker switch */}
          <group position={[0.175, 0, 0.001]}>
            <mesh>
              <boxGeometry args={[0.024, 0.028, 0.003]} />
              <meshStandardMaterial color="#0f141c" roughness={0.45} metalness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.0022]}>
              <boxGeometry args={[0.016, 0.02, 0.0045]} />
              <meshStandardMaterial color="#dc2626" emissive="#ef4444" emissiveIntensity={0.75} />
            </mesh>
          </group>
          {/* Outlet numbers 1..8 printed above C13 sockets */}
          {!isXray &&
            Array.from({ length: 8 }, (_, i) => (
              <Text
                key={`pdu-num-${i}`}
                position={[-0.125 + i * 0.036, 0.0135, 0.0012]}
                fontSize={0.005}
                color="#94a3b8"
                anchorX="center"
                anchorY="middle"
              >
                {`${i + 1}`}
              </Text>
            ))}
        </group>
      )}

      {/* === Detailed Rear Panel Assembly (Fans, Hot-Swap PSUs, PCIe Slots, VGA, GND Lug) === */}
      {!isXray && template.visualStyle !== 'organizer' && template.visualStyle !== 'patch-panel' && (
        <group name="rear-panel-details" position={[0, 0, -halfDepth - 0.0005]}>
          {/* Grounding screw lug (PE / GND) on rear chassis */}
          <group position={[-CHASSIS_WIDTH / 2 + 0.018, -heightM / 2 + 0.01, -0.002]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0042, 0.0042, 0.0035, 8]} />
              <meshStandardMaterial color="#d97736" roughness={0.28} metalness={0.88} />
            </mesh>
          </group>

          {/* Active network switches & routers: Rear exhaust fans */}
          {isActiveNetwork && (
            <>
              <ChassisFanGrille position={[-0.135, 0, 0]} radius={0.0155} />
              {template.powerW >= 120 && (
                <ChassisFanGrille position={[-0.085, 0, 0]} radius={0.0155} />
              )}
              {rearPowerPorts.length >= 2 &&
                rearPowerPorts.map((pp, idx) => (
                  <HotSwapPsuBay
                    key={`net-psu-${idx}`}
                    position={[pp.x, pp.y, 0]}
                    width={0.034}
                    height={heightM * 0.8}
                    ventTex={ventTex}
                  />
                ))}
            </>
          )}

          {/* Servers (1U / 2U / Custom 1-6U): Hot-Swap PSUs + PCIe brackets + VGA + Rear Fans */}
          {isServer && (
            <group>
              {rearPowerPorts.map((pp, idx) => (
                <HotSwapPsuBay
                  key={`srv-psu-${idx}`}
                  position={[pp.x, pp.y, 0]}
                  width={0.036}
                  height={Math.min(0.038, heightM * 0.78)}
                  ventTex={ventTex}
                />
              ))}

              {/* Blue VGA D-Sub service port + dual rear USB */}
              <mesh position={[0.035, -heightM * 0.14, -0.0018]}>
                <boxGeometry args={[0.022, 0.01, 0.003]} />
                <meshStandardMaterial color="#1d4ed8" roughness={0.38} metalness={0.35} />
              </mesh>
              <mesh position={[0.068, -heightM * 0.14, -0.0018]}>
                <boxGeometry args={[0.013, 0.013, 0.0025]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.75} />
              </mesh>

              {/* PCIe expansion slot brackets on upper rear area for 2U+ servers */}
              {template.uHeight >= 2 &&
                [-0.14, -0.04, 0.05].map((px, i) => (
                  <mesh key={`pcie-${i}`} position={[px, heightM * 0.24, -0.0015]}>
                    <boxGeometry args={[0.075, 0.014, 0.002]} />
                    <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.65} />
                  </mesh>
                ))}

              {/* Rear exhaust fan(s) */}
              <ChassisFanGrille
                position={[0.075, template.uHeight >= 2 ? heightM * 0.2 : 0, 0]}
                radius={Math.min(0.024, heightM * 0.34)}
              />
            </group>
          )}

          {/* UPS 2U Rear Panel: Large 62mm cooling fan + Red Circuit Breaker + SNMP Slot */}
          {template.visualStyle === 'ups-2u' && (
            <group>
              <ChassisFanGrille position={[0.105, 0, 0]} radius={0.028} />
              {/* Red circuit breaker reset button */}
              <mesh position={[0.16, 0.024, -0.0025]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.0055, 0.0055, 0.005, 10]} />
                <meshStandardMaterial color="#dc2626" roughness={0.38} />
              </mesh>
              {/* SNMP expansion card plate around SNMP port */}
              <mesh position={[0.04, 0, -0.0012]}>
                <boxGeometry args={[0.052, 0.028, 0.002]} />
                <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.62} />
              </mesh>
            </group>
          )}
        </group>
      )}

      {/* Label printed on top-left edge of faceplate */}
      <Text
        position={[-CHASSIS_WIDTH / 2 + 0.016, heightM / 2 - 0.0065, halfDepth + 0.0032]}
        fontSize={0.0068}
        color={isLightMikrotik ? '#1e293b' : '#cbd5e1'}
        anchorX="left"
        anchorY="middle"
        maxWidth={0.22}
      >
        {device.label}
      </Text>

      {/* Selection, Move, or Depth-Warning Outline */}
      {(isSelected || isMoving || overDepth) && (
        <mesh>
          <boxGeometry args={[PANEL_WIDTH + 0.006, heightM + 0.004, depthM + 0.006]} />
          <meshBasicMaterial
            color={isMoving ? '#f59e0b' : overDepth ? '#ef4444' : '#3b82f6'}
            wireframe
            transparent
            opacity={isSelected || isMoving ? 0.9 : 0.5}
          />
        </mesh>
      )}

      {/* GPU-Instanced Clickable 3D Ports (Front and Rear) */}
      <InstancedPorts
        device={device}
        template={template}
        connectedPortIds={connectedPortIds}
        pendingPortId={
          pendingPort?.deviceId === device.instanceId ? pendingPort.portId : null
        }
        isXray={isXray}
        isPortCompatible={isPortCompatible}
      />
    </group>
  );
});
