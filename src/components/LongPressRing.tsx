import React from 'react';
import { createPortal } from 'react-dom';

/** Unified hold duration before an already-placed device/module detaches for drag-reposition. */
export const LONG_PRESS_DRAG_MS = 220;

interface LongPressRingProps {
  x: number;
  y: number;
  label?: string;
}

/**
 * Lightweight circular progress ring displayed near the pointer while the user
 * holds LMB for LONG_PRESS_DRAG_MS (220 ms) to unlock drag-and-move of an installed item.
 */
export const LongPressRing: React.FC<LongPressRingProps> = ({ x, y, label }) => {
  const r = 13;
  const circ = 2 * Math.PI * r;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        transform: 'translate(-50%, -50%)',
        pointerEvents: 'none',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        opacity: 0,
        animation: 'rfLongPressAppear 60ms linear 45ms forwards',
      }}
    >
      <style>{`
        @keyframes rfLongPressAppear {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes rfLongPressFill {
          from { stroke-dashoffset: ${circ.toFixed(1)}; }
          to { stroke-dashoffset: 0; }
        }
      `}</style>
      <svg width={34} height={34} viewBox="0 0 34 34" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.45))' }}>
        <circle cx={17} cy={17} r={r} fill="rgba(15,23,42,0.45)" stroke="rgba(255,255,255,0.28)" strokeWidth={3} />
        <circle
          cx={17}
          cy={17}
          r={r}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ}
          transform="rotate(-90 17 17)"
          style={{
            animation: `rfLongPressFill ${LONG_PRESS_DRAG_MS}ms linear forwards`,
          }}
        />
      </svg>
      {label && (
        <span
          style={{
            fontSize: 10,
            fontWeight: 600,
            color: '#f8fafc',
            background: 'rgba(15,23,42,0.88)',
            border: '1px solid rgba(59,130,246,0.55)',
            borderRadius: 999,
            padding: '2px 7px',
            whiteSpace: 'nowrap',
          }}
        >
          Удержание: {label}
        </span>
      )}
    </div>,
    document.body
  );
};
