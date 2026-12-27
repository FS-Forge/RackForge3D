import React, { useEffect, useRef } from 'react';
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
} from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import { isLightHexColor, resolveCanvasBgColor, useRackStore } from '../store/useRackStore';
import {
  getDeviceWorldCenter,
  getFrontRailZ,
  getInteriorBottomY,
  getRackDepthMeters,
  getRackTotalHeight,
  getRearRailZ,
  getUnitCenterY,
  PANEL_WIDTH,
  U_HEIGHT,
} from '../utils/geometry';
import { CableBundle } from './CableBundle';
import { DeviceMesh } from './DeviceMesh';
import { RackFrame } from './RackFrame';
import { ThermalOverlay } from './ThermalOverlay';

export type ScreenshotCaptureFn = (opts?: { transparent?: boolean }) => string;

export interface DragDropHandlers {
  onDragOverPoint: (clientX: number, clientY: number, templateId: string) => void;
  onDropPoint: (clientX: number, clientY: number, templateId: string) => void;
}

interface CameraRigProps {
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
  onRegisterDragDrop: (handlers: DragDropHandlers) => void;
}

const CameraRig: React.FC<CameraRigProps> = ({ onRegisterScreenshot, onRegisterDragDrop }) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, gl, scene, invalidate } = useThree();
  const rackUnits = useRackStore((s) => s.rack.units);
  const rackDepthMm = useRackStore((s) => s.rack.depthMm);
  const cameraPreset = useRackStore((s) => s.cameraPreset);
  const cameraTrigger = useRackStore((s) => s.cameraTrigger);

  // Trigger on-demand render whenever store state visible in 3D changes
  useEffect(() => {
    const unsub = useRackStore.subscribe(() => {
      invalidate();
    });
    return unsub;
  }, [invalidate]);

  const targetPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    onRegisterScreenshot((opts) => {
      if (opts?.transparent) {
        const prevBg = scene.background;
        const prevFog = scene.fog;
        const prevClearColor = new THREE.Color();
        gl.getClearColor(prevClearColor);
        const prevClearAlpha = gl.getClearAlpha();

        scene.background = null;
        scene.fog = null;
        gl.setClearColor(0x000000, 0);
        gl.clear();
        gl.render(scene, camera);
        const dataUrl = gl.domElement.toDataURL('image/png');

        scene.background = prevBg;
        scene.fog = prevFog;
        gl.setClearColor(prevClearColor, prevClearAlpha);
        gl.render(scene, camera);
        return dataUrl;
      }
      gl.render(scene, camera);
      return gl.domElement.toDataURL('image/png');
    });
  }, [gl, scene, camera, onRegisterScreenshot]);

  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const hitRackPlane = (clientX: number, clientY: number, zPlane: number): THREE.Vector3 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -zPlane);
      const hit = new THREE.Vector3();
      return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
    };

    const resolveUnitFromHit = (hitY: number, totalUnits: number, uHeight: number): number => {
      const bottomY = getInteriorBottomY();
      const rawUnit = Math.floor((hitY - bottomY) / U_HEIGHT) + 1;
      return Math.max(1, Math.min(totalUnits - uHeight + 1, rawUnit));
    };

    onRegisterDragDrop({
      onDragOverPoint: (clientX, clientY, templateId) => {
        const store = useRackStore.getState();
        const tpl = DEVICE_CATALOG_MAP[templateId];
        if (!tpl) return;
        if (tpl.formFactor === 'shelf') {
          store.setHoveredUnit(null);
          return;
        }
        const mountSide = tpl.defaultMountSide ?? 'front';
        const planeZ =
          mountSide === 'front'
            ? getFrontRailZ(store.rack.depthMm)
            : getRearRailZ(store.rack.depthMm);
        const hit = hitRackPlane(clientX, clientY, planeZ);
        if (!hit || Math.abs(hit.x) > 0.42) {
          store.setHoveredUnit(null);
          return;
        }
        const unit = resolveUnitFromHit(hit.y, store.rack.units, tpl.uHeight);
        store.setHoveredUnit(unit);
      },
      onDropPoint: (clientX, clientY, templateId) => {
        const store = useRackStore.getState();
        const tpl = DEVICE_CATALOG_MAP[templateId];
        if (!tpl) return;

        if (tpl.formFactor === 'shelf') {
          const shelves = store.devices.filter(
            (d) => DEVICE_CATALOG_MAP[d.templateId]?.visualStyle === 'shelf'
          );
          if (shelves.length === 0) {
            store.quickAddDevice(templateId);
            return;
          }
          const planeZ = getFrontRailZ(store.rack.depthMm) - 0.06;
          const hit = hitRackPlane(clientX, clientY, planeZ);
          if (!hit) {
            store.quickAddDevice(templateId);
            return;
          }
          // Pick closest shelf vertically to drop cursor
          let bestShelf = shelves[0];
          let bestDy = Infinity;
          for (const sh of shelves) {
            const dy = Math.abs(getUnitCenterY(sh.startUnit, 1) - hit.y);
            if (dy < bestDy) {
              bestDy = dy;
              bestShelf = sh;
            }
          }
          // Raycast against horizontal shelf tray surface to get full 2D (X, Z) drop coordinate
          const trayY = getUnitCenterY(bestShelf.startUnit, 1) - U_HEIGHT / 2 + 0.007;
          const rect = gl.domElement.getBoundingClientRect();
          ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
          ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          const horizPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -trayY);
          const trayHit = new THREE.Vector3();
          const hasTrayHit = raycaster.ray.intersectPlane(horizPlane, trayHit);

          const halfW = (tpl.widthMm ?? 120) / 2000;
          const dM = tpl.depthMm / 1000;
          const rawX = hasTrayHit ? trayHit.x : hit.x;
          const clampedX = Math.max(-0.21 + halfW, Math.min(0.21 - halfW, rawX));
          const frontEdgeZ = getFrontRailZ(store.rack.depthMm);
          const rawOffsetZ = hasTrayHit ? frontEdgeZ - trayHit.z - dM / 2 : 0.012;
          const clampedZ = Math.max(0.006, Math.min(0.35 - 0.012 - dM, rawOffsetZ));

          const placed = store.placeDeviceOnShelf(
            templateId,
            bestShelf.instanceId,
            clampedX,
            clampedZ
          );
          if (!placed) {
            store.quickAddDevice(templateId);
          }
          return;
        }

        const mountSide = tpl.defaultMountSide ?? 'front';
        const planeZ =
          mountSide === 'front'
            ? getFrontRailZ(store.rack.depthMm)
            : getRearRailZ(store.rack.depthMm);
        const hit = hitRackPlane(clientX, clientY, planeZ);
        if (!hit) {
          store.startPlacingDevice(null);
          return;
        }
        const unit = resolveUnitFromHit(hit.y, store.rack.units, tpl.uHeight);
        store.placeDeviceAtUnit(templateId, unit);
      },
    });
  }, [gl, camera, onRegisterDragDrop]);

  useEffect(() => {
    const height = getRackTotalHeight(rackUnits);
    const depth = getRackDepthMeters(rackDepthMm);
    const centerY = height * 0.5;
    const dist = Math.max(1.55, height * 1.45 + depth * 0.55);

    const lookAt = new THREE.Vector3(0, centerY, 0);
    let pos: THREE.Vector3;

    switch (cameraPreset) {
      case 'front':
        pos = new THREE.Vector3(0, centerY, dist);
        break;
      case 'rear':
        pos = new THREE.Vector3(0, centerY, -dist);
        break;
      case 'side':
        pos = new THREE.Vector3(dist * 0.95, centerY + 0.1, dist * 0.25);
        break;
      case 'iso':
      default:
        pos = new THREE.Vector3(dist * 0.72, centerY + height * 0.22, dist * 0.85);
        break;
    }

    targetPosRef.current = pos;
    targetLookRef.current = lookAt;
    invalidate();
  }, [cameraPreset, cameraTrigger, rackUnits, rackDepthMm, invalidate]);

  useFrame((_, delta) => {
    if (!targetPosRef.current || !targetLookRef.current || !controlsRef.current) return;
    const lerpSpeed = Math.min(1, delta * 6.5);
    camera.position.lerp(targetPosRef.current, lerpSpeed);
    controlsRef.current.target.lerp(targetLookRef.current, lerpSpeed);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(targetPosRef.current) < 0.01 &&
      controlsRef.current.target.distanceTo(targetLookRef.current) < 0.01
    ) {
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
      dampingFactor={0.08}
      zoomToCursor
      zoomSpeed={1.05}
      minDistance={0.28}
      maxDistance={6.5}
      maxPolarAngle={Math.PI / 2 - 0.02}
      onStart={() => {
        targetPosRef.current = null;
        targetLookRef.current = null;
      }}
    />
  );
};

