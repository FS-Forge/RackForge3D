import React from 'react';
import { resolveFloorplanTemplate } from './catalog';
import { FloorplanDisplayMode, FloorplanItem, FloorplanItemKind, WifiVisualForm } from './types';

interface SymbolProps {
  kind: FloorplanItemKind;
  widthMm: number;
  depthMm: number;
  accentColor: string;
  strokeColor: string;
  fillBg: string;
  selected?: boolean;
  wifiForm?: WifiVisualForm;
}

/**
 * Standard GOST / CAD graphic symbol (УГО) centered at (0, 0).
 * Convention for wall-mounted symbols: local -Y is the wall side (back edge), local +Y points INTO the room!
 * Every back edge matches template.ugoBackMm so wall snapping places the base flush against the wall face
 * with zero intrusion into wall hatching.
 */
export const FloorplanUgoGlyph: React.FC<SymbolProps> = ({
  kind,
  accentColor,
  strokeColor,
  fillBg,
  selected,
}) => {
  const sw = selected ? 26 : 18;
  const sc = selected ? '#2563eb' : strokeColor;

  switch (kind) {
    case 'rack-floor':
      return (
        <g>
          <rect x={-230} y={-230} width={460} height={460} rx={22} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <polygon points="-230,230 230,-230 230,230" fill={accentColor} fillOpacity={0.28} />
          <line x1={-230} y1={230} x2={230} y2={-230} stroke={sc} strokeWidth={sw * 0.85} />
          <line x1={-230} y1={-230} x2={230} y2={230} stroke={accentColor} strokeWidth={sw * 0.55} strokeDasharray="55 40" />
          <line x1={-170} y1={230} x2={170} y2={230} stroke={accentColor} strokeWidth={sw * 1.9} />
          <circle cx={0} cy={0} r={32} fill={accentColor} />
        </g>
      );

    case 'rack-wall':
      return (
        <g>
          {/* Back wall line at y = -150, front door bar at y = +150 facing +Y into room */}
          <rect x={-210} y={-150} width={420} height={300} rx={18} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <polygon points="-210,150 210,-150 210,150" fill={accentColor} fillOpacity={0.32} />
          <line x1={-210} y1={150} x2={210} y2={-150} stroke={sc} strokeWidth={sw * 0.85} />
          <line x1={-170} y1={150} x2={170} y2={150} stroke={accentColor} strokeWidth={sw * 1.9} />
          <circle cx={0} cy={0} r={28} fill={accentColor} />
        </g>
      );

    case 'elec-panel':
      return (
        <g>
          {/* GOST 21.614 ЩР: back wall line at y = -125 */}
          <rect x={-210} y={-125} width={420} height={250} rx={14} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <polygon points="-210,-125 210,-125 -210,125" fill={accentColor} fillOpacity={0.85} />
          <line x1={-210} y1={125} x2={210} y2={-125} stroke={sc} strokeWidth={sw * 0.85} />
          <circle cx={0} cy={0} r={26} fill={sc} />
        </g>
      );

    case 'socket-220':
      return (
        <g>
          {/* GOST 21.614 single socket: back base bar at y = -105 (wall side), semicircle opens into room (+Y) */}
          <line x1={-88} y1={-105} x2={88} y2={-105} stroke={sc} strokeWidth={sw * 1.15} />
          <line x1={0} y1={-105} x2={0} y2={-48} stroke={sc} strokeWidth={sw} />
          <path d="M -92 48 A 92 92 0 0 1 92 48" fill={fillBg} stroke={sc} strokeWidth={sw} />
          <line x1={0} y1={-48} x2={0} y2={100} stroke={sc} strokeWidth={sw * 0.85} />
          <circle cx={0} cy={0} r={20} fill={accentColor} />
        </g>
      );

    case 'socket-220-double':
      return (
        <g>
          {/* GOST 21.614 double socket: back base bar at y = -105 */}
          <line x1={-95} y1={-105} x2={95} y2={-105} stroke={sc} strokeWidth={sw * 1.15} />
          <line x1={0} y1={-105} x2={0} y2={-46} stroke={sc} strokeWidth={sw} />
          <path d="M -98 52 A 98 98 0 0 1 98 52" fill={fillBg} stroke={sc} strokeWidth={sw} />
          <line x1={-32} y1={-44} x2={-32} y2={100} stroke={sc} strokeWidth={sw * 0.85} />
          <line x1={32} y1={-44} x2={32} y2={100} stroke={sc} strokeWidth={sw * 0.85} />
          <circle cx={0} cy={0} r={20} fill={accentColor} />
        </g>
      );

    case 'socket-ip44':
      return (
        <g>
          <line x1={-88} y1={-105} x2={88} y2={-105} stroke={sc} strokeWidth={sw * 1.15} />
          <line x1={0} y1={-105} x2={0} y2={-48} stroke={sc} strokeWidth={sw} />
          <path d="M -92 48 A 92 92 0 0 1 92 48 Z" fill={accentColor} fillOpacity={0.65} stroke={sc} strokeWidth={sw} />
          <line x1={0} y1={48} x2={0} y2={105} stroke={sc} strokeWidth={sw * 0.9} />
        </g>
      );

    case 'socket-380':
      return (
        <g>
          <line x1={-98} y1={-110} x2={98} y2={-110} stroke={sc} strokeWidth={sw * 1.15} />
          <path d="M -105 45 A 105 105 0 0 1 105 45" fill={fillBg} stroke={accentColor} strokeWidth={sw * 1.15} />
          <line x1={-46} y1={-55} x2={-46} y2={105} stroke={sc} strokeWidth={sw * 0.85} />
          <line x1={0} y1={-110} x2={0} y2={105} stroke={sc} strokeWidth={sw * 0.85} />
          <line x1={46} y1={-55} x2={46} y2={105} stroke={sc} strokeWidth={sw * 0.85} />
        </g>
      );

    case 'switch-1g':
      return (
        <g>
          {/* Back touches y = -68, lever points into room (+Y) */}
          <circle cx={0} cy={0} r={60} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <line x1={38} y1={44} x2={132} y2={132} stroke={sc} strokeWidth={sw} />
          <line x1={132} y1={132} x2={78} y2={152} stroke={sc} strokeWidth={sw} />
          <circle cx={0} cy={0} r={18} fill={accentColor} />
        </g>
      );

    case 'switch-2g':
      return (
        <g>
          <circle cx={0} cy={0} r={60} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <line x1={38} y1={44} x2={140} y2={140} stroke={sc} strokeWidth={sw} />
          <line x1={140} y1={140} x2={88} y2={160} stroke={sc} strokeWidth={sw} />
          <line x1={104} y1={104} x2={54} y2={124} stroke={sc} strokeWidth={sw} />
          <circle cx={0} cy={0} r={18} fill={accentColor} />
        </g>
      );

    case 'light-ceiling':
      return (
        <g>
          <circle cx={0} cy={0} r={102} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <line x1={-72} y1={-72} x2={72} y2={72} stroke={sc} strokeWidth={sw * 0.9} />
          <line x1={72} y1={-72} x2={-72} y2={72} stroke={sc} strokeWidth={sw * 0.9} />
          <circle cx={0} cy={0} r={22} fill={accentColor} />
        </g>
      );

    case 'appliance-feed':
      return (
        <g>
          <rect x={-80} y={-80} width={160} height={160} rx={16} fill={fillBg} stroke={accentColor} strokeWidth={sw} />
          <path d="M 12 -46 L -26 6 H 6 L -12 46 L 30 -6 H -2 Z" fill={accentColor} />
        </g>
      );

    case 'rj45-1':
    case 'rj45-2':
      return (
        <g>
          {/* Base bar strictly at y = -100 (flush against wall!), triangle apex points into room (+Y = +110) */}
          <polygon
            points="-108,-100 108,-100 0,112"
            fill={kind === 'rj45-2' ? accentColor : fillBg}
            fillOpacity={kind === 'rj45-2' ? 0.34 : 1}
            stroke={sc}
            strokeWidth={sw}
          />
          <line x1={-108} y1={-100} x2={108} y2={-100} stroke={accentColor} strokeWidth={sw * 1.45} />
          <circle cx={0} cy={-16} r={20} fill={accentColor} />
        </g>
      );

    case 'wifi-ceiling':
    case 'wifi-wall':
      return (
        <g>
          {/* Standard clean Wi-Fi UGO symbol for ALL Ubiquiti & MikroTik APs */}
          <circle cx={0} cy={0} r={116} fill={fillBg} stroke={accentColor} strokeWidth={sw} />
          <circle cx={0} cy={46} r={22} fill={accentColor} />
          <path d="M -38 18 A 50 50 0 0 1 38 18" fill="none" stroke={sc} strokeWidth={sw * 0.95} strokeLinecap="round" />
          <path d="M -68 -12 A 92 92 0 0 1 68 -12" fill="none" stroke={sc} strokeWidth={sw * 0.95} strokeLinecap="round" />
          <path d="M -94 -42 A 132 132 0 0 1 94 -42" fill="none" stroke={accentColor} strokeWidth={sw * 0.85} strokeLinecap="round" />
        </g>
      );

    case 'cam-dome':
    case 'cam-bullet':
      return (
        <g>
          <rect x={-70} y={-92} width={140} height={112} rx={20} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <polygon points="-40,20 40,20 74,104 -74,104" fill={accentColor} fillOpacity={0.65} stroke={sc} strokeWidth={sw * 0.9} />
          <circle cx={0} cy={-36} r={22} fill={accentColor} />
        </g>
      );

    case 'skud-panel':
      return (
        <g>
          <rect x={-86} y={-86} width={172} height={172} rx={24} fill={fillBg} stroke={sc} strokeWidth={sw} />
          <rect x={-44} y={-44} width={88} height={88} rx={12} fill={accentColor} fillOpacity={0.35} stroke={accentColor} strokeWidth={sw * 0.85} />
          <circle cx={0} cy={0} r={18} fill={accentColor} />
        </g>
      );

    case 'intercom-panel':
      return (
        <g>
          {/* Intercom calling panel: vertical housing flush at y = -90, camera dot + call button */}
          <rect x={-72} y={-90} width={144} height={180} rx={22} fill={fillBg} stroke={accentColor} strokeWidth={sw} />
          <circle cx={0} cy={-36} r={24} fill={accentColor} fillOpacity={0.35} stroke={accentColor} strokeWidth={sw * 0.85} />
          <line x1={-36} y1={10} x2={36} y2={10} stroke={sc} strokeWidth={sw * 0.7} />
          <rect x={-32} y={32} width={64} height={32} rx={10} fill={accentColor} />
        </g>
      );

    case 'intercom-monitor':
      return (
        <g>
          {/* Intercom subscriber video monitor: widescreen rectangle + handset bar */}
          <rect x={-104} y={-84} width={208} height={148} rx={18} fill={fillBg} stroke={accentColor} strokeWidth={sw} />
          <rect x={-78} y={-60} width={112} height={96} rx={10} fill={accentColor} fillOpacity={0.28} stroke={accentColor} strokeWidth={sw * 0.75} />
          <circle cx={62} cy={-24} r={15} fill={accentColor} />
          <circle cx={62} cy={18} r={15} fill={sc} />
        </g>
      );

    case 'custom-device':
      return (
        <g>
          {/* Custom user-defined device diamond UGO */}
          <polygon
            points="0,-96 96,0 0,96 -96,0"
            fill={fillBg}
            stroke={accentColor}
            strokeWidth={sw}
          />
          <polygon
            points="0,-54 54,0 0,54 -54,0"
            fill={accentColor}
            fillOpacity={0.38}
          />
          <circle cx={0} cy={0} r={20} fill={accentColor} />
        </g>
      );
  }
};

