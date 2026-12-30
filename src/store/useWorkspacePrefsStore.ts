import { create } from 'zustand';

export type CtxContextKey = 'common' | 'rack' | 'floorplan' | 'electrical' | 'datacenter';
export type SettingsGroupTab = 'docks' | 'mouse' | 'hotkeys' | 'ctx' | 'cables';

export type CablePaletteKey =
  | 'lan'
  | 'cctv'
  | 'wifi'
  | 'skud'
  | 'intercom'
  | 'fiber'
  | 'power';

export const DEFAULT_CABLE_PALETTE: Record<CablePaletteKey, string> = {
  lan: '#ffffff',
  cctv: '#2563eb',
  wifi: '#16a34a',
  skud: '#0f172a',
  intercom: '#9333ea',
  fiber: '#f97316',
  power: '#dc2626',
};

export const CABLE_PALETTE_META: Array<{
  key: CablePaletteKey;
  label: string;
  hint: string;
}> = [
  { key: 'lan', label: 'Розетки RJ-45 (LAN)', hint: 'Рабочие места, ПК, принтеры' },
  { key: 'cctv', label: 'IP-камеры (Видеонаблюдение)', hint: 'Купольные и цилиндрические PoE-камеры' },
  { key: 'wifi', label: 'Точки доступа Wi-Fi', hint: 'Потолочные и настенные Wi-Fi точки' },
  { key: 'skud', label: 'СКУД и прочие линии', hint: 'Контроллеры доступа, считыватели' },
  { key: 'intercom', label: 'Домофония', hint: 'Вызывные панели и видеомониторы' },
  { key: 'fiber', label: 'Оптика (Магистраль)', hint: 'SM/MM оптические линии до ODF' },
  { key: 'power', label: 'Силовые линии (ВВГнг)', hint: '220В/380В розетки, свет, щиты' },
];

export interface CustomFloorplanDeviceSpec {
  id: string;
  name: string;
  shortName: string;
  codePrefix: string;
  color: string;
  cableType: 'utp-cat6' | 'fiber' | 'power-vvg';
  poeW: number;
  powerW: number;
}

export type MousePresetId = 'cad-unified' | 'smart-2d3d' | 'classic-v21' | 'custom';

export interface MouseControlConfig {
  /** Single-click vs double-click to select one 3D device/module */
  select3dTrigger: 'click' | 'dblclick';
  /** Box/marquee selection trigger in 2D canvas (Floorplan / 2D Rack) */
  marquee2d: 'lmb' | 'ctrl-lmb' | 'off';
  /** Box/marquee selection trigger in 3D viewports */
  marquee3d: 'lmb' | 'ctrl-lmb' | 'off';
  /** 3D camera orbit trigger */
  orbit3d: 'mmb' | 'lmb' | 'alt-lmb' | 'rmb';
  /** 2D canvas linear pan trigger */
  pan2d: 'mmb-or-shift-lmb' | 'lmb-or-rmb';
  /** 3D camera linear pan (truck/pedestal along screen axes) trigger */
  pan3d: 'shift-mmb-or-shift-lmb' | 'mmb-or-shift-lmb' | 'rmb';
  /** When true, RMB strictly opens context menu and never pans camera */
  rmbStrictMenu: boolean;
}

export const MOUSE_PRESETS: Record<
  Exclude<MousePresetId, 'custom'>,
  { label: string; description: string; config: MouseControlConfig }
> = {
  'cad-unified': {
    label: 'Единый 3D-CAD (по умолчанию)',
    description:
      'ЛКМ + тянуть — рамка выделения везде; СКМ / Alt+ЛКМ — вращение 3D (в 2D сдвиг); Shift+СКМ / Shift+ЛКМ — сдвиг по осям; ПКМ — строго меню.',
    config: {
      select3dTrigger: 'click',
      marquee2d: 'lmb',
      marquee3d: 'lmb',
      orbit3d: 'mmb',
      pan2d: 'mmb-or-shift-lmb',
      pan3d: 'shift-mmb-or-shift-lmb',
      rmbStrictMenu: true,
    },
  },
  'smart-2d3d': {
    label: 'Смарт 2D / 3D',
    description:
      'В 2D: ЛКМ — рамка выделения; в 3D: ЛКМ — вращение камеры, Ctrl+ЛКМ — рамка; СКМ / Shift+ЛКМ — сдвиг по осям; ПКМ — строго меню.',
    config: {
      select3dTrigger: 'dblclick',
      marquee2d: 'lmb',
      marquee3d: 'ctrl-lmb',
      orbit3d: 'lmb',
      pan2d: 'mmb-or-shift-lmb',
      pan3d: 'mmb-or-shift-lmb',
      rmbStrictMenu: true,
    },
  },
  'classic-v21': {
    label: 'Классическая (v2.1)',
    description:
      'Прежняя схема: ЛКМ — вращение 3D / сдвиг 2D; ПКМ + тянуть — сдвиг; короткий ПКМ — меню; 2×ЛКМ — выбор в 3D.',
    config: {
      select3dTrigger: 'dblclick',
      marquee2d: 'off',
      marquee3d: 'off',
      orbit3d: 'lmb',
      pan2d: 'lmb-or-rmb',
      pan3d: 'rmb',
      rmbStrictMenu: false,
    },
  },
};

