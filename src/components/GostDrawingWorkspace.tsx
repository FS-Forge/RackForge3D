import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileImage,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { resolveCanvasBgColor, useRackStore } from '../store/useRackStore';
import { GostSheetFormat, PlacedDevice } from '../types/rack';
import {
  buildCableCurve,
  computeRackStats,
  estimateCableLengthMeters,
  FRAME_THICKNESS,
  FRONT_RAIL_INSET,
  getPortWorldTransform,
  getRackTotalHeight,
  PANEL_WIDTH,
  PLINTH_HEIGHT,
  REAR_RAIL_INSET,
  U_HEIGHT,
} from '../utils/geometry';
import { runProjectAudit } from '../utils/audit';
import {
  exportGostPng,
  exportGostSvg,
  getSheetDimensionsMm,
  printGostPdf,
} from '../utils/gostExport';

/** Granular GOST / architectural scale denominators so racks fill the sheet cleanly */
const GOST_SCALES = [4, 5, 6, 7.5, 8, 10, 12, 15, 20, 25, 40, 50];
const MANUAL_SCALE_OPTIONS: (number | null)[] = [null, 5, 6, 7.5, 8, 10, 12, 15, 20];

interface IndexedDevice {
  pos: number;
  device: PlacedDevice;
}

const DOOR_RU: Record<string, string> = {
  none: 'отсутствует',
  glass: 'стеклянная',
  mesh: 'перфорированная (сетка)',
  solid: 'сплошная металлическая',
};

function truncate(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen - 1) + '…' : text;
}

/**
 * Draws a GOST 2.307 horizontal dimension line with 20-degree filled arrows and label above line.
 */
const DimHorizontal: React.FC<{
  x1: number;
  x2: number;
  yObj: number;
  yDim: number;
  label: string;
}> = ({ x1, x2, yObj, yDim, label }) => {
  const dir = yDim >= yObj ? 1 : -1;
  const midX = (x1 + x2) / 2;
  const arrowLen = 2.6;
  const arrowHalfW = 0.65;
  return (
    <g stroke="#000" strokeWidth={0.2} fill="none">
      {/* Extension lines protruding 2mm beyond dimension line */}
      <line x1={x1} y1={yObj} x2={x1} y2={yDim + dir * 2} />
      <line x1={x2} y1={yObj} x2={x2} y2={yDim + dir * 2} />
      {/* Main dimension line */}
      <line x1={x1} y1={yDim} x2={x2} y2={yDim} />
      {/* Filled GOST arrows */}
      <polygon
        points={`${x1},${yDim} ${x1 + arrowLen},${yDim - arrowHalfW} ${x1 + arrowLen},${yDim + arrowHalfW}`}
        fill="#000"
      />
      <polygon
        points={`${x2},${yDim} ${x2 - arrowLen},${yDim - arrowHalfW} ${x2 - arrowLen},${yDim + arrowHalfW}`}
        fill="#000"
      />
      <text
        x={midX}
        y={yDim - 1.1}
        textAnchor="middle"
        fontSize={2.8}
        fontStyle="italic"
        fill="#000"
        stroke="none"
      >
        {label}
      </text>
    </g>
  );
};

/**
 * Draws a GOST 2.307 vertical dimension line (text rotated -90° on the left of the line).
 */
const DimVertical: React.FC<{
  y1: number;
  y2: number;
  xObj: number;
  xDim: number;
  label: string;
}> = ({ y1, y2, xObj, xDim, label }) => {
  const dir = xDim >= xObj ? 1 : -1;
  const midY = (y1 + y2) / 2;
  const arrowLen = 2.6;
  const arrowHalfW = 0.65;
  const topY = Math.min(y1, y2);
  const botY = Math.max(y1, y2);
  return (
    <g stroke="#000" strokeWidth={0.2} fill="none">
      <line x1={xObj} y1={topY} x2={xDim + dir * 2} y2={topY} />
      <line x1={xObj} y1={botY} x2={xDim + dir * 2} y2={botY} />
      <line x1={xDim} y1={topY} x2={xDim} y2={botY} />
      <polygon
        points={`${xDim},${topY} ${xDim - arrowHalfW},${topY + arrowLen} ${xDim + arrowHalfW},${topY + arrowLen}`}
        fill="#000"
      />
      <polygon
        points={`${xDim},${botY} ${xDim - arrowHalfW},${botY - arrowLen} ${xDim + arrowHalfW},${botY - arrowLen}`}
        fill="#000"
      />
      <text
        x={xDim - 1.2}
        y={midY}
        textAnchor="middle"
        fontSize={2.8}
        fontStyle="italic"
        fill="#000"
        stroke="none"
        transform={`rotate(-90 ${xDim - 1.2} ${midY})`}
      >
        {label}
      </text>
    </g>
  );
};

