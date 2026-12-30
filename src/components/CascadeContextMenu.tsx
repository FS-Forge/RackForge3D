import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';

export interface ContextMenuActionNode {
  kind: 'action';
  /** Optional registry ID for custom show/hide & promote-to-top-level preferences */
  prefId?: string;
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  variant?: 'default' | 'primary' | 'danger';
  checked?: boolean;
  disabled?: boolean;
  /** Keep menu open after clicking (useful for toggles/checkboxes) */
  keepOpen?: boolean;
  onClick: () => void;
}

export interface ContextMenuSubmenuNode {
  kind: 'submenu';
  id: string;
  /** Optional registry ID for custom show/hide preferences */
  prefId?: string;
  label: string;
  icon?: React.ReactNode;
  children: ContextMenuNode[];
}

export interface ContextMenuSeparatorNode {
  kind: 'separator';
}

export type ContextMenuNode =
  | ContextMenuActionNode
  | ContextMenuSubmenuNode
  | ContextMenuSeparatorNode;

export interface CascadeContextMenuProps {
  x: number;
  y: number;
  header?: { title: string; subtitle?: string };
  items: ContextMenuNode[];
  onClose: () => void;
  /** Disable custom preference filtering (rare) */
  ignorePrefs?: boolean;
}

/**
 * Applies user's custom context menu preferences:
 * - hides any item/submenu whose `prefId` is in `hiddenItemIds`
 * - promotes any child action inside a submenu whose `prefId` is in `promotedItemIds` directly to top level
 * - cleans up duplicate/leading/trailing separators and empty submenus
 */
function applyContextMenuPrefs(
  nodes: ContextMenuNode[],
  hiddenSet: Set<string>,
  promotedSet: Set<string>
): ContextMenuNode[] {
  const topPromoted: ContextMenuActionNode[] = [];
  const filtered: ContextMenuNode[] = [];

  for (const node of nodes) {
    if (node.kind === 'separator') {
      filtered.push(node);
      continue;
    }
    if (node.prefId && hiddenSet.has(node.prefId)) {
      continue;
    }
    if (node.kind === 'action') {
      filtered.push(node);
      continue;
    }
    // Submenu: filter children and hoist promoted actions to top level
    const nextChildren: ContextMenuNode[] = [];
    for (const ch of node.children) {
      if (ch.kind === 'separator') {
        nextChildren.push(ch);
        continue;
      }
      if (ch.prefId && hiddenSet.has(ch.prefId)) {
        continue;
      }
      if (ch.kind === 'action' && ch.prefId && promotedSet.has(ch.prefId)) {
        topPromoted.push(ch);
        continue;
      }
      nextChildren.push(ch);
    }
    const cleanChildren = cleanSeparators(nextChildren);
    if (cleanChildren.length > 0) {
      filtered.push({ ...node, children: cleanChildren });
    }
  }

  // Insert promoted items right before the first submenu (or at top if none)
  let result = filtered;
  if (topPromoted.length > 0) {
    const firstSubIdx = filtered.findIndex((n) => n.kind === 'submenu');
    if (firstSubIdx === -1) {
      result = [...filtered, { kind: 'separator' }, ...topPromoted];
    } else {
      result = [
        ...filtered.slice(0, firstSubIdx),
        ...topPromoted,
        { kind: 'separator' },
        ...filtered.slice(firstSubIdx),
      ];
    }
  }
  return cleanSeparators(result);
}

function cleanSeparators(nodes: ContextMenuNode[]): ContextMenuNode[] {
  const out: ContextMenuNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'separator') {
      if (out.length === 0 || out[out.length - 1].kind === 'separator') continue;
    }
    out.push(n);
  }
  while (out.length > 0 && out[out.length - 1].kind === 'separator') {
    out.pop();
  }
  return out;
}