export type HotkeyActionId =
  | 'undo'
  | 'redo'
  | 'save'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'escape'
  | 'rotate90'
  | 'fitView'
  | 'toggleCleanScreen'
  | 'fpSelect'
  | 'fpWall'
  | 'fpArcWall'
  | 'fpDoor'
  | 'fpWindow'
  | 'fpRoom'
  | 'fpRoute'
  | 'fpWifiRf'
  | 'fpToggleUgo'
  | 'camIso'
  | 'camFront'
  | 'camRear'
  | 'camSide'
  | 'toggleThermalOrBench';

export interface HotkeyDef {
  id: HotkeyActionId;
  group: 'Общие' | '2D-план' | '3D-камера и режимы';
  label: string;
  defaultCombo: string;
}

export const HOTKEY_REGISTRY: HotkeyDef[] = [
  { id: 'undo', group: 'Общие', label: 'Отменить действие', defaultCombo: 'Ctrl+KeyZ' },
  { id: 'redo', group: 'Общие', label: 'Повторить действие', defaultCombo: 'Ctrl+KeyY' },
  { id: 'save', group: 'Общие', label: 'Сохранить проект', defaultCombo: 'Ctrl+KeyS' },
  { id: 'copy', group: 'Общие', label: 'Копировать выбранное', defaultCombo: 'Ctrl+KeyC' },
  { id: 'paste', group: 'Общие', label: 'Вставить из буфера', defaultCombo: 'Ctrl+KeyV' },
  { id: 'duplicate', group: 'Общие', label: 'Дублировать выбранное', defaultCombo: 'Ctrl+KeyD' },
  { id: 'delete', group: 'Общие', label: 'Удалить выбранное', defaultCombo: 'Delete' },
  { id: 'escape', group: 'Общие', label: 'Снять выделение / отменить инструмент', defaultCombo: 'Escape' },
  { id: 'rotate90', group: 'Общие', label: 'Повернуть объект (+90°)', defaultCombo: 'KeyR' },
  { id: 'fitView', group: 'Общие', label: 'Вписать сцену / план в экран', defaultCombo: 'KeyF' },
  { id: 'toggleCleanScreen', group: 'Общие', label: 'Скрыть / вернуть все панели', defaultCombo: 'Tab' },

  { id: 'fpSelect', group: '2D-план', label: 'Инструмент «Выбор / Рамка»', defaultCombo: 'KeyV' },
  { id: 'fpWall', group: '2D-план', label: 'Инструмент «Стена»', defaultCombo: 'KeyW' },
  { id: 'fpArcWall', group: '2D-план', label: 'Инструмент «Дуга»', defaultCombo: 'KeyA' },
  { id: 'fpDoor', group: '2D-план', label: 'Инструмент «Дверь»', defaultCombo: 'KeyD' },
  { id: 'fpWindow', group: '2D-план', label: 'Инструмент «Окно»', defaultCombo: 'KeyN' },
  { id: 'fpRoom', group: '2D-план', label: 'Инструмент «Комната»', defaultCombo: 'KeyM' },
  { id: 'fpRoute', group: '2D-план', label: 'Инструмент «Трасса кабеля»', defaultCombo: 'KeyC' },
  { id: 'fpWifiRf', group: '2D-план', label: 'Вкл / выкл теплокарту Wi-Fi (RF)', defaultCombo: 'KeyH' },
  { id: 'fpToggleUgo', group: '2D-план', label: 'Переключить УГО / 2D-силуэты', defaultCombo: 'KeyU' },

  { id: 'camIso', group: '3D-камера и режимы', label: 'Ракурс: Изометрия', defaultCombo: 'Digit1' },
  { id: 'camFront', group: '3D-камера и режимы', label: 'Ракурс: Спереди (Фронт)', defaultCombo: 'Digit2' },
  { id: 'camRear', group: '3D-камера и режимы', label: 'Ракурс: Сзади / Крупно', defaultCombo: 'Digit3' },
  { id: 'camSide', group: '3D-камера и режимы', label: 'Ракурс: Сбоку', defaultCombo: 'Digit4' },
  { id: 'toggleThermalOrBench', group: '3D-камера и режимы', label: 'Теплокарта (3D-шкаф) / Тест-стенд (Щит)', defaultCombo: 'KeyT' },
];

