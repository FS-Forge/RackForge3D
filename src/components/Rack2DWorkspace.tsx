import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cable, Crosshair, ZoomIn, ZoomOut } from 'lucide-react';
import {
  checkPortCompatibility,
  DEVICE_CATALOG_MAP,
  formatDriveGb,
  resolveDeviceTemplate,
} from '../data/catalog';
import {
  canPlaceDevice,
  findFreeShelfPosition,
  isLightHexColor,
  resolveCanvasBgColor,
  useRackStore,
} from '../store/useRackStore';
import { DeviceTemplate, PlacedDevice, PortSpec } from '../types/rack';
import { CHASSIS_WIDTH } from '../utils/geometry';

const UNIT_PX = 28; // Height of 1U in pixels at 100% zoom
const PANEL_W_PX = 310; // Inner 19" panel width in pixels
const EAR_W_PX = 18; // Mounting ear width per side
const BODY_W_PX = PANEL_W_PX - EAR_W_PX * 2; // Chassis width between ears
const LANE_STEP_PX = 5.0; // Horizontal spacing between vertical cable lanes

type ViewFace = 'front' | 'rear';
type ViewFocus = 'front' | 'both' | 'rear';

interface ZoomAnchor {
  clientX: number;
  clientY: number;
  relX: number;
  relY: number;
}

interface DragPayload {
  kind: 'catalog' | 'move';
  id: string; // templateId or instanceId
  copy?: boolean;
}

