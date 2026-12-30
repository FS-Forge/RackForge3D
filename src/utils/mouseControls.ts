import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { MouseControlConfig } from '../store/useWorkspacePrefsStore';

export interface OrbitMouseButtonsMap {
  LEFT: THREE.MOUSE | undefined;
  MIDDLE: THREE.MOUSE | undefined;
  RIGHT: THREE.MOUSE | undefined;
}

/** Tracks Shift & Alt modifier keys so 3D OrbitControls smoothly adapts mouse buttons in real time */
export function useOrbitMouseButtons(cfg: MouseControlConfig): OrbitMouseButtonsMap {
  const [mods, setMods] = useState({ shift: false, alt: false });

  useEffect(() => {
    const sync = (e: KeyboardEvent) => {
      setMods((prev) =>
        prev.shift === e.shiftKey && prev.alt === e.altKey
          ? prev
          : { shift: e.shiftKey, alt: e.altKey }
      );
    };
    const clear = () => setMods({ shift: false, alt: false });
    window.addEventListener('keydown', sync);
    window.addEventListener('keyup', sync);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', sync);
      window.removeEventListener('keyup', sync);
      window.removeEventListener('blur', clear);
    };
  }, []);

  return useMemo(() => {
    let LEFT: THREE.MOUSE | undefined = undefined;
    if (mods.shift && (cfg.pan3d === 'shift-mmb-or-shift-lmb' || cfg.pan3d === 'mmb-or-shift-lmb')) {
      LEFT = THREE.MOUSE.PAN;
    } else if (mods.alt && (cfg.orbit3d === 'mmb' || cfg.orbit3d === 'alt-lmb')) {
      LEFT = THREE.MOUSE.ROTATE;
    } else if (cfg.orbit3d === 'lmb') {
      LEFT = THREE.MOUSE.ROTATE;
    }

    let MIDDLE: THREE.MOUSE | undefined = THREE.MOUSE.PAN;
    if (mods.shift && cfg.pan3d === 'shift-mmb-or-shift-lmb') {
      MIDDLE = THREE.MOUSE.PAN;
    } else if (cfg.orbit3d === 'mmb') {
      MIDDLE = THREE.MOUSE.ROTATE;
    } else if (cfg.pan3d === 'mmb-or-shift-lmb') {
      MIDDLE = THREE.MOUSE.PAN;
    }

    let RIGHT: THREE.MOUSE | undefined = undefined;
    if (!cfg.rmbStrictMenu) {
      if (cfg.orbit3d === 'rmb') {
        RIGHT = THREE.MOUSE.ROTATE;
      } else if (cfg.pan3d === 'rmb') {
        RIGHT = THREE.MOUSE.PAN;
      }
    }

    return { LEFT, MIDDLE, RIGHT };
  }, [cfg.orbit3d, cfg.pan3d, cfg.rmbStrictMenu, mods.shift, mods.alt]);
}

export function shouldStartMarquee3D(
  e: { button: number; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey?: boolean },
  cfg: MouseControlConfig
): boolean {
  if (e.button !== 0 || e.shiftKey || e.altKey) return false;
  if (cfg.marquee3d === 'lmb') return !e.ctrlKey && !e.metaKey;
  if (cfg.marquee3d === 'ctrl-lmb') return Boolean(e.ctrlKey || e.metaKey);
  return false;
}

export function shouldStartMarquee2D(
  e: { button: number; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey?: boolean },
  cfg: MouseControlConfig
): boolean {
  if (e.button !== 0 || e.shiftKey || e.altKey) return false;
  if (cfg.marquee2d === 'lmb') return !e.ctrlKey && !e.metaKey;
  if (cfg.marquee2d === 'ctrl-lmb') return Boolean(e.ctrlKey || e.metaKey);
  return false;
}

export function shouldStartPan2D(
  e: { button: number; shiftKey: boolean; altKey: boolean },
  cfg: MouseControlConfig
): boolean {
  if (e.button === 1) return true; // Middle mouse button always pans in 2D
  if (e.button === 0 && e.shiftKey) return true; // Shift + LMB always pans in 2D
  if (cfg.pan2d === 'lmb-or-rmb') {
    if (e.button === 2 && !cfg.rmbStrictMenu) return true;
    if (e.button === 0 && !e.shiftKey && cfg.marquee2d !== 'lmb') return true;
  }
  return false;
}
