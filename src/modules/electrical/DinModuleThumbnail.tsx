import React from 'react';
import { DinModuleTemplate } from './types';

interface DinModuleThumbnailProps {
  template: DinModuleTemplate;
}

function thumbPaddleColor(vendor: string, kind: string): string {
  if (kind === 'load-switch') return '#dc2626';
  if (kind === 'rcd') return '#0284c7';
  if (kind === 'rcbo') return '#0d9488';
  if (vendor === 'IEK') return '#f59e0b';
  if (vendor === 'EKF') return '#dc2626';
  if (vendor === 'DEKraft') return '#0284c7';
  if (vendor === 'Systeme Electric') return '#10b981';
  return '#334155';
}

/**
 * Crisp 54x38 SVG thumbnail for DIN electrical modules, matching DeviceThumbnail in rack catalog.
 */
export const DinModuleThumbnail: React.FC<DinModuleThumbnailProps> = React.memo(({ template }) => {
  const poles = Math.min(4, Math.max(1, template.widthM));
  const bodyW = Math.min(46, 14 + poles * 8);
  const bx = (54 - bodyW) / 2;
  const paddle = thumbPaddleColor(template.vendor, template.kind);
  const isRkn = template.kind === 'voltage-relay';
  const isCross = template.kind === 'cross-module';
  const isBusN = template.kind === 'busbar-n';
  const isBusPe = template.kind === 'busbar-pe';
  const isBlank = template.kind === 'blank';
  const isRcd = template.kind === 'rcd' || template.kind === 'rcbo';

  return (
    <svg
      className="device-thumb"
      width="54"
      height="38"
      viewBox="0 0 54 38"
      aria-hidden="true"
    >
      {/* Subtle dark DIN rail backdrop */}
      <rect x="1" y="1" width="52" height="36" rx="4" fill="#141a24" stroke="#283344" strokeWidth="1" />
      <rect x="2" y="16" width="50" height="6" fill="#475569" opacity="0.45" />

      {isBlank ? (
        <>
          <rect
            x={bx}
            y="4"
            width={bodyW}
            height="30"
            rx="2"
            fill="#e2e8f0"
            stroke="#94a3b8"
            strokeWidth="1"
          />
          <rect
            x={bx + 2.5}
            y="11"
            width={bodyW - 5}
            height="16"
            rx="1"
            fill="#f1f5f9"
            stroke="#cbd5e1"
            strokeWidth="0.7"
          />
          <line
            x1={bx + 4}
            y1="19"
            x2={bx + bodyW - 4}
            y2="19"
            stroke="#94a3b8"
            strokeWidth="0.9"
            strokeDasharray="2 2"
          />
        </>
      ) : isBusN || isBusPe ? (
        <>
          <rect
            x="6"
            y="12"
            width="42"
            height="14"
            rx="2.5"
            fill={isBusN ? '#2563eb' : '#16a34a'}
          />
          <rect x="10" y="15.5" width="34" height="7" rx="1" fill="#d97706" />
          {[14, 21, 28, 35, 41].map((cx) => (
            <circle key={cx} cx={cx} cy="19" r="1.7" fill="#e2e8f0" />
          ))}
        </>
      ) : (
        <>
          {/* Molded white-gray DIN body */}
          <rect
            x={bx}
            y="3"
            width={bodyW}
            height="32"
            rx="2"
            fill={isCross ? '#bfdbfe' : '#eef2f6'}
            stroke="#64748b"
            strokeWidth="0.9"
          />

          {/* Vertical pole dividers */}
          {poles > 1 &&
            Array.from({ length: poles - 1 }, (_, i) => {
              const sx = bx + ((i + 1) * bodyW) / poles;
              return (
                <line
                  key={i}
                  x1={sx}
                  y1="3.5"
                  x2={sx}
                  y2="34.5"
                  stroke="#94a3b8"
                  strokeWidth="0.6"
                />
              );
            })}

          {/* Top & bottom screw terminal holes */}
          {Array.from({ length: poles }, (_, i) => {
            const cx = bx + ((i + 0.5) * bodyW) / poles;
            return (
              <g key={i}>
                <circle cx={cx} cy="6.5" r="1.8" fill="#1e293b" />
                <circle cx={cx} cy="6.5" r="1" fill="#cbd5e1" />
                <circle cx={cx} cy="31.5" r="1.8" fill="#1e293b" />
                <circle cx={cx} cy="31.5" r="1" fill="#cbd5e1" />
              </g>
            );
          })}

          {/* Brand accent stripe */}
          <rect
            x={bx + 2}
            y="10"
            width={bodyW - 4}
            height="3.2"
            rx="0.6"
            fill={template.accentColor}
          />

          {isCross ? (
            <>
              {[15, 18.5, 22, 25.5].map((y) => (
                <rect key={y} x={bx + 4} y={y} width={bodyW - 8} height="2" rx="0.5" fill="#d97706" />
              ))}
            </>
          ) : isRkn ? (
            <>
              <rect x={bx + 3} y="15" width={bodyW - 6} height="10" rx="1.2" fill="#090d14" />
              <text
                x="27"
                y="22"
                textAnchor="middle"
                fontSize="6.5"
                fontFamily="Consolas, monospace"
                fontWeight="700"
                fill="#22c55e"
              >
                230V
              </text>
            </>
          ) : (
            <>
              {/* Indicator pill + RCD yellow Test button */}
              <rect x={bx + 3} y="15" width="5" height="2.2" rx="1" fill="#dc2626" />
              {isRcd && (
                <rect x={bx + bodyW - 8} y="14.5" width="5" height="3.5" rx="0.7" fill="#facc15" />
              )}

              {/* Toggle pocket + colored barrel-paddle lever */}
              <rect x={bx + 2.5} y="19.5" width={bodyW - 5} height="8.5" rx="1" fill="#1e293b" />
              <rect
                x={bx + 3.5}
                y="20.5"
                width={bodyW - 7}
                height="5.5"
                rx="1.2"
                fill={paddle}
              />
            </>
          )}
        </>
      )}
    </svg>
  );
});
