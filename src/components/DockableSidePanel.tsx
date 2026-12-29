import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Dock,
  ExternalLink,
  Eye,
  EyeOff,
  GripHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';

export type PanelDockMode = 'docked' | 'collapsed' | 'floating';

interface DockableSidePanelProps {
  side: 'left' | 'right';
  title: string;
  widthPx?: number;
  minWidthPx?: number;
  maxWidthPx?: number;
  mode: PanelDockMode;
  onModeChange: (next: PanelDockMode) => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * Unified collapsible, undockable & resizable side panel wrapper used across Racks,
 * Electrical DIN, Datacenter and 2D Floorplan workspaces.
 * - Docked: horizontal edge resize handle (minWidthPx..maxWidthPx)
 * - Floating: draggable header + horizontal, vertical & corner resize handles
 */
export const DockableSidePanel: React.FC<DockableSidePanelProps> = ({
  side,
  title,
  widthPx = 284,
  minWidthPx = 190,
  maxWidthPx = 480,
  mode,
  onModeChange,
  children,
  className = '',
}) => {
  const [dockedW, setDockedW] = useState<number>(widthPx);
  const [floatRect, setFloatRect] = useState<{ x: number; y: number; w: number; h: number }>(() => ({
    x: side === 'left' ? 18 : Math.max(24, (typeof window !== 'undefined' ? window.innerWidth : 1400) - Math.max(256, widthPx) - 24),
    y: 66,
    w: Math.max(256, widthPx),
    h: Math.min(680, Math.round((typeof window !== 'undefined' ? window.innerHeight : 900) * 0.74)),
  }));

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{
    kind: 'dock-w' | 'float-e' | 'float-w' | 'float-s' | 'float-se' | 'float-sw';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (d) {
        const nx = Math.max(8, Math.min(window.innerWidth - 160, d.origX + (e.clientX - d.startX)));
        const ny = Math.max(52, Math.min(window.innerHeight - 80, d.origY + (e.clientY - d.startY)));
        setFloatRect((prev) => ({ ...prev, x: nx, y: ny }));
        return;
      }

      const r = resizeRef.current;
      if (!r) return;
      const dx = e.clientX - r.startX;
      const dy = e.clientY - r.startY;

      if (r.kind === 'dock-w') {
        const delta = side === 'left' ? dx : -dx;
        const nextW = Math.max(minWidthPx, Math.min(maxWidthPx, Math.round(r.origW + delta)));
        setDockedW(nextW);
        return;
      }

      setFloatRect((prev) => {
        let nextX = prev.x;
        let nextW = prev.w;
        let nextH = prev.h;
        if (r.kind === 'float-e' || r.kind === 'float-se') {
          nextW = Math.max(220, Math.min(680, Math.round(r.origW + dx)));
        }
        if (r.kind === 'float-w' || r.kind === 'float-sw') {
          const clampedW = Math.max(220, Math.min(680, Math.round(r.origW - dx)));
          nextX = Math.max(8, r.origX + (r.origW - clampedW));
          nextW = clampedW;
        }
        if (r.kind === 'float-s' || r.kind === 'float-se' || r.kind === 'float-sw') {
          nextH = Math.max(220, Math.min(window.innerHeight - r.origY - 12, Math.round(r.origH + dy)));
        }
        return { ...prev, x: nextX, w: nextW, h: nextH };
      });
    };

    const onUp = () => {
      if (dragRef.current || resizeRef.current) {
        dragRef.current = null;
        resizeRef.current = null;
        document.body.style.cursor = 'auto';
        document.body.style.userSelect = '';
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [side, minWidthPx, maxWidthPx]);

  const startResize = (
    e: React.MouseEvent,
    kind: 'dock-w' | 'float-e' | 'float-w' | 'float-s' | 'float-se' | 'float-sw',
    cursor: string
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      origX: floatRect.x,
      origY: floatRect.y,
      origW: kind === 'dock-w' ? dockedW : floatRect.w,
      origH: floatRect.h,
    };
    document.body.style.cursor = cursor;
    document.body.style.userSelect = 'none';
  };

  if (mode === 'collapsed') {
    return (
      <button
        type="button"
        className={`dock-edge-tab ${side}`}
        onClick={() => onModeChange('docked')}
        title={`Развернуть панель «${title}»`}
      >
        {side === 'left' ? <PanelLeftOpen size={14} /> : <PanelRightOpen size={14} />}
        <span>{title}</span>
      </button>
    );
  }

  if (mode === 'floating') {
    return createPortal(
      <div
        className={`dock-floating-window ${className}`}
        style={{
          left: floatRect.x,
          top: floatRect.y,
          width: floatRect.w,
          height: floatRect.h,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="dock-strip floating-drag-handle"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('button')) return;
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: floatRect.x,
              origY: floatRect.y,
            };
            document.body.style.userSelect = 'none';
          }}
          title="Перетащить окно панели (края и углы меняют размер)"
        >
          <span className="dock-strip-title">
            <GripHorizontal size={13} />
            {title}
          </span>
          <div className="dock-strip-actions">
            <button
              type="button"
              className="dock-mini-btn"
              onClick={() => onModeChange('docked')}
              title="Прикрепить панель обратно к краю"
            >
              <Dock size={12} />
            </button>
            <button
              type="button"
              className="dock-mini-btn"
              onClick={() => onModeChange('collapsed')}
              title="Свернуть панель"
            >
              {side === 'left' ? <PanelLeftClose size={12} /> : <PanelRightClose size={12} />}
            </button>
          </div>
        </div>
        <div className="dock-panel-content">{children}</div>

        {/* Floating resize edges & corners (horizontal + vertical) */}
        <div
          className="dock-resizer-e"
          onMouseDown={(e) => startResize(e, 'float-e', 'ew-resize')}
        />
        <div
          className="dock-resizer-w"
          onMouseDown={(e) => startResize(e, 'float-w', 'ew-resize')}
        />
        <div
          className="dock-resizer-s"
          onMouseDown={(e) => startResize(e, 'float-s', 'ns-resize')}
        />
        <div
          className="dock-resizer-se"
          onMouseDown={(e) => startResize(e, 'float-se', 'nwse-resize')}
        />
        <div
          className="dock-resizer-sw"
          onMouseDown={(e) => startResize(e, 'float-sw', 'nesw-resize')}
        />
      </div>,
      document.body
    );
  }

  // Docked mode with horizontal edge resizer
  return (
    <div
      className={`dock-panel-wrap ${side} ${className}`}
      style={{ width: dockedW }}
    >
      <div className="dock-strip">
        <span className="dock-strip-title">{title}</span>
        <div className="dock-strip-actions">
          <button
            type="button"
            className="dock-mini-btn"
            onClick={() => onModeChange('floating')}
            title="Открепить в плавающее окно"
          >
            <ExternalLink size={12} />
          </button>
          <button
            type="button"
            className="dock-mini-btn"
            onClick={() => onModeChange('collapsed')}
            title="Свернуть панель"
          >
            {side === 'left' ? <PanelLeftClose size={12} /> : <PanelRightClose size={12} />}
          </button>
        </div>
      </div>
      <div className="dock-panel-content">{children}</div>

      <div
        className={`dock-resizer-edge ${side}`}
        onMouseDown={(e) => startResize(e, 'dock-w', 'col-resize')}
        onDoubleClick={() => setDockedW(widthPx)}
        title="Потяните, чтобы изменить ширину панели (2×ЛКМ — сброс)"
      />
    </div>
  );
};