export const GostDrawingWorkspace: React.FC = () => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{ active: boolean; x: number; y: number; sl: number; st: number }>({
    active: false,
    x: 0,
    y: 0,
    sl: 0,
    st: 0,
  });
  const [zoom, setZoom] = useState(1.1);
  const [activeSheet, setActiveSheet] = useState<'layout' | 'cables'>('layout');
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomAnchorRef = useRef<{
    clientX: number;
    clientY: number;
    relX: number;
    relY: number;
  } | null>(null);

  // Smooth zoom-to-cursor on mouse wheel in GOST drawing workspace
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Number(Math.max(0.45, Math.min(3.5, prevZoom * factor)).toFixed(3));
      if (nextZoom === prevZoom) return;

      const paperEl = paperRef.current;
      if (paperEl) {
        const rect = paperEl.getBoundingClientRect();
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

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scrollEl = scrollRef.current;
    const paperEl = paperRef.current;
    if (!anchor || !scrollEl || !paperEl) return;
    const newRect = paperEl.getBoundingClientRect();
    scrollEl.scrollLeft += newRect.left + anchor.relX * zoom - anchor.clientX;
    scrollEl.scrollTop += newRect.top + anchor.relY * zoom - anchor.clientY;
    zoomAnchorRef.current = null;
  }, [zoom]);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const theme = useRackStore((s) => s.theme);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const gost = useRackStore((s) => s.gost);
  const updateGost = useRackStore((s) => s.updateGost);
  const setToast = useRackStore((s) => s.setToast);

  const { w: sheetW, h: sheetH } = getSheetDimensionsMm(gost.format);

  // Inner GOST frame coordinates (20mm binding margin left, 5mm top/right/bottom)
  const frameX = 20;
  const frameY = 5;
  const frameW = sheetW - 25;
  const frameH = sheetH - 10;

  // Title block (GOST R 21.101-2020 Form 3: 185 x 55 mm at bottom-right inside frame)
  const stampW = 185;
  const stampH = 55;
  const stampX = frameX + frameW - stampW;
  const stampY = frameY + frameH - stampH;

  // Sort installed devices top-to-bottom for sequential GOST callout numbering
  const indexedDevices = useMemo<IndexedDevice[]>(() => {
    const sorted = [...devices].sort((a, b) => {
      if (b.startUnit !== a.startUnit) return b.startUnit - a.startUnit;
      if (Boolean(a.shelfId) !== Boolean(b.shelfId)) return a.shelfId ? 1 : -1;
      return (a.shelfOffsetX ?? 0) - (b.shelfOffsetX ?? 0);
    });
    return sorted.map((device, i) => ({ pos: i + 1, device }));
  }, [devices]);

  const cableScheduleRows = useMemo(() => {
    const typeRu: Record<string, string> = {
      utp: 'UTP',
      fiber: 'Оптика',
      power: '220В',
    };
    return cables.map((cab, idx) => {
      const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
      const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
      const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
      const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
      const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
      const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);

      let lenStr = '—';
      if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
        const curve = buildCableCurve(
          getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices),
          getPortWorldTransform(toDev, toTpl, toPort, rack, devices),
          rack,
          devices,
          cab,
          idx
        );
        lenStr = estimateCableLengthMeters(curve).toFixed(1);
      }

      const noteParts = [cab.vlan, cab.ipAddress, cab.endpoint].filter(Boolean);
      return {
        num: idx + 1,
        label: cab.label || `C-${String(idx + 1).padStart(2, '0')}`,
        fromText: `${fromDev?.label ?? cab.fromDeviceId} / ${fromPort?.label ?? cab.fromPortId}`,
        toText: `${toDev?.label ?? cab.toDeviceId} / ${toPort?.label ?? cab.toPortId}`,
        typeText: typeRu[cab.type] ?? cab.type,
        color: cab.color,
        lenStr,
        note: noteParts.join(' · ') || '—',
      };
    });
  }, [cables, devices, rack]);

  const sheet2Audit = useMemo(
    () => (activeSheet === 'cables' ? runProjectAudit(rack, devices, cables) : null),
    [activeSheet, rack, devices, cables]
  );

  // Real physical rack dimensions in mm
  const rackH_mm = Math.round(getRackTotalHeight(rack.units) * 1000);
  const rackW_mm = rack.widthMm;
  const rackD_mm = rack.depthMm;
  const plinth_mm = PLINTH_HEIGHT * 1000;
  const frameBeam_mm = FRAME_THICKNESS * 1000;
  const u_mm = U_HEIGHT * 1000;
  const panelW_mm = PANEL_WIDTH * 1000;
  const frontRailInset_mm = FRONT_RAIL_INSET * 1000;
  const rearRailInset_mm = REAR_RAIL_INSET * 1000;

  // Compute drawing area available for orthogonal views
  const isA4Portrait = gost.format === 'A4-portrait';
  const specArea = useMemo(() => {
    if (!gost.showSpecTable) return null;
    if (isA4Portrait) {
      return { x: frameX + 2, y: stampY - 62, w: frameW - 4, h: 59 };
    }
    // A3 landscape or A4 landscape: spec table sits right above the 185mm title block
    return { x: stampX, y: frameY + 3, w: stampW, h: stampY - frameY - 6 };
  }, [gost.showSpecTable, isA4Portrait, frameX, frameY, frameW, stampX, stampY]);

  const drawArea = useMemo(() => {
    const marginL = 17;
    const marginT = 10;
    const marginB = 14;
    if (isA4Portrait) {
      const bottomLimit = specArea ? specArea.y - 5 : stampY - 5;
      return {
        x: frameX + marginL,
        y: frameY + marginT,
        w: frameW - marginL - 12,
        h: Math.max(60, bottomLimit - (frameY + marginT) - marginB),
      };
    }
    const rightLimit = gost.showSpecTable ? stampX - 13 : frameX + frameW - 13;
    return {
      x: frameX + marginL,
      y: frameY + marginT,
      w: Math.max(70, rightLimit - (frameX + marginL)),
      h: frameH - marginT - marginB,
    };
  }, [isA4Portrait, specArea, stampX, stampY, frameX, frameY, frameW, frameH, gost.showSpecTable]);

  // Select optimal GOST scale denominator so racks render large & crisp on sheet
  const viewCount =
    (gost.showFrontView ? 1 : 0) + (gost.showSideView ? 1 : 0) + (gost.showRearView ? 1 : 0);

  const viewGap = 15;

  const autoScaleDenom = useMemo(() => {
    const totalPhysW =
      (gost.showFrontView ? rackW_mm : 0) +
      (gost.showSideView ? rackD_mm : 0) +
      (gost.showRearView ? rackW_mm : 0);
    const gapMmOnSheet = Math.max(0, viewCount - 1) * viewGap;
    const availW = Math.max(30, drawArea.w - gapMmOnSheet);
    const availH = Math.max(40, drawArea.h);

    const minDenomW = totalPhysW / availW;
    const minDenomH = rackH_mm / availH;
    const needed = Math.max(minDenomW, minDenomH);

    return GOST_SCALES.find((s) => s >= needed) ?? Math.ceil(needed);
  }, [gost.showFrontView, gost.showSideView, gost.showRearView, rackW_mm, rackD_mm, rackH_mm, drawArea, viewCount]);

  const scaleDenom = gost.customScale ?? autoScaleDenom;
  const k = 1 / scaleDenom; // mm on paper per 1 real mm

  const frontW = rackW_mm * k;
  const sideW = rackD_mm * k;
  const rackH = rackH_mm * k;

  const totalViewsW =
    (gost.showFrontView ? frontW : 0) +
    (gost.showSideView ? sideW : 0) +
    (gost.showRearView ? frontW : 0) +
    Math.max(0, viewCount - 1) * viewGap;

  const viewsOriginX = drawArea.x + Math.max(0, (drawArea.w - totalViewsW) / 2);
  const viewsOriginY = drawArea.y + Math.max(0, (drawArea.h - rackH) / 2);

  let cursorX = viewsOriginX;
  const frontX = gost.showFrontView ? cursorX : 0;
  if (gost.showFrontView) cursorX += frontW + viewGap;
  const sideX = gost.showSideView ? cursorX : 0;
  if (gost.showSideView) cursorX += sideW + viewGap;
  const rearX = gost.showRearView ? cursorX : 0;

  // Helper: map 1-indexed unit bottom to SVG Y on sheet (top of rack is viewsOriginY)
  const interiorBottomY = viewsOriginY + rackH - (plinth_mm + frameBeam_mm) * k;
  const unitTopY = (startUnit: number, uHeight: number) =>
    interiorBottomY - (startUnit - 1 + uHeight) * u_mm * k;

  // Summary metrics (separate Front / Rear / Shelf counts)
  const totals = useMemo(
    () => computeRackStats(devices, resolveDeviceTemplate),
    [devices]
  );

  // Compute non-overlapping callout shelves along the right edge of Front View (and Rear View)
  const frontCallouts = useMemo(() => {
    const items = indexedDevices
      .filter(({ device }) => device.mountSide === 'front')
      .map(({ pos, device }) => {
        const tpl = resolveDeviceTemplate(device);
        const uH = tpl?.uHeight ?? 1;
        const rawY = unitTopY(device.startUnit, uH) + (uH * u_mm * k) / 2;
        return { pos, device, anchorY: rawY, shelfY: rawY };
      })
      .sort((a, b) => a.anchorY - b.anchorY);

    const minSpacing = 5.4;
    for (let i = 1; i < items.length; i++) {
      if (items[i].shelfY - items[i - 1].shelfY < minSpacing) {
        items[i].shelfY = items[i - 1].shelfY + minSpacing;
      }
    }
    return items;
  }, [indexedDevices, interiorBottomY, u_mm, k]);

  const rearCallouts = useMemo(() => {
    const items = indexedDevices
      .filter(({ device }) => device.mountSide === 'rear')
      .map(({ pos, device }) => {
        const tpl = resolveDeviceTemplate(device);
        const uH = tpl?.uHeight ?? 1;
        const rawY = unitTopY(device.startUnit, uH) + (uH * u_mm * k) / 2;
        return { pos, device, anchorY: rawY, shelfY: rawY };
      })
      .sort((a, b) => a.anchorY - b.anchorY);

    const minSpacing = 5.4;
    for (let i = 1; i < items.length; i++) {
      if (items[i].shelfY - items[i - 1].shelfY < minSpacing) {
        items[i].shelfY = items[i - 1].shelfY + minSpacing;
      }
    }
    return items;
  }, [indexedDevices, interiorBottomY, u_mm, k]);

  // Render an orthogonal 2D schematic of one device on Front or Rear view
  const renderFaceDevice = (
    item: IndexedDevice,
    viewX: number,
    face: 'front' | 'rear'
  ) => {
    const { device } = item;
    const tpl = resolveDeviceTemplate(device);
    if (!tpl) return null;

    const panelW = panelW_mm * k;
    const railLeftX = viewX + (frontW - panelW) / 2;

    if (device.shelfId) {
      if (device.mountSide !== face) return null;
      const wMm = tpl.widthMm ?? 120;
      const hMm = tpl.heightMm ?? 28;
      const devW = wMm * k;
      const devH = hMm * k;
      const offsetX_mm = (device.shelfOffsetX ?? 0) * 1000 * (face === 'rear' ? -1 : 1);
      const cx = viewX + frontW / 2 + offsetX_mm * k;
      const shelfBottomY = unitTopY(device.startUnit, 1) + u_mm * k - 5 * k;
      const y = shelfBottomY - devH;

      return (
        <g key={`gost-${face}-${device.instanceId}`}>
          <rect
            x={cx - devW / 2}
            y={y}
            width={devW}
            height={devH}
            fill="#f8fafc"
            stroke="#000"
            strokeWidth={0.32}
          />
          <text
            x={cx}
            y={y + devH / 2 + 0.7}
            textAnchor="middle"
            fontSize={Math.min(2.1, devH * 0.58)}
            fill="#000"
          >
            {truncate(tpl.shortName, 12)}
          </text>
        </g>
      );
    }

    // Standard 19" rackmount device
    const isSameSide = device.mountSide === face;
    const devH = tpl.uHeight * u_mm * k;
    const y = unitTopY(device.startUnit, tpl.uHeight);

    // If device is mounted on the opposite side, show thin dashed silhouette on rear view (or skip shallow accessories)
    if (!isSameSide) {
      if (face === 'front') return null;
      if (tpl.depthMm < 150) return null;
      return (
        <g key={`gost-back-${device.instanceId}`}>
          <rect
            x={railLeftX + 1.5}
            y={y + 0.2}
            width={panelW - 3}
            height={devH - 0.4}
            fill="#ffffff"
            stroke="#000"
            strokeWidth={0.22}
            strokeDasharray="1.6 1"
          />
          <text
            x={viewX + frontW / 2}
            y={y + devH / 2 + 0.8}
            textAnchor="middle"
            fontSize={Math.min(2.2, devH * 0.5)}
            fill="#333"
          >
            {truncate(device.label, 24)} (тыл)
          </text>
        </g>
      );
    }

    const isBlank = tpl.visualStyle === 'blank';
    const isShelf = tpl.visualStyle === 'shelf';
    const isOrganizer = tpl.visualStyle === 'organizer';

    return (
      <g key={`gost-${face}-${device.instanceId}`}>
        <rect
          x={railLeftX}
          y={y + 0.15}
          width={panelW}
          height={devH - 0.3}
          fill={isBlank ? 'url(#gost-perf)' : isShelf ? '#f1f5f9' : '#ffffff'}
          stroke="#000"
          strokeWidth={0.38}
        />

        {/* Rack mounting ear lines */}
        <line
          x1={railLeftX + 18 * k}
          y1={y + 0.15}
          x2={railLeftX + 18 * k}
          y2={y + devH - 0.15}
          stroke="#000"
          strokeWidth={0.16}
        />
        <line
          x1={railLeftX + panelW - 18 * k}
          y1={y + 0.15}
          x2={railLeftX + panelW - 18 * k}
          y2={y + devH - 0.15}
          stroke="#000"
          strokeWidth={0.16}
        />

        {/* Specific GOST schematic details */}
        {isOrganizer &&
          [-0.16, -0.08, 0, 0.08, 0.16].map((rx, idx) => (
            <rect
              key={idx}
              x={viewX + frontW / 2 + rx * 1000 * k - 1}
              y={y + 0.6}
              width={2}
              height={devH - 1.2}
              fill="none"
              stroke="#000"
              strokeWidth={0.22}
            />
          ))}

        {tpl.visualStyle === 'ups-2u' && (
          <>
            <rect
              x={railLeftX + panelW * 0.12}
              y={y + devH * 0.22}
              width={panelW * 0.34}
              height={devH * 0.56}
              fill="url(#gost-hatch)"
              stroke="#000"
              strokeWidth={0.2}
            />
            <rect
              x={railLeftX + panelW * 0.56}
              y={y + devH * 0.28}
              width={panelW * 0.2}
              height={devH * 0.44}
              fill="#fff"
              stroke="#000"
              strokeWidth={0.22}
            />
          </>
        )}

        {(tpl.visualStyle === 'server-1u' ||
          tpl.visualStyle === 'server-2u' ||
          tpl.visualStyle === 'custom-server') && (() => {
          const rows =
            tpl.visualStyle === 'custom-server'
              ? device.serverConfig?.uHeight ?? tpl.uHeight
              : tpl.uHeight;
          const totalBays =
            tpl.visualStyle === 'custom-server'
              ? device.serverConfig?.bayCount ?? rows * 4
              : rows * 4;
          const bayW = (panelW - 44 * k) / 4 - 0.6;
          const bayH = (devH - 1.4) / rows - 0.4;
          return Array.from({ length: totalBays }, (_, bIdx) => {
            const row = Math.floor(bIdx / 4);
            const col = bIdx % 4;
            if (row >= rows) return null;
            const bx = railLeftX + 22 * k + col * (bayW + 0.6);
            const by = y + 0.7 + row * (bayH + 0.4);
            const hasDisk =
              tpl.visualStyle !== 'custom-server' ||
              (device.serverConfig?.drivesGb[bIdx] ?? 0) > 0;
            return (
              <rect
                key={`gbay-${bIdx}`}
                x={bx}
                y={by}
                width={bayW}
                height={Math.max(0.8, bayH)}
                fill={hasDisk ? '#f1f5f9' : '#ffffff'}
                stroke="#000"
                strokeWidth={0.16}
              />
            );
          });
        })()}

        {/* Port markers along faceplate */}
        {tpl.ports
          .filter((p) => p.face === 'front')
          .map((p) => (
            <rect
              key={p.id}
              x={viewX + frontW / 2 + p.x * 1000 * k - 0.45}
              y={y + devH / 2 - p.y * 1000 * k - 0.4}
              width={0.9}
              height={0.8}
              fill={p.kind === 'sfp' || p.kind === 'fiber-lc' ? '#000' : '#fff'}
              stroke="#000"
              strokeWidth={0.14}
            />
          ))}

        {/* Text label (compactly centered or top-left) */}
        {!isShelf && (
          <text
            x={viewX + frontW / 2}
            y={y + devH / 2 + 0.75}
            textAnchor="middle"
            fontSize={Math.min(2.3, devH * 0.52)}
            fill="#000"
            fontWeight={isBlank ? 400 : 500}
          >
            {truncate(device.label, 26)}
          </text>
        )}
      </g>
    );
  };

  // Optional cable schematic lines on Front view
  const renderFrontCables = () => {
    if (!gost.showCables || !gost.showFrontView) return null;
    return cables.map((cab, idx) => {
      const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
      const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
      const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
      const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
      const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
      const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);
      if (!fromDev || !toDev || !fromTpl || !toTpl || !fromPort || !toPort) return null;
      if (fromDev.mountSide !== 'front' || toDev.mountSide !== 'front') return null;
      if (fromPort.face !== 'front' || toPort.face !== 'front') return null;

      const x1 = frontX + frontW / 2 + ((fromDev.shelfOffsetX ?? 0) + fromPort.x) * 1000 * k;
      const y1 =
        unitTopY(fromDev.startUnit, fromTpl.uHeight) +
        (fromTpl.uHeight * u_mm * k) / 2 -
        fromPort.y * 1000 * k;
      const x2 = frontX + frontW / 2 + ((toDev.shelfOffsetX ?? 0) + toPort.x) * 1000 * k;
      const y2 =
        unitTopY(toDev.startUnit, toTpl.uHeight) +
        (toTpl.uHeight * u_mm * k) / 2 -
        toPort.y * 1000 * k;

      const channelX = frontX + 4 + (idx % 4) * 1.1;
      const strokeCol = gost.colorCables ? cab.color : '#000';
      const dash = cab.type === 'fiber' ? '2 1' : cab.type === 'power' ? '3 1 0.8 1' : undefined;

      return (
        <polyline
          key={`gost-cab-${cab.id}`}
          points={`${x1},${y1} ${channelX},${y1} ${channelX},${y2} ${x2},${y2}`}
          fill="none"
          stroke={strokeCol}
          strokeWidth={0.28}
          strokeDasharray={dash}
        />
      );
    });
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    exportGostSvg(svgRef.current, gost.docCode || rack.name);
    setToast('Векторный чертеж ГОСТ сохранен (SVG)');
  };

  const handleExportPng = async () => {
    if (!svgRef.current) return;
    try {
      await exportGostPng(svgRef.current, gost.format, gost.docCode || rack.name);
      setToast('Чертеж ГОСТ сохранен в высоком разрешении (PNG)');
    } catch {
      setToast('Ошибка экспорта PNG');
    }
  };

  const handlePrintPdf = () => {
    if (!svgRef.current) return;
    printGostPdf(svgRef.current, gost.format, gost.docCode || rack.name);
  };

  // Max rows visible cleanly in the spec table
  const maxSpecRows = specArea ? Math.max(4, Math.floor((specArea.h - 22) / 5.4)) : 0;
  const visibleSpecItems = indexedDevices.slice(0, maxSpecRows);
  const hiddenSpecCount = Math.max(0, indexedDevices.length - visibleSpecItems.length);

  return (
    <div className="gost-workspace">
      {/* Left Configuration Sidebar for GOST Drawing */}
      <aside className="side-panel left-panel gost-sidebar">
        <div className="inspector-header">
          <h2>Параметры чертежа ГОСТ</h2>
          <span className="mono-badge">М 1:{scaleDenom}</span>
        </div>

        <div className="panel-body">
          <div className="field">
            <label>Формат листа (ГОСТ 2.301)</label>
            <div className="segmented full">
              {(
                [
                  ['A3-landscape', 'А3 альб.'],
                  ['A4-portrait', 'А4 книж.'],
                  ['A4-landscape', 'А4 альб.'],
                ] as [GostSheetFormat, string][]
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  type="button"
                  className={`seg-btn ${gost.format === fmt ? 'active' : ''}`}
                  onClick={() => updateGost({ format: fmt })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Масштаб чертежа (ГОСТ 2.302)</label>
            <div className="preset-grid">
              {MANUAL_SCALE_OPTIONS.map((sc) => (
                <button
                  key={sc === null ? 'auto' : sc}
                  type="button"
                  className={`preset-btn ${(gost.customScale ?? null) === sc ? 'active' : ''}`}
                  onClick={() => updateGost({ customScale: sc })}
                >
                  {sc === null ? `Авто (1:${autoScaleDenom})` : `1:${sc}`}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Проекции и элементы</label>
            <div className="checkbox-stack">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showFrontView}
                  onChange={(e) => updateGost({ showFrontView: e.target.checked })}
                />
                Вид спереди (Фасад)
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showSideView}
                  onChange={(e) => updateGost({ showSideView: e.target.checked })}
                />
                Вид сбоку (Разрез глубины)
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showRearView}
                  onChange={(e) => updateGost({ showRearView: e.target.checked })}
                />
                Вид сзади (Тыл)
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showDimensions}
                  onChange={(e) => updateGost({ showDimensions: e.target.checked })}
                />
                Размеры по ГОСТ 2.307
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showCallouts}
                  onChange={(e) => updateGost({ showCallouts: e.target.checked })}
                />
                Позиционные выноски (ГОСТ 2.109)
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showSpecTable}
                  onChange={(e) => updateGost({ showSpecTable: e.target.checked })}
                />
                Спецификация оборудования на листе
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={gost.showCables}
                  onChange={(e) => updateGost({ showCables: e.target.checked })}
                />
                Схема коммутации (линии кабелей)
              </label>
              {gost.showCables && (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={gost.colorCables}
                    onChange={(e) => updateGost({ colorCables: e.target.checked })}
                  />
                  Цветные линии кабелей
                </label>
              )}
            </div>
          </div>

          <div className="field">
            <label htmlFor="gost-code">Шифр документа</label>
            <input
              id="gost-code"
              className="text-input"
              value={gost.docCode}
              onChange={(e) => updateGost({ docCode: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="gost-obj">Наименование объекта</label>
            <input
              id="gost-obj"
              className="text-input"
              value={gost.objectName}
              onChange={(e) => updateGost({ objectName: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="gost-title">Наименование чертежа</label>
            <input
              id="gost-title"
              className="text-input"
              value={gost.drawingTitle}
              onChange={(e) => updateGost({ drawingTitle: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="gost-org">Организация</label>
            <input
              id="gost-org"
              className="text-input"
              value={gost.organization}
              onChange={(e) => updateGost({ organization: e.target.value })}
            />
          </div>

          <div className="gost-grid-3">
            <div className="field">
              <label>Стадия</label>
              <input
                className="text-input"
                value={gost.stage}
                onChange={(e) => updateGost({ stage: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Лист</label>
              <input
                className="text-input"
                value={gost.sheetNumber}
                onChange={(e) => updateGost({ sheetNumber: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Листов</label>
              <input
                className="text-input"
                value={gost.sheetCount}
                onChange={(e) => updateGost({ sheetCount: e.target.value })}
              />
            </div>
          </div>

          <div className="gost-grid-2">
            <div className="field">
              <label>Разработал</label>
              <input
                className="text-input"
                value={gost.designer}
                onChange={(e) => updateGost({ designer: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Проверил</label>
              <input
                className="text-input"
                value={gost.checker}
                onChange={(e) => updateGost({ checker: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Н.контр.</label>
              <input
                className="text-input"
                value={gost.normControl}
                onChange={(e) => updateGost({ normControl: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Утвердил</label>
              <input
                className="text-input"
                value={gost.approver}
                onChange={(e) => updateGost({ approver: e.target.value })}
              />
            </div>
          </div>

          <div className="action-stack">
            <button type="button" className="tool-btn primary full" onClick={handlePrintPdf}>
              <Printer size={14} />
              Печать / Сохранить PDF (1:1)
            </button>
            <button type="button" className="secondary-btn full" onClick={handleExportSvg}>
              <Download size={14} />
              Скачать вектор (SVG для Word / CAD)
            </button>
            <button type="button" className="secondary-btn full" onClick={handleExportPng}>
              <FileImage size={14} />
              Скачать растр 300 DPI (PNG)
            </button>
          </div>
        </div>
      </aside>

      {/* Main Sheet Preview Canvas */}
      <section className="gost-canvas-stage" style={{ backgroundColor: effectiveBgColor }}>
        <div className="gost-zoom-bar">
          <div className="segmented" style={{ marginRight: 8 }}>
            <button
              type="button"
              className={`seg-btn ${activeSheet === 'layout' ? 'active' : ''}`}
              onClick={() => setActiveSheet('layout')}
            >
              Лист 1: Компоновка
            </button>
            <button
              type="button"
              className={`seg-btn ${activeSheet === 'cables' ? 'active' : ''}`}
              onClick={() => setActiveSheet('cables')}
            >
              Лист 2: Кабельный журнал ({cables.length})
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            title="Уменьшить"
          >
            <ZoomOut size={14} />
          </button>
          <span className="mono-badge">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
            title="Увеличить"
          >
            <ZoomIn size={14} />
          </button>
          <button type="button" className="cam-btn" onClick={() => setZoom(1)}>
            По экрану
          </button>
        </div>

        <div
          ref={scrollRef}
          className="gost-sheet-scroll"
          style={{ backgroundColor: effectiveBgColor }}
          onMouseDown={(e) => {
            if (e.button !== 0 || !scrollRef.current) return;
            panStateRef.current = {
              active: true,
              x: e.clientX,
              y: e.clientY,
              sl: scrollRef.current.scrollLeft,
              st: scrollRef.current.scrollTop,
            };
          }}
          onMouseMove={(e) => {
            if (!panStateRef.current.active || !scrollRef.current) return;
            scrollRef.current.scrollLeft =
              panStateRef.current.sl - (e.clientX - panStateRef.current.x);
            scrollRef.current.scrollTop =
              panStateRef.current.st - (e.clientY - panStateRef.current.y);
          }}
          onMouseUp={() => {
            panStateRef.current.active = false;
          }}
          onMouseLeave={() => {
            panStateRef.current.active = false;
          }}
        >
          <div className="gost-canvas-pad">
            <div
              ref={paperRef}
              className="gost-sheet-paper"
              style={{
                width: `${sheetW * 2.75 * zoom}px`,
                height: `${sheetH * 2.75 * zoom}px`,
              }}
            >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${sheetW} ${sheetH}`}
              width="100%"
              height="100%"
              style={{
                display: 'block',
                background: '#ffffff',
                fontFamily: "'ISOCPEUR', 'GOST type A', 'Segoe UI', Arial, sans-serif",
              }}
            >
              <defs>
                {/* Cross-hatch for UPS grille & side depth cut */}
                <pattern
                  id="gost-hatch"
                  width="2"
                  height="2"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line x1="0" y1="0" x2="0" y2="2" stroke="#000" strokeWidth="0.18" />
                </pattern>
                {/* Fine perforation dot pattern for TSMO FP-1.4 blanking panels */}
                <pattern id="gost-perf" width="1.4" height="1.4" patternUnits="userSpaceOnUse">
                  <rect width="1.4" height="1.4" fill="#f1f5f9" />
                  <circle cx="0.7" cy="0.7" r="0.26" fill="#334155" />
                </pattern>
              </defs>

              {/* Sheet outer boundary (GOST 2.301 thin border) */}
              <rect
                x={0.25}
                y={0.25}
                width={sheetW - 0.5}
                height={sheetH - 0.5}
                fill="#ffffff"
                stroke="#888"
                strokeWidth={0.25}
              />

              {/* Inner main GOST drawing frame (20mm left binding margin, 5mm top/right/bottom) */}
              <rect
                x={frameX}
                y={frameY}
                width={frameW}
                height={frameH}
                fill="none"
                stroke="#000"
                strokeWidth={0.65}
              />

              {/* Left binding filing stamp (ГОСТ Р 21.101-2020: 145x12mm vertical strip on left margin) */}
              <g transform={`translate(${frameX}, ${frameY + frameH}) rotate(-90)`}>
                <rect x={0} y={-12} width={145} height={12} fill="none" stroke="#000" strokeWidth={0.3} />
                <line x1={0} y1={-5} x2={145} y2={-5} stroke="#000" strokeWidth={0.25} />
                {[25, 60, 85, 110].map((lx) => (
                  <line key={lx} x1={lx} y1={-12} x2={lx} y2={0} stroke="#000" strokeWidth={0.25} />
                ))}
                <text x={12.5} y={-7.5} textAnchor="middle" fontSize={2.2} fill="#000">Инв. № подл.</text>
                <text x={42.5} y={-7.5} textAnchor="middle" fontSize={2.2} fill="#000">Подп. и дата</text>
                <text x={72.5} y={-7.5} textAnchor="middle" fontSize={2.2} fill="#000">Взам. инв. №</text>
                <text x={97.5} y={-7.5} textAnchor="middle" fontSize={2.2} fill="#000">Инв. № дубл.</text>
                <text x={127.5} y={-7.5} textAnchor="middle" fontSize={2.2} fill="#000">Подп. и дата</text>
              </g>

              {/* ================= SHEET 2: CABLE SCHEDULE TABLE (ЛИСТ 2 — КАБЕЛЬНЫЙ ЖУРНАЛ) ================= */}
              {activeSheet === 'cables' && (() => {
                const startX = frameX + 6;
                const startY = frameY + 7;
                const availW = frameW - 12;
                const rowH = 5.0;
                const headerH = 7.0;
                // Maximum vertical space above stamp block on right vs full height on left
                const maxBottomFull = frameY + frameH - 8;
                const maxBottomAboveStamp = stampY - 8;

                // Use 2-column split on landscape A3 if more than 32 cables
                const useTwoCols = gost.format === 'A3-landscape' && cableScheduleRows.length > 32;
                const colGap = 6;
                const tableW = useTwoCols ? (availW - colGap) / 2 : availW;

                const renderScheduleBlock = (
                  rowsSlice: typeof cableScheduleRows,
                  bx: number,
                  by: number,
                  bw: number,
                  keyPrefix: string
                ) => {
                  const cNum = 9;
                  const cLbl = bw * 0.14;
                  const cFrom = bw * 0.22;
                  const cTo = bw * 0.22;
                  const cType = bw * 0.1;
                  const cLen = 13;
                  const cNote = Math.max(18, bw - cNum - cLbl - cFrom - cTo - cType - cLen);
                  const xs = [
                    bx,
                    bx + cNum,
                    bx + cNum + cLbl,
                    bx + cNum + cLbl + cFrom,
                    bx + cNum + cLbl + cFrom + cTo,
                    bx + cNum + cLbl + cFrom + cTo + cType,
                    bx + cNum + cLbl + cFrom + cTo + cType + cLen,
                    bx + bw,
                  ];
                  const totalH = headerH + Math.max(1, rowsSlice.length) * rowH;

                  return (
                    <g key={keyPrefix}>
                      <rect x={bx} y={by} width={bw} height={totalH} fill="#fff" stroke="#000" strokeWidth={0.45} />
                      <line x1={bx} y1={by + headerH} x2={bx + bw} y2={by + headerH} stroke="#000" strokeWidth={0.4} />
                      {xs.slice(1, -1).map((cx, i) => (
                        <line key={`${keyPrefix}-c-${i}`} x1={cx} y1={by} x2={cx} y2={by + totalH} stroke="#000" strokeWidth={0.22} />
                      ))}
                      <text x={xs[0] + cNum / 2} y={by + 4.5} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">№</text>
                      <text x={xs[1] + cLbl / 2} y={by + 4.5} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Маркировка</text>
                      <text x={xs[2] + cFrom / 2} y={by + 4.5} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Откуда (Устр. / Порт)</text>
                      <text x={xs[3] + cTo / 2} y={by + 4.5} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Куда (Устр. / Порт)</text>
                      <text x={xs[4] + cType / 2} y={by + 4.5} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Тип</text>
                      <text x={xs[5] + cLen / 2} y={by + 4.5} textAnchor="middle" fontSize={2.2} fontWeight={600} fill="#000">L, м</text>
                      <text x={xs[6] + cNote / 2} y={by + 4.5} textAnchor="middle" fontSize={2.2} fontWeight={600} fill="#000">VLAN / IP / Прим.</text>

                      {rowsSlice.length === 0 ? (
                        <text x={bx + bw / 2} y={by + headerH + 3.5} textAnchor="middle" fontSize={2.4} fill="#555">
                          Кабельные соединения в проекте отсутствуют
                        </text>
                      ) : (
                        rowsSlice.map((r, rIdx) => {
                          const ry = by + headerH + rIdx * rowH;
                          return (
                            <g key={`${keyPrefix}-r-${r.num}`}>
                              {rIdx > 0 && (
                                <line x1={bx} y1={ry} x2={bx + bw} y2={ry} stroke="#000" strokeWidth={0.16} />
                              )}
                              <text x={xs[0] + cNum / 2} y={ry + 3.4} textAnchor="middle" fontSize={2.15} fill="#000">{r.num}</text>
                              <text x={xs[1] + 1.2} y={ry + 3.4} fontSize={2.1} fill="#000">{truncate(r.label, useTwoCols ? 14 : 20)}</text>
                              <text x={xs[2] + 1.2} y={ry + 3.4} fontSize={2.05} fill="#000">{truncate(r.fromText, useTwoCols ? 22 : 34)}</text>
                              <text x={xs[3] + 1.2} y={ry + 3.4} fontSize={2.05} fill="#000">{truncate(r.toText, useTwoCols ? 22 : 34)}</text>
                              {gost.colorCables && (
                                <rect x={xs[4] + 1.2} y={ry + 1.4} width={2.2} height={2.2} fill={r.color} stroke="#000" strokeWidth={0.15} />
                              )}
                              <text x={xs[4] + (gost.colorCables ? 4.4 : 1.5)} y={ry + 3.4} fontSize={2.05} fill="#000">{r.typeText}</text>
                              <text x={xs[5] + cLen / 2} y={ry + 3.4} textAnchor="middle" fontSize={2.1} fill="#000">{r.lenStr}</text>
                              <text x={xs[6] + 1.2} y={ry + 3.4} fontSize={2.0} fill="#000">{truncate(r.note, useTwoCols ? 18 : 34)}</text>
                            </g>
                          );
                        })
                      )}
                    </g>
                  );
                };

                const leftMaxRows = Math.max(1, Math.floor((maxBottomFull - (startY + 8) - headerH) / rowH));
                const rightMaxRows = Math.max(1, Math.floor((maxBottomAboveStamp - (startY + 8) - headerH) / rowH));
                const singleMaxRows = rightMaxRows;

                const col1Rows = useTwoCols
                  ? cableScheduleRows.slice(0, leftMaxRows)
                  : cableScheduleRows.slice(0, singleMaxRows);
                const col2Rows = useTwoCols
                  ? cableScheduleRows.slice(leftMaxRows, leftMaxRows + rightMaxRows)
                  : [];
                const shownTotal = col1Rows.length + col2Rows.length;
                const overflowCount = Math.max(0, cableScheduleRows.length - shownTotal);

                return (
                  <g name="gost-sheet-2-cables">
                    <text x={startX} y={startY + 3.5} fontSize={3.8} fontWeight={600} fill="#000">
                      Кабельный журнал и таблица соединений — {rack.name}
                    </text>
                    <text x={frameX + frameW - 6} y={startY + 3.5} textAnchor="end" fontSize={2.5} fill="#333">
                      Всего кабелей: {cables.length} шт.
                      {sheet2Audit
                        ? ` · Крепёж M6: ${sheet2Audit.mountingHardware.m6SetsWithSpare} компл. (${sheet2Audit.mountingHardware.packsOf50} уп.)`
                        : ''}
                    </text>

                    {renderScheduleBlock(col1Rows, startX, startY + 7, tableW, 's2-left')}
                    {useTwoCols &&
                      col2Rows.length > 0 &&
                      renderScheduleBlock(col2Rows, startX + tableW + colGap, startY + 7, tableW, 's2-right')}

                    {overflowCount > 0 && (
                      <text
                        x={startX}
                        y={stampY - 3}
                        fontSize={2.3}
                        fontStyle="italic"
                        fill="#333"
                      >
                        …не поместилось на лист: {overflowCount} строк (полный журнал доступен в выгрузке Excel .xlsx / CSV)
                      </text>
                    )}
                  </g>
                );
              })()}

              {/* ================= SHEET 1: FRONT / SIDE / REAR VIEWS + SPEC ================= */}
              {activeSheet === 'layout' && (
                <g name="gost-sheet-1-layout">
              {/* ================= FRONT VIEW (ВИД СПЕРЕДИ) ================= */}
              {gost.showFrontView && (
                <g>
                  <text
                    x={frontX + frontW / 2}
                    y={viewsOriginY - 4.5}
                    textAnchor="middle"
                    fontSize={3.6}
                    fontStyle="italic"
                    fontWeight={600}
                    fill="#000"
                  >
                    Вид спереди (М 1:{scaleDenom})
                  </text>

                  {/* Centerline (GOST 2.303 dash-dot) */}
                  <line
                    x1={frontX + frontW / 2}
                    y1={viewsOriginY - 2}
                    x2={frontX + frontW / 2}
                    y2={viewsOriginY + rackH + 2}
                    stroke="#444"
                    strokeWidth={0.16}
                    strokeDasharray="6 1.5 1 1.5"
                  />

                  {/* Outer cabinet body */}
                  <rect
                    x={frontX}
                    y={viewsOriginY}
                    width={frontW}
                    height={rackH}
                    fill="none"
                    stroke="#000"
                    strokeWidth={0.55}
                  />
                  {/* Top roof beam & bottom plinth lines */}
                  <line
                    x1={frontX}
                    y1={viewsOriginY + frameBeam_mm * k}
                    x2={frontX + frontW}
                    y2={viewsOriginY + frameBeam_mm * k}
                    stroke="#000"
                    strokeWidth={0.32}
                  />
                  <line
                    x1={frontX}
                    y1={interiorBottomY}
                    x2={frontX + frontW}
                    y2={interiorBottomY}
                    stroke="#000"
                    strokeWidth={0.32}
                  />
                  <line
                    x1={frontX}
                    y1={viewsOriginY + rackH - plinth_mm * k}
                    x2={frontX + frontW}
                    y2={viewsOriginY + rackH - plinth_mm * k}
                    stroke="#000"
                    strokeWidth={0.35}
                  />

                  {/* 19" vertical mounting rails */}
                  {(() => {
                    const panelW = panelW_mm * k;
                    const leftRailX = frontX + (frontW - panelW) / 2;
                    const rightRailX = leftRailX + panelW;
                    const railTopY = viewsOriginY + frameBeam_mm * k;
                    const railH = rack.units * u_mm * k;
                    return (
                      <g>
                        <rect
                          x={leftRailX - 1.2}
                          y={railTopY}
                          width={1.2}
                          height={railH}
                          fill="#e5e7eb"
                          stroke="#000"
                          strokeWidth={0.2}
                        />
                        <rect
                          x={rightRailX}
                          y={railTopY}
                          width={1.2}
                          height={railH}
                          fill="#e5e7eb"
                          stroke="#000"
                          strokeWidth={0.2}
                        />

                        {/* Unit grid & labels along left rail */}
                        {Array.from({ length: rack.units }, (_, idx) => {
                          const u = idx + 1;
                          const yBot = interiorBottomY - (u - 1) * u_mm * k;
                          const yMid = yBot - (u_mm * k) / 2;
                          const showLabel = rack.units <= 28 || u % 2 === 1 || u === rack.units;
                          return (
                            <g key={`fu-${u}`}>
                              <line
                                x1={leftRailX - 1.2}
                                y1={yBot}
                                x2={rightRailX + 1.2}
                                y2={yBot}
                                stroke="#cbd5e1"
                                strokeWidth={0.12}
                                strokeDasharray="1 1"
                              />
                              {showLabel && (
                                <text
                                  x={leftRailX - 1.8}
                                  y={yMid + 0.65}
                                  textAnchor="end"
                                  fontSize={Math.min(2.1, u_mm * k * 0.68)}
                                  fill="#000"
                                >
                                  {u}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })()}

                  {/* Devices on front view */}
                  {indexedDevices.map((item) => renderFaceDevice(item, frontX, 'front'))}

                  {/* Optional cable lines */}
                  {renderFrontCables()}

                  {/* GOST 2.109 Position Callouts */}
                  {gost.showCallouts &&
                    frontCallouts.map((c) => {
                      const panelRight = frontX + (frontW + panelW_mm * k) / 2;
                      const leaderStartX = panelRight - 1.5;
                      const elbowX = frontX + frontW + 4.5;
                      const shelfEndX = elbowX + 6.5;
                      return (
                        <g key={`call-f-${c.pos}`} stroke="#000" strokeWidth={0.2}>
                          <circle cx={leaderStartX} cy={c.anchorY} r={0.45} fill="#000" />
                          <polyline
                            points={`${leaderStartX},${c.anchorY} ${elbowX},${c.shelfY} ${shelfEndX},${c.shelfY}`}
                            fill="none"
                          />
                          <text
                            x={elbowX + 3.2}
                            y={c.shelfY - 0.8}
                            textAnchor="middle"
                            fontSize={2.8}
                            fontStyle="italic"
                            fill="#000"
                            stroke="none"
                          >
                            {c.pos}
                          </text>
                        </g>
                      );
                    })}

                  {/* GOST 2.307 Dimensions on Front View */}
                  {gost.showDimensions && (
                    <>
                      <DimVertical
                        y1={viewsOriginY}
                        y2={viewsOriginY + rackH}
                        xObj={frontX}
                        xDim={frontX - 12}
                        label={`${rackH_mm}`}
                      />
                      <DimVertical
                        y1={viewsOriginY + frameBeam_mm * k}
                        y2={interiorBottomY}
                        xObj={frontX}
                        xDim={frontX - 6}
                        label={`${rack.units}U (${Math.round(rack.units * u_mm)})`}
                      />
                      <DimHorizontal
                        x1={frontX}
                        x2={frontX + frontW}
                        yObj={viewsOriginY + rackH}
                        yDim={viewsOriginY + rackH + 9}
                        label={`${rackW_mm}`}
                      />
                    </>
                  )}
                </g>
              )}

              {/* ================= SIDE VIEW (ВИД СБОКУ / ГЛУБИНА) ================= */}
              {gost.showSideView && (
                <g>
                  <text
                    x={sideX + sideW / 2}
                    y={viewsOriginY - 4.5}
                    textAnchor="middle"
                    fontSize={3.6}
                    fontStyle="italic"
                    fontWeight={600}
                    fill="#000"
                  >
                    Вид сбоку (разрез)
                  </text>

                  {/* Outer depth profile */}
                  <rect
                    x={sideX}
                    y={viewsOriginY}
                    width={sideW}
                    height={rackH}
                    fill="none"
                    stroke="#000"
                    strokeWidth={0.55}
                  />
                  {/* Front & Rear 19" rail vertical reference lines */}
                  <line
                    x1={sideX + frontRailInset_mm * k}
                    y1={viewsOriginY + frameBeam_mm * k}
                    x2={sideX + frontRailInset_mm * k}
                    y2={interiorBottomY}
                    stroke="#000"
                    strokeWidth={0.3}
                    strokeDasharray="3 1.2"
                  />
                  <line
                    x1={sideX + sideW - rearRailInset_mm * k}
                    y1={viewsOriginY + frameBeam_mm * k}
                    x2={sideX + sideW - rearRailInset_mm * k}
                    y2={interiorBottomY}
                    stroke="#000"
                    strokeWidth={0.3}
                    strokeDasharray="3 1.2"
                  />
                  {/* Front / Rear labels */}
                  <text x={sideX + 2} y={viewsOriginY + rackH + 3.5} fontSize={2.2} fill="#444">
                    Фронт
                  </text>
                  <text
                    x={sideX + sideW - 2}
                    y={viewsOriginY + rackH + 3.5}
                    textAnchor="end"
                    fontSize={2.2}
                    fill="#444"
                  >
                    Тыл
                  </text>

                  {/* Side depth silhouettes of every installed device */}
                  {indexedDevices.map(({ pos, device }) => {
                    const tpl = resolveDeviceTemplate(device);
                    if (!tpl) return null;
                    const dW = tpl.depthMm * k;
                    const devH = device.shelfId
                      ? (tpl.heightMm ?? 28) * k
                      : tpl.uHeight * u_mm * k;
                    const y = device.shelfId
                      ? unitTopY(device.startUnit, 1) + u_mm * k - 5 * k - devH
                      : unitTopY(device.startUnit, tpl.uHeight);
                    const shelfInsetMm = device.shelfId
                      ? (device.shelfOffsetZ ?? 0.012) * 1000
                      : 0;
                    const x =
                      device.mountSide === 'front'
                        ? sideX + (frontRailInset_mm + shelfInsetMm) * k
                        : sideX + sideW - (rearRailInset_mm + shelfInsetMm) * k - dW;
                    const overDepth = x + dW > sideX + sideW - 2;

                    return (
                      <g key={`side-${device.instanceId}`}>
                        <rect
                          x={x}
                          y={y + 0.15}
                          width={dW}
                          height={devH - 0.3}
                          fill={device.mountSide === 'rear' ? 'url(#gost-hatch)' : '#f8fafc'}
                          stroke={overDepth ? '#dc2626' : '#000'}
                          strokeWidth={0.3}
                        />
                        {dW > 8 && (
                          <text
                            x={x + dW / 2}
                            y={y + devH / 2 + 0.7}
                            textAnchor="middle"
                            fontSize={Math.min(2.1, devH * 0.52)}
                            fill="#000"
                          >
                            {pos}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {gost.showDimensions && (
                    <DimHorizontal
                      x1={sideX}
                      x2={sideX + sideW}
                      yObj={viewsOriginY + rackH}
                      yDim={viewsOriginY + rackH + 9}
                      label={`${rackD_mm}`}
                    />
                  )}
                </g>
              )}

              {/* ================= REAR VIEW (ВИД СЗАДИ) ================= */}
              {gost.showRearView && (
                <g>
                  <text
                    x={rearX + frontW / 2}
                    y={viewsOriginY - 4.5}
                    textAnchor="middle"
                    fontSize={3.6}
                    fontStyle="italic"
                    fontWeight={600}
                    fill="#000"
                  >
                    Вид сзади
                  </text>
                  <rect
                    x={rearX}
                    y={viewsOriginY}
                    width={frontW}
                    height={rackH}
                    fill="none"
                    stroke="#000"
                    strokeWidth={0.55}
                  />
                  {indexedDevices.map((item) => renderFaceDevice(item, rearX, 'rear'))}

                  {gost.showCallouts &&
                    rearCallouts.map((c) => {
                      const panelRight = rearX + (frontW + panelW_mm * k) / 2;
                      const leaderStartX = panelRight - 1.5;
                      const elbowX = rearX + frontW + 4.5;
                      const shelfEndX = elbowX + 6.5;
                      return (
                        <g key={`call-r-${c.pos}`} stroke="#000" strokeWidth={0.2}>
                          <circle cx={leaderStartX} cy={c.anchorY} r={0.45} fill="#000" />
                          <polyline
                            points={`${leaderStartX},${c.anchorY} ${elbowX},${c.shelfY} ${shelfEndX},${c.shelfY}`}
                            fill="none"
                          />
                          <text
                            x={elbowX + 3.2}
                            y={c.shelfY - 0.8}
                            textAnchor="middle"
                            fontSize={2.8}
                            fontStyle="italic"
                            fill="#000"
                            stroke="none"
                          >
                            {c.pos}
                          </text>
                        </g>
                      );
                    })}
                </g>
              )}

              {/* ================= SPECIFICATION TABLE (ГОСТ Р 21.110-2013) ================= */}
              {specArea && (
                <g>
                  <text
                    x={specArea.x + specArea.w / 2}
                    y={specArea.y + 4.2}
                    textAnchor="middle"
                    fontSize={3.4}
                    fontStyle="italic"
                    fontWeight={600}
                    fill="#000"
                  >
                    Спецификация оборудования шкафа
                  </text>

                  {(() => {
                    const tx = specArea.x;
                    const ty = specArea.y + 6.5;
                    const tw = specArea.w;
                    const headerH = 6.5;
                    const rowH = 5.4;
                    // Column widths summing to tw (185mm on A3/A4)
                    const cPos = 10;
                    const cUnit = 16;
                    const cDepth = 16;
                    const cPower = 15;
                    const cNote = 24;
                    const cName = tw - (cPos + cUnit + cDepth + cPower + cNote);

                    const cols = [
                      tx,
                      tx + cPos,
                      tx + cPos + cUnit,
                      tx + cPos + cUnit + cName,
                      tx + cPos + cUnit + cName + cDepth,
                      tx + cPos + cUnit + cName + cDepth + cPower,
                      tx + tw,
                    ];

                    const totalRows = visibleSpecItems.length + (hiddenSpecCount > 0 ? 1 : 0);
                    const tableH = headerH + Math.max(1, totalRows) * rowH + 6.5;

                    return (
                      <g>
                        {/* Outer table border */}
                        <rect
                          x={tx}
                          y={ty}
                          width={tw}
                          height={tableH}
                          fill="#fff"
                          stroke="#000"
                          strokeWidth={0.45}
                        />
                        {/* Header bottom line */}
                        <line
                          x1={tx}
                          y1={ty + headerH}
                          x2={tx + tw}
                          y2={ty + headerH}
                          stroke="#000"
                          strokeWidth={0.4}
                        />
                        {/* Column verticals */}
                        {cols.slice(1, -1).map((cx, idx) => (
                          <line
                            key={`sc-${idx}`}
                            x1={cx}
                            y1={ty}
                            x2={cx}
                            y2={ty + tableH - 6.5}
                            stroke="#000"
                            strokeWidth={0.22}
                          />
                        ))}

                        {/* Header labels */}
                        <text x={cols[0] + cPos / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.4} fontWeight={600} fill="#000">Поз.</text>
                        <text x={cols[1] + cUnit / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.4} fontWeight={600} fill="#000">Юнит</text>
                        <text x={cols[2] + cName / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.4} fontWeight={600} fill="#000">Наименование / модель</text>
                        <text x={cols[3] + cDepth / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Глуб., мм</text>
                        <text x={cols[4] + cPower / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Мощн., Вт</text>
                        <text x={cols[5] + cNote / 2} y={ty + 4.3} textAnchor="middle" fontSize={2.3} fontWeight={600} fill="#000">Прим.</text>

                        {/* Device rows */}
                        {visibleSpecItems.map(({ pos, device }, rIdx) => {
                          const tpl = resolveDeviceTemplate(device);
                          const ry = ty + headerH + rIdx * rowH;
                          const endU = device.startUnit + (tpl?.uHeight ?? 1) - 1;
                          const uText = device.shelfId
                            ? `П(${device.startUnit}U)`
                            : (tpl?.uHeight ?? 1) > 1
                              ? `${device.startUnit}-${endU}U`
                              : `${device.startUnit}U`;
                          const noteText = device.shelfId
                            ? 'На полке'
                            : device.mountSide === 'rear'
                              ? 'Тыл'
                              : 'Фронт';
                          return (
                            <g key={`sr-${device.instanceId}`}>
                              <line x1={tx} y1={ry + rowH} x2={tx + tw} y2={ry + rowH} stroke="#000" strokeWidth={0.18} />
                              <text x={cols[0] + cPos / 2} y={ry + 3.8} textAnchor="middle" fontSize={2.4} fill="#000">{pos}</text>
                              <text x={cols[1] + cUnit / 2} y={ry + 3.8} textAnchor="middle" fontSize={2.3} fill="#000">{uText}</text>
                              <text x={cols[2] + 1.5} y={ry + 3.8} fontSize={2.25} fill="#000">
                                {truncate(`${device.label} — ${tpl?.name ?? ''}`, 42)}
                              </text>
                              <text x={cols[3] + cDepth / 2} y={ry + 3.8} textAnchor="middle" fontSize={2.3} fill="#000">{tpl?.depthMm ?? '—'}</text>
                              <text x={cols[4] + cPower / 2} y={ry + 3.8} textAnchor="middle" fontSize={2.3} fill="#000">{tpl?.powerW ?? 0}</text>
                              <text x={cols[5] + cNote / 2} y={ry + 3.8} textAnchor="middle" fontSize={2.2} fill="#000">{noteText}</text>
                            </g>
                          );
                        })}

                        {hiddenSpecCount > 0 && (
                          <g>
                            <line
                              x1={tx}
                              y1={ty + headerH + (visibleSpecItems.length + 1) * rowH}
                              x2={tx + tw}
                              y2={ty + headerH + (visibleSpecItems.length + 1) * rowH}
                              stroke="#000"
                              strokeWidth={0.18}
                            />
                            <text
                              x={tx + tw / 2}
                              y={ty + headerH + visibleSpecItems.length * rowH + 3.8}
                              textAnchor="middle"
                              fontSize={2.2}
                              fontStyle="italic"
                              fill="#333"
                            >
                              …и еще позиций: {hiddenSpecCount} (полный перечень в выгрузке BOM / CSV)
                            </text>
                          </g>
                        )}

                        {/* Totals footer row */}
                        <line
                          x1={tx}
                          y1={ty + tableH - 6.5}
                          x2={tx + tw}
                          y2={ty + tableH - 6.5}
                          stroke="#000"
                          strokeWidth={0.35}
                        />
                        <text x={tx + 2} y={ty + tableH - 2.3} fontSize={2.3} fontWeight={600} fill="#000">
                          Итого: Фронт {totals.frontUsedU}/{rack.units}U, Тыл {totals.rearUsedU}/{rack.units}U{totals.shelfDeviceCount > 0 ? ` (+${totals.shelfDeviceCount} на полках)` : ''} | {totals.totalPowerW} Вт | {totals.totalWeightKg.toFixed(1)} кг | Каб.: {cables.length}
                        </text>

                        {/* Technical notes below spec table (when vertical room allows, e.g. A3) */}
                        {!isA4Portrait && ty + tableH + 22 < stampY && (
                          <g transform={`translate(${tx}, ${ty + tableH + 5})`}>
                            <text x={0} y={3} fontSize={2.7} fontWeight={600} fill="#000">
                              Технические данные шкафа:
                            </text>
                            <text x={0} y={7.2} fontSize={2.35} fill="#000">
                              1. Исполнение: {rack.structure === 'wall-cabinet' ? 'шкаф настенный 19"' : rack.structure === 'cabinet' ? 'шкаф напольный 19"' : 'открытая рама 19"'}, {rack.units}U, {rack.widthMm}×{rack.depthMm}×{rackH_mm} мм.
                            </text>
                            <text x={0} y={11} fontSize={2.35} fill="#000">
                              2. Окраска: {rack.color.toUpperCase()} (порошковое покрытие). Передняя дверь: {DOOR_RU[rack.frontDoorType]}, задняя: {DOOR_RU[rack.rearDoorType]}.
                            </text>
                            <text x={0} y={14.8} fontSize={2.35} fill="#000">
                              3. Укладка кабелей: {rack.cableRoutingMode === 'tia-942' ? 'по стандарту TIA-942 (слаботочка слева, 220В справа)' : rack.cableRoutingMode === 'nearest' ? 'в ближайший вертикальный канал' : 'кратчайшая прямая'}.
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })()}
                </g>
              )}
                </g>
              )}

              {/* ================= GOST R 21.101-2020 TITLE BLOCK (ФОРМА 3: 185 x 55 мм) ================= */}
              <g transform={`translate(${stampX}, ${stampY})`} stroke="#000" fill="none">
                {/* Outer border */}
                <rect x={0} y={0} width={185} height={55} fill="#ffffff" strokeWidth={0.65} />

                {/* Left block (65mm wide): 11 rows x 5mm */}
                <line x1={65} y1={0} x2={65} y2={55} strokeWidth={0.55} />
                {[7, 17, 27, 37, 55].map((vx) => (
                  <line key={vx} x1={vx} y1={0} x2={vx} y2={25} strokeWidth={0.25} />
                ))}
                {[17, 40, 55].map((vx) => (
                  <line key={`b-${vx}`} x1={vx} y1={25} x2={vx} y2={55} strokeWidth={0.25} />
                ))}
                {/* Horizontal grid lines inside left 65mm block */}
                {[5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((hy) => (
                  <line
                    key={hy}
                    x1={0}
                    y1={hy}
                    x2={65}
                    y2={hy}
                    strokeWidth={hy === 25 ? 0.5 : 0.22}
                  />
                ))}

                {/* Right block (120mm wide: X = 65..185) */}
                {/* Row 1: Doc code (0..10mm) */}
                <line x1={65} y1={10} x2={185} y2={10} strokeWidth={0.5} />
                {/* Row 2: Object name (10..25mm) */}
                <line x1={65} y1={25} x2={185} y2={25} strokeWidth={0.5} />
                {/* Row 3: Drawing title (25..40mm) + Stage/Sheet/Sheets (X=135..185) */}
                <line x1={135} y1={25} x2={135} y2={55} strokeWidth={0.5} />
                <line x1={65} y1={40} x2={185} y2={40} strokeWidth={0.5} />
                {/* Sub-header inside Stage/Sheet/Sheets (25..30mm) */}
                <line x1={135} y1={30} x2={185} y2={30} strokeWidth={0.25} />
                <line x1={150} y1={25} x2={150} y2={40} strokeWidth={0.25} />
                <line x1={167} y1={25} x2={167} y2={40} strokeWidth={0.25} />

                {/* Left header texts */}
                <g stroke="none" fill="#000" fontSize={2.3} fontStyle="italic">
                  <text x={3.5} y={23.6} textAnchor="middle">Изм.</text>
                  <text x={12} y={23.6} textAnchor="middle">Кол.уч</text>
                  <text x={22} y={23.6} textAnchor="middle">Лист</text>
                  <text x={32} y={23.6} textAnchor="middle">№ док.</text>
                  <text x={46} y={23.6} textAnchor="middle">Подп.</text>
                  <text x={60} y={23.6} textAnchor="middle">Дата</text>

                  {/* Signatures labels */}
                  <text x={1.2} y={28.6}>Разраб.</text>
                  <text x={1.2} y={33.6}>Пров.</text>
                  <text x={1.2} y={43.6}>Н.контр.</text>
                  <text x={1.2} y={48.6}>Утв.</text>

                  {/* Signatures values */}
                  <text x={18.5} y={28.6} fontStyle="normal">{truncate(gost.designer, 14)}</text>
                  <text x={18.5} y={33.6} fontStyle="normal">{truncate(gost.checker, 14)}</text>
                  <text x={18.5} y={43.6} fontStyle="normal">{truncate(gost.normControl, 14)}</text>
                  <text x={18.5} y={48.6} fontStyle="normal">{truncate(gost.approver, 14)}</text>
                  <text x={60} y={28.6} textAnchor="middle" fontStyle="normal">{gost.dateStr}</text>

                  {/* Right block headers */}
                  <text x={142.5} y={28.6} textAnchor="middle">Стадия</text>
                  <text x={158.5} y={28.6} textAnchor="middle">Лист</text>
                  <text x={176} y={28.6} textAnchor="middle">Листов</text>

                  {/* Stage / Sheet / Sheets values */}
                  <text x={142.5} y={36.8} textAnchor="middle" fontSize={3.6} fontStyle="normal" fontWeight={600}>
                    {gost.stage}
                  </text>
                  <text x={158.5} y={36.8} textAnchor="middle" fontSize={3.6} fontStyle="normal" fontWeight={600}>
                    {activeSheet === 'cables' ? '2' : gost.sheetNumber}
                  </text>
                  <text x={176} y={36.8} textAnchor="middle" fontSize={3.6} fontStyle="normal" fontWeight={600}>
                    {activeSheet === 'cables' ? '2' : Math.max(Number(gost.sheetCount) || 1, cables.length > 0 ? 2 : 1)}
                  </text>

                  {/* Document Code */}
                  <text x={125} y={6.8} textAnchor="middle" fontSize={4.2} fontStyle="normal" fontWeight={600}>
                    {gost.docCode}
                  </text>

                  {/* Object Name */}
                  <text x={125} y={18.8} textAnchor="middle" fontSize={3.4} fontStyle="normal">
                    {truncate(gost.objectName, 46)}
                  </text>

                  {/* Drawing Title */}
                  <text x={100} y={31.8} textAnchor="middle" fontSize={3.1} fontStyle="normal" fontWeight={500}>
                    {activeSheet === 'cables'
                      ? 'Кабельный журнал и таблица соединений'
                      : truncate(gost.drawingTitle, 32)}
                  </text>
                  <text x={100} y={36.8} textAnchor="middle" fontSize={2.7} fontStyle="normal">
                    {activeSheet === 'cables'
                      ? `${rack.units}U (${rack.widthMm}×${rack.depthMm} мм) — Кабелей: ${cables.length}`
                      : `${rack.units}U (${rack.widthMm}×${rack.depthMm} мм) — М 1:${scaleDenom}`}
                  </text>

                  {/* Rack Name / Bottom-middle cell */}
                  <text x={100} y={48.8} textAnchor="middle" fontSize={2.9} fontStyle="normal">
                    {truncate(rack.name, 34)}
                  </text>

                  {/* Organization */}
                  <text x={160} y={49.2} textAnchor="middle" fontSize={3.4} fontStyle="normal" fontWeight={600}>
                    {truncate(gost.organization, 20)}
                  </text>
                </g>
              </g>
            </svg>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
