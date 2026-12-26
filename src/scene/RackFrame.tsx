import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import { canPlaceDevice, useRackStore } from '../store/useRackStore';
import {
  createMeshDoorAlphaTexture,
  createRailSquareHolesTexture,
  createRailUnitMarkingsTexture,
  getBrushGrommetTexture,
  getPowderCoatBumpTexture,
  getVentGrilleTexture,
} from '../utils/textures';
import {
  FRAME_THICKNESS,
  getFrontRailZ,
  getInteriorBottomY,
  getRackDepthMeters,
  getRackTotalHeight,
  getRackWidthMeters,
  getRearRailZ,
  getUnitCenterY,
  getVerticalChannelCenterX,
  PANEL_WIDTH,
  PLINTH_HEIGHT,
  U_HEIGHT,
} from '../utils/geometry';

/** Clean flicker-free roof cooling fan diffuser (no overlapping thin wire rings or z-fighting) */
const RoofFanUnit: React.FC<{
  position: [number, number, number];
  radius?: number;
  ventTex: THREE.CanvasTexture;
}> = ({ position, radius = 0.052, ventTex }) => (
  <group position={position}>
    {/* Low beveled outer fan bezel ring */}
    <mesh position={[0, 0.0025, 0]}>
      <cylinderGeometry args={[radius + 0.005, radius + 0.007, 0.005, 24]} />
      <meshStandardMaterial color="#334155" roughness={0.48} metalness={0.42} />
    </mesh>
    {/* Solid textured intake grille cleanly elevated above bezel (zero z-fighting) */}
    <mesh position={[0, 0.0056, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 24]} />
      <meshStandardMaterial
        map={ventTex}
        roughness={0.62}
        metalness={0.28}
        polygonOffset
        polygonOffsetFactor={-1}
      />
    </mesh>
    {/* Subtle center hub cap */}
    <mesh position={[0, 0.0064, 0]}>
      <cylinderGeometry args={[radius * 0.24, radius * 0.26, 0.002, 16]} />
      <meshStandardMaterial color="#1e2530" roughness={0.5} metalness={0.4} />
    </mesh>
  </group>
);

/** Detailed swing-handle cabinet lock assembly */
const DoorSwingHandle: React.FC<{
  position: [number, number, number];
  facingSign: 1 | -1;
}> = ({ position, facingSign }) => (
  <group position={position}>
    {/* Recessed lock escutcheon base plate */}
    <mesh position={[0, 0, facingSign * 0.009]}>
      <boxGeometry args={[0.028, 0.145, 0.006]} />
      <meshStandardMaterial color="#181e27" roughness={0.38} metalness={0.45} />
    </mesh>
    {/* Ergonomic swing lever handle */}
    <mesh position={[0, -0.012, facingSign * 0.0155]}>
      <boxGeometry args={[0.015, 0.095, 0.009]} />
      <meshStandardMaterial color="#27303f" roughness={0.32} metalness={0.55} />
    </mesh>
    {/* Chrome lock cylinder & keyhole bezel */}
    <mesh
      position={[0, 0.044, facingSign * 0.0135]}
      rotation={[Math.PI / 2, 0, 0]}
    >
      <cylinderGeometry args={[0.0085, 0.0085, 0.005, 16]} />
      <meshStandardMaterial color="#cbd5e1" roughness={0.22} metalness={0.92} />
    </mesh>
    {/* Keyhole slot */}
    <mesh position={[0, 0.044, facingSign * 0.0165]}>
      <boxGeometry args={[0.0022, 0.008, 0.001]} />
      <meshBasicMaterial color="#090c11" />
    </mesh>
    {/* Lower latch release button */}
    <mesh position={[0, -0.062, facingSign * 0.013]}>
      <boxGeometry args={[0.014, 0.012, 0.004]} />
      <meshStandardMaterial color="#64748b" roughness={0.3} metalness={0.75} />
    </mesh>
  </group>
);