/**
 * Real-scale 2D top-down architectural & hardware sketches (mm):
 * - Cabinets with door swing clearance arc
 * - Realistic Ubiquiti UniFi & MikroTik Wi-Fi AP top-down sketches
 * - Wall outlets & switches flush against wall face
 */
export const FloorplanSilhouetteGlyph: React.FC<SymbolProps> = ({
  kind,
  widthMm,
  depthMm,
  accentColor,
  strokeColor,
  fillBg,
  wifiForm,
}) => {
  const hw = widthMm / 2;
  const hd = depthMm / 2;

  if (kind === 'rack-floor' || kind === 'rack-wall') {
    return (
      <g>
        <rect
          x={-hw}
          y={-hd}
          width={widthMm}
          height={depthMm}
          rx={18}
          fill={fillBg}
          fillOpacity={0.92}
          stroke={accentColor}
          strokeWidth={18}
        />
        <rect
          x={-hw + 55}
          y={-hd + 55}
          width={Math.max(40, widthMm - 110)}
          height={Math.max(40, depthMm - 110)}
          fill="none"
          stroke={strokeColor}
          strokeWidth={10}
          strokeDasharray="45 35"
          opacity={0.6}
        />
        <path
          d={`M ${-hw} ${hd} L ${-hw} ${hd + widthMm * 0.85} A ${widthMm * 0.85} ${widthMm * 0.85} 0 0 0 ${hw} ${hd}`}
          fill={accentColor}
          fillOpacity={0.07}
          stroke={accentColor}
          strokeWidth={12}
          strokeDasharray="50 40"
        />
      </g>
    );
  }

  if (kind === 'elec-panel') {
    return (
      <g>
        <rect
          x={-hw}
          y={-hd}
          width={widthMm}
          height={depthMm}
          rx={12}
          fill={fillBg}
          fillOpacity={0.92}
          stroke={accentColor}
          strokeWidth={16}
        />
        <path
          d={`M ${-hw} ${hd} L ${-hw} ${hd + widthMm * 0.85} A ${widthMm * 0.85} ${widthMm * 0.85} 0 0 0 ${hw} ${hd}`}
          fill={accentColor}
          fillOpacity={0.08}
          stroke={accentColor}
          strokeWidth={10}
          strokeDasharray="40 30"
        />
      </g>
    );
  }

  // Realistic 2D top-down sketches for Ubiquiti UniFi & MikroTik Wi-Fi models
  if (kind === 'wifi-ceiling' || kind === 'wifi-wall') {
    const r = Math.max(75, hw);
    if (wifiForm === 'unifi-disc' || (!wifiForm && kind === 'wifi-ceiling')) {
      return (
        <g>
          {/* Ubiquiti UniFi signature white saucer + glowing blue LED ring */}
          <circle cx={0} cy={0} r={r} fill="#f8fafc" stroke="#94a3b8" strokeWidth={14} />
          <circle cx={0} cy={0} r={r * 0.62} fill="none" stroke="#38bdf8" strokeWidth={16} />
          <circle cx={0} cy={0} r={r * 0.2} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={8} />
        </g>
      );
    }
    if (wifiForm === 'unifi-wall') {
      return (
        <g>
          <rect x={-hw} y={-hd} width={widthMm} height={Math.max(45, depthMm)} rx={10} fill="#f8fafc" stroke="#64748b" strokeWidth={12} />
          <line x1={-hw + 22} y1={Math.max(45, depthMm) / 2 - 14} x2={hw - 22} y2={Math.max(45, depthMm) / 2 - 14} stroke="#38bdf8" strokeWidth={14} strokeLinecap="round" />
        </g>
      );
    }
    if (wifiForm === 'mt-cap-ax' || wifiForm === 'mt-cap-ac') {
      return (
        <g>
          {/* MikroTik cAP ax / cAP ac matte white housing with center subtle status groove */}
          <circle cx={0} cy={0} r={r} fill="#f1f5f9" stroke="#64748b" strokeWidth={14} />
          <rect x={-r * 0.58} y={-r * 0.14} width={r * 1.16} height={r * 0.28} rx={18} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={8} />
          <circle cx={0} cy={0} r={14} fill="#06b6d4" />
        </g>
      );
    }
    if (wifiForm === 'mt-hap-ax3') {
      return (
        <g>
          {/* MikroTik hAP ax3 dark chassis with 2 external paddle antennas */}
          <rect x={-hw} y={-hd} width={widthMm} height={depthMm} rx={16} fill="#1e293b" stroke="#64748b" strokeWidth={14} />
          {/* 2 external antennas protruding at back/sides */}
          <rect x={-hw + 24} y={-hd - 68} width={28} height={74} rx={8} fill="#334155" stroke="#94a3b8" strokeWidth={8} />
          <rect x={hw - 52} y={-hd - 68} width={28} height={74} rx={8} fill="#334155" stroke="#94a3b8" strokeWidth={8} />
          <line x1={-hw + 35} y1={0} x2={hw - 35} y2={0} stroke="#38bdf8" strokeWidth={12} />
        </g>
      );
    }
    // MikroTik wAP ax elongated outdoor/wall bar
    return (
      <g>
        <rect x={-hw} y={-Math.max(28, hd)} width={widthMm} height={Math.max(56, depthMm)} rx={18} fill="#f8fafc" stroke="#64748b" strokeWidth={12} />
        <circle cx={0} cy={0} r={12} fill="#06b6d4" />
      </g>
    );
  }

  if (kind === 'light-ceiling') {
    return (
      <g>
        <rect
          x={-hw}
          y={-hd}
          width={widthMm}
          height={depthMm}
          rx={24}
          fill="#fef08a"
          fillOpacity={0.35}
          stroke={accentColor}
          strokeWidth={14}
        />
      </g>
    );
  }

  // Wall outlets, switches, cameras, SKUD physical housing (flushed with back at -hd)
  return (
    <g>
      <rect
        x={-Math.max(43, hw)}
        y={-Math.max(24, hd)}
        width={Math.max(86, widthMm)}
        height={Math.max(48, depthMm)}
        rx={10}
        fill={fillBg}
        stroke={accentColor}
        strokeWidth={12}
      />
      {(kind === 'socket-220' || kind === 'socket-220-double' || kind === 'socket-ip44') && (
        <circle cx={0} cy={0} r={14} fill="none" stroke={strokeColor} strokeWidth={8} />
      )}
    </g>
  );
};

