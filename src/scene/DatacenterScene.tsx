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
} from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { resolveDeviceTemplate } from '../data/catalog';
import { isLightHexColor, resolveCanvasBgColor, useRackStore } from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import { DatacenterRackEntry, InterRackCable } from '../types/rack';
import { useOrbitMouseButtons } from '../utils/mouseControls';
import {
  buildInterRackCableCurve,
  computeDatacenterLayout,
  DatacenterLayoutGeometry,
  RackWorldPlacement,
} from '../utils/datacenterGeometry';
import {
  CHASSIS_WIDTH,
  computeRackStats,
  FRAME_THICKNESS,
  getFrontRailZ,
  getInteriorBottomY,
  getRearRailZ,
  getUnitCenterY,
  PLINTH_HEIGHT,
  U_HEIGHT,
} from '../utils/geometry';
import { computeRackThermalAnalysis } from '../utils/thermal';
import { getPowderCoatBumpTexture } from '../utils/textures';

import type { ScreenshotCaptureFn } from './RackScene';

export type DcCameraPreset = 'iso' | 'top' | 'aisle' | 'side';

/** Lightweight LOD 3D cabinet inside the Datacenter Hall (fast 60 FPS even with 10 racks) */
const DatacenterCabinetUnit: React.FC<{
  entry: DatacenterRackEntry;
  placement: RackWorldPlacement;
  isActive: boolean;
  isLinkSource: boolean;
  thermalMode: boolean;
  showNotes: boolean;
  effectiveAmbientC: number;
  roofFansEnabled: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onContextMenu: (x: number, y: number) => void;
}> = React.memo(
  ({
    entry,
    placement,
    isActive,
    isLinkSource,
    thermalMode,
    showNotes,
    effectiveAmbientC,
    roofFansEnabled,
    onSelect,
    onEdit,
    onContextMenu,
  }) => {
    const [hovered, setHovered] = useState(false);
    const rmbDownRef = useRef<{ x: number; y: number } | null>(null);
    const powderBump = useMemo(() => getPowderCoatBumpTexture(), []);

    const handlePointerDown = (e: { button: number; clientX: number; clientY: number }) => {
      if (e.button === 2) {
        rmbDownRef.current = { x: e.clientX, y: e.clientY };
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
      if (dist <= 6) {
        e.stopPropagation();
        e.nativeEvent.preventDefault();
        onContextMenu(e.nativeEvent.clientX, e.nativeEvent.clientY);
      }
    };

    const noteText = showNotes && entry.notes?.trim() ? entry.notes.trim() : null;
    const noteColor = entry.noteColor ?? 'amber';

    const { rack, devices } = entry;
    const isCooler = entry.unitKind === 'inrow-cooler';
    const isRollingUps = entry.unitKind === 'rolling-ups';
    const w = placement.widthM;
    const d = placement.depthM;
    const h = placement.heightM;
    const interiorH = rack.units * U_HEIGHT;
    const interiorBottom = getInteriorBottomY();
    const interiorCenterY = interiorBottom + interiorH / 2;
    const frontRailZ = getFrontRailZ(rack.depthMm);
    const rearRailZ = getRearRailZ(rack.depthMm);

    const stats = useMemo(
      () => computeRackStats(devices, resolveDeviceTemplate),
      [devices]
    );

    const thermal = useMemo(() => {
      if (!thermalMode || isCooler || isRollingUps) return null;
      return computeRackThermalAnalysis(rack, devices, effectiveAmbientC, roofFansEnabled);
    }, [thermalMode, isCooler, isRollingUps, rack, devices, effectiveAmbientC, roofFansEnabled]);

    const { frameColor, panelColor, trimColor } = useMemo(() => {
      const base = new THREE.Color(rack.color || '#262b33');
      return {
        frameColor: `#${base.getHexString()}`,
        panelColor: `#${base.clone().multiplyScalar(0.92).getHexString()}`,
        trimColor: `#${base.clone().multiplyScalar(0.68).getHexString()}`,
      };
    }, [rack.color]);

    // === Special Unit 1: InRow / CRAC Precision Cooler Cabinet ===
    if (isCooler) {
      return (
        <group
          position={[placement.x, 0, placement.z]}
          rotation={[0, placement.rotationY, 0]}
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
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          {/* Precision AC steel body */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial
              color="#1e293b"
              roughness={0.44}
              metalness={0.38}
              bumpMap={powderBump}
              bumpScale={0.001}
            />
          </mesh>
          {/* Blue cold-supply front accent strip & top controller LCD */}
          <mesh position={[0, h - 0.14, d / 2 + 0.004]}>
            <boxGeometry args={[w * 0.62, 0.11, 0.006]} />
            <meshStandardMaterial color="#0b1220" roughness={0.25} />
          </mesh>
          <mesh position={[0, h - 0.14, d / 2 + 0.008]}>
            <planeGeometry args={[w * 0.46, 0.07]} />
            <meshBasicMaterial color="#38bdf8" />
          </mesh>
          {/* 5 Horizontal Cold-Air Discharge Louver Banks */}
          {Array.from({ length: 6 }, (_, idx) => (
            <mesh key={`louv-${idx}`} position={[0, 0.28 + idx * 0.26, d / 2 + 0.004]}>
              <boxGeometry args={[w - 0.09, 0.16, 0.008]} />
              <meshStandardMaterial color="#0f172a" roughness={0.62} metalness={0.45} />
            </mesh>
          ))}
          {/* Glowing vertical cyan airflow indicators */}
          {[-w / 2 + 0.025, w / 2 - 0.025].map((lx, i) => (
            <mesh key={`cl-${i}`} position={[lx, h / 2, d / 2 + 0.005]}>
              <boxGeometry args={[0.008, h - 0.18, 0.004]} />
              <meshStandardMaterial
                color="#38bdf8"
                emissive="#0ea5e9"
                emissiveIntensity={thermalMode ? 1.2 : 0.5}
              />
            </mesh>
          ))}
          {(isActive || hovered) && (
            <mesh position={[0, h / 2, 0]}>
              <boxGeometry args={[w + 0.03, h + 0.03, d + 0.03]} />
              <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.85} />
            </mesh>
          )}
          <Html position={[0, h + 0.12, 0]} center zIndexRange={[20, 1]} style={{ pointerEvents: 'none' }}>
            <div className="dc-rack-tag-stack">
              <div className={`dc-rack-tag ${isActive ? 'active' : ''}`} style={{ borderColor: '#38bdf8' }}>
                <strong>{entry.code} (InRow)</strong>
                <span>Холод: {entry.coolingKw ?? 12} кВт</span>
              </div>
              {noteText && (
                <div className={`dc-sticky-pill sticky-color-${noteColor}`}>
                  {noteText}
                </div>
              )}
            </div>
          </Html>
        </group>
      );
    }

    // === Special Unit 2: Heavy Floor-Standing Rolling UPS Cabinet on 4 Swivel Wheels ===
    if (isRollingUps) {
      const wheelR = 0.034;
      const bodyH = Math.max(1.15, h - 0.12);
      const bodyY = wheelR * 2 + bodyH / 2;
      const wx = w / 2 - 0.07;
      const wz = d / 2 - 0.09;
      return (
        <group
          position={[placement.x, 0, placement.z]}
          rotation={[0, placement.rotationY, 0]}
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
          onPointerDown={handlePointerDown}
          onContextMenu={handleContextMenu}
        >
          {/* Main heavy industrial rolling UPS cabinet */}
          <mesh position={[0, bodyY, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, bodyH, d]} />
            <meshStandardMaterial
              color="#1f2530"
              roughness={0.44}
              metalness={0.36}
              bumpMap={powderBump}
              bumpScale={0.001}
            />
          </mesh>
          {/* Front upper status LCD & mimic diagram */}
          <mesh position={[0, bodyY + bodyH * 0.34, d / 2 + 0.005]}>
            <boxGeometry args={[w * 0.65, 0.14, 0.008]} />
            <meshStandardMaterial color="#0b1220" roughness={0.22} />
          </mesh>
          <mesh position={[0, bodyY + bodyH * 0.34, d / 2 + 0.01]}>
            <planeGeometry args={[w * 0.48, 0.085]} />
            <meshBasicMaterial color="#22c55e" />
          </mesh>
          {/* Battery module drawers */}
          {[0.08, -0.14, -0.34].map((ry, i) => (
            <mesh key={`bat-${i}`} position={[0, bodyY + bodyH * ry, d / 2 + 0.004]}>
              <boxGeometry args={[w - 0.07, bodyH * 0.17, 0.008]} />
              <meshStandardMaterial color="#2c3545" roughness={0.48} metalness={0.32} />
            </mesh>
          ))}
          {/* Green status accent stripe */}
          <mesh position={[-w / 2 + 0.024, bodyY, d / 2 + 0.006]}>
            <boxGeometry args={[0.01, bodyH - 0.16, 0.005]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.6} />
          </mesh>
          {/* 4 Industrial Heavy-Duty Swivel Caster Wheels */}
          {[
            [-wx, -wz],
            [wx, -wz],
            [-wx, wz],
            [wx, wz],
          ].map(([cx, cz], idx) => (
            <group key={`dc-wheel-${idx}`} position={[cx, wheelR, cz]}>
              <mesh position={[0, wheelR * 0.72, 0]}>
                <boxGeometry args={[0.044, 0.036, 0.052]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.85} />
              </mesh>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[wheelR, wheelR, 0.028, 16]} />
                <meshStandardMaterial color="#0f141c" roughness={0.82} />
              </mesh>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[wheelR * 0.42, wheelR * 0.42, 0.032, 10]} />
                <meshStandardMaterial color="#f59e0b" roughness={0.35} metalness={0.75} />
              </mesh>
            </group>
          ))}
          {(isActive || hovered || isLinkSource) && (
            <mesh position={[0, bodyY, 0]}>
              <boxGeometry args={[w + 0.03, bodyH + 0.03, d + 0.03]} />
              <meshBasicMaterial
                color={isLinkSource ? '#f59e0b' : '#22c55e'}
                wireframe
                transparent
                opacity={0.85}
              />
            </mesh>
          )}
          <Html position={[0, bodyY + bodyH / 2 + 0.12, 0]} center zIndexRange={[20, 1]} style={{ pointerEvents: 'none' }}>
            <div className="dc-rack-tag-stack">
              <div className={`dc-rack-tag ${isActive ? 'active' : ''}`} style={{ borderColor: '#22c55e' }}>
                <strong>{entry.code} (ИБП)</strong>
                <span>{((entry.upsRatedVa ?? 10000) / 1000).toFixed(0)} кВА · На колёсах</span>
              </div>
              {noteText && (
                <div className={`dc-sticky-pill sticky-color-${noteColor}`}>
                  {noteText}
                </div>
              )}
            </div>
          </Html>
        </group>
      );
    }

    const postX = w / 2 - 0.022;
    const postZ = d / 2 - 0.022;

    return (
      <group
        position={[placement.x, 0, placement.z]}
        rotation={[0, placement.rotationY, 0]}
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
        onDoubleClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
        onPointerDown={handlePointerDown}
        onContextMenu={handleContextMenu}
      >
        {/* Plinth base */}
        <mesh position={[0, PLINTH_HEIGHT / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w - 0.012, PLINTH_HEIGHT, d - 0.012]} />
          <meshStandardMaterial color={trimColor} roughness={0.55} metalness={0.28} />
        </mesh>

        {/* Bottom & Top frame plates */}
        <mesh position={[0, PLINTH_HEIGHT + FRAME_THICKNESS / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, FRAME_THICKNESS, d]} />
          <meshStandardMaterial
            color={frameColor}
            roughness={0.5}
            metalness={0.28}
            bumpMap={powderBump}
            bumpScale={0.001}
          />
        </mesh>
        <mesh position={[0, h - FRAME_THICKNESS / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, FRAME_THICKNESS, d]} />
          <meshStandardMaterial
            color={frameColor}
            roughness={0.5}
            metalness={0.28}
            bumpMap={powderBump}
            bumpScale={0.001}
          />
        </mesh>

        {/* 4 Corner vertical posts */}
        {[
          [-postX, -postZ],
          [postX, -postZ],
          [-postX, postZ],
          [postX, postZ],
        ].map(([px, pz], idx) => (
          <mesh key={`p-${idx}`} position={[px, interiorCenterY, pz]} castShadow>
            <boxGeometry args={[0.044, interiorH, 0.044]} />
            <meshStandardMaterial color={frameColor} roughness={0.48} metalness={0.3} />
          </mesh>
        ))}

        {/* Side panels */}
        {rack.showSidePanels &&
          [-1, 1].map((side) => (
            <mesh
              key={`side-${side}`}
              position={[side * (w / 2 - 0.005), interiorCenterY, 0]}
              castShadow={!thermalMode}
              receiveShadow
            >
              <boxGeometry args={[0.008, interiorH, d - 0.088]} />
              <meshStandardMaterial
                color={panelColor}
                roughness={0.52}
                metalness={0.25}
                transparent={thermalMode}
                opacity={thermalMode ? 0.28 : 1}
                depthWrite={!thermalMode}
              />
            </mesh>
          ))}

        {/* Semi-transparent front mesh/glass door silhouette so installed gear is clearly visible */}
        {rack.frontDoorType !== 'none' && (
          <mesh position={[0, interiorCenterY, d / 2 - 0.006]}>
            <boxGeometry args={[w - 0.08, interiorH - 0.04, 0.008]} />
            <meshStandardMaterial
              color={rack.frontDoorType === 'glass' ? '#93c5fd' : frameColor}
              transparent
              opacity={rack.frontDoorType === 'solid' && !thermalMode ? 0.85 : 0.2}
              roughness={rack.frontDoorType === 'glass' ? 0.1 : 0.55}
              metalness={0.3}
              depthWrite={false}
            />
          </mesh>
        )}

        {/* Roof brush cable entry grommets (front data & rear power) */}
        <mesh position={[-0.14, h + 0.003, d * 0.22]}>
          <boxGeometry args={[0.16, 0.006, 0.055]} />
          <meshStandardMaterial color="#0f172a" roughness={0.8} />
        </mesh>
        <mesh position={[0.14, h + 0.003, -d * 0.24]}>
          <boxGeometry args={[0.16, 0.006, 0.055]} />
          <meshStandardMaterial color="#0f172a" roughness={0.8} />
        </mesh>

        {/* Installed devices (clean LOD chassis blocks + accent strips + status LEDs) */}
        {devices.map((dev) => {
          const tpl = resolveDeviceTemplate(dev);
          if (!tpl || dev.shelfId) return null;
          const uH = tpl.uHeight * U_HEIGHT - 0.0025;
          const devDepth = Math.min(d - 0.14, tpl.depthMm / 1000);
          const cy = getUnitCenterY(dev.startUnit, tpl.uHeight);
          const isRear = dev.mountSide === 'rear';
          const cz = isRear ? rearRailZ + devDepth / 2 : frontRailZ - devDepth / 2;
          const faceZ = isRear ? rearRailZ - 0.001 : frontRailZ + 0.001;
          const devTherm = thermal?.devices[dev.instanceId];

          return (
            <group key={dev.instanceId} position={[0, cy, 0]}>
              <mesh position={[0, 0, cz]}>
                <boxGeometry args={[CHASSIS_WIDTH, uH, devDepth]} />
                <meshStandardMaterial
                  color={devTherm ? devTherm.color : tpl.chassisColor}
                  roughness={0.46}
                  metalness={0.32}
                  emissive={devTherm && devTherm.heatW > 0 ? devTherm.color : '#000000'}
                  emissiveIntensity={devTherm && devTherm.heatW > 0 ? 0.35 : 0}
                />
              </mesh>
              {/* Front/Rear faceplate accent bar & status LED */}
              <mesh position={[0, 0, faceZ]}>
                <boxGeometry args={[CHASSIS_WIDTH + 0.02, uH * 0.92, 0.004]} />
                <meshStandardMaterial
                  color={devTherm ? devTherm.color : tpl.faceplateColor}
                  roughness={0.4}
                  metalness={0.35}
                />
              </mesh>
              {tpl.powerW > 0 && !thermalMode && (
                <mesh position={[-CHASSIS_WIDTH / 2 + 0.014, 0, faceZ + (isRear ? -0.003 : 0.003)]}>
                  <boxGeometry args={[0.006, uH * 0.45, 0.002]} />
                  <meshBasicMaterial color={tpl.accentColor} />
                </mesh>
              )}
            </group>
          );
        })}

        {/* Volumetric thermal tint inside cabinet when Thermal Heatmap is active */}
        {thermalMode && thermal && (
          <mesh position={[0, interiorCenterY, 0]}>
            <boxGeometry args={[w - 0.06, interiorH, d - 0.1]} />
            <meshBasicMaterial
              color={thermal.units[Math.min(thermal.units.length - 1, thermal.hotspotUnit - 1)]?.color ?? '#22c55e'}
              transparent
              opacity={0.18}
              depthWrite={false}
            />
          </mesh>
        )}

        {/* Active / Hover / Link-Source Highlight Outline */}
        {(isActive || hovered || isLinkSource) && (
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[w + 0.03, h + 0.03, d + 0.03]} />
            <meshBasicMaterial
              color={isLinkSource ? '#f59e0b' : isActive ? '#3b82f6' : '#38bdf8'}
              wireframe
              transparent
              opacity={isLinkSource || isActive ? 0.9 : 0.45}
            />
          </mesh>
        )}

        {/* Overhead Rack Code + Power / Thermal Floating Tag */}
        <Html position={[0, h + 0.12, 0]} center zIndexRange={[20, 1]} style={{ pointerEvents: 'none' }}>
          <div className="dc-rack-tag-stack">
            <div
              className={`dc-rack-tag ${isActive ? 'active' : ''} ${thermal ? `thermal-${thermal.status}` : ''}`}
            >
              <strong>{entry.code}</strong>
              <span>
                {thermal
                  ? `${thermal.tMaxC.toFixed(1)}°C · ${(thermal.totalHeatW / 1000).toFixed(1)} кВт`
                  : `${stats.frontUsedU}/${rack.units}U · ${(stats.totalPowerW / 1000).toFixed(1)} кВт`}
              </span>
            </div>
            {noteText && (
              <div className={`dc-sticky-pill sticky-color-${noteColor}`}>
                {noteText}
              </div>
            )}
          </div>
        </Html>
      </group>
    );
  }
);

