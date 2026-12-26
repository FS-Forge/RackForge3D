import React from 'react';
import { DeviceTemplate } from '../types/rack';

interface DeviceThumbnailProps {
  template: DeviceTemplate;
}

/**
 * Compact schematic front-panel SVG thumbnail (54x28) so engineers can visually
 * recognize every rack unit type at a glance inside the equipment catalog.
 */
export const DeviceThumbnail: React.FC<DeviceThumbnailProps> = ({ template }) => {
  const { visualStyle, accentColor, uHeight } = template;

  const renderInner = () => {
    switch (visualStyle) {
      case 'switch-8':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#232b36" stroke="#475569" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            <rect x="9" y="12" width="3" height="4" fill="#0ea5e9" />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x={15 + i * 3 + (i >= 4 ? 2 : 0)} y="12" width="2.2" height="4" fill="#0f172a" stroke="#64748b" strokeWidth="0.4" />
            ))}
            <rect x="43" y="11.5" width="3" height="5" fill="#64748b" />
            <rect x="47" y="11.5" width="3" height="5" fill="#64748b" />
          </>
        );

      case 'switch-16':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#232b36" stroke="#475569" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            {Array.from({ length: 12 }, (_, i) => (
              <rect key={i} x={8 + i * 2.6 + (i >= 6 ? 1.5 : 0)} y="12" width="1.9" height="4" fill="#0f172a" stroke="#64748b" strokeWidth="0.35" />
            ))}
            <rect x="43" y="11.5" width="3" height="5" fill="#64748b" />
            <rect x="47" y="11.5" width="3" height="5" fill="#64748b" />
          </>
        );

      case 'switch-24':
      case 'switch-48': {
        const cols = visualStyle === 'switch-48' ? 14 : 10;
        const step = visualStyle === 'switch-48' ? 2.2 : 2.9;
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#1e2530" stroke="#475569" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            {Array.from({ length: cols }, (_, i) => (
              <g key={i}>
                <rect x={8 + i * step + (i >= cols / 2 ? 1.5 : 0)} y="9.8" width="1.6" height="3.2" fill="#0f172a" stroke="#64748b" strokeWidth="0.35" />
                <rect x={8 + i * step + (i >= cols / 2 ? 1.5 : 0)} y="14.6" width="1.6" height="3.2" fill="#0f172a" stroke="#64748b" strokeWidth="0.35" />
              </g>
            ))}
            <rect x="43" y="9.8" width="3" height="3.4" fill="#64748b" />
            <rect x="47" y="9.8" width="3" height="3.4" fill="#64748b" />
            <rect x="43" y="14.6" width="3" height="3.4" fill="#64748b" />
            <rect x="47" y="14.6" width="3" height="3.4" fill="#64748b" />
          </>
        );
      }

      case 'dlink-switch': {
        const hasSfp = template.ports.some((p) => p.kind === 'sfp');
        const rjCount = template.ports.filter((p) => p.kind === 'rj45').length;
        const cols = rjCount >= 40 ? 12 : rjCount >= 16 ? 9 : 6;
        const step = cols >= 12 ? 2.3 : cols >= 9 ? 2.8 : 3.6;
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#1b2028" stroke="#475569" strokeWidth="0.9" />
            {/* Signature D-Link cyan/amber top accent bar & left LED column */}
            <rect x="2.6" y="7.4" width="48.8" height="1.5" fill={template.hasPoe ? '#f59e0b' : '#00a3c4'} />
            <rect x="4.5" y="10.2" width="3.5" height="8.5" rx="0.6" fill="#0f172a" />
            <circle cx="6.2" cy="12" r="0.9" fill="#22c55e" />
            <circle cx="6.2" cy="14.5" r="0.9" fill={template.hasPoe ? '#f59e0b' : '#38bdf8'} />
            <circle cx="6.2" cy="17" r="0.8" fill="#94a3b8" />
            {Array.from({ length: cols }, (_, i) => (
              <g key={i}>
                <rect x={10.5 + i * step + (i >= Math.floor(cols / 2) ? 1.3 : 0)} y="10.2" width="1.8" height="3.2" fill="#cbd5e1" stroke="#334155" strokeWidth="0.35" />
                {rjCount > 8 && (
                  <rect x={10.5 + i * step + (i >= Math.floor(cols / 2) ? 1.3 : 0)} y="14.6" width="1.8" height="3.2" fill="#cbd5e1" stroke="#334155" strokeWidth="0.35" />
                )}
              </g>
            ))}
            {hasSfp && (
              <>
                <rect x="44" y="10.4" width="2.8" height="7.2" fill="#64748b" />
                <rect x="47.6" y="10.4" width="2.8" height="7.2" fill="#64748b" />
              </>
            )}
          </>
        );
      }

      case 'router':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#2c3340" stroke="#64748b" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill="#0ea5e9" />
            <rect x="8.5" y="12" width="3" height="4" fill="#0ea5e9" />
            <rect x="13.5" y="12" width="3" height="4" fill="#f97316" />
            <rect x="17.5" y="12" width="3" height="4" fill="#f97316" />
            {Array.from({ length: 6 }, (_, i) => (
              <rect key={i} x={23 + i * 3} y="12" width="2.2" height="4" fill="#0f172a" stroke="#94a3b8" strokeWidth="0.35" />
            ))}
            <rect x="43.5" y="11.5" width="3" height="5" fill="#94a3b8" />
            <rect x="47.5" y="11.5" width="2.8" height="5" fill="#94a3b8" />
          </>
        );

      case 'patch-panel':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#181d25" stroke="#475569" strokeWidth="0.9" />
            {[7, 18, 29, 40].map((gx, gIdx) => (
              <g key={gIdx}>
                <rect x={gx} y="9" width="9" height="1.6" fill="#cbd5e1" opacity="0.7" />
                {[0, 1, 2, 3].map((k) => (
                  <rect key={k} x={gx + k * 2.3} y="12.2" width="1.7" height="4.5" fill="#090c10" stroke="#64748b" strokeWidth="0.35" />
                ))}
              </g>
            ))}
          </>
        );

      case 'odf':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#272d38" stroke="#64748b" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill="#eab308" />
            {Array.from({ length: 10 }, (_, i) => (
              <rect key={i} x={9 + i * 3.8 + (i >= 5 ? 2 : 0)} y="11.5" width="2.6" height="5" rx="0.4" fill="#06b6d4" stroke="#cffafe" strokeWidth="0.35" />
            ))}
          </>
        );

      case 'mikrotik-switch':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#e6ebf0" stroke="#64748b" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            {Array.from({ length: 10 }, (_, i) => (
              <g key={i}>
                <rect x={8 + i * 2.9 + (i >= 5 ? 1.5 : 0)} y="9.8" width="2" height="3.2" fill="#cbd5e1" stroke="#475569" strokeWidth="0.4" />
                <rect x={8 + i * 2.9 + (i >= 5 ? 1.5 : 0)} y="14.6" width="2" height="3.2" fill="#cbd5e1" stroke="#475569" strokeWidth="0.4" />
              </g>
            ))}
            <rect x="43" y="10.5" width="3" height="6.5" fill="#64748b" />
            <rect x="47" y="10.5" width="3" height="6.5" fill="#64748b" />
          </>
        );

      case 'mikrotik-sfp':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#e6ebf0" stroke="#64748b" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            {Array.from({ length: 12 }, (_, i) => (
              <rect key={i} x={8.5 + i * 3.3} y="10.8" width="2.4" height="6.4" fill="#64748b" stroke="#334155" strokeWidth="0.35" />
            ))}
          </>
        );

      case 'mikrotik-router':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#e6ebf0" stroke="#64748b" strokeWidth="0.9" />
            <rect x="4" y="9" width="2" height="10" fill={accentColor} />
            <rect x="8.5" y="11.5" width="3" height="5" fill="#0ea5e9" />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x={13.5 + i * 3.2 + (i >= 4 ? 1.5 : 0)} y="11.5" width="2.4" height="5" fill="#cbd5e1" stroke="#475569" strokeWidth="0.4" />
            ))}
            <rect x="43" y="11" width="3" height="6" fill="#475569" />
            <rect x="47" y="11" width="3" height="6" fill="#475569" />
          </>
        );

      case 'desktop-rb5009':
        return (
          <>
            <rect x="8" y="9" width="38" height="12" rx="1.4" fill="#252b34" stroke="#64748b" strokeWidth="0.9" />
            <line x1="10" y1="8" x2="44" y2="8" stroke="#475569" strokeWidth="1.2" strokeDasharray="2 1.5" />
            {Array.from({ length: 7 }, (_, i) => (
              <rect key={i} x={11 + i * 3.7} y="13" width="2.6" height="4.5" fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.4" />
            ))}
            <rect x="39" y="12.5" width="4" height="5.5" fill="#38bdf8" />
          </>
        );

      case 'desktop-hex':
        return (
          <>
            <rect x="13" y="7" width="28" height="14" rx="2" fill="#f1f5f9" stroke="#64748b" strokeWidth="0.9" />
            <rect x="13" y="7" width="28" height="3" rx="1" fill="#0284c7" />
            {Array.from({ length: 5 }, (_, i) => (
              <rect key={i} x={16 + i * 3.8} y="13.5" width="2.5" height="4.2" fill="#cbd5e1" stroke="#334155" strokeWidth="0.4" />
            ))}
            <rect x="36" y="13.2" width="3" height="4.8" fill="#64748b" />
          </>
        );

      case 'desktop-switch':
        return (
          <>
            <rect x="8" y="8" width="38" height="13" rx="1.5" fill="#e6ebf0" stroke="#64748b" strokeWidth="0.9" />
            <rect x="10" y="9.5" width="34" height="1.8" fill="#2563eb" />
            {Array.from({ length: 6 }, (_, i) => (
              <rect key={i} x={11 + i * 3.8} y="13.5" width="2.6" height="4.4" fill="#cbd5e1" stroke="#334155" strokeWidth="0.4" />
            ))}
            <rect x="36" y="13" width="3.2" height="5.2" fill="#475569" />
            <rect x="40.5" y="13" width="3.2" height="5.2" fill="#475569" />
          </>
        );

      case 'desktop-media':
        return (
          <>
            <rect x="15" y="8" width="24" height="12" rx="1.5" fill="#222730" stroke="#64748b" strokeWidth="0.9" />
            <rect x="15" y="8" width="24" height="2" fill="#eab308" />
            <rect x="19" y="12.5" width="5" height="5" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
            <rect x="29" y="12.5" width="5.5" height="5" fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.5" />
          </>
        );

      case 'desktop-psu12v':
        return (
          <>
            <rect x="12" y="6" width="30" height="16" rx="1.2" fill="#cfd6de" stroke="#64748b" strokeWidth="0.9" />
            {[16, 20, 24, 28, 32].map((vx) => (
              <rect key={vx} x={vx} y="9.5" width="2" height="9" rx="0.5" fill="#475569" />
            ))}
            <circle cx="38" cy="10" r="1.5" fill="#22c55e" />
          </>
        );

      case 'server-1u':
        return (
          <>
            <rect x="2" y="7" width="50" height="14" rx="1.5" fill="#202630" stroke="#475569" strokeWidth="0.9" />
            {[5, 16, 27, 38].map((bx, idx) => (
              <g key={idx}>
                <rect x={bx} y="9.5" width="9.5" height="9" rx="0.8" fill="#11161d" stroke="#334155" strokeWidth="0.6" />
                <rect x={bx + 7.2} y="11" width="1.3" height="6" fill="#0ea5e9" />
                <circle cx={bx + 2} cy="11.5" r="0.9" fill="#10b981" />
              </g>
            ))}
          </>
        );

      case 'server-2u':
      case 'custom-server':
        return (
          <>
            <rect x="2" y="3" width="50" height="22" rx="1.5" fill="#1e242e" stroke="#475569" strokeWidth="0.9" />
            {[5, 16, 27, 38].map((bx, col) =>
              [5.5, 15].map((by, row) => (
                <g key={`${col}-${row}`}>
                  <rect x={bx} y={by} width="9.5" height="7.5" rx="0.7" fill="#11161d" stroke="#334155" strokeWidth="0.6" />
                  <rect
                    x={bx + 7.2}
                    y={by + 1.2}
                    width="1.3"
                    height="5"
                    fill={visualStyle === 'custom-server' ? '#38bdf8' : '#10b981'}
                  />
                  <circle cx={bx + 2} cy={by + 2} r="0.8" fill="#22c55e" />
                </g>
              ))
            )}
          </>
        );

      case 'ups-2u':
        return (
          <>
            <rect x="2" y="3" width="50" height="22" rx="1.5" fill="#1b2028" stroke="#475569" strokeWidth="0.9" />
            <rect x="5" y="6" width="21" height="16" rx="1" fill="#11151b" stroke="#334155" strokeWidth="0.6" />
            {[8, 11, 14, 17, 20].map((ly) => (
              <line key={ly} x1="7" y1={ly} x2="24" y2={ly} stroke="#334155" strokeWidth="0.8" />
            ))}
            <rect x="30" y="8" width="12" height="8" rx="1" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="0.6" />
            <line x1="32" y1="11.5" x2="40" y2="11.5" stroke="#7dd3fc" strokeWidth="1" />
            <circle cx="46.5" cy="14" r="2.2" fill="#22c55e" />
          </>
        );

      case 'ups-tower':
        return (
          <>
            <rect x="19" y="2" width="16" height="22" rx="1.6" fill="#181c24" stroke="#64748b" strokeWidth="0.9" />
            <rect x="22" y="5" width="10" height="4.5" rx="0.8" fill="#0f172a" stroke={accentColor} strokeWidth="0.8" />
            <line x1="21.5" y1="13" x2="32.5" y2="13" stroke="#334155" strokeWidth="1" />
            <line x1="21.5" y1="16" x2="32.5" y2="16" stroke="#334155" strokeWidth="1" />
            <line x1="21.5" y1="19" x2="32.5" y2="19" stroke="#334155" strokeWidth="1" />
            <circle cx="22" cy="25.5" r="1.6" fill="#94a3b8" />
            <circle cx="32" cy="25.5" r="1.6" fill="#94a3b8" />
          </>
        );

      case 'pdu':
        return (
          <>
            <rect x="2" y="8" width="50" height="12" rx="1.5" fill="#1b2028" stroke="#475569" strokeWidth="0.9" />
            {Array.from({ length: 7 }, (_, i) => (
              <rect key={i} x={6 + i * 5.2} y="11" width="3.6" height="6" rx="0.5" fill="#0b0f14" stroke="#64748b" strokeWidth="0.5" />
            ))}
            <rect x="44.5" y="10.5" width="4.5" height="7" rx="0.6" fill="#dc2626" />
          </>
        );

      case 'organizer':
        return (
          <>
            <rect x="2" y="10" width="50" height="8" rx="1" fill="#1e242e" stroke="#475569" strokeWidth="0.8" />
            {[8, 17, 26, 35, 44].map((rx) => (
              <rect key={rx} x={rx - 1.5} y="6.5" width="3" height="15" rx="0.8" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
            ))}
          </>
        );

      case 'shelf':
        return (
          <>
            <polygon points="5,18 11,11 43,11 49,18" fill="#2b3340" stroke="#64748b" strokeWidth="0.9" />
            <rect x="2" y="17.5" width="50" height="3.5" rx="0.6" fill="#3a4556" stroke="#64748b" strokeWidth="0.7" />
            <line x1="15" y1="14.5" x2="39" y2="14.5" stroke="#94a3b8" strokeWidth="0.8" strokeDasharray="2 2" />
          </>
        );

      case 'blank': {
        const boxH = Math.min(24, 9 + uHeight * 3.6);
        const boxY = (28 - boxH) / 2;
        const rows = Math.max(2, uHeight + 1);
        return (
          <>
            <rect x="2" y={boxY} width="50" height={boxH} rx="1.2" fill="#cfd4d8" stroke="#64748b" strokeWidth="0.9" />
            {/* Side mounting ears */}
            <circle cx="4.5" cy={boxY + 2.5} r="0.8" fill="#475569" />
            <circle cx="4.5" cy={boxY + boxH - 2.5} r="0.8" fill="#475569" />
            <circle cx="49.5" cy={boxY + 2.5} r="0.8" fill="#475569" />
            <circle cx="49.5" cy={boxY + boxH - 2.5} r="0.8" fill="#475569" />
            {/* Perforation dot matrix */}
            {Array.from({ length: rows }, (_, r) => {
              const py = boxY + 2.4 + (r * (boxH - 4.8)) / Math.max(1, rows - 1);
              return Array.from({ length: 13 }, (_, c) => (
                <circle key={`${r}-${c}`} cx={9 + c * 3} cy={py} r="0.65" fill="#475569" />
              ));
            })}
          </>
        );
      }
    }
  };

  return (
    <svg
      className="device-thumb"
      viewBox="0 0 54 28"
      width="54"
      height="28"
      aria-hidden="true"
    >
      {renderInner()}
    </svg>
  );
};