const SubmenuPanel: React.FC<{
  anchorRect: DOMRect;
  nodes: ContextMenuNode[];
  onClose: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}> = ({ anchorRect, nodes, onClose, onMouseEnter, onMouseLeave }) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchorRect.right - 2,
    top: anchorRect.top - 4,
    ready: false,
  });

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const w = el.offsetWidth || 236;
    const h = el.offsetHeight || 200;
    const margin = 10;

    // Auto-flip: open to the right by default, flip to the left if not enough space on the right
    const fitsRight = anchorRect.right + w + margin <= window.innerWidth;
    const left = fitsRight
      ? anchorRect.right - 2
      : Math.max(margin, anchorRect.left - w + 2);

    const top = Math.max(margin, Math.min(anchorRect.top - 4, window.innerHeight - h - margin));
    setPos({ left, top, ready: true });
  }, [anchorRect, nodes]);

  return (
    <div
      ref={panelRef}
      className="ctx-menu ctx-submenu-panel"
      style={{
        left: pos.left,
        top: pos.top,
        zIndex: 10020,
        opacity: pos.ready ? 1 : 0,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {nodes.map((node, idx) => {
        if (node.kind === 'separator') {
          return <div key={`sub-sep-${idx}`} className="ctx-menu-sep" />;
        }
        if (node.kind === 'action') {
          return (
            <button
              key={`sub-act-${idx}-${node.label}`}
              type="button"
              disabled={node.disabled}
              className={`ctx-menu-item ${node.variant === 'primary' ? 'primary' : ''} ${node.variant === 'danger' ? 'danger' : ''}`}
              style={node.disabled ? { opacity: 0.42, cursor: 'default' } : undefined}
              onClick={() => {
                if (node.disabled) return;
                node.onClick();
                if (!node.keepOpen) onClose();
              }}
            >
              <span className="ctx-menu-item-icon">
                {node.checked !== undefined ? (
                  node.checked ? (
                    <Check size={13} />
                  ) : (
                    <span style={{ width: 13, display: 'inline-block' }} />
                  )
                ) : (
                  node.icon
                )}
              </span>
              <span className="ctx-menu-item-label">{node.label}</span>
              {node.shortcut && <span className="ctx-menu-shortcut">{node.shortcut}</span>}
            </button>
          );
        }
        return null;
      })}
    </div>
  );
};

export const CascadeContextMenu: React.FC<CascadeContextMenuProps> = ({
  x,
  y,
  header,
  items,
  onClose,
  ignorePrefs = false,
}) => {
  const hiddenItemIds = useWorkspacePrefsStore((s) => s.hiddenItemIds);
  const promotedItemIds = useWorkspacePrefsStore((s) => s.promotedItemIds);

  const resolvedItems = useMemo(() => {
    if (ignorePrefs) return cleanSeparators(items);
    return applyContextMenuPrefs(items, new Set(hiddenItemIds), new Set(promotedItemIds));
  }, [items, ignorePrefs, hiddenItemIds, promotedItemIds]);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });
  const [openSub, setOpenSub] = useState<{
    id: string;
    rect: DOMRect;
    children: ContextMenuNode[];
  } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const w = el.offsetWidth || 245;
    const h = el.offsetHeight || 220;
    const margin = 10;
    const left =
      x + w + margin <= window.innerWidth
        ? Math.max(margin, x)
        : Math.max(margin, x - w);
    const top =
      y + h + margin <= window.innerHeight
        ? Math.max(margin, y)
        : Math.max(margin, window.innerHeight - h - margin);
    setPos({ left, top, ready: true });
  }, [x, y, resolvedItems]);

  useEffect(() => {
    const onDown = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      clearHoverTimer();
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (resolvedItems.length === 0) return null;

  return createPortal(
    <>
      <div
        ref={menuRef}
        className="ctx-menu"
        style={{
          left: pos.left,
          top: pos.top,
          zIndex: 10010,
          opacity: pos.ready ? 1 : 0,
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {header && (
          <div className="ctx-menu-head">
            <strong>{header.title}</strong>
            {header.subtitle && <span>{header.subtitle}</span>}
          </div>
        )}

        {resolvedItems.map((node, idx) => {
          if (node.kind === 'separator') {
            return <div key={`sep-${idx}`} className="ctx-menu-sep" />;
          }

          if (node.kind === 'submenu') {
            const isSubOpen = openSub?.id === node.id;
            return (
              <div
                key={`sub-${node.id}`}
                className={`ctx-menu-item ctx-menu-subtrigger ${isSubOpen ? 'active' : ''}`}
                onMouseEnter={(e) => {
                  clearHoverTimer();
                  const rect = e.currentTarget.getBoundingClientRect();
                  hoverTimerRef.current = window.setTimeout(() => {
                    setOpenSub({ id: node.id, rect, children: node.children });
                  }, 70);
                }}
                onMouseLeave={() => {
                  clearHoverTimer();
                  hoverTimerRef.current = window.setTimeout(() => {
                    setOpenSub((cur) => (cur?.id === node.id ? null : cur));
                  }, 140);
                }}
                onClick={(e) => {
                  clearHoverTimer();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setOpenSub({ id: node.id, rect, children: node.children });
                }}
              >
                <span className="ctx-menu-item-icon">{node.icon}</span>
                <span className="ctx-menu-item-label">{node.label}</span>
                <ChevronRight size={13} className="ctx-menu-chevron" />
              </div>
            );
          }

          return (
            <button
              key={`act-${idx}-${node.label}`}
              type="button"
              disabled={node.disabled}
              className={`ctx-menu-item ${node.variant === 'primary' ? 'primary' : ''} ${node.variant === 'danger' ? 'danger' : ''}`}
              style={node.disabled ? { opacity: 0.42, cursor: 'default' } : undefined}
              onMouseEnter={() => {
                clearHoverTimer();
                if (openSub) {
                  hoverTimerRef.current = window.setTimeout(() => setOpenSub(null), 90);
                }
              }}
              onClick={() => {
                if (node.disabled) return;
                node.onClick();
                if (!node.keepOpen) onClose();
              }}
            >
              <span className="ctx-menu-item-icon">
                {node.checked !== undefined ? (
                  node.checked ? (
                    <Check size={13} />
                  ) : (
                    <span style={{ width: 13, display: 'inline-block' }} />
                  )
                ) : (
                  node.icon
                )}
              </span>
              <span className="ctx-menu-item-label">{node.label}</span>
              {node.shortcut && <span className="ctx-menu-shortcut">{node.shortcut}</span>}
            </button>
          );
        })}
      </div>

      {openSub && (
        <SubmenuPanel
          anchorRect={openSub.rect}
          nodes={openSub.children}
          onClose={onClose}
          onMouseEnter={() => clearHoverTimer()}
          onMouseLeave={() => {
            clearHoverTimer();
            hoverTimerRef.current = window.setTimeout(() => setOpenSub(null), 160);
          }}
        />
      )}
    </>,
    document.body
  );
};