/**
 * Combined item visual on the 2D floorplan canvas:
 * - 'ugo' (default): clean GOST UGO symbol
 * - '2d': real-scale 2D hardware sketch
 * Note: IP camera procedural obstacle-clipped FOV path is rendered separately in world coordinates!
 */
export const FloorplanItemVisual: React.FC<{
  item: FloorplanItem;
  accentColor: string;
  displayMode: FloorplanDisplayMode;
  showWifiCoverage: boolean;
  isLight: boolean;
  selected: boolean;
}> = ({
  item,
  accentColor,
  displayMode,
  showWifiCoverage,
  isLight,
  selected,
}) => {
  const strokeColor = isLight ? '#0f172a' : '#e2e8f0';
  const fillBg = isLight ? '#ffffff' : '#1e293b';
  const tpl = resolveFloorplanTemplate(item.templateId);
  const isWifi = item.kind === 'wifi-ceiling' || item.kind === 'wifi-wall';

  return (
    <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotationDeg})`}>
      {/* Subtle dashed nominal range ring for Wi-Fi (when heatmap is off or as reference) */}
      {isWifi && showWifiCoverage && (item.wifiRadiusM ?? 0) > 0 && (
        <circle
          cx={0}
          cy={0}
          r={(item.wifiRadiusM ?? 6) * 1000}
          fill="none"
          stroke="#06b6d4"
          strokeWidth={14}
          strokeOpacity={0.5}
          strokeDasharray="120 90"
          pointerEvents="none"
        />
      )}

      {displayMode === '2d' ? (
        <FloorplanSilhouetteGlyph
          kind={item.kind}
          widthMm={item.widthMm}
          depthMm={item.depthMm}
          accentColor={accentColor}
          strokeColor={strokeColor}
          fillBg={fillBg}
          selected={selected}
          wifiForm={tpl?.wifiSpec?.form}
        />
      ) : (
        <FloorplanUgoGlyph
          kind={item.kind}
          widthMm={item.widthMm}
          depthMm={item.depthMm}
          accentColor={accentColor}
          strokeColor={strokeColor}
          fillBg={fillBg}
          selected={selected}
        />
      )}

      {selected && (
        <circle
          cx={0}
          cy={0}
          r={Math.max(185, Math.max(item.widthMm, item.depthMm) * 0.48)}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={1.8}
          vectorEffect="non-scaling-stroke"
          strokeDasharray="6 4"
          pointerEvents="none"
        />
      )}
    </g>
  );
};

/** Compact catalog thumbnail (38×30 px) showing the item's GOST UGO cleanly */
export const FloorplanCatalogThumb: React.FC<{
  kind: FloorplanItemKind;
  accentColor: string;
}> = ({ kind, accentColor }) => (
  <svg width={34} height={28} viewBox="-280 -230 560 460" style={{ flexShrink: 0 }}>
    <FloorplanUgoGlyph
      kind={kind}
      widthMm={260}
      depthMm={260}
      accentColor={accentColor}
      strokeColor="currentColor"
      fillBg="transparent"
    />
  </svg>
);
