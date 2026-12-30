import React, { useEffect, useRef, useState } from 'react';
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
import { LONG_PRESS_DRAG_MS, LongPressRing } from '../components/LongPressRing';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import {
  canPlaceOnShelf,
  canStackOnHostDevice,
  checkPlacedDeviceSurfaceCollision,
  cloneSnapshot,
  hasFreeSurfaceCollision,
  MAX_HISTORY,
} from '../store/rackPlacement';
import { isLightHexColor, resolveCanvasBgColor, useRackStore } from '../store/useRackStore';
import { matchesHotkey, useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import {
  getDeviceFootprintMeters,
  getDeviceWorldCenter,
  getFrontRailZ,
  getInteriorBottomY,
  getRackDepthMeters,
  getRackTotalHeight,
  getRackWidthMeters,
  getRearRailZ,
  getUnitCenterY,
  PANEL_WIDTH,
  U_HEIGHT,
} from '../utils/geometry';
import { shouldStartMarquee3D, useOrbitMouseButtons } from '../utils/mouseControls';
import { CableBundle } from './CableBundle';
import { DeviceMesh } from './DeviceMesh';
import { IncomingTrunkBundle } from './IncomingTrunkBundle';
import { RackFrame } from './RackFrame';
import { ThermalOverlay } from './ThermalOverlay';

export type ScreenshotCaptureFn = (opts?: { transparent?: boolean }) => string;

export interface DragDropHandlers {
  onDragOverPoint: (clientX: number, clientY: number, templateId: string) => void;
  onDropPoint: (clientX: number, clientY: number, templateId: string) => void;
}

type RackUnitProjectFn = (
  clientX: number,
  clientY: number,
  mountSide: 'front' | 'rear',
  uHeight: number
) => number | null;

type SurfaceMoveProjectFn = (clientX: number, clientY: number, deviceId: string) => void;
type HorizPlaneProjectFn = (clientX: number, clientY: number, yPlane: number) => THREE.Vector3 | null;
type RackToSurfaceHitFn = (
  clientX: number,
  clientY: number,
  deviceId: string
) =>
  | {
      kind: 'rack-roof' | 'rack-bottom' | 'on-device';
      label: string;
      parentDeviceId?: string;
      x: number;
      y: number;
      z: number;
      offsetX: number;
      offsetZ: number;
      w: number;
      d: number;
    }
  | null;

interface SurfaceDropHint {
  surface: 'rack-roof' | 'rack-bottom' | 'on-device';
  label?: string;
  blocked?: boolean;
  y: number;
  x: number;
  z: number;
  w: number;
  d: number;
  rotYRad?: number;
}

type MarqueeSelect3DFn = (rect: { left: number; top: number; right: number; bottom: number }) => string[];

interface CameraRigProps {
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
  onRegisterDragDrop: (handlers: DragDropHandlers) => void;
  controlsDisabled?: boolean;
  unitProjectRef?: React.MutableRefObject<RackUnitProjectFn | null>;
  surfaceMoveProjectRef?: React.MutableRefObject<SurfaceMoveProjectFn | null>;
  horizPlaneProjectRef?: React.MutableRefObject<HorizPlaneProjectFn | null>;
  rackToSurfaceHitRef?: React.MutableRefObject<RackToSurfaceHitFn | null>;
  marqueeSelectRef?: React.MutableRefObject<MarqueeSelect3DFn | null>;
  onSurfaceDropHint?: (hint: SurfaceDropHint | null) => void;
}

const CameraRig: React.FC<CameraRigProps> = ({
  onRegisterScreenshot,
  onRegisterDragDrop,
  controlsDisabled = false,
  unitProjectRef,
  surfaceMoveProjectRef,
  horizPlaneProjectRef,
  rackToSurfaceHitRef,
  marqueeSelectRef,
  onSurfaceDropHint,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, gl, scene, invalidate } = useThree();
  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const orbitButtons = useOrbitMouseButtons(mouseConfig);
  const rackUnits = useRackStore((s) => s.rack.units);
  const rackDepthMm = useRackStore((s) => s.rack.depthMm);
  const cameraPreset = useRackStore((s) => s.cameraPreset);
  const cameraTrigger = useRackStore((s) => s.cameraTrigger);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.mouseButtons = orbitButtons as unknown as OrbitControlsImpl['mouseButtons'];
    }
  }, [orbitButtons]);

  useEffect(() => {
    if (!marqueeSelectRef) return;
    marqueeSelectRef.current = (box) => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const st = useRackStore.getState();
      const hits: string[] = [];
      const v = new THREE.Vector3();
      for (const dev of st.devices) {
        const tpl = resolveDeviceTemplate(dev);
        if (!tpl) continue;
        const center = getDeviceWorldCenter(dev, tpl, st.rack, st.devices);
        v.copy(center).project(camera);
        if (v.z < -1 || v.z > 1) continue;
        const sx = rect.left + ((v.x + 1) / 2) * rect.width;
        const sy = rect.top + ((-v.y + 1) / 2) * rect.height;
        if (sx >= box.left && sx <= box.right && sy >= box.top && sy <= box.bottom) {
          hits.push(dev.instanceId);
        }
      }
      return hits;
    };
  }, [marqueeSelectRef, gl, camera]);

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

    if (unitProjectRef) {
      unitProjectRef.current = (clientX, clientY, mountSide, uHeight) => {
        const store = useRackStore.getState();
        const planeZ =
          mountSide === 'front'
            ? getFrontRailZ(store.rack.depthMm)
            : getRearRailZ(store.rack.depthMm);
        const hit = hitRackPlane(clientX, clientY, planeZ);
        if (!hit || Math.abs(hit.x) > 0.55) return null;
        return resolveUnitFromHit(hit.y, store.rack.units, uHeight);
      };
    }

    const hitHorizPlane = (clientX: number, clientY: number, yPlane: number): THREE.Vector3 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -yPlane);
      const hit = new THREE.Vector3();
      return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
    };

    if (horizPlaneProjectRef) {
      horizPlaneProjectRef.current = hitHorizPlane;
    }

    const clampVal = (v: number, lo: number, hi: number) =>
      lo <= hi ? Math.max(lo, Math.min(hi, v)) : (lo + hi) / 2;

    const pickFreeSurfaceHit = (
      clientX: number,
      clientY: number,
      tpl: (typeof DEVICE_CATALOG_MAP)[string],
      opts?: { excludeDeviceId?: string; rotationYDeg?: number }
    ) => {
      const store = useRackStore.getState();
      const rackW = getRackWidthMeters(store.rack.widthMm);
      const rackD = getRackDepthMeters(store.rack.depthMm);
      const foot = getDeviceFootprintMeters(tpl, opts?.rotationYDeg ?? 0);
      const halfDevW = foot.effW / 2;
      const halfDevD = foot.effD / 2;
      const excludeId = opts?.excludeDeviceId;

      const isDescendant = (candId: string, ancId?: string): boolean => {
        if (!ancId) return false;
        let cur = store.devices.find((d) => d.instanceId === candId);
        const seen = new Set<string>();
        while (cur?.parentDeviceId && !seen.has(cur.instanceId)) {
          if (cur.parentDeviceId === ancId) return true;
          seen.add(cur.instanceId);
          cur = store.devices.find((d) => d.instanceId === cur!.parentDeviceId);
        }
        return false;
      };

      const candidates: Array<
        | {
            kind: 'on-device';
            dist: number;
            hostId: string;
            hostLabel: string;
            hostIsFreeSurface: boolean;
            x: number;
            z: number;
            offsetX: number;
            offsetZ: number;
            y: number;
          }
        | { kind: 'rack-roof'; dist: number; x: number; z: number; offsetX: number; offsetZ: number; y: number }
        | { kind: 'rack-bottom'; dist: number; x: number; z: number; offsetX: number; offsetZ: number; y: number }
        | { kind: 'shelf'; dist: number; shelfId: string; offsetX: number; offsetZ: number }
      > = [];

      // 0. Top face of larger/equal installed devices (stacking small-on-big: 'on-device')
      for (const host of store.devices) {
        if (host.instanceId === excludeId || isDescendant(host.instanceId, excludeId)) continue;
        const hostTpl = resolveDeviceTemplate(host);
        if (!hostTpl) continue;
        if (
          hostTpl.formFactor === 'tower' ||
          host.surface === 'floor-side' ||
          hostTpl.visualStyle === 'blank' ||
          hostTpl.visualStyle === 'organizer' ||
          hostTpl.visualStyle === 'shelf'
        ) {
          continue;
        }
        const hostFoot = getDeviceFootprintMeters(hostTpl, host.rotationYDeg ?? 0);
        // Only stack smaller or equal-footprint devices onto larger host devices
        if (hostFoot.effW < foot.effW - 0.025 || hostFoot.effD < foot.effD - 0.025) continue;
        // Block stacking if rack units directly above this interior host are already occupied
        if (
          !canStackOnHostDevice(
            host,
            foot.heightM,
            store.devices,
            store.rack.units,
            store.rack.depthMm,
            excludeId
          )
        ) {
          continue;
        }

        const hostCenter = getDeviceWorldCenter(host, hostTpl, store.rack, store.devices);
        const topY = hostCenter.y + hostFoot.heightM / 2 + 0.002;
        const hit = hitHorizPlane(clientX, clientY, topY);
        if (
          hit &&
          Math.abs(hit.x - hostCenter.x) <= hostFoot.effW / 2 + 0.015 &&
          Math.abs(hit.z - hostCenter.z) <= hostFoot.effD / 2 + 0.015
        ) {
          const maxOffX = Math.max(0, hostFoot.effW / 2 - halfDevW - 0.004);
          const offsetX = clampVal(hit.x - hostCenter.x, -maxOffX, maxOffX);
          const minZ = hostCenter.z - hostFoot.effD / 2 + halfDevD + 0.004;
          const maxZ = hostCenter.z + hostFoot.effD / 2 - halfDevD - 0.004;
          const zClamped = clampVal(hit.z, minZ, maxZ);
          const hostFrontZ = hostCenter.z + hostFoot.effD / 2;
          const offsetZ = hostFrontZ - foot.baseD / 2 - zClamped;
          candidates.push({
            kind: 'on-device',
            dist: hit.distanceTo(camera.position) - 0.015,
            hostId: host.instanceId,
            hostLabel: host.label,
            hostIsFreeSurface: Boolean(
              host.shelfId || (host.surface && host.surface !== 'rack')
            ),
            x: hostCenter.x + offsetX,
            z: zClamped,
            offsetX,
            offsetZ,
            y: topY,
          });
        }
      }

      // 1. Cabinet Roof plane (full roof area front-to-back & left-to-right)
      const roofY = getRackTotalHeight(store.rack.units) + 0.008;
      const roofHit = hitHorizPlane(clientX, clientY, roofY);
      if (roofHit && Math.abs(roofHit.x) <= rackW / 2 - 0.005 && Math.abs(roofHit.z) <= rackD / 2 - 0.005) {
        const maxOffX = Math.max(0, rackW / 2 - halfDevW - 0.012);
        const clampedX = clampVal(roofHit.x, -maxOffX, maxOffX);
        const minZ = -rackD / 2 + halfDevD + 0.015;
        const maxZ = rackD / 2 - halfDevD - 0.015;
        const zClamped = clampVal(roofHit.z, minZ, maxZ);
        const offsetZ = rackD / 2 - 0.14 - foot.baseD / 2 - zClamped;
        candidates.push({
          kind: 'rack-roof',
          dist: roofHit.distanceTo(camera.position),
          x: clampedX,
          z: zClamped,
          offsetX: clampedX,
          offsetZ,
          y: roofY,
        });
      }

      // 2. Cabinet Bottom Floor plane
      const botY = getInteriorBottomY() + 0.002;
      const botHit = hitHorizPlane(clientX, clientY, botY);
      if (botHit && Math.abs(botHit.x) <= rackW / 2 - 0.025 && Math.abs(botHit.z) <= rackD / 2 - 0.025) {
        const frontZ = getFrontRailZ(store.rack.depthMm);
        const rearZ = getRearRailZ(store.rack.depthMm);
        const maxOffX = Math.max(0, rackW / 2 - halfDevW - 0.02);
        const clampedX = clampVal(botHit.x, -maxOffX, maxOffX);
        const minZ = rearZ + halfDevD + 0.01;
        const maxZ = frontZ - halfDevD - 0.01;
        const zClamped = clampVal(botHit.z, minZ, maxZ);
        const offsetZ = frontZ - foot.baseD / 2 - zClamped;
        candidates.push({
          kind: 'rack-bottom',
          dist: botHit.distanceTo(camera.position),
          x: clampedX,
          z: zClamped,
          offsetX: clampedX,
          offsetZ,
          y: botY,
        });
      }

      // 3. Cantilever shelves (only for non-rackmount desktop devices)
      if (tpl.formFactor === 'shelf') {
        const shelves = store.devices.filter(
          (d) => DEVICE_CATALOG_MAP[d.templateId]?.visualStyle === 'shelf' && d.instanceId !== excludeId
        );
        for (const sh of shelves) {
          const trayY = getUnitCenterY(sh.startUnit, 1) - U_HEIGHT / 2 + 0.007;
          const shHit = hitHorizPlane(clientX, clientY, trayY);
          const frontZ = getFrontRailZ(store.rack.depthMm);
          if (shHit && Math.abs(shHit.x) <= 0.22 && shHit.z <= frontZ + 0.02 && shHit.z >= frontZ - 0.36) {
            const clampedX = clampVal(shHit.x, -0.21 + halfDevW, 0.21 - halfDevW);
            const offsetZ = clampVal(frontZ - shHit.z - foot.baseD / 2, 0.006, 0.35 - 0.012 - foot.baseD);
            candidates.push({
              kind: 'shelf',
              dist: shHit.distanceTo(camera.position),
              shelfId: sh.instanceId,
              offsetX: clampedX,
              offsetZ,
            });
          }
        }
      }

      if (candidates.length === 0) return null;
      candidates.sort((a, b) => a.dist - b.dist);
      return candidates[0];
    };

    const pickSurfaceForRack19 = (
      clientX: number,
      clientY: number,
      tpl: (typeof DEVICE_CATALOG_MAP)[string],
      opts?: { excludeDeviceId?: string; rotationYDeg?: number }
    ) => {
      if (
        tpl.formFactor === 'shelf' ||
        tpl.formFactor === 'tower' ||
        tpl.visualStyle === 'blank' ||
        tpl.visualStyle === 'shelf'
      ) {
        return null;
      }
      const store = useRackStore.getState();
      const mountSide = tpl.defaultMountSide ?? 'front';
      const planeZ =
        mountSide === 'front'
          ? getFrontRailZ(store.rack.depthMm)
          : getRearRailZ(store.rack.depthMm);
      const frontHit = hitRackPlane(clientX, clientY, planeZ);
      const surf = pickFreeSurfaceHit(clientX, clientY, tpl, opts);
      if (!surf || surf.kind === 'shelf') return null;

      const frontDist = frontHit ? frontHit.distanceTo(camera.position) : Infinity;
      const topRailY = getRackTotalHeight(store.rack.units) - 0.04;
      const botFloorY = getInteriorBottomY() + 0.022;

      if (
        surf.kind === 'rack-roof' &&
        (!frontHit || frontHit.y >= topRailY || surf.dist < frontDist - 0.04)
      ) {
        return surf;
      }
      if (
        surf.kind === 'on-device' &&
        (!frontHit || surf.hostIsFreeSurface || surf.dist < frontDist - 0.01)
      ) {
        return surf;
      }
      if (surf.kind === 'rack-bottom' && (!frontHit || frontHit.y < botFloorY)) {
        return surf;
      }
      return null;
    };

    if (rackToSurfaceHitRef) {
      rackToSurfaceHitRef.current = (clientX, clientY, deviceId) => {
        const store = useRackStore.getState();
        const dev = store.devices.find((d) => d.instanceId === deviceId);
        const tpl = dev ? resolveDeviceTemplate(dev) : null;
        if (!dev || !tpl) return null;
        const surf = pickSurfaceForRack19(clientX, clientY, tpl, {
          excludeDeviceId: deviceId,
          rotationYDeg: dev.rotationYDeg ?? 0,
        });
        if (!surf) return null;
        const foot = getDeviceFootprintMeters(tpl, 0);
        return {
          kind: surf.kind,
          label:
            surf.kind === 'rack-roof'
              ? 'Крыша шкафа'
              : surf.kind === 'rack-bottom'
                ? 'Дно шкафа'
                : `На «${surf.hostLabel}»`,
          parentDeviceId: surf.kind === 'on-device' ? surf.hostId : undefined,
          x: surf.x,
          y: surf.y,
          z: surf.z,
          offsetX: surf.offsetX,
          offsetZ: surf.offsetZ,
          w: foot.baseW,
          d: foot.baseD,
        };
      };
    }

    if (surfaceMoveProjectRef) {
      surfaceMoveProjectRef.current = (clientX, clientY, deviceId) => {
        const store = useRackStore.getState();
        const dev = store.devices.find((d) => d.instanceId === deviceId);
        const tpl = dev ? resolveDeviceTemplate(dev) : null;
        if (!dev || !tpl) return;

        const rotDeg = dev.rotationYDeg ?? 0;
        const foot = getDeviceFootprintMeters(tpl, rotDeg);
        const hit = pickFreeSurfaceHit(clientX, clientY, tpl, {
          excludeDeviceId: deviceId,
          rotationYDeg: rotDeg,
        });

        if (hit) {
          if (hit.kind === 'shelf') {
            const sh = store.devices.find((d) => d.instanceId === hit.shelfId);
            const shDepthMm = sh ? resolveDeviceTemplate(sh)?.depthMm ?? 350 : 350;
            if (
              !canPlaceOnShelf(
                store.devices,
                hit.shelfId,
                hit.offsetX,
                hit.offsetZ,
                Math.round(foot.effW * 1000),
                Math.round(foot.effD * 1000),
                shDepthMm,
                deviceId
              )
            ) {
              return;
            }
            useRackStore.setState((s) => ({
              devices: s.devices.map((d) =>
                d.instanceId === deviceId
                  ? {
                      ...d,
                      surface: 'shelf',
                      shelfId: hit.shelfId,
                      parentDeviceId: undefined,
                      startUnit: sh ? sh.startUnit : d.startUnit,
                      mountSide: sh ? sh.mountSide : d.mountSide,
                      shelfOffsetX: Number(hit.offsetX.toFixed(3)),
                      shelfOffsetZ: Number(hit.offsetZ.toFixed(3)),
                    }
                  : d
              ),
            }));
            return;
          }

          const curCenter = getDeviceWorldCenter(dev, tpl, store.rack, store.devices);
          const samePlane =
            (hit.kind === 'on-device' &&
              dev.surface === 'on-device' &&
              dev.parentDeviceId === hit.hostId) ||
            (hit.kind !== 'on-device' && dev.surface === hit.kind);
          const colOpts = {
            parentDeviceId: hit.kind === 'on-device' ? hit.hostId : undefined,
            excludeInstanceId: deviceId,
          };

          let finalOffX = hit.offsetX;
          let finalOffZ = hit.offsetZ;
          if (
            hasFreeSurfaceCollision(
              store.devices,
              store.rack,
              hit.kind,
              hit.x,
              hit.z,
              foot.effW,
              foot.effD,
              colOpts
            )
          ) {
            if (!samePlane) return;
            // Slide along neighbor's edge on X-only or Z-only axis
            const tryXFree = !hasFreeSurfaceCollision(
              store.devices,
              store.rack,
              hit.kind,
              hit.x,
              curCenter.z,
              foot.effW,
              foot.effD,
              colOpts
            );
            const tryZFree = !hasFreeSurfaceCollision(
              store.devices,
              store.rack,
              hit.kind,
              curCenter.x,
              hit.z,
              foot.effW,
              foot.effD,
              colOpts
            );
            if (tryXFree) {
              finalOffZ = dev.shelfOffsetZ ?? hit.offsetZ;
            } else if (tryZFree) {
              finalOffX = dev.shelfOffsetX ?? hit.offsetX;
            } else {
              return;
            }
          }

          if (hit.kind === 'on-device') {
            const host = store.devices.find((d) => d.instanceId === hit.hostId);
            useRackStore.setState((s) => ({
              devices: s.devices.map((d) =>
                d.instanceId === deviceId
                  ? {
                      ...d,
                      surface: 'on-device',
                      shelfId: undefined,
                      parentDeviceId: hit.hostId,
                      startUnit: host ? host.startUnit : d.startUnit,
                      shelfOffsetX: Number(finalOffX.toFixed(3)),
                      shelfOffsetZ: Number(finalOffZ.toFixed(3)),
                    }
                  : d
              ),
            }));
            return;
          }

          useRackStore.setState((s) => ({
            devices: s.devices.map((d) =>
              d.instanceId === deviceId
                ? {
                    ...d,
                    surface: hit.kind,
                    shelfId: undefined,
                    parentDeviceId: undefined,
                    shelfOffsetX: Number(finalOffX.toFixed(3)),
                    shelfOffsetZ: Number(finalOffZ.toFixed(3)),
                  }
                : d
            ),
          }));
          return;
        }

        // Cursor slightly outside surface bounds -> clamp smoothly along the current plane (with collision check)
        const rackW = getRackWidthMeters(store.rack.widthMm);
        const rackD = getRackDepthMeters(store.rack.depthMm);
        const curSurf = dev.surface ?? (dev.shelfId ? 'shelf' : 'rack');
        const applyClampedIfFree = (
          surfKind: 'rack-roof' | 'rack-bottom' | 'on-device',
          wx: number,
          wz: number,
          offX: number,
          offZ: number,
          parentId?: string
        ) => {
          const curCenter = getDeviceWorldCenter(dev, tpl, store.rack, store.devices);
          const colOpts = { parentDeviceId: parentId, excludeInstanceId: deviceId };
          let useOffX = offX;
          let useOffZ = offZ;
          if (hasFreeSurfaceCollision(store.devices, store.rack, surfKind, wx, wz, foot.effW, foot.effD, colOpts)) {
            if (!hasFreeSurfaceCollision(store.devices, store.rack, surfKind, wx, curCenter.z, foot.effW, foot.effD, colOpts)) {
              useOffZ = dev.shelfOffsetZ ?? offZ;
            } else if (!hasFreeSurfaceCollision(store.devices, store.rack, surfKind, curCenter.x, wz, foot.effW, foot.effD, colOpts)) {
              useOffX = dev.shelfOffsetX ?? offX;
            } else {
              return;
            }
          }
          useRackStore.setState((s) => ({
            devices: s.devices.map((d) =>
              d.instanceId === deviceId
                ? { ...d, shelfOffsetX: Number(useOffX.toFixed(3)), shelfOffsetZ: Number(useOffZ.toFixed(3)) }
                : d
            ),
          }));
        };

        if (curSurf === 'rack-roof') {
          const roofY = getRackTotalHeight(store.rack.units) + 0.008;
          const pt = hitHorizPlane(clientX, clientY, roofY);
          if (!pt) return;
          const maxOffX = Math.max(0, rackW / 2 - foot.effW / 2 - 0.012);
          const clampedX = clampVal(pt.x, -maxOffX, maxOffX);
          const zClamped = clampVal(pt.z, -rackD / 2 + foot.effD / 2 + 0.015, rackD / 2 - foot.effD / 2 - 0.015);
          const offsetZ = rackD / 2 - 0.14 - foot.baseD / 2 - zClamped;
          applyClampedIfFree('rack-roof', clampedX, zClamped, clampedX, offsetZ);
        } else if (curSurf === 'rack-bottom') {
          const botY = getInteriorBottomY() + 0.002;
          const pt = hitHorizPlane(clientX, clientY, botY);
          if (!pt) return;
          const frontZ = getFrontRailZ(store.rack.depthMm);
          const rearZ = getRearRailZ(store.rack.depthMm);
          const maxOffX = Math.max(0, rackW / 2 - foot.effW / 2 - 0.02);
          const clampedX = clampVal(pt.x, -maxOffX, maxOffX);
          const zClamped = clampVal(pt.z, rearZ + foot.effD / 2 + 0.01, frontZ - foot.effD / 2 - 0.01);
          const offsetZ = frontZ - foot.baseD / 2 - zClamped;
          applyClampedIfFree('rack-bottom', clampedX, zClamped, clampedX, offsetZ);
        } else if (curSurf === 'on-device' && dev.parentDeviceId) {
          const host = store.devices.find((d) => d.instanceId === dev.parentDeviceId);
          const hostTpl = host ? resolveDeviceTemplate(host) : null;
          if (!host || !hostTpl) return;
          const hostFoot = getDeviceFootprintMeters(hostTpl, host.rotationYDeg ?? 0);
          const hostCenter = getDeviceWorldCenter(host, hostTpl, store.rack, store.devices);
          const topY = hostCenter.y + hostFoot.heightM / 2 + 0.002;
          const pt = hitHorizPlane(clientX, clientY, topY);
          if (!pt) return;
          const maxOffX = Math.max(0, hostFoot.effW / 2 - foot.effW / 2 - 0.004);
          const offsetX = clampVal(pt.x - hostCenter.x, -maxOffX, maxOffX);
          const zClamped = clampVal(
            pt.z,
            hostCenter.z - hostFoot.effD / 2 + foot.effD / 2 + 0.004,
            hostCenter.z + hostFoot.effD / 2 - foot.effD / 2 - 0.004
          );
          const offsetZ = hostCenter.z + hostFoot.effD / 2 - foot.baseD / 2 - zClamped;
          applyClampedIfFree(
            'on-device',
            hostCenter.x + offsetX,
            zClamped,
            offsetX,
            offsetZ,
            dev.parentDeviceId
          );
        }
      };
    }

    const placeOnFreeSurface = (
      templateId: string,
      tpl: (typeof DEVICE_CATALOG_MAP)[string],
      kind: 'rack-roof' | 'rack-bottom' | 'on-device',
      offsetX: number,
      offsetZ: number,
      parentDeviceId?: string,
      hostLabel?: string
    ) => {
      const store = useRackStore.getState();
      if (typeof store.placeDeviceOnSurface === 'function') {
        store.placeDeviceOnSurface(templateId, kind, offsetX, offsetZ, { parentDeviceId });
        return;
      }
      const sameCount = store.devices.filter((d) => d.templateId === templateId).length + 1;
      const instId = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const newDev = {
        instanceId: instId,
        templateId,
        label: `${tpl.shortName} #${sameCount}`,
        startUnit: 1,
        mountSide: 'front' as const,
        surface: kind,
        ...(kind === 'on-device' && parentDeviceId ? { parentDeviceId } : {}),
        shelfOffsetX: Number(offsetX.toFixed(3)),
        shelfOffsetZ: Number(offsetZ.toFixed(3)),
      };
      if (checkPlacedDeviceSurfaceCollision(newDev, store.devices, store.rack)) {
        store.setToast('На этой части поверхности мешает соседнее устройство');
        return;
      }
      useRackStore.setState((s) => ({
        devices: [...s.devices, newDev],
        selectedDeviceId: instId,
        selectedCableId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        hoveredUnit: null,
        statusToast: `Установлено ${
          kind === 'rack-roof'
            ? 'на крышу шкафа'
            : kind === 'rack-bottom'
              ? 'на дно шкафа'
              : hostLabel
                ? `на «${hostLabel}»`
                : 'на устройство'
        }: ${tpl.shortName} #${sameCount}`,
      }));
    };

    onRegisterDragDrop({
      onDragOverPoint: (clientX, clientY, templateId) => {
        const store = useRackStore.getState();
        const tpl = DEVICE_CATALOG_MAP[templateId];
        if (!tpl) return;
        const foot = getDeviceFootprintMeters(tpl, 0);

        if (tpl.formFactor === 'shelf') {
          store.setHoveredUnit(null);
          const surf = pickFreeSurfaceHit(clientX, clientY, tpl);
          if (surf && surf.kind !== 'shelf') {
            const blocked = hasFreeSurfaceCollision(
              store.devices,
              store.rack,
              surf.kind,
              surf.x,
              surf.z,
              foot.effW,
              foot.effD,
              { parentDeviceId: surf.kind === 'on-device' ? surf.hostId : undefined }
            );
            onSurfaceDropHint?.({
              surface: surf.kind,
              blocked,
              label: blocked
                ? 'Мешает соседнее устройство'
                : surf.kind === 'rack-roof'
                  ? 'Крыша шкафа'
                  : surf.kind === 'rack-bottom'
                    ? 'Дно шкафа'
                    : `На «${surf.hostLabel}»`,
              y: surf.y,
              x: surf.x,
              z: surf.z,
              w: foot.baseW,
              d: foot.baseD,
            });
          } else {
            onSurfaceDropHint?.(null);
          }
          return;
        }

        // Allow 19" equipment to land on roof, bottom floor, or on top of a larger device when hovered directly
        const surf19 = pickSurfaceForRack19(clientX, clientY, tpl);
        if (surf19) {
          store.setHoveredUnit(null);
          const blocked = hasFreeSurfaceCollision(
            store.devices,
            store.rack,
            surf19.kind,
            surf19.x,
            surf19.z,
            foot.effW,
            foot.effD,
            { parentDeviceId: surf19.kind === 'on-device' ? surf19.hostId : undefined }
          );
          onSurfaceDropHint?.({
            surface: surf19.kind,
            blocked,
            label: blocked
              ? 'Мешает соседнее устройство'
              : surf19.kind === 'rack-roof'
                ? 'Крыша шкафа'
                : surf19.kind === 'rack-bottom'
                  ? 'Дно шкафа'
                  : `На «${surf19.hostLabel}»`,
            y: surf19.y,
            x: surf19.x,
            z: surf19.z,
            w: foot.baseW,
            d: foot.baseD,
          });
          return;
        }

        onSurfaceDropHint?.(null);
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
        onSurfaceDropHint?.(null);
        const store = useRackStore.getState();
        const tpl = DEVICE_CATALOG_MAP[templateId];
        if (!tpl) return;

        if (tpl.formFactor === 'shelf') {
          const surf = pickFreeSurfaceHit(clientX, clientY, tpl);
          if (surf?.kind === 'rack-roof' || surf?.kind === 'rack-bottom') {
            placeOnFreeSurface(templateId, tpl, surf.kind, surf.offsetX, surf.offsetZ);
            return;
          }
          if (surf?.kind === 'on-device') {
            placeOnFreeSurface(
              templateId,
              tpl,
              'on-device',
              surf.offsetX,
              surf.offsetZ,
              surf.hostId,
              surf.hostLabel
            );
            return;
          }
          if (surf?.kind === 'shelf') {
            const placed = store.placeDeviceOnShelf(
              templateId,
              surf.shelfId,
              surf.offsetX,
              surf.offsetZ
            );
            if (!placed) store.quickAddDevice(templateId);
            return;
          }
          store.quickAddDevice(templateId);
          return;
        }

        const surf19 = pickSurfaceForRack19(clientX, clientY, tpl);
        if (surf19) {
          placeOnFreeSurface(
            templateId,
            tpl,
            surf19.kind,
            surf19.offsetX,
            surf19.offsetZ,
            surf19.kind === 'on-device' ? surf19.hostId : undefined,
            surf19.kind === 'on-device' ? surf19.hostLabel : undefined
          );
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
      enabled={!controlsDisabled}
      mouseButtons={orbitButtons as unknown as OrbitControlsImpl['mouseButtons']}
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

/** Floorplan-style interactive 3D yaw rotation handle above any selected free-surface device */
const SelectedSurfaceRotateHandle: React.FC<{
  onStartRotateDrag: (
    deviceId: string,
    cx: number,
    cy: number,
    cz: number,
    mountSide: 'front' | 'rear'
  ) => void;
}> = ({ onStartRotateDrag }) => {
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const mode = useRackStore((s) => s.mode);
  const readOnly = useRackStore((s) => s.readOnly);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);

  if (mode !== 'build' || readOnly || !selectedDeviceId) return null;
  const dev = devices.find((d) => d.instanceId === selectedDeviceId);
  if (!dev) return null;
  const isFreeSurface = Boolean(
    dev.shelfId || (dev.surface && dev.surface !== 'rack' && dev.surface !== 'floor-side')
  );
  if (!isFreeSurface) return null;
  const tpl = resolveDeviceTemplate(dev);
  if (!tpl) return null;

  const center = getDeviceWorldCenter(dev, tpl, rack, devices);
  const foot = getDeviceFootprintMeters(tpl, 0);
  const rotDeg = Math.round(dev.rotationYDeg ?? 0);
  const totalYawRad = (((dev.mountSide === 'rear' ? 180 : 0) + rotDeg) * Math.PI) / 180;
  const handleY = center.y + foot.heightM / 2 + 0.014;
  const stemLen = foot.baseD / 2 + 0.085;
  const dirX = Math.sin(totalYawRad);
  const dirZ = Math.cos(totalYawRad);
  const hx = center.x + dirX * stemLen;
  const hz = center.z + dirZ * stemLen;

  return (
    <group name="selected-surface-rotate-handle">
      {/* Blue dashed-feel stem from device top center to rotation knob */}
      <mesh
        position={[center.x + dirX * (stemLen / 2), handleY, center.z + dirZ * (stemLen / 2)]}
        rotation={[0, totalYawRad, 0]}
      >
        <boxGeometry args={[0.004, 0.004, stemLen]} />
        <meshBasicMaterial color="#3b82f6" />
      </mesh>
      {/* Center pivot dot */}
      <mesh position={[center.x, handleY, center.z]}>
        <sphereGeometry args={[0.008, 12, 12]} />
        <meshBasicMaterial color="#3b82f6" />
      </mesh>
      {/* Draggable blue knob + white halo ring (matches 2D Floorplan rotation handle) */}
      <group
        position={[hx, handleY, hz]}
        onPointerOver={() => {
          document.body.style.cursor = 'grab';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto';
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onStartRotateDrag(dev.instanceId, center.x, center.y, center.z, dev.mountSide);
        }}
      >
        <mesh>
          <sphereGeometry args={[0.018, 18, 18]} />
          <meshStandardMaterial color="#2563eb" emissive="#1d4ed8" emissiveIntensity={0.45} roughness={0.3} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.021, 0.0035, 10, 24]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <Html position={[0, 0.036, 0]} center style={{ pointerEvents: 'none' }}>
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.86)',
              color: '#60a5fa',
              border: '1px solid rgba(59, 130, 246, 0.65)',
              fontSize: 10.5,
              fontWeight: 700,
              fontFamily: 'var(--font-mono, monospace)',
              padding: '1px 5px',
              borderRadius: 5,
              whiteSpace: 'nowrap',
            }}
          >
            {rotDeg}°
          </div>
        </Html>
      </group>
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

  // 3D Long-Press (220ms) drag for 19" units & free surfaces + Floorplan-style 3D yaw rotation handle
  const unitProjectRef = useRef<RackUnitProjectFn | null>(null);
  const surfaceMoveProjectRef = useRef<SurfaceMoveProjectFn | null>(null);
  const horizPlaneProjectRef = useRef<HorizPlaneProjectFn | null>(null);
  const rackToSurfaceHitRef = useRef<RackToSurfaceHitFn | null>(null);
  const marqueeSelectRef = useRef<MarqueeSelect3DFn | null>(null);
  const pendingRackSurfaceRef = useRef<ReturnType<RackToSurfaceHitFn>>(null);
  const [surfaceDropHint, setSurfaceDropHint] = useState<SurfaceDropHint | null>(null);
  const [grabLock, setGrabLock] = useState(false);
  const [holdRing, setHoldRing] = useState<{ x: number; y: number; label: string } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const marqueeDragRef = useRef<{ startX: number; startY: number; curX: number; curY: number; active: boolean } | null>(null);
  const rackMultiSelectedIds = useWorkspacePrefsStore((s) => s.rackMultiSelectedIds);
  const setRackMultiSelected = useWorkspacePrefsStore((s) => s.setRackMultiSelected);
  const setRackClipboard = useWorkspacePrefsStore((s) => s.setRackClipboard);
  const holdTimerRef = useRef<number | null>(null);
  const grabRef = useRef<{
    deviceId: string;
    isFreeSurface: boolean;
    mountSide: 'front' | 'rear';
    uHeight: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    active: boolean;
  } | null>(null);
  const rotateDragRef = useRef<{
    deviceId: string;
    cx: number;
    cy: number;
    cz: number;
    mountSide: 'front' | 'rear';
  } | null>(null);

  const pushHistoryOnce = () => {
    const st = useRackStore.getState();
    const snap = cloneSnapshot(st.rack, st.devices, st.cables);
    const nextPast = [...st.historyPast, snap].slice(-MAX_HISTORY);
    useRackStore.setState({ historyPast: nextPast, historyFuture: [] });
  };

  const cancelHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldRing(null);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      // 0. Active 3D Marquee box selection drag
      const mq = marqueeDragRef.current;
      if (mq) {
        mq.curX = e.clientX;
        mq.curY = e.clientY;
        if (!mq.active && Math.hypot(mq.curX - mq.startX, mq.curY - mq.startY) > 7) {
          mq.active = true;
          cancelHold();
          grabRef.current = null;
        }
        if (mq.active) {
          setMarqueeBox({
            left: Math.min(mq.startX, mq.curX),
            top: Math.min(mq.startY, mq.curY),
            width: Math.abs(mq.curX - mq.startX),
            height: Math.abs(mq.curY - mq.startY),
          });
        }
        return;
      }

      // 1. Active 3D yaw rotation handle drag (15° step, Shift = smooth 1°)
      const rd = rotateDragRef.current;
      if (rd && horizPlaneProjectRef.current) {
        const hit = horizPlaneProjectRef.current(e.clientX, e.clientY, rd.cy);
        if (!hit) return;
        const rawDeg =
          (Math.atan2(hit.x - rd.cx, hit.z - rd.cz) * 180) / Math.PI -
          (rd.mountSide === 'rear' ? 180 : 0);
        const snapped = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
        const norm = ((snapped % 360) + 360) % 360;
        const stNow = useRackStore.getState();
        const targetDev = stNow.devices.find((d) => d.instanceId === rd.deviceId);
        if (
          targetDev &&
          checkPlacedDeviceSurfaceCollision(
            { ...targetDev, rotationYDeg: norm },
            stNow.devices,
            stNow.rack
          )
        ) {
          return;
        }
        useRackStore.setState((s) => ({
          devices: s.devices.map((d) =>
            d.instanceId === rd.deviceId ? { ...d, rotationYDeg: norm } : d
          ),
        }));
        return;
      }

      // 2. Active 220ms long-press drag (free-surface live glide OR 19" unit / roof move)
      const g = grabRef.current;
      if (!g) return;
      g.curX = e.clientX;
      g.curY = e.clientY;
      // Moving mouse > 7px before 220ms completes cancels drag so 3D camera orbits freely
      if (!g.active) {
        if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 7) {
          cancelHold();
          grabRef.current = null;
        }
        return;
      }
      if (g.isFreeSurface) {
        surfaceMoveProjectRef.current?.(e.clientX, e.clientY, g.deviceId);
        return;
      }
      // 19" rackmount device: allow dragging onto roof / bottom / larger device OR across units
      const surfHit = rackToSurfaceHitRef.current?.(e.clientX, e.clientY, g.deviceId) ?? null;
      if (surfHit) {
        const stNow = useRackStore.getState();
        const blocked = hasFreeSurfaceCollision(
          stNow.devices,
          stNow.rack,
          surfHit.kind,
          surfHit.x,
          surfHit.z,
          surfHit.w,
          surfHit.d,
          { parentDeviceId: surfHit.parentDeviceId, excludeInstanceId: g.deviceId }
        );
        pendingRackSurfaceRef.current = blocked ? null : surfHit;
        stNow.setHoveredUnit(null);
        setSurfaceDropHint({
          surface: surfHit.kind,
          blocked,
          label: blocked ? 'Мешает соседнее устройство' : surfHit.label,
          x: surfHit.x,
          y: surfHit.y,
          z: surfHit.z,
          w: surfHit.w,
          d: surfHit.d,
        });
        return;
      }
      pendingRackSurfaceRef.current = null;
      setSurfaceDropHint(null);
      if (unitProjectRef.current) {
        const u = unitProjectRef.current(e.clientX, e.clientY, g.mountSide, g.uHeight);
        useRackStore.getState().setHoveredUnit(u);
      }
    };

    const onUp = () => {
      const mq = marqueeDragRef.current;
      if (mq) {
        marqueeDragRef.current = null;
        setMarqueeBox(null);
        if (mq.active && marqueeSelectRef.current) {
          const box = {
            left: Math.min(mq.startX, mq.curX),
            top: Math.min(mq.startY, mq.curY),
            right: Math.max(mq.startX, mq.curX),
            bottom: Math.max(mq.startY, mq.curY),
          };
          const hits = marqueeSelectRef.current(box);
          useWorkspacePrefsStore.getState().setRackMultiSelected(hits);
          const st = useRackStore.getState();
          st.selectDevice(hits[0] ?? null);
          if (hits.length > 0) {
            st.setToast(`Выделено рамкой устройств: ${hits.length}`);
          }
        }
      }
      if (rotateDragRef.current) {
        rotateDragRef.current = null;
        setGrabLock(false);
        document.body.style.cursor = 'auto';
        return;
      }
      const g = grabRef.current;
      if (!g) return;
      cancelHold();
      grabRef.current = null;
      setGrabLock(false);
      setSurfaceDropHint(null);
      document.body.style.cursor = 'auto';
      if (g.active) {
        const st = useRackStore.getState();
        if (g.isFreeSurface) {
          st.startMovingDevice(null);
          return;
        }
        const pendingSurf = pendingRackSurfaceRef.current;
        pendingRackSurfaceRef.current = null;
        if (pendingSurf) {
          st.setHoveredUnit(null);
          st.startMovingDevice(null);
          st.setDeviceSurface(g.deviceId, pendingSurf.kind, {
            parentDeviceId: pendingSurf.parentDeviceId,
            offsetX: pendingSurf.offsetX,
            offsetZ: pendingSurf.offsetZ,
          });
          return;
        }
        const targetUnit = st.hoveredUnit;
        st.setHoveredUnit(null);
        if (targetUnit !== null) {
          st.moveDevice(g.deviceId, targetUnit, g.mountSide);
        } else {
          st.startMovingDevice(null);
        }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (grabRef.current || rotateDragRef.current)) {
        cancelHold();
        grabRef.current = null;
        rotateDragRef.current = null;
        pendingRackSurfaceRef.current = null;
        setGrabLock(false);
        setSurfaceDropHint(null);
        document.body.style.cursor = 'auto';
        const st = useRackStore.getState();
        st.setHoveredUnit(null);
        st.startMovingDevice(null);
        return;
      }
      // Customizable Rotate Hotkey (default R): rotate selected or dragged free-surface device by +90°
      if (matchesHotkey(e, 'rotate90')) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const st = useRackStore.getState();
        if (st.readOnly || st.mode !== 'build') return;
        const targetId = grabRef.current?.deviceId ?? st.selectedDeviceId;
        if (!targetId) return;
        const dev = st.devices.find((d) => d.instanceId === targetId);
        if (!dev) return;
        const isFree = Boolean(
          dev.shelfId || (dev.surface && dev.surface !== 'rack' && dev.surface !== 'floor-side')
        );
        if (!isFree) return;
        e.preventDefault();
        const nextDeg = ((Math.round(dev.rotationYDeg ?? 0) + 90) % 360 + 360) % 360;
        if (
          checkPlacedDeviceSurfaceCollision({ ...dev, rotationYDeg: nextDeg }, st.devices, st.rack)
        ) {
          st.setToast('Поворот невозможен — мешает соседнее устройство');
          return;
        }
        if (!grabRef.current) pushHistoryOnce();
        useRackStore.setState((s) => ({
          devices: s.devices.map((d) =>
            d.instanceId === targetId ? { ...d, rotationYDeg: nextDeg } : d
          ),
          statusToast: `Поворот «${dev.label}»: ${nextDeg}°`,
        }));
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelHold();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleStartRotateDrag = (
    deviceId: string,
    cx: number,
    cy: number,
    cz: number,
    mountSide: 'front' | 'rear'
  ) => {
    pushHistoryOnce();
    rotateDragRef.current = { deviceId, cx, cy, cz, mountSide };
    setGrabLock(true);
    document.body.style.cursor = 'grabbing';
  };

  const handleStartLongPressDrag = (
    deviceId: string,
    label: string,
    clientX: number,
    clientY: number
  ) => {
    const st = useRackStore.getState();
    if (st.readOnly || st.movingDeviceId || st.placingTemplateId) return;
    const dev = st.devices.find((d) => d.instanceId === deviceId);
    const tpl = dev ? resolveDeviceTemplate(dev) : null;
    if (!dev || !tpl) return;

    const isFreeSurface = Boolean(
      dev.shelfId || (dev.surface && dev.surface !== 'rack' && dev.surface !== 'floor-side')
    );

    cancelHold();
    grabRef.current = {
      deviceId,
      isFreeSurface,
      mountSide: dev.mountSide,
      uHeight: tpl.uHeight,
      startX: clientX,
      startY: clientY,
      curX: clientX,
      curY: clientY,
      active: false,
    };
    setHoldRing({ x: clientX, y: clientY, label });
    holdTimerRef.current = window.setTimeout(() => {
      const g = grabRef.current;
      if (!g || g.deviceId !== deviceId) return;
      g.active = true;
      setHoldRing(null);
      setGrabLock(true);
      document.body.style.cursor = 'grabbing';
      const live = useRackStore.getState();
      if (g.isFreeSurface) {
        pushHistoryOnce();
        live.selectDevice(deviceId);
        surfaceMoveProjectRef.current?.(g.curX, g.curY, deviceId);
      } else {
        live.startMovingDevice(deviceId);
        if (unitProjectRef.current) {
          const u = unitProjectRef.current(g.curX, g.curY, g.mountSide, g.uHeight);
          live.setHoveredUnit(u);
        }
      }
    }, LONG_PRESS_DRAG_MS);
  };

  return (
    <div
      style={{ position: 'relative', width: '100%', height: '100%' }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement | null)?.tagName !== 'CANVAS') return;
        const mCfg = useWorkspacePrefsStore.getState().mouseConfig;
        if (
          !rotateDragRef.current &&
          shouldStartMarquee3D(e, mCfg)
        ) {
          marqueeDragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            curX: e.clientX,
            curY: e.clientY,
            active: false,
          };
        }
      }}
    >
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
        if (marqueeDragRef.current?.active) return;
        setRackMultiSelected([]);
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
          <DeviceMesh
            key={dev.instanceId}
            device={dev}
            onStartLongPressDrag={handleStartLongPressDrag}
          />
        ))}
      </group>

      <CableBundle />

      <IncomingTrunkBundle />

      <ThermalOverlay />

      <DeviceStickyNotesOverlay />

      <SelectedSurfaceRotateHandle onStartRotateDrag={handleStartRotateDrag} />

      {/* Live 3D Roof / Cabinet Bottom Floor / On-Device Drop Highlight */}
      {surfaceDropHint && (
        <group
          position={[surfaceDropHint.x, surfaceDropHint.y + 0.016, surfaceDropHint.z]}
          rotation={[0, surfaceDropHint.rotYRad ?? 0, 0]}
        >
          <mesh>
            <boxGeometry args={[surfaceDropHint.w, 0.028, surfaceDropHint.d]} />
            <meshStandardMaterial
              color={surfaceDropHint.blocked ? '#ef4444' : '#10b981'}
              emissive={surfaceDropHint.blocked ? '#b91c1c' : '#059669'}
              emissiveIntensity={0.6}
              transparent
              opacity={0.48}
              depthWrite={false}
            />
          </mesh>
          <Html position={[0, 0.04, 0]} center style={{ pointerEvents: 'none' }}>
            <div
              style={{
                background: surfaceDropHint.blocked ? '#dc2626' : '#059669',
                color: '#fff',
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 6,
                whiteSpace: 'nowrap',
              }}
            >
              {surfaceDropHint.label ??
                (surfaceDropHint.surface === 'rack-roof' ? 'Крыша шкафа' : 'Дно шкафа')}
            </div>
          </Html>
        </group>
      )}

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
        controlsDisabled={grabLock}
        unitProjectRef={unitProjectRef}
        surfaceMoveProjectRef={surfaceMoveProjectRef}
        horizPlaneProjectRef={horizPlaneProjectRef}
        rackToSurfaceHitRef={rackToSurfaceHitRef}
        marqueeSelectRef={marqueeSelectRef}
        onSurfaceDropHint={setSurfaceDropHint}
      />

      {/* Blender-style interactive 3D orientation gizmo in top-right corner */}
      <GizmoHelper alignment="top-right" margin={[54, 54]}>
        <GizmoViewport
          axisColors={['#f43f5e', '#84cc16', '#3b82f6']}
          labelColor="#ffffff"
        />
      </GizmoHelper>
    </Canvas>
    {marqueeBox && (
      <div
        className="marquee-select-box"
        style={{
          left: marqueeBox.left,
          top: marqueeBox.top,
          width: marqueeBox.width,
          height: marqueeBox.height,
        }}
      />
    )}
    {rackMultiSelectedIds.length > 1 && (
      <div className="marquee-count-pill">
        <span>Выделено: {rackMultiSelectedIds.length}</span>
        <button
          type="button"
          className="ws-ctx-promote-btn active"
          onClick={() => {
            setRackClipboard(rackMultiSelectedIds);
            useRackStore.getState().setToast(`Скопировано устройств: ${rackMultiSelectedIds.length}`);
          }}
        >
          Копировать
        </button>
        <button
          type="button"
          className="ws-ctx-promote-btn"
          style={{ color: '#f87171', borderColor: 'rgba(239,68,68,0.5)' }}
          onClick={() => {
            const st = useRackStore.getState();
            for (const id of rackMultiSelectedIds) st.removeDevice(id);
            setRackMultiSelected([]);
          }}
        >
          Удалить
        </button>
        <button
          type="button"
          className="ws-ctx-promote-btn"
          onClick={() => setRackMultiSelected([])}
        >
          ×
        </button>
      </div>
    )}
    {holdRing && <LongPressRing x={holdRing.x} y={holdRing.y} label={holdRing.label} />}
    </div>
  );
};