interface RackSceneProps {
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
  onRegisterDragDrop: (handlers: DragDropHandlers) => void;
}

/** Floating 3D sticky notes pinned to devices that carry a non-empty note */
const DeviceStickyNotesOverlay: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const showNotes = useRackStore((s) => s.showNotes);
  const readOnly = useRackStore((s) => s.readOnly);
  const openNoteModal = useRackStore((s) => s.openNoteModal);
  const selectDevice = useRackStore((s) => s.selectDevice);

  if (!showNotes) return null;

  const notedDevices = devices.filter((d) => d.notes && d.notes.trim().length > 0);
  if (notedDevices.length === 0) return null;

  return (
    <group name="device-sticky-notes">
      {notedDevices.map((dev) => {
        const tpl = resolveDeviceTemplate(dev);
        if (!tpl) return null;
        const center = getDeviceWorldCenter(dev, tpl, rack, devices);
        const halfDepth = tpl.depthMm / 2000;
        const isRear = dev.mountSide === 'rear' && !dev.shelfId;
        const xOff =
          tpl.formFactor === 'tower'
            ? (tpl.widthMm ?? 200) / 2000 + 0.03
            : tpl.formFactor === 'shelf'
              ? (tpl.widthMm ?? 140) / 2000 + 0.02
              : PANEL_WIDTH / 2 + 0.045;
        const posX = center.x + (isRear ? -xOff : xOff);
        const posZ = center.z + (isRear ? -halfDepth - 0.01 : halfDepth + 0.01);
        const color = dev.noteColor ?? 'amber';
        const text = dev.notes!.trim();

        return (
          <Html
            key={`note-${dev.instanceId}`}
            position={[posX, center.y, posZ]}
            zIndexRange={[18, 1]}
            style={{ pointerEvents: 'auto' }}
          >
            <button
              type="button"
              className={`sticky-3d-badge sticky-color-${color}`}
              title={`${dev.label}: ${text}${readOnly ? '' : ' (клик — редактировать)'}`}
              onClick={(e) => {
                e.stopPropagation();
                if (readOnly) {
                  selectDevice(dev.instanceId);
                } else {
                  openNoteModal({ kind: 'device', deviceId: dev.instanceId });
                }
              }}
            >
              <span className="sticky-3d-dot" />
              <span className="sticky-3d-text">{text}</span>
            </button>
          </Html>
        );
      })}
    </group>
  );
};