/** Overhead two-tier datacenter cable ladder trays (Data/Fiber + Power 220V + Cross-Aisle Bridges) */
const OverheadCableTrays: React.FC<{ layout: DatacenterLayoutGeometry }> = React.memo(
  ({ layout }) => {
    const spanX = Math.max(0.8, layout.maxX - layout.minX + 0.16);
    const centerX = (layout.minX + layout.maxX) / 2;
    const trayW = 0.22;

    const renderLadderRunX = (z: number, y: number, color: string, keyPrefix: string) => {
      const rungCount = Math.max(3, Math.floor(spanX / 0.22));
      return (
        <group key={keyPrefix} position={[centerX, y, z]}>
          {/* Twin side rails */}
          {[-trayW / 2, trayW / 2].map((rz, i) => (
            <mesh key={`rail-${i}`} position={[0, 0, rz]}>
              <boxGeometry args={[spanX, 0.032, 0.012]} />
              <meshStandardMaterial color={color} roughness={0.38} metalness={0.72} />
            </mesh>
          ))}
          {/* Transverse ladder rungs */}
          {Array.from({ length: rungCount }, (_, i) => {
            const rx = -spanX / 2 + ((i + 0.5) / rungCount) * spanX;
            return (
              <mesh key={`rung-${i}`} position={[rx, -0.01, 0]}>
                <boxGeometry args={[0.014, 0.008, trayW]} />
                <meshStandardMaterial color={color} roughness={0.42} metalness={0.68} />
              </mesh>
            );
          })}
        </group>
      );
    };

    const renderBridgeZ = (x: number, z1: number, z2: number, y: number, color: string, key: string) => {
      const lenZ = Math.abs(z2 - z1);
      const midZ = (z1 + z2) / 2;
      const rungCount = Math.max(3, Math.floor(lenZ / 0.22));
      return (
        <group key={key} position={[x, y, midZ]}>
          {[-0.09, 0.09].map((rx, i) => (
            <mesh key={`br-${i}`} position={[rx, 0, 0]}>
              <boxGeometry args={[0.012, 0.03, lenZ]} />
              <meshStandardMaterial color={color} roughness={0.38} metalness={0.72} />
            </mesh>
          ))}
          {Array.from({ length: rungCount }, (_, i) => {
            const rz = -lenZ / 2 + ((i + 0.5) / rungCount) * lenZ;
            return (
              <mesh key={`bg-${i}`} position={[0, -0.01, rz]}>
                <boxGeometry args={[0.18, 0.008, 0.014]} />
                <meshStandardMaterial color={color} roughness={0.42} metalness={0.68} />
              </mesh>
            );
          })}
        </group>
      );
    };

    return (
      <group name="overhead-cable-trays">
        {/* Row A: Data/Fiber tray (front, galvanized steel) + Power tray (rear, amber-dark steel) */}
        {renderLadderRunX(layout.rowADataTrayZ, layout.dataTrayY, '#94a3b8', 'rowA-data')}
        {renderLadderRunX(layout.rowAPowerTrayZ, layout.powerTrayY, '#475569', 'rowA-power')}

        {/* Row B trays */}
        {layout.hasRowB && (
          <>
            {renderLadderRunX(layout.rowBDataTrayZ, layout.dataTrayY, '#94a3b8', 'rowB-data')}
            {renderLadderRunX(layout.rowBPowerTrayZ, layout.powerTrayY, '#475569', 'rowB-power')}

            {/* Cross-aisle overhead bridges connecting Row A <-> Row B */}
            {layout.bridgeXs.map((bx, idx) => (
              <React.Fragment key={`bridge-${idx}`}>
                {renderBridgeZ(
                  bx,
                  layout.rowADataTrayZ,
                  layout.rowBDataTrayZ,
                  layout.dataTrayY,
                  '#94a3b8',
                  `br-data-${idx}`
                )}
                {renderBridgeZ(
                  bx,
                  layout.rowAPowerTrayZ,
                  layout.rowBPowerTrayZ,
                  layout.powerTrayY,
                  '#475569',
                  `br-pwr-${idx}`
                )}
              </React.Fragment>
            ))}
          </>
        )}

        {/* Vertical standoff support posts from each cabinet roof up to the trays */}
        {layout.placementList.map((p) => {
          const zData = p.row === 'A' ? layout.rowADataTrayZ : layout.rowBDataTrayZ;
          const zPower = p.row === 'A' ? layout.rowAPowerTrayZ : layout.rowBPowerTrayZ;
          const hData = Math.max(0.05, layout.dataTrayY - p.heightM);
          const hPower = Math.max(0.05, layout.powerTrayY - p.heightM);
          return (
            <group key={`standoff-${p.rackId}`}>
              {[-0.24, 0.24].map((ox, i) => (
                <React.Fragment key={`st-${i}`}>
                  <mesh position={[p.x + ox, p.heightM + hData / 2, zData]}>
                    <boxGeometry args={[0.016, hData, 0.016]} />
                    <meshStandardMaterial color="#64748b" roughness={0.45} metalness={0.65} />
                  </mesh>
                  <mesh position={[p.x + ox, p.heightM + hPower / 2, zPower]}>
                    <boxGeometry args={[0.016, hPower, 0.016]} />
                    <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.65} />
                  </mesh>
                </React.Fragment>
              ))}
            </group>
          );
        })}
      </group>
    );
  }
);