export const Rack2DWorkspace: React.FC = () => {
  const [zoom, setZoom] = useState(1);
  const [viewFocus, setViewFocus] = useState<ViewFocus>('both');
  const [show2dCables, setShow2dCables] = useState(true);
  const [hoverSlot, setHoverSlot] = useState<{ face: ViewFace; unit: number } | null>(null);
  const activeDragRef = useRef<DragPayload | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const frontColRef = useRef<HTMLDivElement | null>(null);
  const rearColRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const panRef = useRef<{ active: boolean; x: number; y: number; sl: number; st: number }>({
    active: false,
    x: 0,
    y: 0,
    sl: 0,
    st: 0,
  });

  // Smooth zoom-to-cursor on mouse wheel in 2D workspace
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Number(Math.max(0.4, Math.min(3.0, prevZoom * factor)).toFixed(3));
      if (nextZoom === prevZoom) return;

      const sizerEl = sizerRef.current;
      if (sizerEl) {
        const rect = sizerEl.getBoundingClientRect();
        zoomAnchorRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          relX: (e.clientX - rect.left) / prevZoom,
          relY: (e.clientY - rect.top) / prevZoom,
        };
      }
      setZoom(nextZoom);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Synchronously keep the point under the cursor fixed after zoom changes
  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scrollEl = scrollRef.current;
    const sizerEl = sizerRef.current;
    if (!anchor || !scrollEl || !sizerEl) return;
    const newRect = sizerEl.getBoundingClientRect();
    const targetClientX = newRect.left + anchor.relX * zoom;
    const targetClientY = newRect.top + anchor.relY * zoom;
    scrollEl.scrollLeft += targetClientX - anchor.clientX;
    scrollEl.scrollTop += targetClientY - anchor.clientY;
    zoomAnchorRef.current = null;
  }, [zoom]);

  const centerOnView = useCallback((target: ViewFocus, smooth = true) => {
    setViewFocus(target);
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    const targetEl =
      target === 'front'
        ? frontColRef.current
        : target === 'rear'
          ? rearColRef.current
          : sizerRef.current;
    if (!targetEl) return;
    const scrollRect = scrollEl.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const targetCenterInScroll =
      targetRect.left - scrollRect.left + scrollEl.scrollLeft + targetRect.width / 2;
    const desiredLeft = Math.max(0, targetCenterInScroll - scrollEl.clientWidth / 2);
    scrollEl.scrollTo({ left: desiredLeft, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const theme = useRackStore((s) => s.theme);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const readOnly = useRackStore((s) => s.readOnly);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const isLightBg = isLightHexColor(effectiveBgColor);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);
  const selectedCableId = useRackStore((s) => s.selectedCableId);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const batchPorts = useRackStore((s) => s.batchPorts);
  const batchTargetPorts = useRackStore((s) => s.batchTargetPorts);

  const selectDevice = useRackStore((s) => s.selectDevice);
  const selectCable = useRackStore((s) => s.selectCable);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const openDeviceContextMenu = useRackStore((s) => s.openDeviceContextMenu);
  const openNoteModal = useRackStore((s) => s.openNoteModal);
  const showNotes = useRackStore((s) => s.showNotes);
  const startPlacingDevice = useRackStore((s) => s.startPlacingDevice);
  const placeDeviceAtUnit = useRackStore((s) => s.placeDeviceAtUnit);
  const placeDeviceOnShelf = useRackStore((s) => s.placeDeviceOnShelf);
  const quickAddDevice = useRackStore((s) => s.quickAddDevice);
  const moveDevice = useRackStore((s) => s.moveDevice);
  const duplicateDeviceToUnit = useRackStore((s) => s.duplicateDeviceToUnit);
  const clickPort = useRackStore((s) => s.clickPort);
  const cancelPendingPort = useRackStore((s) => s.cancelPendingPort);
  const commitBatchPorts = useRackStore((s) => s.commitBatchPorts);

  const batchSrcSet = useMemo(
    () => new Set(batchPorts.map((b) => `${b.deviceId}:${b.portId}`)),
    [batchPorts]
  );
  const batchDstSet = useMemo(
    () => new Set(batchTargetPorts.map((b) => `${b.deviceId}:${b.portId}`)),
    [batchTargetPorts]
  );

  const unitsTopDown = useMemo(
    () => Array.from({ length: rack.units }, (_, i) => rack.units - i),
    [rack.units]
  );

  // Connected ports map for LED indicators
  const connectedPortMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cables) {
      map.set(`${c.fromDeviceId}:${c.fromPortId}`, c.color);
      map.set(`${c.toDeviceId}:${c.toPortId}`, c.color);
    }
    return map;
  }, [cables]);

  const pendingPortKind = useMemo(() => {
    if (!pendingPort) return null;
    const pDev = devices.find((d) => d.instanceId === pendingPort.deviceId);
    const pTpl = pDev ? resolveDeviceTemplate(pDev) : null;
    return pTpl?.ports.find((p) => p.id === pendingPort.portId)?.kind ?? null;
  }, [pendingPort, devices]);

  // Determine active placement/move target for slot highlighting
  const activeTarget = useMemo(() => {
    if (placingTemplateId) {
      const tpl = DEVICE_CATALOG_MAP[placingTemplateId];
      if (tpl) return { kind: 'place' as const, tpl, excludeId: undefined as string | undefined };
    }
    if (movingDeviceId) {
      const dev = devices.find((d) => d.instanceId === movingDeviceId);
      const tpl = dev ? resolveDeviceTemplate(dev) : null;
      if (dev && tpl && !dev.shelfId) {
        return { kind: 'move' as const, tpl, excludeId: dev.instanceId };
      }
    }
    return null;
  }, [placingTemplateId, movingDeviceId, devices]);

  const handleSlotAction = (face: ViewFace, unit: number, dragOverride?: DragPayload | null) => {
    // 1. Handle drag-and-drop move or Ctrl+Drag copy of an existing device
    if (dragOverride?.kind === 'move') {
      if (dragOverride.copy) {
        duplicateDeviceToUnit(dragOverride.id, unit, face);
      } else {
        moveDevice(dragOverride.id, unit, face);
      }
      return;
    }

    // 2. Handle catalog drop or catalog click-to-place
    const tplId =
      dragOverride?.kind === 'catalog' ? dragOverride.id : placingTemplateId;
    if (tplId) {
      const tpl = DEVICE_CATALOG_MAP[tplId];
      if (!tpl) return;
      if (tpl.formFactor === 'shelf') {
        // Check if user dropped onto a shelf at this unit
        const shelfAtUnit = devices.find(
          (d) =>
            d.startUnit === unit &&
            d.mountSide === face &&
            DEVICE_CATALOG_MAP[d.templateId]?.visualStyle === 'shelf'
        );
        if (shelfAtUnit) {
          const spot = findFreeShelfPosition(
            devices,
            shelfAtUnit.instanceId,
            tpl.widthMm ?? 120,
            tpl.depthMm,
            resolveDeviceTemplate(shelfAtUnit)?.depthMm ?? 350
          );
          if (spot) {
            placeDeviceOnShelf(tplId, shelfAtUnit.instanceId, spot.x, spot.z);
            return;
          }
        }
        quickAddDevice(tplId);
        return;
      }
      placeDeviceAtUnit(tplId, unit, face);
      return;
    }

    // 3. Handle double-click move mode
    if (movingDeviceId) {
      moveDevice(movingDeviceId, unit, face);
    }
  };

  /** Maps a port's physical local X/Y (meters) into 2D pixel coordinates inside the rack interior */
  const getPort2DCoords = (
    dev: PlacedDevice,
    tpl: DeviceTemplate,
    port: PortSpec,
    viewFace: ViewFace
  ): { x: number; y: number } | null => {
    const isFlipped = dev.mountSide === 'rear';
    const portWorldFace: ViewFace =
      (port.face === 'front' && !isFlipped) || (port.face === 'rear' && isFlipped)
        ? 'front'
        : 'rear';
    if (portWorldFace !== viewFace) return null;

    const scaleX = BODY_W_PX / CHASSIS_WIDTH;
    const worldX = (dev.shelfOffsetX ?? 0) + (isFlipped ? -port.x : port.x);
    // Viewing from the rear mirrors X left-to-right!
    const viewX = viewFace === 'rear' ? -worldX : worldX;
    const pxX = PANEL_W_PX / 2 + viewX * scaleX;

    const topUnit = dev.startUnit + tpl.uHeight - 1;
    const topPx = (rack.units - topUnit) * UNIT_PX;
    const devH = tpl.uHeight * UNIT_PX;
    const pxY = topPx + devH / 2 - (port.y / 0.04445) * UNIT_PX;
    return { x: pxX, y: pxY };
  };

  const renderPortChip2D = (
    dev: PlacedDevice,
    tpl: DeviceTemplate,
    port: PortSpec,
    viewFace: ViewFace
  ) => {
    const pos = getPort2DCoords(dev, tpl, port, viewFace);
    if (!pos) return null;

    const portKey = `${dev.instanceId}:${port.id}`;
    const isPending =
      pendingPort?.deviceId === dev.instanceId && pendingPort?.portId === port.id;
    const isBatchSrc = batchSrcSet.has(portKey);
    const isBatchDst = batchDstSet.has(portKey);
    const connColor = connectedPortMap.get(portKey);
    const occupiedBlocked = Boolean(pendingPortKind) && Boolean(connColor) && !isPending;
    const incompatible =
      occupiedBlocked ||
      (Boolean(pendingPortKind) &&
        !isPending &&
        !isBatchSrc &&
        !checkPortCompatibility(pendingPortKind!, port.kind).ok);

    const isPower = port.kind === 'power-c13' || port.kind === 'power-c14';
    const isOptical = port.kind === 'sfp' || port.kind === 'fiber-lc';
    const w = isPower ? 12 : isOptical ? 9 : 7.5;
    const h = isPower ? 9 : 7;

    let fill = '#cbd5e1'; // Silver RJ45
    if (isPower) fill = '#1e293b';
    else if (port.kind === 'fiber-lc') fill = '#22d3ee';
    else if (port.kind === 'sfp') fill = '#64748b';
    else if (port.kind === 'console') fill = '#38bdf8';

    const highlightFill = isBatchDst
      ? '#10b981'
      : isBatchSrc
        ? '#38bdf8'
        : isPending
          ? '#f59e0b'
          : fill;
    const stroke = isBatchDst
      ? '#ffffff'
      : isBatchSrc
        ? '#ffffff'
        : isPending
          ? '#f59e0b'
          : connColor
            ? '#22c55e'
            : '#334155';

    return (
      <g
        key={`p2d-${dev.instanceId}-${port.id}`}
        data-r2d-port="1"
        style={{ cursor: incompatible ? 'not-allowed' : 'pointer', opacity: incompatible ? 0.25 : 1 }}
        onClick={(e) => {
          e.stopPropagation();
          clickPort(dev.instanceId, port.id, {
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey || e.metaKey,
          });
        }}
      >
        <title>{`${dev.label} — ${port.label} (Shift+клик: диапазон · Ctrl+клик: выбор в группу)`}</title>
        <rect
          x={pos.x - w / 2}
          y={pos.y - h / 2}
          width={w}
          height={h}
          rx={1}
          fill={highlightFill}
          stroke={stroke}
          strokeWidth={isPending || isBatchSrc || isBatchDst ? 1.6 : 0.9}
        />
        {/* Inner socket cavity */}
        <rect
          x={pos.x - w * 0.3}
          y={pos.y - h * 0.28}
          width={w * 0.6}
          height={h * 0.56}
          fill={isPower ? '#475569' : '#0b1018'}
        />
        {/* Link indicator dot */}
        {connColor && (
          <circle cx={pos.x + w * 0.3} cy={pos.y - h * 0.55} r={1.6} fill={connColor} />
        )}
      </g>
    );
  };

  const renderDevice2D = (dev: PlacedDevice, viewFace: ViewFace) => {
    if (dev.shelfId) return null; // Rendered inside its parent shelf below
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) return null;
    // Skip floor-side tower UPS and free-surface (roof/bottom/on-device) items from rail slots so they don't overlap U units
    if (tpl.formFactor === 'tower' || (dev.surface && dev.surface !== 'rack')) {
      return null;
    }

    const isPrimaryFace = dev.mountSide === viewFace;
    // On the opposite face, show rear view of deep devices (switches, routers, servers, UPS)
    const hasRearPortsOnThisFace = tpl.ports.some((p) => {
      const isFlipped = dev.mountSide === 'rear';
      const wf: ViewFace =
        (p.face === 'front' && !isFlipped) || (p.face === 'rear' && isFlipped) ? 'front' : 'rear';
      return wf === viewFace;
    });
    if (!isPrimaryFace && !hasRearPortsOnThisFace && tpl.depthMm < 200) {
      return null;
    }

    const topUnit = dev.startUnit + tpl.uHeight - 1;
    const topPx = (rack.units - topUnit) * UNIT_PX;
    const hPx = tpl.uHeight * UNIT_PX;
    const isSelected = selectedDeviceId === dev.instanceId;
    const isMoving = movingDeviceId === dev.instanceId;
    const isLightCase =
      tpl.visualStyle === 'mikrotik-switch' ||
      tpl.visualStyle === 'mikrotik-sfp' ||
      tpl.visualStyle === 'mikrotik-router' ||
      tpl.visualStyle === 'blank';

    // Shelf children resting on this shelf
    const shelfChildren =
      tpl.visualStyle === 'shelf'
        ? devices.filter((d) => d.shelfId === dev.instanceId)
        : [];

    return (
      <div
        key={`dev2d-${viewFace}-${dev.instanceId}`}
        className={`r2d-device ${isSelected ? 'selected' : ''} ${isMoving ? 'moving' : ''} ${!isPrimaryFace ? 'backside' : ''}`}
        style={{
          top: `${topPx}px`,
          height: `${hPx}px`,
        }}
        draggable={isPrimaryFace && !readOnly}
        onDragStart={(e) => {
          if (!isPrimaryFace || readOnly) return;
          e.stopPropagation();
          const isCopy = e.ctrlKey || e.metaKey;
          const payload: DragPayload = { kind: 'move', id: dev.instanceId, copy: isCopy };
          activeDragRef.current = payload;
          e.dataTransfer.setData('application/rackforge-move', dev.instanceId);
          e.dataTransfer.effectAllowed = 'copyMove';
          selectDevice(dev.instanceId);
        }}
        onDragEnd={() => {
          activeDragRef.current = null;
          setHoverSlot(null);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const isCopy = Boolean(e.ctrlKey || e.metaKey);
          if (activeDragRef.current?.kind === 'move') {
            activeDragRef.current.copy = isCopy;
          }
          e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';
          setHoverSlot({ face: viewFace, unit: dev.startUnit });
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const movedId = e.dataTransfer.getData('application/rackforge-move');
          const catId = e.dataTransfer.getData('text/plain');
          const isCopy = e.ctrlKey || e.metaKey || activeDragRef.current?.copy;
          if (movedId) {
            handleSlotAction(viewFace, dev.startUnit, { kind: 'move', id: movedId, copy: isCopy });
          } else if (catId) {
            handleSlotAction(viewFace, dev.startUnit, { kind: 'catalog', id: catId });
          }
          activeDragRef.current = null;
          setHoverSlot(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          selectDevice(dev.instanceId);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openDeviceContextMenu(dev.instanceId, e.clientX, e.clientY);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!readOnly) startMovingDevice(dev.instanceId);
        }}
        title={
          readOnly
            ? `${dev.label} (${tpl.name}) — Клик: характеристики и кабели · ПКМ: паспорт ТТХ`
            : `${dev.label} (${tpl.name}) — Перетащить: перенос · Ctrl+перетащить: копия · ПКМ: меню`
        }
      >
        <svg width={PANEL_W_PX} height={hPx} viewBox={`0 0 ${PANEL_W_PX} ${hPx}`}>
          {/* 19" Rack Mount Ears ("Уши") with oval slots & M6 screws */}
          {[0, PANEL_W_PX - EAR_W_PX].map((ex, sideIdx) => (
            <g key={`e2d-${sideIdx}`}>
              <rect
                x={ex + 0.5}
                y={0.8}
                width={EAR_W_PX - 1}
                height={hPx - 1.6}
                rx={1.2}
                fill={isLightCase ? '#c6cfd9' : '#8592a2'}
                stroke="#475569"
                strokeWidth={0.8}
              />
              {[6, hPx - 6].map((sy, sIdx) => (
                <g key={`es-${sIdx}`}>
                  <rect
                    x={ex + EAR_W_PX / 2 - 4}
                    y={sy - 2}
                    width={8}
                    height={4}
                    rx={2}
                    fill="#1e293b"
                  />
                  <circle
                    cx={ex + EAR_W_PX / 2}
                    cy={sy}
                    r={2.4}
                    fill="#e2e8f0"
                    stroke="#475569"
                    strokeWidth={0.6}
                  />
                </g>
              ))}
            </g>
          ))}

          {/* Main device body between the 2 mounting ears */}
          {tpl.visualStyle === 'shelf' ? (
            <>
              {/* Open cantilever shelf bottom lip + side rails */}
              <rect
                x={EAR_W_PX}
                y={hPx - 6}
                width={BODY_W_PX}
                height={5}
                fill="#3a4350"
                stroke="#1e293b"
                strokeWidth={0.8}
              />
              <line
                x1={EAR_W_PX + 1}
                y1={2}
                x2={EAR_W_PX + 1}
                y2={hPx - 6}
                stroke="#64748b"
                strokeWidth={1.5}
              />
              <line
                x1={PANEL_W_PX - EAR_W_PX - 1}
                y1={2}
                x2={PANEL_W_PX - EAR_W_PX - 1}
                y2={hPx - 6}
                stroke="#64748b"
                strokeWidth={1.5}
              />

              {/* Desktop devices resting on this shelf */}
              {shelfChildren.map((child) => {
                const cTpl = resolveDeviceTemplate(child);
                if (!cTpl) return null;
                const scaleX = BODY_W_PX / CHASSIS_WIDTH;
                const cw = ((cTpl.widthMm ?? 120) / 1000) * scaleX;
                const ch = Math.min(hPx - 8, ((cTpl.heightMm ?? 28) / 44.45) * UNIT_PX);
                const offsetX =
                  (child.shelfOffsetX ?? 0) * (viewFace === 'rear' ? -1 : 1);
                const cx = PANEL_W_PX / 2 + offsetX * scaleX;
                const cy = hPx - 6 - ch;
                const cSelected = selectedDeviceId === child.instanceId;
                const cLight =
                  cTpl.visualStyle === 'desktop-hex' ||
                  cTpl.visualStyle === 'desktop-switch' ||
                  cTpl.visualStyle === 'desktop-psu12v';

                return (
                  <g
                    key={`sc2d-${child.instanceId}`}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectDevice(child.instanceId);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openDeviceContextMenu(child.instanceId, e.clientX, e.clientY);
                    }}
                  >
                    <rect
                      x={cx - cw / 2}
                      y={cy}
                      width={cw}
                      height={ch}
                      rx={1.5}
                      fill={cTpl.faceplateColor}
                      stroke={cSelected ? '#3b82f6' : '#475569'}
                      strokeWidth={cSelected ? 1.8 : 0.9}
                    />
                    <rect
                      x={cx - cw / 2 + 1}
                      y={cy + 1}
                      width={cw - 2}
                      height={2.2}
                      fill={cTpl.accentColor}
                    />
                    <text
                      x={cx}
                      y={cy + 7.5}
                      textAnchor="middle"
                      fontSize={6.2}
                      fontWeight={600}
                      fill={cLight ? '#1e293b' : '#e2e8f0'}
                    >
                      {child.label.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
            </>
          ) : (
            <>
              <rect
                x={EAR_W_PX}
                y={0.8}
                width={BODY_W_PX}
                height={hPx - 1.6}
                rx={1}
                fill={
                  !isPrimaryFace
                    ? '#232a35'
                    : tpl.visualStyle === 'blank'
                      ? '#cfd4d8'
                      : tpl.faceplateColor
                }
                stroke={isSelected ? '#3b82f6' : isMoving ? '#f59e0b' : '#334155'}
                strokeWidth={isSelected || isMoving ? 1.8 : 0.9}
              />

              {/* Left brand accent bar */}
              {isPrimaryFace && tpl.visualStyle !== 'blank' && (
                <rect
                  x={EAR_W_PX + 2}
                  y={3}
                  width={3}
                  height={hPx - 6}
                  rx={1}
                  fill={tpl.accentColor}
                />
              )}

              {/* D-Link top signature stripe & LED Mode dot in 2D */}
              {isPrimaryFace && tpl.visualStyle === 'dlink-switch' && (
                <g>
                  <rect
                    x={EAR_W_PX + 1}
                    y={1}
                    width={BODY_W_PX - 2}
                    height={2}
                    fill={tpl.hasPoe ? '#f59e0b' : '#00a3c4'}
                  />
                  <circle cx={EAR_W_PX + 12} cy={hPx - 7} r={2} fill="#cbd5e1" stroke="#475569" strokeWidth={0.6} />
                </g>
              )}

              {/* MikroTik dark recessed port bezel in 2D */}
              {isPrimaryFace &&
                (tpl.visualStyle === 'mikrotik-switch' ||
                  tpl.visualStyle === 'mikrotik-sfp' ||
                  tpl.visualStyle === 'mikrotik-router') && (
                  <g>
                    <rect
                      x={EAR_W_PX + 1}
                      y={1}
                      width={BODY_W_PX - 2}
                      height={1.8}
                      fill={tpl.visualStyle === 'mikrotik-router' ? '#1d4ed8' : '#475569'}
                    />
                    <rect
                      x={EAR_W_PX + 18}
                      y={7.5}
                      width={BODY_W_PX - 34}
                      height={hPx - 10}
                      rx={1}
                      fill="#1e2530"
                      opacity={0.85}
                    />
                  </g>
                )}

              {/* Perforation pattern for TSMO FP blanking panels */}
              {isPrimaryFace && tpl.visualStyle === 'blank' && (
                <g fill="#475569" opacity={0.75}>
                  {Array.from({ length: tpl.uHeight * 3 }, (_, r) =>
                    Array.from({ length: 34 }, (_, c) => (
                      <circle
                        key={`p-${r}-${c}`}
                        cx={EAR_W_PX + 10 + c * 7.6}
                        cy={5 + r * ((hPx - 10) / Math.max(1, tpl.uHeight * 3 - 1))}
                        r={1.1}
                      />
                    ))
                  )}
                </g>
              )}

              {/* Cable Organizer 5 rings */}
              {isPrimaryFace && tpl.visualStyle === 'organizer' && (
                <g fill="none" stroke="#94a3b8" strokeWidth={2}>
                  {[0.14, 0.32, 0.5, 0.68, 0.86].map((frac, idx) => (
                    <rect
                      key={`org-${idx}`}
                      x={EAR_W_PX + BODY_W_PX * frac - 4}
                      y={4}
                      width={8}
                      height={hPx - 8}
                      rx={1.5}
                    />
                  ))}
                </g>
              )}

              {/* Server drive bays (1U / 2U / Configurable 1-6U) */}
              {isPrimaryFace &&
                (tpl.visualStyle === 'server-1u' ||
                  tpl.visualStyle === 'server-2u' ||
                  tpl.visualStyle === 'custom-server') && (() => {
                  const rows =
                    tpl.visualStyle === 'custom-server'
                      ? dev.serverConfig?.uHeight ?? tpl.uHeight
                      : tpl.uHeight;
                  const bayCount =
                    tpl.visualStyle === 'custom-server'
                      ? dev.serverConfig?.bayCount ?? rows * 4
                      : rows * 4;
                  const padX = 12;
                  const gap = 4;
                  const bayW = (BODY_W_PX - padX * 2 - gap * 3) / 4;
                  const bayH = (hPx - 8 - (rows - 1) * 3) / rows;

                  return Array.from({ length: bayCount }, (_, bIdx) => {
                    const row = Math.floor(bIdx / 4);
                    const col = bIdx % 4;
                    if (row >= rows) return null;
                    const bx = EAR_W_PX + padX + col * (bayW + gap);
                    const by = 4 + row * (bayH + 3);
                    const gb =
                      tpl.visualStyle === 'custom-server'
                        ? dev.serverConfig?.drivesGb[bIdx] ?? 0
                        : 4000;
                    const hasDrive = gb > 0;
                    return (
                      <g key={`b2d-${bIdx}`}>
                        <rect
                          x={bx}
                          y={by}
                          width={bayW}
                          height={Math.max(10, bayH)}
                          rx={1.5}
                          fill={hasDrive ? '#141921' : '#1c222b'}
                          stroke="#334155"
                          strokeWidth={0.8}
                        />
                        <rect
                          x={bx + bayW - 6}
                          y={by + 2}
                          width={4}
                          height={Math.max(6, bayH - 4)}
                          rx={0.8}
                          fill={!hasDrive ? '#475569' : gb >= 10000 ? '#10b981' : '#0ea5e9'}
                        />
                        <circle
                          cx={bx + 4}
                          cy={by + 4.5}
                          r={1.4}
                          fill={hasDrive ? '#22c55e' : '#334155'}
                        />
                        {tpl.visualStyle === 'custom-server' && bayH >= 14 && (
                          <text
                            x={bx + bayW / 2 - 2}
                            y={by + bayH / 2 + 3}
                            textAnchor="middle"
                            fontSize={8}
                            fill={hasDrive ? '#e2e8f0' : '#64748b'}
                          >
                            {hasDrive ? formatDriveGb(gb) : '—'}
                          </text>
                        )}
                      </g>
                    );
                  });
                })()}

              {/* UPS 2U Front LCD & Vent Grille */}
              {isPrimaryFace && tpl.visualStyle === 'ups-2u' && (
                <>
                  <rect
                    x={EAR_W_PX + 14}
                    y={8}
                    width={105}
                    height={hPx - 16}
                    rx={2}
                    fill="#0f141c"
                    stroke="#334155"
                  />
                  {[14, 21, 28, 35, 42].map((ly) => (
                    <line
                      key={ly}
                      x1={EAR_W_PX + 20}
                      y1={ly}
                      x2={EAR_W_PX + 112}
                      y2={ly}
                      stroke="#334155"
                      strokeWidth={1.2}
                    />
                  ))}
                  <rect
                    x={EAR_W_PX + 145}
                    y={12}
                    width={62}
                    height={hPx - 24}
                    rx={2}
                    fill="#0c4a6e"
                    stroke="#38bdf8"
                    strokeWidth={0.9}
                  />
                  <text
                    x={EAR_W_PX + 176}
                    y={hPx / 2 + 2}
                    textAnchor="middle"
                    fontSize={9}
                    fill="#7dd3fc"
                    fontFamily="monospace"
                  >
                    230V ON
                  </text>
                  <circle cx={EAR_W_PX + 236} cy={hPx / 2} r={5.5} fill="#22c55e" />
                </>
              )}

              {/* PDU red rocker switch */}
              {isPrimaryFace && tpl.visualStyle === 'pdu' && (
                <rect
                  x={PANEL_W_PX - EAR_W_PX - 22}
                  y={hPx / 2 - 6}
                  width={11}
                  height={12}
                  rx={1.5}
                  fill="#dc2626"
                  stroke="#fca5a5"
                  strokeWidth={0.7}
                />
              )}

              {/* Compact Device Name Tag pinned to the top edge so it never overlaps ports */}
              <text
                x={EAR_W_PX + 8}
                y={6.2}
                fontSize={6.1}
                fontWeight={600}
                fill={
                  !isPrimaryFace
                    ? '#94a3b8'
                    : isLightCase
                      ? '#1e293b'
                      : '#cbd5e1'
                }
              >
                {dev.label}
                {!isPrimaryFace ? ' (тыл)' : ''}
              </text>
            </>
          )}
        </svg>

        {/* Clickable 2D Ports Overlay (both for this device and any children on a shelf) */}
        <svg
          className="r2d-ports-layer"
          width={PANEL_W_PX}
          height={hPx}
          viewBox={`0 0 ${PANEL_W_PX} ${hPx}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <g style={{ pointerEvents: 'auto' }}>
            {tpl.ports.map((p) => {
              // Convert absolute rack Y back to local device Y
              const absPos = getPort2DCoords(dev, tpl, p, viewFace);
              if (!absPos) return null;
              return renderPortChip2D(
                { ...dev, startUnit: rack.units - tpl.uHeight + 1 },
                tpl,
                p,
                viewFace
              );
            })}
            {shelfChildren.map((child) => {
              const cTpl = resolveDeviceTemplate(child);
              if (!cTpl) return null;
              return cTpl.ports.map((p) =>
                renderPortChip2D(
                  { ...child, startUnit: rack.units },
                  cTpl,
                  p,
                  viewFace
                )
              );
            })}
          </g>
        </svg>

        {/* Compact colored sticky note tag in 2D */}
        {showNotes && isPrimaryFace && dev.notes?.trim() && (
          <button
            type="button"
            className={`r2d-sticky-tag sticky-color-${dev.noteColor ?? 'amber'}`}
            title={`${dev.label}: ${dev.notes.trim()}${readOnly ? '' : ' (клик — редактировать)'}`}
            onClick={(e) => {
              e.stopPropagation();
              if (!readOnly) {
                openNoteModal({ kind: 'device', deviceId: dev.instanceId });
              } else {
                selectDevice(dev.instanceId);
              }
            }}
          >
            {dev.notes.trim()}
          </button>
        )}
      </div>
    );
  };

  /** Precompute cables per face so inter-rack gap & right margin expand automatically */
  const cablesByFace = useMemo(() => {
    interface FaceCableItem {
      cab: (typeof cables)[number];
      p1: { x: number; y: number } | null;
      p2: { x: number; y: number } | null;
    }
    const buildForFace = (viewFace: ViewFace): FaceCableItem[] => {
      const list: FaceCableItem[] = [];
      for (const cab of cables) {
        const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
        const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
        const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
        const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
        const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
        const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);
        if (!fromDev || !toDev || !fromTpl || !toTpl || !fromPort || !toPort) continue;

        const p1 = getPort2DCoords(fromDev, fromTpl, fromPort, viewFace);
        const p2 = getPort2DCoords(toDev, toTpl, toPort, viewFace);
        if (p1 || p2) {
          list.push({ cab, p1, p2 });
        }
      }
      return list;
    };
    return {
      front: buildForFace('front'),
      rear: buildForFace('rear'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cables, devices, rack.units]);

  const frontCorridorW =
    show2dCables && cablesByFace.front.length > 0
      ? Math.max(54, 24 + cablesByFace.front.length * LANE_STEP_PX + 20)
      : 48;
  const rearCorridorW =
    show2dCables && cablesByFace.rear.length > 0
      ? Math.max(54, 24 + cablesByFace.rear.length * LANE_STEP_PX + 20)
      : 48;
  // Auto-expanding gap between Front and Rear so Front's right cable bundle NEVER overlaps Rear
  const dynamicDualGap = Math.max(96, frontCorridorW + 34);

  /**
   * Renders all 2D cables strictly along the RIGHT side of each rack view:
   * - Each cable drops cleanly BELOW its port row (never crossing over neighboring ports),
   *   runs right into its own vertical lane beside the right rack rail, travels vertically,
   *   and steps back up straight into the destination port.
   * - Cross-face cables (Front <-> Rear) also show a neat routed stub into the right trunk.
   */
  const render2DCablesForFace = (viewFace: ViewFace) => {
    if (!show2dCables) return null;
    const rackH = rack.units * UNIT_PX;
    const items = viewFace === 'front' ? cablesByFace.front : cablesByFace.rear;
    const rightCorridorW = viewFace === 'front' ? frontCorridorW : rearCorridorW;

    return (
      <svg
        className="r2d-cables-overlay"
        width={PANEL_W_PX + rightCorridorW}
        height={rackH + 20}
        viewBox={`0 0 ${PANEL_W_PX + rightCorridorW} ${rackH + 20}`}
      >
        {items.map(({ cab, p1, p2 }, idx) => {
          const isSel = selectedCableId === cab.id;
          // Dedicated vertical lane strictly on the RIGHT side of the cabinet frame
          const laneX = PANEL_W_PX + 18 + idx * LANE_STEP_PX;
          // Drop slightly below ports (port bottom is ~y+4.5px) so horizontal runs never cover ports
          const drop = 8.2 + (idx % 3) * 2.2;
          const strokeW = isSel ? 3 : cab.type === 'power' ? 2.2 : 1.7;

          if (p1 && p2) {
            const yDrop1 = p1.y + drop;
            const yDrop2 = p2.y + drop;
            const d = `M ${p1.x} ${p1.y} L ${p1.x} ${yDrop1} L ${laneX} ${yDrop1} L ${laneX} ${yDrop2} L ${p2.x} ${yDrop2} L ${p2.x} ${p2.y}`;
            return (
              <g key={`c2d-${viewFace}-${cab.id}`}>
                <path
                  d={d}
                  fill="none"
                  stroke={cab.color}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={isSel ? 1 : 0.88}
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectCable(cab.id);
                  }}
                >
                  <title>{cab.label}</title>
                </path>
                <circle cx={p1.x} cy={p1.y} r={2} fill={cab.color} />
                <circle cx={p2.x} cy={p2.y} r={2} fill={cab.color} />
              </g>
            );
          }

          // Cross-face cable (one end on Front, other end on Rear): clean drop below port -> right channel stub
          const pt = p1 ?? p2!;
          const yDrop = pt.y + drop;
          const d = `M ${pt.x} ${pt.y} L ${pt.x} ${yDrop} L ${laneX} ${yDrop}`;
          return (
            <g key={`c2d-cross-${viewFace}-${cab.id}`}>
              <path
                d={d}
                fill="none"
                stroke={cab.color}
                strokeWidth={strokeW}
                strokeDasharray="4 2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={isSel ? 1 : 0.82}
                style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  selectCable(cab.id);
                }}
              >
                <title>{`${cab.label} (${viewFace === 'front' ? '→ на тыл' : '→ на фронт'})`}</title>
              </path>
              <circle cx={pt.x} cy={pt.y} r={2} fill={cab.color} />
              <circle cx={laneX} cy={yDrop} r={2.2} fill={cab.color} />
            </g>
          );
        })}
      </svg>
    );
  };

  const renderRackColumn = (viewFace: ViewFace, title: string) => {
    const rackH = rack.units * UNIT_PX;

    return (
      <div
        ref={viewFace === 'front' ? frontColRef : rearColRef}
        className="r2d-column"
      >
        <button
          type="button"
          className="r2d-column-title r2d-title-btn"
          style={{ color: isLightBg ? '#0f172a' : '#f1f5f9' }}
          onClick={() => centerOnView(viewFace)}
          title="Кликните, чтобы отцентрировать этот вид по центру экрана"
        >
          {title} ({rack.units}U)
        </button>

        <div className="r2d-rack-outer">
          {/* Left unit numbers scale (like NetBox / Visio reference) */}
          <div className="r2d-unit-scale" style={{ height: `${rackH}px`, marginTop: '20px' }}>
            {unitsTopDown.map((u) => (
              <div key={`us-${viewFace}-${u}`} className="r2d-unit-num" style={{ height: `${UNIT_PX}px` }}>
                {u}
              </div>
            ))}
          </div>

          {/* Cabinet metal frame */}
          <div className="r2d-cabinet-frame" style={{ width: `${PANEL_W_PX + 24}px` }}>
            {/* Top cap with view label (FRONT / REAR) */}
            <div className="r2d-cap">
              <span className="r2d-bolt" />
              <span className="r2d-cap-meta">{viewFace === 'front' ? 'FRONT' : 'REAR'}</span>
              <span className="r2d-bolt" />
            </div>

            {/* Interior U-slots + devices + cables */}
            <div
              className="r2d-interior"
              style={{ width: `${PANEL_W_PX}px`, height: `${rackH}px` }}
              onClick={() => {
                selectDevice(null);
                selectCable(null);
              }}
            >
              {/* Background U-slot drop targets */}
              {unitsTopDown.map((u) => {
                const isHovered = hoverSlot?.face === viewFace && hoverSlot?.unit === u;
                let slotStateClass = '';
                const drag = activeDragRef.current;
                if (isHovered && (activeTarget || drag)) {
                  const targetTpl = activeTarget
                    ? activeTarget.tpl
                    : drag?.kind === 'catalog'
                      ? DEVICE_CATALOG_MAP[drag.id]
                      : drag?.kind === 'move'
                        ? (() => {
                            const d = devices.find((x) => x.instanceId === drag.id);
                            return d ? resolveDeviceTemplate(d) : null;
                          })()
                        : null;
                  const excludeId = activeTarget
                    ? activeTarget.excludeId
                    : drag?.kind === 'move' && !drag.copy
                      ? drag.id
                      : undefined;
                  if (targetTpl) {
                    const ok = canPlaceDevice(
                      devices,
                      rack.units,
                      u,
                      targetTpl.uHeight,
                      viewFace,
                      targetTpl.depthMm,
                      rack.depthMm,
                      excludeId
                    );
                    slotStateClass = ok ? 'drop-ok' : 'drop-bad';
                  }
                }

                return (
                  <div
                    key={`slot2d-${viewFace}-${u}`}
                    className={`r2d-slot ${slotStateClass}`}
                    style={{ height: `${UNIT_PX}px` }}
                    data-r2d-face={viewFace}
                    data-r2d-unit={u}
                    onMouseEnter={() => activeTarget && setHoverSlot({ face: viewFace, unit: u })}
                    onMouseLeave={() => setHoverSlot(null)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      const isCopy = Boolean(e.ctrlKey || e.metaKey);
                      if (activeDragRef.current?.kind === 'move') {
                        activeDragRef.current.copy = isCopy;
                      }
                      e.dataTransfer.dropEffect =
                        activeDragRef.current?.kind === 'move'
                          ? isCopy
                            ? 'copy'
                            : 'move'
                          : 'copy';
                      setHoverSlot({ face: viewFace, unit: u });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const movedId = e.dataTransfer.getData('application/rackforge-move');
                      const catId = e.dataTransfer.getData('text/plain');
                      const isCopy = e.ctrlKey || e.metaKey || activeDragRef.current?.copy;
                      if (movedId) {
                        handleSlotAction(viewFace, u, { kind: 'move', id: movedId, copy: isCopy });
                      } else if (catId) {
                        handleSlotAction(viewFace, u, { kind: 'catalog', id: catId });
                      }
                      activeDragRef.current = null;
                      setHoverSlot(null);
                    }}
                    onClick={(e) => {
                      if (!activeTarget) return;
                      e.stopPropagation();
                      handleSlotAction(viewFace, u);
                    }}
                  />
                );
              })}

              {/* Installed Devices on this face */}
              {devices.map((dev) => renderDevice2D(dev, viewFace))}

              {/* 2D Cables Overlay */}
              {render2DCablesForFace(viewFace)}
            </div>

            {/* Bottom base with rack physical dimensions */}
            <div className="r2d-cap">
              <span className="r2d-bolt" />
              <span className="r2d-cap-meta">
                {rack.widthMm}×{rack.depthMm} мм
              </span>
              <span className="r2d-bolt" />
            </div>
          </div>
        </div>
      </div>
    );
  };

  const colWidthPx = PANEL_W_PX + 24 + 26;
  const baseContentW = colWidthPx * 2 + dynamicDualGap + rearCorridorW + 24;
  const baseContentH = rack.units * UNIT_PX + 104;

  return (
    <section className="r2d-stage" style={{ backgroundColor: effectiveBgColor }}>
      {/* Top Floating Toolbar for 2D Controls */}
      <div className="r2d-toolbar">
        <div className="r2d-focus-group" title="Центровка рабочей области на нужном виде">
          <Crosshair size={13} style={{ opacity: 0.65, marginRight: 2 }} />
          <button
            type="button"
            className={`cam-btn ${viewFocus === 'front' ? 'active' : ''}`}
            onClick={() => centerOnView('front')}
          >
            Фронт
          </button>
          <button
            type="button"
            className={`cam-btn ${viewFocus === 'both' ? 'active' : ''}`}
            onClick={() => centerOnView('both')}
          >
            Оба
          </button>
          <button
            type="button"
            className={`cam-btn ${viewFocus === 'rear' ? 'active' : ''}`}
            onClick={() => centerOnView('rear')}
          >
            Тыл
          </button>
        </div>
        <div className="divider-v" />
        <button
          type="button"
          className={`cam-btn ${show2dCables ? 'active' : ''}`}
          onClick={() => setShow2dCables((v) => !v)}
        >
          <Cable size={13} />
          Кабели {show2dCables ? 'вкл.' : 'выкл.'}
        </button>
        <div className="divider-v" />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
          title="Уменьшить"
        >
          <ZoomOut size={14} />
        </button>
        <span className="mono-badge">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setZoom((z) => Math.min(3.0, Number((z + 0.1).toFixed(2))))}
          title="Увеличить"
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className="cam-btn"
          onClick={() => {
            setZoom(1);
            window.setTimeout(() => centerOnView(viewFocus), 30);
          }}
        >
          100%
        </button>
      </div>

      {/* Active banner when placing, moving, or visual batch-patching in 2D */}
      {(placingTemplateId || movingDeviceId) && (
        <div className="action-banner build" style={{ top: '54px' }}>
          <span>
            {movingDeviceId
              ? 'Перемещение в 2D: кликните по нужному юниту на Front или Rear'
              : 'Установка в 2D: кликните по юниту на Front (спереди) или Rear (сзади)'}
          </span>
          <button
            type="button"
            onClick={() => {
              startPlacingDevice(null);
              startMovingDevice(null);
            }}
          >
            Отмена
          </button>
        </div>
      )}

      {!placingTemplateId && !movingDeviceId && batchPorts.length > 0 && (
        <div className="action-banner cable" style={{ top: '54px' }}>
          <span>
            Группа портов: <strong>{batchPorts.length}</strong>
            {batchTargetPorts.length > 0 ? (
              <>
                {' '}→ выбрано целей: <strong>{batchTargetPorts.length}</strong> (Enter — соединить)
              </>
            ) : (
              <>
                {' '}— <strong>1 клик</strong> по стартовому порту на 2-м устройстве (или Ctrl+клик для точечных целей)
              </>
            )}
          </span>
          {batchTargetPorts.length > 0 && (
            <button type="button" onClick={() => commitBatchPorts()}>
              Соединить ({Math.min(batchPorts.length, batchTargetPorts.length)})
            </button>
          )}
          <button type="button" onClick={cancelPendingPort}>
            Сброс (Esc)
          </button>
        </div>
      )}

      {/* Dual-View 2D Canvas: Front & Rear side-by-side */}
      <div
        ref={scrollRef}
        className="r2d-scroll"
        onMouseDown={(e) => {
          // Pan canvas by dragging empty background or middle mouse button
          const target = e.target as HTMLElement | null;
          const isInteractive = Boolean(target?.closest('.r2d-device, button, input'));
          if ((e.button === 1 || (e.button === 0 && !isInteractive)) && scrollRef.current) {
            panRef.current = {
              active: true,
              x: e.clientX,
              y: e.clientY,
              sl: scrollRef.current.scrollLeft,
              st: scrollRef.current.scrollTop,
            };
          }
        }}
        onMouseMove={(e) => {
          if (!panRef.current.active || !scrollRef.current) return;
          scrollRef.current.scrollLeft = panRef.current.sl - (e.clientX - panRef.current.x);
          scrollRef.current.scrollTop = panRef.current.st - (e.clientY - panRef.current.y);
        }}
        onMouseUp={() => {
          panRef.current.active = false;
        }}
        onMouseLeave={() => {
          panRef.current.active = false;
        }}
      >
        <div className="r2d-canvas-pad">
          <div
            ref={sizerRef}
            className="r2d-zoom-sizer"
            style={{
              width: `${Math.ceil(baseContentW * zoom)}px`,
              height: `${Math.ceil(baseContentH * zoom)}px`,
            }}
          >
            <div
              className="r2d-dual-grid"
              style={{
                width: `${baseContentW}px`,
                gap: `${dynamicDualGap}px`,
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
              }}
            >
              {renderRackColumn('front', 'Front — Лицевая сторона')}
              {renderRackColumn('rear', 'Rear — Тыльная сторона')}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