export const RackScene: React.FC<RackSceneProps> = ({
  onRegisterScreenshot,
  onRegisterDragDrop,
}) => {
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const theme = useRackStore((s) => s.theme);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const selectDevice = useRackStore((s) => s.selectDevice);
  const selectCable = useRackStore((s) => s.selectCable);

  const bgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const isLight = isLightHexColor(bgColor);
  const shadowBakeKey = `${rack.units}-${rack.widthMm}-${rack.depthMm}-${rack.structure}-${devices.length}-${isLight}`;

  return (
    <Canvas
      frameloop={thermalMode ? 'always' : 'demand'}
      shadows
      dpr={typeof window !== 'undefined' && window.innerWidth < 900 ? [1, 1.2] : [1, 1.5]}
      gl={{
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: isLight ? 1.06 : 1.02,
      }}
      camera={{ position: [1.5, 1.1, 1.8], fov: 38, near: 0.05, far: 30 }}
      onPointerMissed={() => {
        selectDevice(null);
        selectCable(null);
      }}
    >
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, 5.5, 14]} />

      {/* Offline procedural studio IBL reflections for realistic brushed metal, glass & powder-coat */}
      <Environment resolution={256} frames={1} environmentIntensity={isLight ? 0.65 : 0.55}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#ffffff"
          position={[0, 5, 1.5]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[6, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.5}
          color="#e2efff"
          position={[4, 2, 2.5]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[4, 3, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.2}
          color="#f1f5f9"
          position={[-4, 2.2, -2.5]}
          rotation={[0, (2 * Math.PI) / 3, 0]}
          scale={[4, 3, 1]}
        />
        <Lightformer
          form="ring"
          intensity={0.9}
          color="#dbeafe"
          position={[0, 2, -4.5]}
          rotation={[0, 0, 0]}
          scale={3}
        />
      </Environment>

      {/* Studio 3-point lighting for clear metallic & port visibility from front and rear */}
      <ambientLight intensity={isLight ? 0.72 : 0.48} color={isLight ? '#ffffff' : '#dbeafe'} />
      <directionalLight
        position={[2.8, 4.5, 3.2]}
        intensity={isLight ? 1.55 : 1.35}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0003}
        shadow-camera-near={0.5}
        shadow-camera-far={12}
        shadow-camera-left={-2}
        shadow-camera-right={2}
        shadow-camera-top={3}
        shadow-camera-bottom={-1}
      />
      <directionalLight
        position={[-2.6, 3.2, -3.0]}
        intensity={isLight ? 1.15 : 0.92}
        color={isLight ? '#f1f5f9' : '#bfdbfe'}
      />
      <pointLight
        position={[0, 1.5, 1.6]}
        intensity={isLight ? 0.45 : 0.35}
        distance={4}
        color="#f8fafc"
      />
      <pointLight
        position={[0, 1.5, -1.6]}
        intensity={isLight ? 0.45 : 0.35}
        distance={4}
        color="#f8fafc"
      />

      <RackFrame />

      <group name="installed-devices">
        {devices.map((dev) => (
          <DeviceMesh key={dev.instanceId} device={dev} />
        ))}
      </group>

      <CableBundle />

      <ThermalOverlay />

      <DeviceStickyNotesOverlay />

      {/* Calibrated datacenter floor grid */}
      <Grid
        position={[0, 0.001, 0]}
        args={[12, 12]}
        cellSize={0.2}
        cellThickness={0.5}
        cellColor={isLight ? '#cbd5e1' : '#222a36'}
        sectionSize={1}
        sectionThickness={1}
        sectionColor={isLight ? '#94a3b8' : '#313d4f'}
        fadeDistance={8}
        fadeStrength={1.5}
      />

      <ContactShadows
        key={shadowBakeKey}
        frames={1}
        resolution={512}
        position={[0, 0.002, 0]}
        opacity={isLight ? 0.35 : 0.55}
        scale={4.5}
        blur={1.8}
        far={2.5}
      />

      <CameraRig
        onRegisterScreenshot={onRegisterScreenshot}
        onRegisterDragDrop={onRegisterDragDrop}
      />

      {/* Blender-style interactive 3D orientation gizmo in top-right corner */}
      <GizmoHelper alignment="top-right" margin={[54, 54]}>
        <GizmoViewport
          axisColors={['#f43f5e', '#84cc16', '#3b82f6']}
          labelColor="#ffffff"
        />
      </GizmoHelper>
    </Canvas>
  );
};