/** Single 3D Inter-Rack Trunk Cable routed over the overhead ladder trays */
const InterRackCableMesh: React.FC<{
  link: InterRackCable;
  layout: DatacenterLayoutGeometry;
  laneIndex: number;
  isSelected: boolean;
  onSelect: () => void;
}> = React.memo(({ link, layout, laneIndex, isSelected, onSelect }) => {
  const [hovered, setHovered] = useState(false);

  const tubeGeo = useMemo(() => {
    const curve = buildInterRackCableCurve(link, layout, laneIndex);
    if (!curve) return null;
    const radius = link.type === 'power' ? 0.0085 : link.type === 'fiber' ? 0.0055 : 0.0068;
    return new THREE.TubeGeometry(curve, 44, radius, 6, false);
  }, [link, layout, laneIndex]);

  useEffect(() => {
    return () => {
      tubeGeo?.dispose();
    };
  }, [tubeGeo]);

  if (!tubeGeo) return null;

  return (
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
        onSelect();
      }}
    >
      <meshStandardMaterial
        color={link.color}
        roughness={0.34}
        metalness={0.12}
        emissive={isSelected || hovered ? link.color : '#000000'}
        emissiveIntensity={isSelected ? 0.75 : hovered ? 0.45 : 0}
      />
    </mesh>
  );
});