export const RackFrame: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const mode = useRackStore((s) => s.mode);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const devices = useRackStore((s) => s.devices);
  const isXray = mode === 'cable';
  const isEnclosed = rack.structure === 'cabinet' || rack.structure === 'wall-cabinet';
  const isWallCabinet = rack.structure === 'wall-cabinet';
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const hoveredUnit = useRackStore((s) => s.hoveredUnit);
  const setHoveredUnit = useRackStore((s) => s.setHoveredUnit);
  const placeDeviceAtUnit = useRackStore((s) => s.placeDeviceAtUnit);
  const moveDevice = useRackStore((s) => s.moveDevice);

  const totalHeight = getRackTotalHeight(rack.units);
  const cabinetWidth = getRackWidthMeters(rack.widthMm);
  const depth = getRackDepthMeters(rack.depthMm);
  const interiorHeight = rack.units * U_HEIGHT;
  const interiorBottom = getInteriorBottomY();
  const interiorCenterY = interiorBottom + interiorHeight / 2;

  const frontRailZ = getFrontRailZ(rack.depthMm);
  const rearRailZ = getRearRailZ(rack.depthMm);
  const railX = PANEL_WIDTH / 2 - 0.009; // 19" rail center X
  const postX = cabinetWidth / 2 - 0.022;
  const postZ = depth / 2 - 0.022;
  const leftChannelX = getVerticalChannelCenterX(rack.widthMm, -1);
  const rightChannelX = getVerticalChannelCenterX(rack.widthMm, 1);

  const placingTemplate = placingTemplateId ? DEVICE_CATALOG_MAP[placingTemplateId] : null;
  const movingDevice = movingDeviceId
    ? devices.find((d) => d.instanceId === movingDeviceId) ?? null
    : null;
  const movingTemplate =
    movingDevice && !movingDevice.shelfId ? resolveDeviceTemplate(movingDevice) : null;

  const activeRackSlotTarget = useMemo(() => {
    if (placingTemplate && placingTemplate.formFactor !== 'shelf') {
      return {
        kind: 'place' as const,
        template: placingTemplate,
        mountSide: placingTemplate.defaultMountSide ?? ('front' as const),
        excludeId: undefined as string | undefined,
      };
    }
    if (movingDevice && !movingDevice.shelfId && movingTemplate) {
      return {
        kind: 'move' as const,
        template: movingTemplate,
        mountSide: movingDevice.mountSide,
        excludeId: movingDevice.instanceId,
      };
    }
    return null;
  }, [placingTemplate, movingDevice, movingTemplate]);

  const unitIndices = useMemo(
    () => Array.from({ length: rack.units }, (_, i) => i + 1),
    [rack.units]
  );

  const previewValid = useMemo(() => {
    if (!activeRackSlotTarget || hoveredUnit === null) return false;
    return canPlaceDevice(
      devices,
      rack.units,
      hoveredUnit,
      activeRackSlotTarget.template.uHeight,
      activeRackSlotTarget.mountSide,
      activeRackSlotTarget.template.depthMm,
      rack.depthMm,
      activeRackSlotTarget.excludeId
    );
  }, [activeRackSlotTarget, hoveredUnit, devices, rack.units, rack.depthMm]);

  const { frameColor, panelColor, plinthColor, doorColor, darkTrimColor } = useMemo(() => {
    const base = new THREE.Color(rack.color || '#cfd4d8');
    const panel = base.clone().multiplyScalar(0.93);
    const plinth = base.clone().multiplyScalar(0.76);
    const door = base.clone().multiplyScalar(0.96);
    const trim = base.clone().multiplyScalar(0.64);
    return {
      frameColor: `#${base.getHexString()}`,
      panelColor: `#${panel.getHexString()}`,
      plinthColor: `#${plinth.getHexString()}`,
      doorColor: `#${door.getHexString()}`,
      darkTrimColor: `#${trim.getHexString()}`,
    };
  }, [rack.color]);

  const powderBump = useMemo(() => getPowderCoatBumpTexture(), []);
  const brushTex = useMemo(() => getBrushGrommetTexture(), []);
  const ventTex = useMemo(() => getVentGrilleTexture(), []);

  const meshDoorAlpha = useMemo(() => {
    const repX = Math.max(14, Math.round((cabinetWidth - 0.11) * 44));
    const repY = Math.max(16, Math.round(interiorHeight * 44));
    return createMeshDoorAlphaTexture(repX, repY);
  }, [cabinetWidth, interiorHeight]);

  const railPerfTex = useMemo(() => createRailSquareHolesTexture(rack.units), [rack.units]);
  const railFrontMarkTex = useMemo(
    () => createRailUnitMarkingsTexture(rack.units, rack.showUnitLabels, false),
    [rack.units, rack.showUnitLabels]
  );
  const railRearMarkTex = useMemo(
    () => createRailUnitMarkingsTexture(rack.units, rack.showUnitLabels, true),
    [rack.units, rack.showUnitLabels]
  );

  useEffect(() => {
    return () => {
      meshDoorAlpha.dispose();
    };
  }, [meshDoorAlpha]);

  useEffect(() => {
    return () => {
      railPerfTex.dispose();
    };
  }, [railPerfTex]);

  useEffect(() => {
    return () => {
      railFrontMarkTex.dispose();
    };
  }, [railFrontMarkTex]);

  useEffect(() => {
    return () => {
      railRearMarkTex.dispose();
    };
  }, [railRearMarkTex]);

  const railColor = '#46505e';
  const frameOpacity = isXray ? 0.22 : 1;

  // Hinge vertical positions along the door height
  const hingeYs = useMemo(() => {
    const top = interiorHeight / 2 - 0.12;
    const bot = -interiorHeight / 2 + 0.12;
    return rack.units >= 24 ? [top, 0, bot] : [top, bot];
  }, [interiorHeight, rack.units]);

  // Depth brace Y positions (bottom, middle, top)
  const braceYs = useMemo(() => {
    const ys = [interiorBottom + 0.018, interiorBottom + interiorHeight - 0.018];
    if (rack.units >= 18) {
      ys.push(interiorCenterY);
    }
    return ys;
  }, [interiorBottom, interiorHeight, interiorCenterY, rack.units]);

  const fanPositions = useMemo<[number, number, number][]>(() => {
    const fanY = totalHeight + 0.005;
    if (rack.depthMm >= 800) {
      return [
        [-0.085, fanY, -0.03],
        [0.085, fanY, -0.03],
        [-0.085, fanY, 0.11],
        [0.085, fanY, 0.11],
      ];
    }
    return [
      [-0.085, fanY, 0.04],
      [0.085, fanY, 0.04],
    ];
  }, [totalHeight, rack.depthMm]);

  const railBraceSpan = Math.max(0.1, frontRailZ - rearRailZ);
  const plinthVentCount = Math.max(5, Math.floor((cabinetWidth - 0.16) / 0.038));

  return (
    <group name="rack-frame">
      {/* Wall-mount rear anchor brackets (for wall-cabinet only) */}
      {isWallCabinet && !isXray && (
        <group name="wall-mount-brackets" position={[0, interiorCenterY, -depth / 2 - 0.006]}>
          {/* Top & bottom steel wall-mounting cleat bars */}
          {[interiorHeight / 2 - 0.035, -interiorHeight / 2 + 0.035].map((by, idx) => (
            <group key={`wall-bar-${idx}`} position={[0, by, 0]}>
              <mesh castShadow receiveShadow>
                <boxGeometry args={[cabinetWidth - 0.05, 0.036, 0.008]} />
                <meshStandardMaterial color={darkTrimColor} roughness={0.45} metalness={0.5} />
              </mesh>
              {[-cabinetWidth / 2 + 0.06, cabinetWidth / 2 - 0.06].map((ax, aIdx) => (
                <mesh key={`anchor-${aIdx}`} position={[ax, 0, -0.005]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.007, 0.007, 0.008, 10]} />
                  <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.9} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}

      {/* 4 Adjustable Leveling Feet with Rubber Pads, Threaded Stems & Hex Lock Nuts (floor racks only) */}
      {!isWallCabinet && [
        [-postX, -postZ],
        [postX, -postZ],
        [-postX, postZ],
        [postX, postZ],
      ].map(([x, z], idx) => (
        <group key={`foot-${idx}`} position={[x, 0, z]}>
          {/* Rubber anti-vibration base pad */}
          <mesh position={[0, 0.006, 0]} castShadow={!isXray} receiveShadow>
            <cylinderGeometry args={[0.022, 0.025, 0.012, 16]} />
            <meshStandardMaterial
              color="#14181e"
              roughness={0.78}
              metalness={0.12}
              transparent={isXray}
              opacity={frameOpacity}
              depthWrite={!isXray}
            />
          </mesh>
          {/* Steel threaded leveling bolt */}
          <mesh position={[0, 0.018, 0]}>
            <cylinderGeometry args={[0.0065, 0.0065, 0.016, 12]} />
            <meshStandardMaterial
              color="#94a3b8"
              roughness={0.3}
              metalness={0.85}
              transparent={isXray}
              opacity={frameOpacity}
              depthWrite={!isXray}
            />
          </mesh>
          {/* Hexagonal lock nut */}
          <mesh position={[0, 0.016, 0]}>
            <cylinderGeometry args={[0.0115, 0.0115, 0.006, 6]} />
            <meshStandardMaterial
              color="#cbd5e1"
              roughness={0.28}
              metalness={0.88}
              transparent={isXray}
              opacity={frameOpacity}
              depthWrite={!isXray}
            />
          </mesh>
        </group>
      ))}

      {/* Recessed Plinth / Bottom Base with Corner Columns & Cooling Louvers (floor racks only) */}
      {!isWallCabinet && <group name="rack-plinth">
        {/* Recessed plinth core */}
        <mesh position={[0, PLINTH_HEIGHT / 2 + 0.012, 0]} castShadow={!isXray} receiveShadow>
          <boxGeometry args={[cabinetWidth - 0.016, PLINTH_HEIGHT - 0.012, depth - 0.016]} />
          <meshStandardMaterial
            color={plinthColor}
            roughness={0.58}
            metalness={0.24}
            bumpMap={powderBump}
            bumpScale={0.001}
            transparent={isXray}
            opacity={frameOpacity}
            depthWrite={!isXray}
          />
        </mesh>

        {/* 4 reinforced corner plinth blocks */}
        {[
          [-postX, -postZ],
          [postX, -postZ],
          [-postX, postZ],
          [postX, postZ],
        ].map(([x, z], i) => (
          <mesh key={`plinth-corner-${i}`} position={[x, PLINTH_HEIGHT / 2 + 0.012, z]}>
            <boxGeometry args={[0.048, PLINTH_HEIGHT - 0.01, 0.048]} />
            <meshStandardMaterial
              color={darkTrimColor}
              roughness={0.5}
              metalness={0.32}
              transparent={isXray}
              opacity={frameOpacity}
              depthWrite={!isXray}
            />
          </mesh>
        ))}

        {/* Plinth ventilation louvers on front & rear skirt */}
        {!isXray &&
          [-1, 1].map((zSign) => (
            <group
              key={`plinth-vent-${zSign}`}
              position={[0, PLINTH_HEIGHT / 2 + 0.012, zSign * (depth / 2 - 0.007)]}
            >
              {Array.from({ length: plinthVentCount }, (_, i) => {
                const vx = ((i - (plinthVentCount - 1) / 2) * (cabinetWidth - 0.18)) / Math.max(1, plinthVentCount - 1);
                return (
                  <mesh key={i} position={[vx, 0, 0]}>
                    <boxGeometry args={[0.022, 0.016, 0.002]} />
                    <meshBasicMaterial color="#0e1218" />
                  </mesh>
                );
              })}
            </group>
          ))}
      </group>}

      {/* Bottom Structural Frame with Chamfer Trim */}
      <mesh position={[0, PLINTH_HEIGHT + FRAME_THICKNESS / 2, 0]} castShadow={!isXray} receiveShadow>
        <boxGeometry args={[cabinetWidth, FRAME_THICKNESS, depth]} />
        <meshStandardMaterial
          color={frameColor}
          roughness={0.5}
          metalness={0.25}
          bumpMap={powderBump}
          bumpScale={0.0012}
          transparent={isXray}
          opacity={frameOpacity}
          depthWrite={!isXray}
        />
      </mesh>
      {/* Bottom shadow-gap reveal trim */}
      {!isXray && (
        <mesh position={[0, PLINTH_HEIGHT + 0.002, 0]}>
          <boxGeometry args={[cabinetWidth + 0.003, 0.004, depth + 0.003]} />
          <meshStandardMaterial color={darkTrimColor} roughness={0.45} metalness={0.35} />
        </mesh>
      )}

      {/* Bottom Rear Brush Cable Entry Grommets (matching top roof entries for under-floor cabling) */}
      {isEnclosed && !isXray && (
        <group name="bottom-cable-entries">
          {[-cabinetWidth * 0.22, cabinetWidth * 0.22].map((gx, idx) => {
            const gz = -depth / 2 + 0.095;
            return (
              <group key={`bot-grommet-${idx}`} position={[gx, interiorBottom + 0.002, gz]}>
                <mesh>
                  <boxGeometry args={[0.16, 0.004, 0.064]} />
                  <meshStandardMaterial color="#27303f" roughness={0.42} metalness={0.45} />
                </mesh>
                <mesh position={[0, 0.0024, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.144, 0.048]} />
                  <meshStandardMaterial map={brushTex} roughness={0.92} metalness={0.05} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}

      {/* Top Structural Roof Frame */}
      <mesh position={[0, totalHeight - FRAME_THICKNESS / 2, 0]} castShadow={!isXray} receiveShadow>
        <boxGeometry args={[cabinetWidth, FRAME_THICKNESS, depth]} />
        <meshStandardMaterial
          color={frameColor}
          roughness={0.5}
          metalness={0.25}
          bumpMap={powderBump}
          bumpScale={0.0012}
          transparent={isXray}
          opacity={frameOpacity}
          depthWrite={!isXray}
        />
      </mesh>
      {/* Top roof recessed lid trim */}
      {!isXray && (
        <mesh position={[0, totalHeight - FRAME_THICKNESS - 0.0015, 0]}>
          <boxGeometry args={[cabinetWidth + 0.002, 0.0035, depth + 0.002]} />
          <meshStandardMaterial color={darkTrimColor} roughness={0.45} metalness={0.35} />
        </mesh>
      )}

      {/* Detailed Cabinet Roof: Fan Tray Unit + Brush Cable Entry Grommets + Corner Lifting Caps */}
      {isEnclosed && !isXray && (
        <group name="roof-details">
          {/* Raised fan tray housing plate */}
          <mesh position={[0, totalHeight + 0.003, 0.04]} castShadow receiveShadow>
            <boxGeometry
              args={[
                Math.min(cabinetWidth * 0.62, 0.34),
                0.006,
                rack.depthMm >= 800 ? 0.31 : 0.17,
              ]}
            />
            <meshStandardMaterial
              color={plinthColor}
              roughness={0.55}
              metalness={0.28}
              bumpMap={powderBump}
              bumpScale={0.001}
            />
          </mesh>

          {/* Clean flicker-free roof fan diffusers */}
          {fanPositions.map((pos, idx) => (
            <RoofFanUnit key={`roof-fan-${idx}`} position={pos} radius={0.05} ventTex={ventTex} />
          ))}

          {/* Rear Brush Cable Entry Grommets (2 rectangular brush openings with bolted bezels) */}
          {[-cabinetWidth * 0.22, cabinetWidth * 0.22].map((gx, idx) => {
            const gz = -depth / 2 + 0.095;
            return (
              <group key={`brush-grommet-${idx}`} position={[gx, totalHeight + 0.0025, gz]}>
                {/* Outer bolted steel bezel */}
                <mesh>
                  <boxGeometry args={[0.16, 0.005, 0.064]} />
                  <meshStandardMaterial color="#27303f" roughness={0.42} metalness={0.45} />
                </mesh>
                {/* Bristle brush strip */}
                <mesh position={[0, 0.0028, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.144, 0.048]} />
                  <meshStandardMaterial map={brushTex} roughness={0.92} metalness={0.05} />
                </mesh>
              </group>
            );
          })}

          {/* 4 corner eyebolt mounting plugs on roof */}
          {[
            [-postX, -postZ],
            [postX, -postZ],
            [-postX, postZ],
            [postX, postZ],
          ].map(([cx, cz], idx) => (
            <mesh key={`roof-cap-${idx}`} position={[cx, totalHeight + 0.0025, cz]}>
              <cylinderGeometry args={[0.011, 0.011, 0.004, 12]} />
              <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.65} />
            </mesh>
          ))}
        </group>
      )}

      {/* 4 Outer Vertical Corner Posts with Profiled Chamfer Strips */}
      {[
        [-postX, -postZ],
        [postX, -postZ],
        [-postX, postZ],
        [postX, postZ],
      ].map(([x, z], idx) => {
        const sx = x < 0 ? -1 : 1;
        const sz = z < 0 ? -1 : 1;
        return (
          <group key={`post-${idx}`} position={[x, interiorCenterY, z]}>
            <mesh castShadow={!isXray} receiveShadow>
              <boxGeometry args={[0.044, interiorHeight, 0.044]} />
              <meshStandardMaterial
                color={frameColor}
                roughness={0.5}
                metalness={0.25}
                bumpMap={powderBump}
                bumpScale={0.0012}
                transparent={isXray}
                opacity={frameOpacity}
                depthWrite={!isXray}
              />
            </mesh>
            {/* Outer vertical structural groove / edge accent */}
            {!isXray && (
              <mesh position={[sx * 0.0215, 0, sz * 0.0215]}>
                <boxGeometry args={[0.004, interiorHeight, 0.004]} />
                <meshStandardMaterial color={darkTrimColor} roughness={0.44} metalness={0.35} />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Horizontal Depth Support Braces (3 levels per side for tall racks) + Mounting Brackets */}
      {braceYs.map((by, bIdx) =>
        [-1, 1].map((side) => (
          <group key={`h-brace-${bIdx}-${side}`}>
            {/* Perforated C-channel depth rail connecting front and rear corner posts */}
            <mesh position={[side * (cabinetWidth / 2 - 0.022), by, 0]}>
              <boxGeometry args={[0.018, 0.028, depth - 0.088]} />
              <meshStandardMaterial
                color="#3b4453"
                roughness={0.46}
                metalness={0.38}
                transparent={isXray}
                opacity={isXray ? 0.25 : 1}
                depthWrite={!isXray}
              />
            </mesh>
            {/* Inner depth tie-bar along the 19" upright plane */}
            <mesh position={[side * (railX + 0.016), by, 0]}>
              <boxGeometry args={[0.012, 0.022, railBraceSpan]} />
              <meshStandardMaterial
                color="#475569"
                roughness={0.45}
                metalness={0.42}
                transparent={isXray}
                opacity={isXray ? 0.28 : 1}
                depthWrite={!isXray}
              />
            </mesh>
            {/* L-brackets bolting 19" rail to outer frame depth brace (front & rear) */}
            {!isXray &&
              [frontRailZ, rearRailZ].map((rz, rIdx) => {
                const spanX = Math.max(0.01, cabinetWidth / 2 - 0.028 - railX);
                return (
                  <mesh
                    key={`brkt-${rIdx}`}
                    position={[side * (railX + spanX / 2), by, rz]}
                  >
                    <boxGeometry args={[spanX, 0.026, 0.018]} />
                    <meshStandardMaterial color="#64748b" roughness={0.36} metalness={0.62} />
                  </mesh>
                );
              })}
          </group>
        ))
      )}

      {/* 4 L-Profile Vertical 19-inch Mounting Rails with EIA-310 Square Cage-Nut Perforation */}
      {[
        [-railX, frontRailZ, -1, 1],
        [railX, frontRailZ, 1, 1],
        [-railX, rearRailZ, -1, -1],
        [railX, rearRailZ, 1, -1],
      ].map(([x, z, sideSign, faceSign], idx) => (
        <group key={`rail-${idx}`} position={[x as number, interiorCenterY, z as number]}>
          {/* Front mounting flange with EIA-310 square holes texture */}
          <mesh castShadow={!isXray}>
            <boxGeometry args={[0.02, interiorHeight, 0.004]} />
            <meshStandardMaterial
              color="#94a3b8"
              map={railPerfTex}
              roughness={0.38}
              metalness={0.55}
              transparent={isXray}
              opacity={isXray ? 0.35 : 1}
              depthWrite={!isXray}
            />
          </mesh>
          {/* Side stiffening return leg of the L-profile upright */}
          <mesh
            position={[
              (sideSign as number) * 0.0085,
              0,
              -(faceSign as number) * 0.011,
            ]}
          >
            <boxGeometry args={[0.0035, interiorHeight, 0.024]} />
            <meshStandardMaterial
              color={railColor}
              roughness={0.42}
              metalness={0.52}
              transparent={isXray}
              opacity={isXray ? 0.3 : 1}
              depthWrite={!isXray}
            />
          </mesh>
        </group>
      ))}

      {/* Copper Grounding / Earthing Busbar (PE) at Rear Bottom of Cabinet */}
      {!isXray && (
        <group position={[0, interiorBottom + 0.014, -depth / 2 + 0.048]} name="ground-busbar">
          {/* Two ceramic/polymer standoff insulators */}
          {[-0.14, 0.14].map((ix, i) => (
            <mesh key={`ins-${i}`} position={[ix, -0.005, 0]}>
              <cylinderGeometry args={[0.008, 0.009, 0.012, 10]} />
              <meshStandardMaterial color="#b91c1c" roughness={0.4} metalness={0.15} />
            </mesh>
          ))}
          {/* Solid copper PE bar */}
          <mesh position={[0, 0.003, 0]}>
            <boxGeometry args={[0.34, 0.005, 0.022]} />
            <meshStandardMaterial color="#d97736" roughness={0.24} metalness={0.88} />
          </mesh>
          {/* 7 brass terminal screws */}
          {[-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12].map((bx, i) => (
            <mesh key={`pe-screw-${i}`} position={[bx, 0.007, 0]}>
              <cylinderGeometry args={[0.0036, 0.0036, 0.005, 8]} />
              <meshStandardMaterial color="#facc15" roughness={0.26} metalness={0.85} />
            </mesh>
          ))}
          {/* Green/Yellow PE earth band */}
          <mesh position={[-0.155, 0.006, 0]}>
            <boxGeometry args={[0.014, 0.001, 0.018]} />
            <meshBasicMaterial color="#22c55e" />
          </mesh>
        </group>
      )}

      {/* Single textured strips for unit divider ticks and U-numbers (4 draw calls total vs ~380) */}
      <mesh position={[-railX, interiorCenterY, frontRailZ + 0.0029]}>
        <planeGeometry args={[0.02, interiorHeight]} />
        <meshBasicMaterial map={railFrontMarkTex} transparent depthWrite={false} />
      </mesh>
      <mesh position={[railX, interiorCenterY, frontRailZ + 0.0029]}>
        <planeGeometry args={[0.02, interiorHeight]} />
        <meshBasicMaterial map={railFrontMarkTex} transparent depthWrite={false} />
      </mesh>
      <mesh
        position={[-railX, interiorCenterY, rearRailZ - 0.0029]}
        rotation={[0, Math.PI, 0]}
      >
        <planeGeometry args={[0.02, interiorHeight]} />
        <meshBasicMaterial map={railRearMarkTex} transparent depthWrite={false} />
      </mesh>
      <mesh
        position={[railX, interiorCenterY, rearRailZ - 0.0029]}
        rotation={[0, Math.PI, 0]}
      >
        <planeGeometry args={[0.02, interiorHeight]} />
        <meshBasicMaterial map={railRearMarkTex} transparent depthWrite={false} />
      </mesh>

      {/* Zero-U Vertical Cable Managers (left = Data, right = Power) */}
      {rack.showVerticalManagers && rack.widthMm === 800 && (
        <group name="vertical-cable-managers">
          {[
            [leftChannelX, frontRailZ + 0.03, 1],
            [rightChannelX, frontRailZ + 0.03, 1],
            [leftChannelX, rearRailZ - 0.03, -1],
            [rightChannelX, rearRailZ - 0.03, -1],
          ].map(([cx, , faceSign], colIdx) => {
            const sideSign = (cx as number) < 0 ? -1 : 1;
            const ringWidth = 0.056;
            const ringDepth = 0.048;
            return (
              <group key={`vcm-col-${colIdx}`}>
                <mesh
                  position={[
                    sideSign * (PANEL_WIDTH / 2 + 0.012),
                    interiorCenterY,
                    (faceSign as number) > 0 ? frontRailZ : rearRailZ,
                  ]}
                >
                  <boxGeometry args={[0.008, interiorHeight, 0.018]} />
                  <meshStandardMaterial color="#2a323e" roughness={0.48} metalness={0.42} />
                </mesh>

                {unitIndices
                  .filter((u) => u % 3 === 1)
                  .map((u) => {
                    const y = getUnitCenterY(u, 1);
                    const backZ = (faceSign as number) > 0 ? frontRailZ + 0.006 : rearRailZ - 0.006;
                    const outerZ = backZ + (faceSign as number) * ringDepth;
                    const midZ = (backZ + outerZ) / 2;
                    return (
                      <group key={`vcm-ring-${colIdx}-${u}`} position={[cx as number, y, 0]}>
                        <mesh position={[0, 0, outerZ]}>
                          <boxGeometry args={[ringWidth, 0.0065, 0.0045]} />
                          <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.55} />
                        </mesh>
                        <mesh position={[-sideSign * (ringWidth / 2 - 0.002), 0, midZ]}>
                          <boxGeometry args={[0.0045, 0.0065, ringDepth]} />
                          <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.55} />
                        </mesh>
                        <mesh position={[sideSign * (ringWidth / 2 - 0.002), 0, midZ]}>
                          <boxGeometry args={[0.0045, 0.0065, ringDepth * 0.72]} />
                          <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.55} />
                        </mesh>
                      </group>
                    );
                  })}
              </group>
            );
          })}
        </group>
      )}

      {/* Detailed Cabinet Side Panels with Quarter-Turn Locks & Recessed Stiffener Panel */}
      {isEnclosed && rack.showSidePanels && !isXray && (
        <>
          {([-1, 1] as const).map((side) => {
            const px = side * (cabinetWidth / 2 - 0.004);
            const panelW = depth - 0.088;
            return (
              <group key={`side-panel-${side}`} position={[px, interiorCenterY, 0]}>
                {/* Main steel side sheet */}
                <mesh receiveShadow castShadow>
                  <boxGeometry args={[0.008, interiorHeight, panelW]} />
                  <meshStandardMaterial
                    color={panelColor}
                    roughness={0.54}
                    metalness={0.24}
                    bumpMap={powderBump}
                    bumpScale={0.0012}
                  />
                </mesh>
                {/* Stamped recess reveal border */}
                <mesh position={[side * 0.0045, 0, 0]}>
                  <boxGeometry args={[0.0012, interiorHeight - 0.07, panelW - 0.07]} />
                  <meshStandardMaterial
                    color={frameColor}
                    roughness={0.52}
                    metalness={0.22}
                    bumpMap={powderBump}
                    bumpScale={0.001}
                  />
                </mesh>
                {/* Two top quarter-turn cam locks + recessed pull latches */}
                {[-panelW * 0.34, panelW * 0.34].map((lz, lIdx) => (
                  <group
                    key={`slock-${lIdx}`}
                    position={[side * 0.0052, interiorHeight / 2 - 0.032, lz]}
                  >
                    <mesh rotation={[0, 0, Math.PI / 2]}>
                      <cylinderGeometry args={[0.009, 0.009, 0.003, 14]} />
                      <meshStandardMaterial color="#cbd5e1" roughness={0.24} metalness={0.9} />
                    </mesh>
                    <mesh position={[side * 0.0018, 0, 0]}>
                      <boxGeometry args={[0.001, 0.008, 0.0022]} />
                      <meshBasicMaterial color="#0f141c" />
                    </mesh>
                  </group>
                ))}
                {/* Bottom cooling louver slots */}
                {[-0.08, -0.04, 0, 0.04, 0.08].map((vz, vIdx) => (
                  <mesh
                    key={`svent-${vIdx}`}
                    position={[side * 0.0052, -interiorHeight / 2 + 0.055, vz]}
                  >
                    <boxGeometry args={[0.0015, 0.032, 0.018]} />
                    <meshBasicMaterial color="#161b22" />
                  </mesh>
                ))}
              </group>
            );
          })}
        </>
      )}

      {/* Detailed Front Door (Glass with Silkscreen & Side Vents / Hex Mesh / Solid) */}
      {isEnclosed && rack.frontDoorType !== 'none' && !isXray && (
        <group position={[0, interiorCenterY, depth / 2 - 0.008]}>
          {/* Metal perimeter frame stiles & rails */}
          <mesh position={[-cabinetWidth / 2 + 0.028, 0, 0]} castShadow>
            <boxGeometry args={[0.056, interiorHeight, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[cabinetWidth / 2 - 0.028, 0, 0]} castShadow>
            <boxGeometry args={[0.056, interiorHeight, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[0, interiorHeight / 2 - 0.018, 0]}>
            <boxGeometry args={[cabinetWidth - 0.112, 0.036, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[0, -interiorHeight / 2 + 0.018, 0]}>
            <boxGeometry args={[cabinetWidth - 0.112, 0.036, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>

          {/* Left-side door hinges */}
          {hingeYs.map((hy, idx) => (
            <mesh key={`f-hinge-${idx}`} position={[-cabinetWidth / 2 + 0.004, hy, 0.009]}>
              <cylinderGeometry args={[0.0055, 0.0055, 0.042, 10]} />
              <meshStandardMaterial color="#334155" roughness={0.32} metalness={0.78} />
            </mesh>
          ))}

          {/* Glass Door Infill: Tempered Tinted Glass + Black Silkscreen Border + Side Airflow Strips */}
          {rack.frontDoorType === 'glass' && (
            <group>
              {/* Tempered safety glass pane */}
              <mesh>
                <boxGeometry args={[cabinetWidth - 0.112, interiorHeight - 0.072, 0.005]} />
                <meshPhysicalMaterial
                  color="#94b8de"
                  transparent
                  opacity={0.18}
                  roughness={0.06}
                  metalness={0.08}
                  clearcoat={0.9}
                  clearcoatRoughness={0.06}
                  depthWrite={false}
                />
              </mesh>
              {/* Black ceramic silkscreen border around glass */}
              {[
                [-(cabinetWidth - 0.112) / 2 + 0.012, 0, 0.024, interiorHeight - 0.072],
                [(cabinetWidth - 0.112) / 2 - 0.012, 0, 0.024, interiorHeight - 0.072],
                [0, (interiorHeight - 0.072) / 2 - 0.012, cabinetWidth - 0.16, 0.024],
                [0, -(interiorHeight - 0.072) / 2 + 0.012, cabinetWidth - 0.16, 0.024],
              ].map(([bx, by, bw, bh], idx) => (
                <mesh key={`silk-${idx}`} position={[bx, by, 0.0032]}>
                  <planeGeometry args={[bw, bh]} />
                  <meshStandardMaterial
                    color="#0f141c"
                    roughness={0.22}
                    metalness={0.15}
                    transparent
                    opacity={0.82}
                  />
                </mesh>
              ))}
              {/* Subtle vertical intake vent strips on left & right door stiles */}
              {[-cabinetWidth / 2 + 0.028, cabinetWidth / 2 - 0.028].map((sx, sIdx) => (
                <mesh key={`stile-vent-${sIdx}`} position={[sx, 0, 0.0086]}>
                  <planeGeometry args={[0.016, interiorHeight - 0.24]} />
                  <meshStandardMaterial
                    color="#1e2530"
                    alphaMap={meshDoorAlpha}
                    alphaTest={0.5}
                    roughness={0.5}
                  />
                </mesh>
              ))}
            </group>
          )}

          {/* Hexagonal Honeycomb Perforated Mesh Door */}
          {rack.frontDoorType === 'mesh' && (
            <group>
              <mesh>
                <planeGeometry args={[cabinetWidth - 0.112, interiorHeight - 0.072]} />
                <meshStandardMaterial
                  color={doorColor}
                  alphaMap={meshDoorAlpha}
                  alphaTest={0.5}
                  side={THREE.DoubleSide}
                  roughness={0.48}
                  metalness={0.3}
                />
              </mesh>
              {/* Internal vertical reinforcing rib behind mesh */}
              <mesh position={[0, 0, -0.005]}>
                <boxGeometry args={[0.012, interiorHeight - 0.076, 0.004]} />
                <meshStandardMaterial color={darkTrimColor} roughness={0.5} metalness={0.3} />
              </mesh>
            </group>
          )}

          {/* Solid Steel Door with Recessed Stamp */}
          {rack.frontDoorType === 'solid' && (
            <group>
              <mesh castShadow={!thermalMode} receiveShadow>
                <boxGeometry args={[cabinetWidth - 0.112, interiorHeight - 0.072, 0.012]} />
                <meshStandardMaterial
                  color={doorColor}
                  roughness={0.48}
                  metalness={0.25}
                  bumpMap={powderBump}
                  bumpScale={0.0012}
                  transparent={thermalMode}
                  opacity={thermalMode ? 0.2 : 1}
                  depthWrite={!thermalMode}
                />
              </mesh>
              {!thermalMode && (
                <mesh position={[0, 0, 0.0068]}>
                  <boxGeometry args={[cabinetWidth - 0.15, interiorHeight - 0.13, 0.0012]} />
                  <meshStandardMaterial color={panelColor} roughness={0.5} metalness={0.24} />
                </mesh>
              )}
            </group>
          )}

          {/* Detailed Swing-Handle Lock */}
          <DoorSwingHandle position={[cabinetWidth / 2 - 0.028, 0, 0]} facingSign={1} />
        </group>
      )}

      {/* Wall-Mount Solid Rear Backplate (no hinges or swing-handle — wall cabinets have either a solid rear wall or open back) */}
      {isWallCabinet && rack.rearDoorType !== 'none' && !isXray && (
        <group name="wall-rear-panel" position={[0, interiorCenterY, -depth / 2 + 0.006]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[cabinetWidth - 0.016, interiorHeight, 0.01]} />
            <meshStandardMaterial
              color={panelColor}
              roughness={0.52}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          {/* Recessed rear stiffening stamp */}
          <mesh position={[0, 0, -0.0056]}>
            <boxGeometry args={[cabinetWidth - 0.09, interiorHeight - 0.08, 0.0014]} />
            <meshStandardMaterial color={frameColor} roughness={0.5} metalness={0.22} />
          </mesh>
          {/* 4 corner keyhole wall-mounting screw heads */}
          {[
            [-cabinetWidth / 2 + 0.055, interiorHeight / 2 - 0.045],
            [cabinetWidth / 2 - 0.055, interiorHeight / 2 - 0.045],
            [-cabinetWidth / 2 + 0.055, -interiorHeight / 2 + 0.045],
            [cabinetWidth / 2 - 0.055, -interiorHeight / 2 + 0.045],
          ].map(([mx, my], mIdx) => (
            <mesh key={`wall-bolt-${mIdx}`} position={[mx, my, 0.0058]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.006, 0.006, 0.002, 10]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.85} />
            </mesh>
          ))}
        </group>
      )}

      {/* Detailed Rear Door for Floor Cabinets (Hex Mesh / Solid + Hinges + Swing-Handle) */}
      {isEnclosed && !isWallCabinet && rack.rearDoorType !== 'none' && !isXray && (
        <group position={[0, interiorCenterY, -depth / 2 + 0.008]}>
          <mesh position={[-cabinetWidth / 2 + 0.026, 0, 0]} castShadow>
            <boxGeometry args={[0.052, interiorHeight, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[cabinetWidth / 2 - 0.026, 0, 0]} castShadow>
            <boxGeometry args={[0.052, interiorHeight, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[0, interiorHeight / 2 - 0.018, 0]}>
            <boxGeometry args={[cabinetWidth - 0.104, 0.036, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>
          <mesh position={[0, -interiorHeight / 2 + 0.018, 0]}>
            <boxGeometry args={[cabinetWidth - 0.104, 0.036, 0.016]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={0.48}
              metalness={0.25}
              bumpMap={powderBump}
              bumpScale={0.0012}
            />
          </mesh>

          {/* Rear door hinges */}
          {hingeYs.map((hy, idx) => (
            <mesh key={`r-hinge-${idx}`} position={[cabinetWidth / 2 - 0.004, hy, -0.009]}>
              <cylinderGeometry args={[0.0055, 0.0055, 0.042, 10]} />
              <meshStandardMaterial color="#334155" roughness={0.32} metalness={0.78} />
            </mesh>
          ))}

          {rack.rearDoorType === 'mesh' && (
            <group>
              <mesh>
                <planeGeometry args={[cabinetWidth - 0.104, interiorHeight - 0.072]} />
                <meshStandardMaterial
                  color={doorColor}
                  alphaMap={meshDoorAlpha}
                  alphaTest={0.5}
                  side={THREE.DoubleSide}
                  roughness={0.5}
                  metalness={0.3}
                />
              </mesh>
              <mesh position={[0, 0, 0.005]}>
                <boxGeometry args={[0.012, interiorHeight - 0.076, 0.004]} />
                <meshStandardMaterial color={darkTrimColor} roughness={0.5} metalness={0.3} />
              </mesh>
            </group>
          )}

          {rack.rearDoorType === 'solid' && (
            <mesh castShadow receiveShadow>
              <boxGeometry args={[cabinetWidth - 0.104, interiorHeight - 0.072, 0.012]} />
              <meshStandardMaterial
                color={doorColor}
                roughness={0.5}
                metalness={0.25}
                bumpMap={powderBump}
                bumpScale={0.0012}
              />
            </mesh>
          )}

          <DoorSwingHandle position={[-cabinetWidth / 2 + 0.026, 0, 0]} facingSign={-1} />
        </group>
      )}

      {/* Interactive U-Slot Hit Planes when placing or double-click moving a 19" rackmount device */}
      {activeRackSlotTarget && (
        <group name="placement-slots">
          {unitIndices.map((u) => {
            const slotZ =
              activeRackSlotTarget.mountSide === 'front' ? frontRailZ + 0.018 : rearRailZ - 0.018;
            const y = getUnitCenterY(u, 1);
            return (
              <mesh
                key={`slot-${u}`}
                position={[0, y, slotZ]}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredUnit(u);
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  if (hoveredUnit === u) setHoveredUnit(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeRackSlotTarget.kind === 'move' && activeRackSlotTarget.excludeId) {
                    moveDevice(activeRackSlotTarget.excludeId, u);
                  } else {
                    placeDeviceAtUnit(activeRackSlotTarget.template.id, u);
                  }
                }}
              >
                <planeGeometry args={[PANEL_WIDTH, U_HEIGHT * 0.94]} />
                <meshBasicMaterial
                  color={activeRackSlotTarget.kind === 'move' ? '#f59e0b' : '#3b82f6'}
                  transparent
                  opacity={hoveredUnit === u ? 0.2 : 0.05}
                  side={2}
                  depthWrite={false}
                />
              </mesh>
            );
          })}

          {/* 3D Ghost Box Preview for the hovered U-slot */}
          {hoveredUnit !== null && (
            <mesh
              position={[
                0,
                getUnitCenterY(hoveredUnit, activeRackSlotTarget.template.uHeight),
                activeRackSlotTarget.mountSide === 'front'
                  ? frontRailZ - activeRackSlotTarget.template.depthMm / 2000
                  : rearRailZ + activeRackSlotTarget.template.depthMm / 2000,
              ]}
            >
              <boxGeometry
                args={[
                  PANEL_WIDTH * 0.96,
                  activeRackSlotTarget.template.uHeight * U_HEIGHT - 0.002,
                  activeRackSlotTarget.template.depthMm / 1000,
                ]}
              />
              <meshStandardMaterial
                color={previewValid ? '#10b981' : '#ef4444'}
                transparent
                opacity={0.36}
                emissive={previewValid ? '#10b981' : '#ef4444'}
                emissiveIntensity={0.35}
                depthWrite={false}
              />
            </mesh>
          )}
        </group>
      )}
    </group>
  );
};