export const DEFAULT_HOTKEYS: Record<HotkeyActionId, string> = HOTKEY_REGISTRY.reduce(
  (acc, h) => {
    acc[h.id] = h.defaultCombo;
    return acc;
  },
  {} as Record<HotkeyActionId, string>
);

const CODE_LABELS: Record<string, string> = {
  Delete: 'Del',
  Backspace: 'Backspace',
  Escape: 'Esc',
  Tab: 'Tab',
  Space: 'Space',
  Enter: 'Enter',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

/** Converts canonical KeyboardEvent.code combo ('Ctrl+KeyC') into short user-facing label ('Ctrl+C') */
export function formatHotkeyCombo(combo: string): string {
  if (!combo) return '—';
  return combo
    .split('+')
    .map((part) => {
      if (CODE_LABELS[part]) return CODE_LABELS[part];
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      return part;
    })
    .join('+');
}

/** Captures a canonical combo string from a KeyboardEvent (layout-independent via e.code) */
export function eventToHotkeyCombo(e: KeyboardEvent): string | null {
  if (
    e.code === 'ControlLeft' ||
    e.code === 'ControlRight' ||
    e.code === 'ShiftLeft' ||
    e.code === 'ShiftRight' ||
    e.code === 'AltLeft' ||
    e.code === 'AltRight' ||
    e.code === 'MetaLeft' ||
    e.code === 'MetaRight'
  ) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(e.code);
  return parts.join('+');
}

/** Checks whether a KeyboardEvent matches the active binding for `actionId` */
export function matchesHotkey(
  e: KeyboardEvent,
  actionId: HotkeyActionId,
  overrides?: Partial<Record<HotkeyActionId, string>>
): boolean {
  const combo =
    (overrides && overrides[actionId]) ??
    useWorkspacePrefsStore.getState().hotkeyOverrides[actionId] ??
    DEFAULT_HOTKEYS[actionId];
  if (!combo) return false;
  const evCombo = eventToHotkeyCombo(e);
  if (!evCombo) return false;
  if (evCombo === combo) return true;
  // Treat Backspace as alternate Delete when user kept default Delete
  if (actionId === 'delete' && combo === 'Delete' && evCombo === 'Backspace') return true;
  return false;
}

/** Returns user-facing shortcut badge for an actionId */
export function getHotkeyLabel(
  actionId: HotkeyActionId,
  overrides?: Partial<Record<HotkeyActionId, string>>
): string {
  const combo =
    (overrides && overrides[actionId]) ??
    useWorkspacePrefsStore.getState().hotkeyOverrides[actionId] ??
    DEFAULT_HOTKEYS[actionId];
  return formatHotkeyCombo(combo);
}

/** Generates concise bottom statusbar hint string reflecting active mouse & hotkey bindings */
export function buildViewportMouseHint(
  kind: '3d-rack' | '2d-floorplan' | '3d-elec' | '3d-dc',
  mouse: MouseControlConfig,
  overrides?: Partial<Record<HotkeyActionId, string>>
): string {
  const undoKey = getHotkeyLabel('undo', overrides);
  const saveKey = getHotkeyLabel('save', overrides);
  const delKey = getHotkeyLabel('delete', overrides);
  const rotKey = getHotkeyLabel('rotate90', overrides);

  if (kind === '2d-floorplan') {
    const marqueeStr =
      mouse.marquee2d === 'lmb'
        ? 'ЛКМ + тянуть — рамка'
        : mouse.marquee2d === 'ctrl-lmb'
          ? 'Ctrl+ЛКМ — рамка'
          : 'ЛКМ — выбор';
    const panStr =
      mouse.pan2d === 'mmb-or-shift-lmb'
        ? 'СКМ / Shift+ЛКМ — сдвиг'
        : 'ЛКМ / ПКМ — сдвиг';
    return `${marqueeStr} · ${panStr} · Колесо — зум · ПКМ — меню · ${rotKey} — поворот · 2×ЛКМ по ШК/ЩР → 3D`;
  }

  const selStr = mouse.select3dTrigger === 'click' ? 'ЛКМ — выбор' : '2×ЛКМ — выбор';
  const marq3dStr =
    mouse.marquee3d === 'lmb'
      ? 'ЛКМ + тянуть — рамка'
      : mouse.marquee3d === 'ctrl-lmb'
        ? 'Ctrl+ЛКМ — рамка'
        : null;
  const orbitStr =
    mouse.orbit3d === 'mmb'
      ? 'СКМ / Alt+ЛКМ — вращение'
      : mouse.orbit3d === 'lmb'
        ? 'ЛКМ — вращение'
        : mouse.orbit3d === 'alt-lmb'
          ? 'Alt+ЛКМ — вращение'
          : 'ПКМ — вращение';
  const panStr =
    mouse.pan3d === 'shift-mmb-or-shift-lmb'
      ? 'Shift+СКМ / Shift+ЛКМ — сдвиг'
      : mouse.pan3d === 'mmb-or-shift-lmb'
        ? 'СКМ / Shift+ЛКМ — сдвиг'
        : 'ПКМ — сдвиг';
  const rmbStr = mouse.rmbStrictMenu ? 'ПКМ — меню' : 'Короткий ПКМ — меню';

  const parts = [selStr];
  if (marq3dStr) parts.push(marq3dStr);
  parts.push(orbitStr, panStr, 'Колесо — зум', rmbStr);
  if (kind === '3d-rack') {
    parts.push(`${rotKey} — поворот`, `${undoKey} — отмена`, `${saveKey} — сохр.`, `${delKey} — удалить`);
  } else if (kind === '3d-elec') {
    parts.push('Удержать 0.22с — перенос', `${undoKey} — отмена`, `${delKey} — удалить`);
  } else {
    parts.push('2×ЛКМ по стойке — редактор', `${undoKey} — отмена`);
  }
  return parts.join(' / ');
}

export interface CtxRegistryItem {
  id: string;
  context: CtxContextKey;
  label: string;
  groupId?: string;
  isGroup?: boolean;
  defaultVisible: boolean;
  promotable?: boolean;
}

export const CTX_CONTEXT_LABELS: Record<CtxContextKey, string> = {
  common: 'Общее (фон)',
  rack: 'Шкаф 19"',
  floorplan: '2D-план',
  electrical: 'Электрощит DIN',
  datacenter: 'Зал ЦОД',
};

/** Master registry of all customizable context menu items and subgroups */
export const CTX_MENU_REGISTRY: CtxRegistryItem[] = [
  // Common (canvas background + global groups)
  { id: 'common.copy', context: 'common', label: 'Копировать (Ctrl+C)', defaultVisible: true },
  { id: 'common.paste', context: 'common', label: 'Вставить (Ctrl+V)', defaultVisible: true },
  { id: 'common.undo', context: 'common', label: 'Отменить (Ctrl+Z)', defaultVisible: true },
  { id: 'common.redo', context: 'common', label: 'Повторить (Ctrl+Y)', defaultVisible: true },
  { id: 'common.save', context: 'common', label: 'Сохранить проект (Ctrl+S)', defaultVisible: true },
  { id: 'group.view', context: 'common', label: 'Подгруппа «Вид и камера»', isGroup: true, defaultVisible: true },
  { id: 'group.panels', context: 'common', label: 'Подгруппа «Панели рабочей среды»', isGroup: true, defaultVisible: true },

  // Rack 19" device context menu
  { id: 'rack.duplicate', context: 'rack', label: 'Дублировать устройство', defaultVisible: true },
  { id: 'rack.rotateOrFlip', context: 'rack', label: 'Повернуть +90° / Перевернуть', defaultVisible: true },
  { id: 'rack.move', context: 'rack', label: 'Переместить', defaultVisible: true },
  { id: 'rack.delete', context: 'rack', label: 'Удалить устройство', defaultVisible: true },
  { id: 'group.rack.surface', context: 'rack', label: 'Подгруппа «Поверхность»', isGroup: true, defaultVisible: true },
  { id: 'rack.surf.rack', context: 'rack', label: 'В 19" направляющие', groupId: 'group.rack.surface', defaultVisible: true, promotable: true },
  { id: 'rack.surf.roof', context: 'rack', label: 'На крышу шкафа', groupId: 'group.rack.surface', defaultVisible: true, promotable: true },
  { id: 'rack.surf.bottom', context: 'rack', label: 'На дно шкафа', groupId: 'group.rack.surface', defaultVisible: true, promotable: true },
  { id: 'rack.surf.shelf', context: 'rack', label: 'На консольную полку', groupId: 'group.rack.surface', defaultVisible: true, promotable: true },
  { id: 'group.rack.passport', context: 'rack', label: 'Подгруппа «Кабели и паспорт»', isGroup: true, defaultVisible: true },
  { id: 'rack.specs', context: 'rack', label: 'Характеристики (ТТХ)', groupId: 'group.rack.passport', defaultVisible: true, promotable: true },
  { id: 'rack.note', context: 'rack', label: 'Заметка / стикер', groupId: 'group.rack.passport', defaultVisible: true, promotable: true },
  { id: 'rack.disconnectCables', context: 'rack', label: 'Отключить все кабели', groupId: 'group.rack.passport', defaultVisible: true, promotable: true },
  { id: 'rack.openInspector', context: 'rack', label: 'Показать в Инспекторе', groupId: 'group.rack.passport', defaultVisible: true, promotable: true },

  // 2D Floorplan object context menus
  { id: 'fp.open3d', context: 'floorplan', label: 'Открыть 3D-редактор (ШК/ЩР)', defaultVisible: true },
  { id: 'fp.copy', context: 'floorplan', label: 'Копировать', defaultVisible: true },
  { id: 'fp.duplicate', context: 'floorplan', label: 'Дублировать', defaultVisible: true },
  { id: 'fp.rotate90', context: 'floorplan', label: 'Повернуть +90°', defaultVisible: true },
  { id: 'fp.routeFrom', context: 'floorplan', label: 'Проложить трассу отсюда', defaultVisible: true },
  { id: 'fp.wallCurve', context: 'floorplan', label: 'Сделать дугой / Выпрямить стену', defaultVisible: true },
  { id: 'fp.routeWaypoint', context: 'floorplan', label: 'Добавить излом трассы', defaultVisible: true },
  { id: 'fp.roomRedetect', context: 'floorplan', label: 'Автоопределить границы комнаты', defaultVisible: true },
  { id: 'fp.delete', context: 'floorplan', label: 'Удалить элемент', defaultVisible: true },
  { id: 'group.fp.socketBlock', context: 'floorplan', label: 'Подгруппа «Блок розеток»', isGroup: true, defaultVisible: true },
  { id: 'group.fp.wallMaterial', context: 'floorplan', label: 'Подгруппа «Материал стены»', isGroup: true, defaultVisible: true },
  { id: 'group.fp.wallOpening', context: 'floorplan', label: 'Подгруппа «Вставить проём»', isGroup: true, defaultVisible: true },
  { id: 'group.fp.layer', context: 'floorplan', label: 'Подгруппа «Перенести в слой»', isGroup: true, defaultVisible: true },

  // Electrical DIN panel module context menu
  { id: 'elec.toggleBreaker', context: 'electrical', label: 'Вкл / Выкл тумблер', defaultVisible: true },
  { id: 'elec.testRcd', context: 'electrical', label: 'Нажать ТЕСТ УЗО («T»)', defaultVisible: true },
  { id: 'elec.duplicate', context: 'electrical', label: 'Дублировать модуль', defaultVisible: true },
  { id: 'elec.delete', context: 'electrical', label: 'Удалить модуль', defaultVisible: true },
  { id: 'group.elec.wires', context: 'electrical', label: 'Подгруппа «Цепи и провода»', isGroup: true, defaultVisible: true },
  { id: 'elec.selectInspect', context: 'electrical', label: 'Показать цепь и свойства', groupId: 'group.elec.wires', defaultVisible: true, promotable: true },
  { id: 'elec.disconnectWires', context: 'electrical', label: 'Снять провода модуля', groupId: 'group.elec.wires', defaultVisible: true, promotable: true },

  // Datacenter hall cabinet context menu
  { id: 'dc.editRack', context: 'datacenter', label: 'Редактировать шкаф', defaultVisible: true },
  { id: 'dc.duplicateRack', context: 'datacenter', label: 'Дублировать шкаф в ряд', defaultVisible: true },
  { id: 'dc.deleteRack', context: 'datacenter', label: 'Удалить из зала', defaultVisible: true },
  { id: 'group.dc.actions', context: 'datacenter', label: 'Подгруппа «Действия со шкафом»', isGroup: true, defaultVisible: true },
  { id: 'dc.note', context: 'datacenter', label: 'Заметка / стикер', groupId: 'group.dc.actions', defaultVisible: true, promotable: true },
  { id: 'dc.moveRow', context: 'datacenter', label: 'Перенести в другой ряд', groupId: 'group.dc.actions', defaultVisible: true, promotable: true },
];

export interface SavedDockPreset {
  id: string;
  name: string;
  layoutKey: string;
  snapshotJson: string;
}

interface PersistedWorkspacePrefs {
  dockLocked: boolean;
  columnWidthPx: number | null;
  customPresets: SavedDockPreset[];
  hiddenItemIds: string[];
  promotedItemIds: string[];
  mousePreset: MousePresetId;
  mouseConfig: MouseControlConfig;
  hotkeyOverrides: Partial<Record<HotkeyActionId, string>>;
  cablePalette: Record<CablePaletteKey, string>;
  customFloorplanDevices: CustomFloorplanDeviceSpec[];
}

const STORAGE_KEY = 'rackforge-workspace-prefs-v2';

function loadPrefs(): PersistedWorkspacePrefs {
  const defaultMouse = MOUSE_PRESETS['cad-unified'].config;
  const fallback: PersistedWorkspacePrefs = {
    dockLocked: false,
    columnWidthPx: null,
    customPresets: [],
    hiddenItemIds: [],
    promotedItemIds: [],
    mousePreset: 'cad-unified',
    mouseConfig: { ...defaultMouse },
    hotkeyOverrides: {},
    cablePalette: { ...DEFAULT_CABLE_PALETTE },
    customFloorplanDevices: [],
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem('rackforge-workspace-prefs-v1');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspacePrefs>;
    const preset: MousePresetId =
      parsed.mousePreset === 'cad-unified' ||
      parsed.mousePreset === 'smart-2d3d' ||
      parsed.mousePreset === 'classic-v21' ||
      parsed.mousePreset === 'custom'
        ? parsed.mousePreset
        : 'cad-unified';
    return {
      dockLocked: Boolean(parsed.dockLocked),
      columnWidthPx:
        typeof parsed.columnWidthPx === 'number' &&
        parsed.columnWidthPx >= 190 &&
        parsed.columnWidthPx <= 440
          ? Math.round(parsed.columnWidthPx)
          : null,
      customPresets: Array.isArray(parsed.customPresets) ? parsed.customPresets : [],
      hiddenItemIds: Array.isArray(parsed.hiddenItemIds) ? parsed.hiddenItemIds : [],
      promotedItemIds: Array.isArray(parsed.promotedItemIds) ? parsed.promotedItemIds : [],
      mousePreset: preset,
      mouseConfig: {
        ...defaultMouse,
        ...(parsed.mouseConfig ?? {}),
      },
      hotkeyOverrides:
        parsed.hotkeyOverrides && typeof parsed.hotkeyOverrides === 'object'
          ? parsed.hotkeyOverrides
          : {},
      cablePalette: {
        ...DEFAULT_CABLE_PALETTE,
        ...(parsed.cablePalette && typeof parsed.cablePalette === 'object'
          ? parsed.cablePalette
          : {}),
      },
      customFloorplanDevices: Array.isArray(parsed.customFloorplanDevices)
        ? parsed.customFloorplanDevices
        : [],
    };
  } catch {
    return fallback;
  }
}

function savePrefs(state: PersistedWorkspacePrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

interface WorkspacePrefsStore extends PersistedWorkspacePrefs {
  settingsModalOpen: boolean;
  settingsTab: SettingsGroupTab;
  settingsLayoutKey: string;

  /** Runtime clipboard for 3D rack devices & electrical DIN modules (enables Copy/Paste everywhere) */
  rackClipboardDeviceIds: string[];
  elecClipboardModuleIds: string[];
  dcClipboardRackId: string | null;

  /** Runtime multi-selection sets for 3D Marquee box selection */
  rackMultiSelectedIds: string[];
  elecMultiSelectedIds: string[];

  setDockLocked: (locked: boolean) => void;
  setColumnWidthPx: (width: number | null) => void;
  addCustomPreset: (name: string, layoutKey: string, snapshotJson: string) => void;
  removeCustomPreset: (presetId: string) => void;

  setMousePreset: (preset: Exclude<MousePresetId, 'custom'>) => void;
  updateMouseConfig: (patch: Partial<MouseControlConfig>) => void;
  resetMouseConfig: () => void;

  setHotkey: (actionId: HotkeyActionId, combo: string) => void;
  resetHotkey: (actionId: HotkeyActionId) => void;
  resetAllHotkeys: () => void;

  toggleCtxItemVisible: (itemId: string) => void;
  toggleCtxItemPromoted: (itemId: string) => void;
  resetCtxMenuPrefs: () => void;

  setCablePaletteColor: (key: CablePaletteKey, hex: string) => void;
  resetCablePalette: () => void;
  addCustomFloorplanDevice: (spec: Omit<CustomFloorplanDeviceSpec, 'id'>) => string;
  updateCustomFloorplanDevice: (
    id: string,
    patch: Partial<Omit<CustomFloorplanDeviceSpec, 'id'>>
  ) => void;
  removeCustomFloorplanDevice: (id: string) => void;

  setRackClipboard: (ids: string[]) => void;
  setElecClipboard: (ids: string[]) => void;
  setDcClipboard: (rackId: string | null) => void;
  setRackMultiSelected: (ids: string[]) => void;
  setElecMultiSelected: (ids: string[]) => void;

  openSettingsModal: (tab?: SettingsGroupTab, layoutKey?: string) => void;
  closeSettingsModal: () => void;
  setSettingsTab: (tab: SettingsGroupTab) => void;
}

const initial = loadPrefs();

const persistOf = (s: WorkspacePrefsStore): PersistedWorkspacePrefs => ({
  dockLocked: s.dockLocked,
  columnWidthPx: s.columnWidthPx,
  customPresets: s.customPresets,
  hiddenItemIds: s.hiddenItemIds,
  promotedItemIds: s.promotedItemIds,
  mousePreset: s.mousePreset,
  mouseConfig: s.mouseConfig,
  hotkeyOverrides: s.hotkeyOverrides,
  cablePalette: s.cablePalette,
  customFloorplanDevices: s.customFloorplanDevices,
});

export const useWorkspacePrefsStore = create<WorkspacePrefsStore>((set) => ({
  ...initial,
  settingsModalOpen: false,
  settingsTab: 'docks',
  settingsLayoutKey: 'rack',
  rackClipboardDeviceIds: [],
  elecClipboardModuleIds: [],
  dcClipboardRackId: null,
  rackMultiSelectedIds: [],
  elecMultiSelectedIds: [],

  setDockLocked: (dockLocked) =>
    set((s) => {
      const next = { ...s, dockLocked };
      savePrefs(persistOf(next));
      return { dockLocked };
    }),

  setColumnWidthPx: (columnWidthPx) =>
    set((s) => {
      const clamped =
        columnWidthPx === null ? null : Math.max(190, Math.min(440, Math.round(columnWidthPx)));
      const next = { ...s, columnWidthPx: clamped };
      savePrefs(persistOf(next));
      return { columnWidthPx: clamped };
    }),

  addCustomPreset: (name, layoutKey, snapshotJson) =>
    set((s) => {
      const cleanName = name.trim();
      if (!cleanName) return s;
      const preset: SavedDockPreset = {
        id: `preset-${Date.now().toString(36)}`,
        name: cleanName,
        layoutKey,
        snapshotJson,
      };
      const customPresets = [...s.customPresets, preset];
      savePrefs(persistOf({ ...s, customPresets }));
      return { customPresets };
    }),

  removeCustomPreset: (presetId) =>
    set((s) => {
      const customPresets = s.customPresets.filter((p) => p.id !== presetId);
      savePrefs(persistOf({ ...s, customPresets }));
      return { customPresets };
    }),

  setMousePreset: (preset) =>
    set((s) => {
      const cfg = { ...MOUSE_PRESETS[preset].config };
      const next = { ...s, mousePreset: preset, mouseConfig: cfg };
      savePrefs(persistOf(next));
      return { mousePreset: preset, mouseConfig: cfg };
    }),

  updateMouseConfig: (patch) =>
    set((s) => {
      const mouseConfig = { ...s.mouseConfig, ...patch };
      const next = { ...s, mousePreset: 'custom' as MousePresetId, mouseConfig };
      savePrefs(persistOf(next));
      return { mousePreset: 'custom', mouseConfig };
    }),

  resetMouseConfig: () =>
    set((s) => {
      const cfg = { ...MOUSE_PRESETS['cad-unified'].config };
      const next = { ...s, mousePreset: 'cad-unified' as MousePresetId, mouseConfig: cfg };
      savePrefs(persistOf(next));
      return { mousePreset: 'cad-unified', mouseConfig: cfg };
    }),

  setHotkey: (actionId, combo) =>
    set((s) => {
      const hotkeyOverrides = { ...s.hotkeyOverrides, [actionId]: combo };
      if (DEFAULT_HOTKEYS[actionId] === combo) {
        delete hotkeyOverrides[actionId];
      }
      savePrefs(persistOf({ ...s, hotkeyOverrides }));
      return { hotkeyOverrides };
    }),

  resetHotkey: (actionId) =>
    set((s) => {
      const hotkeyOverrides = { ...s.hotkeyOverrides };
      delete hotkeyOverrides[actionId];
      savePrefs(persistOf({ ...s, hotkeyOverrides }));
      return { hotkeyOverrides };
    }),

  resetAllHotkeys: () =>
    set((s) => {
      savePrefs(persistOf({ ...s, hotkeyOverrides: {} }));
      return { hotkeyOverrides: {} };
    }),

  toggleCtxItemVisible: (itemId) =>
    set((s) => {
      const exists = s.hiddenItemIds.includes(itemId);
      const hiddenItemIds = exists
        ? s.hiddenItemIds.filter((id) => id !== itemId)
        : [...s.hiddenItemIds, itemId];
      savePrefs(persistOf({ ...s, hiddenItemIds }));
      return { hiddenItemIds };
    }),

  toggleCtxItemPromoted: (itemId) =>
    set((s) => {
      const exists = s.promotedItemIds.includes(itemId);
      const promotedItemIds = exists
        ? s.promotedItemIds.filter((id) => id !== itemId)
        : [...s.promotedItemIds, itemId];
      savePrefs(persistOf({ ...s, promotedItemIds }));
      return { promotedItemIds };
    }),

  resetCtxMenuPrefs: () =>
    set((s) => {
      savePrefs(persistOf({ ...s, hiddenItemIds: [], promotedItemIds: [] }));
      return { hiddenItemIds: [], promotedItemIds: [] };
    }),

  setCablePaletteColor: (key, hex) =>
    set((s) => {
      const cablePalette = { ...s.cablePalette, [key]: hex };
      savePrefs(persistOf({ ...s, cablePalette }));
      return { cablePalette };
    }),

  resetCablePalette: () =>
    set((s) => {
      const cablePalette = { ...DEFAULT_CABLE_PALETTE };
      savePrefs(persistOf({ ...s, cablePalette }));
      return { cablePalette };
    }),

  addCustomFloorplanDevice: (spec) => {
    const id = `fp-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const cleanName = spec.name.trim() || 'Кастомное устройство';
    const cleanShort = spec.shortName.trim() || cleanName.slice(0, 14);
    const cleanPrefix =
      spec.codePrefix
        .trim()
        .toUpperCase()
        .replace(/[^A-ZА-ЯЁ0-9]/g, '')
        .slice(0, 5) || 'УСТ';
    const entry: CustomFloorplanDeviceSpec = {
      ...spec,
      id,
      name: cleanName,
      shortName: cleanShort,
      codePrefix: cleanPrefix,
    };
    set((s) => {
      const customFloorplanDevices = [...s.customFloorplanDevices, entry];
      savePrefs(persistOf({ ...s, customFloorplanDevices }));
      return { customFloorplanDevices };
    });
    return id;
  },

  updateCustomFloorplanDevice: (id, patch) =>
    set((s) => {
      const customFloorplanDevices = s.customFloorplanDevices.map((d) =>
        d.id === id ? { ...d, ...patch } : d
      );
      savePrefs(persistOf({ ...s, customFloorplanDevices }));
      return { customFloorplanDevices };
    }),

  removeCustomFloorplanDevice: (id) =>
    set((s) => {
      const customFloorplanDevices = s.customFloorplanDevices.filter((d) => d.id !== id);
      savePrefs(persistOf({ ...s, customFloorplanDevices }));
      return { customFloorplanDevices };
    }),

  setRackClipboard: (rackClipboardDeviceIds) => set({ rackClipboardDeviceIds }),
  setElecClipboard: (elecClipboardModuleIds) => set({ elecClipboardModuleIds }),
  setDcClipboard: (dcClipboardRackId) => set({ dcClipboardRackId }),
  setRackMultiSelected: (rackMultiSelectedIds) => set({ rackMultiSelectedIds }),
  setElecMultiSelected: (elecMultiSelectedIds) => set({ elecMultiSelectedIds }),

  openSettingsModal: (tab = 'docks', layoutKey) =>
    set((s) => ({
      settingsModalOpen: true,
      settingsTab: tab,
      settingsLayoutKey: layoutKey ?? s.settingsLayoutKey,
    })),

  closeSettingsModal: () => set({ settingsModalOpen: false }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
}));