/** Raised datacenter floor + Cold/Hot aisle thermal indicators */
const RaisedFloorAndAisles: React.FC<{
  layout: DatacenterLayoutGeometry;
  aisleWidthM: number;
  showRaisedFloor: boolean;
  thermalMode: boolean;
  isLight: boolean;
}> = ({ layout, aisleWidthM, showRaisedFloor, thermalMode, isLight }) => {
  const spanX = Math.max(1.6, layout.maxX - layout.minX + 0.8);
  const centerX = (layout.minX + layout.maxX) / 2;

  return (
    <group name="dc-floor-and-aisles">
      {showRaisedFloor && (
        <mesh position={[centerX, -0.02, 0]} receiveShadow>
          <boxGeometry args={[layout.hallWidthM, 0.04, layout.hallDepthM]} />
          <meshStandardMaterial
            color={isLight ? '#e2e8f0' : '#181e28'}
            roughness={0.75}
            metalness={0.1}
          />
        </mesh>
      )}

      {/* Perforated cold-aisle floor tiles between Row A and Row B */}
      {layout.hasRowB && (
        <mesh position={[centerX, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[spanX, aisleWidthM - 0.1]} />
          <meshBasicMaterial
            color={thermalMode ? '#0ea5e9' : isLight ? '#bae6fd' : '#1e3a5f'}
            transparent
            opacity={thermalMode ? 0.36 : 0.22}
          />
        </mesh>
      )}

      {/* Hot aisle rear strips in thermal mode */}
      {thermalMode && (
        <>
          <mesh
            position={[centerX, 0.003, layout.rowAZ - 0.92]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[spanX, 0.72]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.28} />
          </mesh>
          {layout.hasRowB && (
            <mesh
              position={[centerX, 0.003, layout.rowBZ + 0.92]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[spanX, 0.72]} />
              <meshBasicMaterial color="#ef4444" transparent opacity={0.28} />
            </mesh>
          )}
        </>
      )}

      {/* Cold Aisle floor label */}
      {layout.hasRowB && (
        <Html position={[centerX, 0.04, 0]} center zIndexRange={[20, 1]} style={{ pointerEvents: 'none' }}>
          <div className={`dc-aisle-pill ${thermalMode ? 'cold-active' : ''}`}>
            Холодный коридор · {Math.round(aisleWidthM * 1000)} мм
          </div>
        </Html>
      )}
    </group>
  );
};

const DcCameraRig: React.FC<{
  layout: DatacenterLayoutGeometry;
  preset: DcCameraPreset;
  trigger: number;
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
}> = ({ layout, preset, trigger, onRegisterScreenshot }) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, gl, scene, invalidate } = useThree();
  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const orbitButtons = useOrbitMouseButtons(mouseConfig);
  const targetPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.mouseButtons = orbitButtons as unknown as OrbitControlsImpl['mouseButtons'];
    }
  }, [orbitButtons]);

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
    const unsub = useRackStore.subscribe(() => invalidate());
    return unsub;
  }, [invalidate]);

  useEffect(() => {
    const span = Math.max(layout.hallWidthM, layout.hallDepthM);
    const dist = Math.max(4.4, span * 0.92);
    const look = new THREE.Vector3(0, 1.05, 0);

    let pos: THREE.Vector3;
    switch (preset) {
      case 'top':
        pos = new THREE.Vector3(0, dist * 1.35, 0.25);
        break;
      case 'aisle':
        pos = new THREE.Vector3(-dist * 0.95, 1.45, 0);
        break;
      case 'side':
        pos = new THREE.Vector3(dist * 0.95, 1.8, dist * 0.2);
        break;
      case 'iso':
      default:
        pos = new THREE.Vector3(dist * 0.96, dist * 0.56, dist * 0.28);
        break;
    }
    targetPosRef.current = pos;
    targetLookRef.current = look;
    invalidate();
  }, [preset, trigger, layout.hallWidthM, layout.hallDepthM, invalidate]);

  useFrame((_, delta) => {
    if (!targetPosRef.current || !targetLookRef.current || !controlsRef.current) return;
    const speed = Math.min(1, delta * 6);
    camera.position.lerp(targetPosRef.current, speed);
    controlsRef.current.target.lerp(targetLookRef.current, speed);
    controlsRef.current.update();
    if (
      camera.position.distanceTo(targetPosRef.current) < 0.02 &&
      controlsRef.current.target.distanceTo(targetLookRef.current) < 0.02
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
      mouseButtons={orbitButtons as unknown as OrbitControlsImpl['mouseButtons']}
      enableDamping
      dampingFactor={0.08}
      zoomToCursor
      zoomSpeed={1.1}
      minDistance={1.2}
      maxDistance={18}
      maxPolarAngle={Math.PI / 2 - 0.03}
      onStart={() => {
        targetPosRef.current = null;
        targetLookRef.current = null;
      }}
    />
  );
};

interface DatacenterSceneProps {
  cameraPreset: DcCameraPreset;
  cameraTrigger: number;
  connectMode?: boolean;
  pendingLinkRackId?: string | null;
  onRackClick?: (rackId: string) => void;
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
}

export const DatacenterScene: React.FC<DatacenterSceneProps> = ({
  cameraPreset,
  cameraTrigger,
  connectMode = false,
  pendingLinkRackId = null,
  onRackClick,
  onRegisterScreenshot,
}) => {
  const dcConfig = useRackStore((s) => s.dcConfig);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const dcLinks = useRackStore((s) => s.dcLinks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const selectedDcLinkId = useRackStore((s) => s.selectedDcLinkId);
  const theme = useRackStore((s) => s.theme);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const showNotes = useRackStore((s) => s.showNotes);
  const ambientTempC = useRackStore((s) => s.ambientTempC);
  const roofFansEnabled = useRackStore((s) => s.roofFansEnabled);
  const readOnly = useRackStore((s) => s.readOnly);

  const selectDcRack = useRackStore((s) => s.selectDcRack);
  const enterDcRackEdit = useRackStore((s) => s.enterDcRackEdit);
  const selectDcLink = useRackStore((s) => s.selectDcLink);
  const openDcRackContextMenu = useRackStore((s) => s.openDcRackContextMenu);

  const bgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const isLight = isLightHexColor(bgColor);

  const layout = useMemo(
    () => computeDatacenterLayout(dcRacks, dcConfig),
    [dcRacks, dcConfig]
  );

  // InRow precision coolers actively lower the cold-aisle intake temperature for all racks
  const inRowCount = useMemo(
    () => dcRacks.filter((r) => r.unitKind === 'inrow-cooler').length,
    [dcRacks]
  );
  const effectiveAmbientC = Math.max(16, ambientTempC - Math.min(7, inRowCount * 3.5));

  const shadowKey = `${dcRacks.length}-${dcConfig.layout}-${dcConfig.aisleWidthMm}-${dcConfig.rackGapMm}-${isLight}`;

  return (
    <Canvas
      frameloop="demand"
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
      camera={{ position: [4.2, 3.6, 4.6], fov: 40, near: 0.08, far: 45 }}
      onPointerMissed={() => {
        selectDcLink(null);
      }}
    >
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, 10, 26]} />

      <Environment resolution={256} frames={1} environmentIntensity={isLight ? 0.65 : 0.55}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#ffffff"
          position={[0, 7, 2]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[10, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.4}
          color="#dbeafe"
          position={[6, 3, 4]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[6, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.1}
          color="#f1f5f9"
          position={[-6, 3, -4]}
          rotation={[0, (2 * Math.PI) / 3, 0]}
          scale={[6, 4, 1]}
        />
      </Environment>

      <ambientLight intensity={isLight ? 0.85 : 0.75} />
      <directionalLight
        position={[5, 8, 6]}
        intensity={isLight ? 1.65 : 1.55}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
      />
      <directionalLight position={[-6, 5, -5]} intensity={1.25} color="#dbeafe" />
      <directionalLight position={[0, 4, -7]} intensity={0.85} color="#e2e8f0" />

      <RaisedFloorAndAisles
        layout={layout}
        aisleWidthM={dcConfig.aisleWidthMm / 1000}
        showRaisedFloor={dcConfig.showRaisedFloor}
        thermalMode={thermalMode}
        isLight={isLight}
      />

      <Grid
        position={[0, 0.002, 0]}
        args={[18, 18]}
        cellSize={0.6}
        cellThickness={0.55}
        cellColor={isLight ? '#cbd5e1' : '#253042'}
        sectionSize={1.2}
        sectionThickness={1}
        sectionColor={isLight ? '#94a3b8' : '#334155'}
        fadeDistance={14}
        fadeStrength={1.5}
      />

      {/* All Cabinets, InRow Coolers & Rolling UPS in the Datacenter Hall */}
      <group name="dc-racks">
        {dcRacks.map((entry) => {
          const placement = layout.placements[entry.id];
          if (!placement) return null;
          return (
            <DatacenterCabinetUnit
              key={entry.id}
              entry={entry}
              placement={placement}
              isActive={entry.id === activeRackId}
              isLinkSource={connectMode && pendingLinkRackId === entry.id}
              thermalMode={thermalMode}
              showNotes={showNotes}
              effectiveAmbientC={effectiveAmbientC}
              roofFansEnabled={roofFansEnabled}
              onSelect={() => {
                if (onRackClick) onRackClick(entry.id);
                else selectDcRack(entry.id);
              }}
              onEdit={() => {
                if (!readOnly && !connectMode && (!entry.unitKind || entry.unitKind === 'rack')) {
                  enterDcRackEdit(entry.id);
                }
              }}
              onContextMenu={(x, y) => {
                if (!readOnly) {
                  selectDcRack(entry.id);
                  openDcRackContextMenu(entry.id, x, y);
                }
              }}
            />
          );
        })}
      </group>

      {/* Two-tier Overhead Cable Ladder Trays + Cross-Aisle Bridges */}
      {dcConfig.showOverheadTrays && <OverheadCableTrays layout={layout} />}

      {/* Inter-Rack Overhead Trunk Cables */}
      <group name="dc-inter-rack-links">
        {dcLinks.map((link, idx) => (
          <InterRackCableMesh
            key={link.id}
            link={link}
            layout={layout}
            laneIndex={idx}
            isSelected={link.id === selectedDcLinkId}
            onSelect={() => selectDcLink(link.id)}
          />
        ))}
      </group>

      <ContactShadows
        key={shadowKey}
        frames={1}
        resolution={512}
        position={[0, 0.003, 0]}
        opacity={isLight ? 0.28 : 0.45}
        scale={12}
        blur={2}
        far={4}
      />

      <DcCameraRig
        layout={layout}
        preset={cameraPreset}
        trigger={cameraTrigger}
        onRegisterScreenshot={onRegisterScreenshot}
      />

      <GizmoHelper alignment="top-right" margin={[54, 54]}>
        <GizmoViewport
          axisColors={['#f43f5e', '#84cc16', '#3b82f6']}
          labelColor="#ffffff"
        />
      </GizmoHelper>
    </Canvas>
  );
};