interface PanelContextMenuProps {
  menu: { x: number; y: number } | null;
  leftTitle: string;
  rightTitle: string;
  leftMode: PanelDockMode;
  rightMode: PanelDockMode;
  onLeftMode: (m: PanelDockMode) => void;
  onRightMode: (m: PanelDockMode) => void;
  onClose: () => void;
}

export const WorkspacePanelsContextMenu: React.FC<PanelContextMenuProps> = ({
  menu,
  leftTitle,
  rightTitle,
  leftMode,
  rightMode,
  onLeftMode,
  onRightMode,
  onClose,
}) => {
  useEffect(() => {
    if (!menu) return;
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const left = Math.min(menu.x, window.innerWidth - 245);
  const top = Math.min(menu.y, window.innerHeight - 230);

  return createPortal(
    <div
      className="ctx-menu"
      style={{ position: 'fixed', left, top, zIndex: 9998, minWidth: 235 }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div style={{ padding: '4px 10px', fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
        Боковые панели интерфейса
      </div>
      <button
        type="button"
        className="ctx-menu-item"
        onClick={() => {
          onLeftMode(leftMode === 'collapsed' ? 'docked' : 'collapsed');
          onClose();
        }}
      >
        {leftMode === 'collapsed' ? <Eye size={13} /> : <EyeOff size={13} />}
        <span>{leftMode === 'collapsed' ? `Показать «${leftTitle}»` : `Скрыть «${leftTitle}»`}</span>
      </button>
      <button
        type="button"
        className="ctx-menu-item"
        onClick={() => {
          onLeftMode(leftMode === 'floating' ? 'docked' : 'floating');
          onClose();
        }}
      >
        {leftMode === 'floating' ? <Dock size={13} /> : <ExternalLink size={13} />}
        <span>{leftMode === 'floating' ? `Прикрепить «${leftTitle}»` : `Открепить «${leftTitle}»`}</span>
      </button>
      <div className="ctx-menu-sep" />
      <button
        type="button"
        className="ctx-menu-item"
        onClick={() => {
          onRightMode(rightMode === 'collapsed' ? 'docked' : 'collapsed');
          onClose();
        }}
      >
        {rightMode === 'collapsed' ? <Eye size={13} /> : <EyeOff size={13} />}
        <span>{rightMode === 'collapsed' ? `Показать «${rightTitle}»` : `Скрыть «${rightTitle}»`}</span>
      </button>
      <button
        type="button"
        className="ctx-menu-item"
        onClick={() => {
          onRightMode(rightMode === 'floating' ? 'docked' : 'floating');
          onClose();
        }}
      >
        {rightMode === 'floating' ? <Dock size={13} /> : <ExternalLink size={13} />}
        <span>{rightMode === 'floating' ? `Прикрепить «${rightTitle}»` : `Открепить «${rightTitle}»`}</span>
      </button>
      <div className="ctx-menu-sep" />
      <button
        type="button"
        className="ctx-menu-item"
        onClick={() => {
          onLeftMode('docked');
          onRightMode('docked');
          onClose();
        }}
      >
        <RotateCcw size={13} />
        <span>Прикрепить обе панели</span>
      </button>
    </div>,
    document.body
  );
};
