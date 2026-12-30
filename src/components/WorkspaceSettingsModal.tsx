import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Keyboard,
  LayoutPanelLeft,
  Lock,
  Mouse,
  MousePointerClick,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  CABLE_PALETTE_META,
  CTX_CONTEXT_LABELS,
  CTX_MENU_REGISTRY,
  type CtxContextKey,
  DEFAULT_HOTKEYS,
  eventToHotkeyCombo,
  formatHotkeyCombo,
  HOTKEY_REGISTRY,
  type HotkeyActionId,
  MOUSE_PRESETS,
  type MouseControlConfig,
  type MousePresetId,
  type SettingsGroupTab,
  useWorkspacePrefsStore,
} from '../store/useWorkspacePrefsStore';
import { useDockLayoutStore } from './DockWorkspaceLayout';

// Cached empty fallback so Zustand useSyncExternalStore never receives a fresh [] per snapshot
const EMPTY_DOCK_META: Array<{ id: string; title: string; defaultSide: 'left' | 'right' }> = [];

const mapLayoutKeyToCtx = (layoutKey: string): CtxContextKey => {
  if (layoutKey === 'floorplan') return 'floorplan';
  if (layoutKey === 'electrical') return 'electrical';
  if (layoutKey === 'datacenter') return 'datacenter';
  if (layoutKey === 'rack') return 'rack';
  return 'common';
};

export const WorkspaceSettingsModal: React.FC<{ layoutKey: string }> = ({ layoutKey }) => {
  const settingsModalOpen = useWorkspacePrefsStore((s) => s.settingsModalOpen);
  const settingsTab = useWorkspacePrefsStore((s) => s.settingsTab);
  const settingsLayoutKey = useWorkspacePrefsStore((s) => s.settingsLayoutKey);
  const closeSettingsModal = useWorkspacePrefsStore((s) => s.closeSettingsModal);
  const setSettingsTab = useWorkspacePrefsStore((s) => s.setSettingsTab);

  const [presetName, setPresetName] = useState('');
  const [ctxFilter, setCtxFilter] = useState<CtxContextKey>(() => mapLayoutKeyToCtx(layoutKey));
  const [recordingActionId, setRecordingActionId] = useState<HotkeyActionId | null>(null);
  const [customDevName, setCustomDevName] = useState('');
  const [customDevPrefix, setCustomDevPrefix] = useState('УСТ');
  const [customDevColor, setCustomDevColor] = useState('#ec4899');
  const [customDevCable, setCustomDevCable] = useState<'utp-cat6' | 'fiber' | 'power-vvg'>('utp-cat6');
  const [customDevPoeW, setCustomDevPoeW] = useState('8');

  const layout = useDockLayoutStore((s) => s.layouts[layoutKey]);
  const meta = useDockLayoutStore((s) => s.metas[layoutKey]) ?? EMPTY_DOCK_META;
  const togglePanelVisible = useDockLayoutStore((s) => s.togglePanelVisible);
  const applyPreset = useDockLayoutStore((s) => s.applyPreset);
  const restoreLayoutSnapshot = useDockLayoutStore((s) => s.restoreLayoutSnapshot);
  const setColumnWidths = useDockLayoutStore((s) => s.setColumnWidths);
  const resetLayout = useDockLayoutStore((s) => s.resetLayout);
  const resetAllLayouts = useDockLayoutStore((s) => s.resetAllLayouts);

  const dockLocked = useWorkspacePrefsStore((s) => s.dockLocked);
  const setDockLocked = useWorkspacePrefsStore((s) => s.setDockLocked);
  const columnWidthPx = useWorkspacePrefsStore((s) => s.columnWidthPx);
  const setColumnWidthPx = useWorkspacePrefsStore((s) => s.setColumnWidthPx);
  const customPresets = useWorkspacePrefsStore((s) => s.customPresets);
  const addCustomPreset = useWorkspacePrefsStore((s) => s.addCustomPreset);
  const removeCustomPreset = useWorkspacePrefsStore((s) => s.removeCustomPreset);

  const mousePreset = useWorkspacePrefsStore((s) => s.mousePreset);
  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const setMousePreset = useWorkspacePrefsStore((s) => s.setMousePreset);
  const updateMouseConfig = useWorkspacePrefsStore((s) => s.updateMouseConfig);
  const resetMouseConfig = useWorkspacePrefsStore((s) => s.resetMouseConfig);

  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);
  const setHotkey = useWorkspacePrefsStore((s) => s.setHotkey);
  const resetHotkey = useWorkspacePrefsStore((s) => s.resetHotkey);
  const resetAllHotkeys = useWorkspacePrefsStore((s) => s.resetAllHotkeys);

  const hiddenItemIds = useWorkspacePrefsStore((s) => s.hiddenItemIds);
  const promotedItemIds = useWorkspacePrefsStore((s) => s.promotedItemIds);
  const toggleCtxItemVisible = useWorkspacePrefsStore((s) => s.toggleCtxItemVisible);
  const toggleCtxItemPromoted = useWorkspacePrefsStore((s) => s.toggleCtxItemPromoted);
  const resetCtxMenuPrefs = useWorkspacePrefsStore((s) => s.resetCtxMenuPrefs);

  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);
  const setCablePaletteColor = useWorkspacePrefsStore((s) => s.setCablePaletteColor);
  const resetCablePalette = useWorkspacePrefsStore((s) => s.resetCablePalette);
  const addCustomFloorplanDevice = useWorkspacePrefsStore((s) => s.addCustomFloorplanDevice);
  const updateCustomFloorplanDevice = useWorkspacePrefsStore((s) => s.updateCustomFloorplanDevice);
  const removeCustomFloorplanDevice = useWorkspacePrefsStore((s) => s.removeCustomFloorplanDevice);

  const isVisibleHere = settingsModalOpen && settingsLayoutKey === layoutKey;

  useEffect(() => {
    if (!isVisibleHere) {
      setRecordingActionId(null);
      return;
    }
    setCtxFilter(mapLayoutKeyToCtx(layoutKey));
  }, [isVisibleHere, layoutKey]);

  useEffect(() => {
    if (!isVisibleHere) return;
    const onKey = (e: KeyboardEvent) => {
      if (recordingActionId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          setRecordingActionId(null);
          return;
        }
        const combo = eventToHotkeyCombo(e);
        if (combo) {
          setHotkey(recordingActionId, combo);
          setRecordingActionId(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        closeSettingsModal();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isVisibleHere, recordingActionId, setHotkey, closeSettingsModal]);

  if (!isVisibleHere) return null;

  const currentColW = layout?.leftColW ?? columnWidthPx ?? 260;
  const modulePresets = customPresets.filter((p) => p.layoutKey === layoutKey);
  const ctxItems = CTX_MENU_REGISTRY.filter((item) => item.context === ctxFilter);

  const panelStatus = (panelId: string): { visible: boolean; badge: string } => {
    const g = layout?.groups.find((x) => x.tabIds.includes(panelId));
    if (!g || g.dock === 'collapsed') return { visible: false, badge: 'скрыта' };
    if (g.dock === 'floating') return { visible: true, badge: 'окно' };
    return { visible: true, badge: g.dock === 'left' ? 'слева' : 'справа' };
  };

  // Build map combo -> action labels for conflict detection
  const comboOwners = new Map<string, string[]>();
  for (const h of HOTKEY_REGISTRY) {
    const active = hotkeyOverrides[h.id] ?? DEFAULT_HOTKEYS[h.id];
    const list = comboOwners.get(active) ?? [];
    list.push(h.label);
    comboOwners.set(active, list);
  }

  const navItems: Array<{ id: SettingsGroupTab; label: string; icon: React.ReactNode }> = [
    { id: 'docks', label: 'Рабочая среда', icon: <LayoutPanelLeft size={15} /> },
    { id: 'cables', label: 'Палитра кабелей', icon: <Palette size={15} /> },
    { id: 'mouse', label: 'Мышь и навигация', icon: <Mouse size={15} /> },
    { id: 'hotkeys', label: 'Горячие клавиши', icon: <Keyboard size={15} /> },
    { id: 'ctx', label: 'Меню ПКМ', icon: <MousePointerClick size={15} /> },
  ];

  const hotkeyGroups: Array<'Общие' | '2D-план' | '3D-камера и режимы'> = [
    'Общие',
    '2D-план',
    '3D-камера и режимы',
  ];

  return createPortal(
    <div className="modal-backdrop" onMouseDown={closeSettingsModal}>
      <div className="ws-settings-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="ws-settings-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={17} style={{ color: 'var(--accent)' }} />
            <strong>Настройки RackForge 3D</strong>
          </div>
          <button type="button" className="icon-btn" onClick={closeSettingsModal} title="Закрыть (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="ws-settings-modal-body">
          {/* Left group sidebar */}
          <nav className="ws-settings-sidebar" aria-label="Группы настроек">
            {navItems.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`ws-settings-nav-btn ${settingsTab === n.id ? 'active' : ''}`}
                onClick={() => {
                  setRecordingActionId(null);
                  setSettingsTab(n.id);
                }}
              >
                {n.icon}
                <span>{n.label}</span>
              </button>
            ))}
          </nav>

          {/* Right active group content */}
          <div className="ws-settings-content">
            {settingsTab === 'docks' && (
              <div className="ws-settings-pane">
                <div className="ws-settings-pane-title">Рабочая среда и докинг панелей</div>

                <div className="dock-preset-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
                  <button
                    type="button"
                    className="dock-preset-btn"
                    onClick={() => applyPreset(layoutKey, 'default')}
                  >
                    Стандартная
                  </button>
                  <button
                    type="button"
                    className="dock-preset-btn"
                    onClick={() => applyPreset(layoutKey, 'all-left')}
                  >
                    Всё слева
                  </button>
                  <button
                    type="button"
                    className="dock-preset-btn"
                    onClick={() => applyPreset(layoutKey, 'all-right')}
                  >
                    Всё справа
                  </button>
                  <button
                    type="button"
                    className="dock-preset-btn"
                    onClick={() => applyPreset(layoutKey, 'clean')}
                  >
                    Чистый экран
                  </button>
                </div>

                <button
                  type="button"
                  className={`dock-layout-panel-row ${dockLocked ? 'on' : ''}`}
                  onClick={() => setDockLocked(!dockLocked)}
                >
                  <span className={`dock-layout-check ${dockLocked ? 'on' : ''}`}>
                    {dockLocked ? <Lock size={10} /> : <Unlock size={10} />}
                  </span>
                  <span className="dock-layout-panel-name">
                    Закрепить доки (заблокировать случайное отцепление и перетаскивание)
                  </span>
                </button>

                <div className="field" style={{ gap: 4 }}>
                  <div className="field-row" style={{ fontSize: 12 }}>
                    <span>Ширина боковых колонок</span>
                    <span className="mono-badge">{currentColW} px</span>
                  </div>
                  <input
                    type="range"
                    min={190}
                    max={420}
                    step={8}
                    value={currentColW}
                    onChange={(e) => {
                      const w = Number(e.target.value);
                      setColumnWidthPx(w);
                      setColumnWidths(layoutKey, w);
                    }}
                  />
                </div>

                {meta.length > 0 && (
                  <>
                    <div className="ws-settings-section-title">Панели текущего модуля</div>
                    <div className="dock-layout-panel-list">
                      {meta.map((m) => {
                        const st = panelStatus(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className={`dock-layout-panel-row ${st.visible ? 'on' : ''}`}
                            onClick={() => togglePanelVisible(layoutKey, m.id)}
                          >
                            <span className={`dock-layout-check ${st.visible ? 'on' : ''}`}>
                              {st.visible && <Check size={11} />}
                            </span>
                            <span className="dock-layout-panel-name">{m.title}</span>
                            <span className="dock-layout-badge">{st.badge}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="ws-settings-section-title">Пользовательские пресеты раскладки</div>
                <form
                  style={{ display: 'flex', gap: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!presetName.trim() || !layout) return;
                    addCustomPreset(presetName, layoutKey, JSON.stringify(layout));
                    setPresetName('');
                  }}
                >
                  <input
                    className="text-input"
                    style={{ flex: 1, minWidth: 0, padding: '6px 8px', fontSize: 12 }}
                    placeholder="Название раскладки (например, «Два монитора»)..."
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button type="submit" className="secondary-btn" style={{ padding: '5px 10px' }}>
                    <Plus size={13} />
                    Сохранить
                  </button>
                </form>

                {modulePresets.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {modulePresets.map((p) => (
                      <div key={p.id} className="ws-custom-preset-row">
                        <button
                          type="button"
                          className="dock-preset-btn"
                          onClick={() => restoreLayoutSnapshot(layoutKey, p.snapshotJson)}
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Удалить пресет"
                          onClick={() => removeCustomPreset(p.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="dock-layout-reset-btn"
                    onClick={() => {
                      setColumnWidthPx(null);
                      resetLayout(layoutKey);
                    }}
                  >
                    <RotateCcw size={13} />
                    Сбросить текущий модуль
                  </button>
                  <button
                    type="button"
                    className="dock-layout-reset-btn"
                    onClick={() => {
                      setColumnWidthPx(null);
                      setDockLocked(false);
                      resetAllLayouts();
                    }}
                  >
                    <RotateCcw size={13} />
                    Сбросить все модули
                  </button>
                </div>
              </div>
            )}

            {settingsTab === 'mouse' && (
              <div className="ws-settings-pane">
                <div className="ws-settings-pane-title">
                  Управление мышью и навигация
                  {mousePreset === 'custom' && (
                    <span className="mono-badge" style={{ marginLeft: 8 }}>
                      Своя схема
                    </span>
                  )}
                </div>

                <div className="ws-mouse-presets">
                  {(['cad-unified', 'smart-2d3d', 'classic-v21'] as Exclude<MousePresetId, 'custom'>[]).map(
                    (pid) => {
                      const info = MOUSE_PRESETS[pid];
                      const active = mousePreset === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          className={`ws-mouse-preset-card ${active ? 'active' : ''}`}
                          onClick={() => setMousePreset(pid)}
                        >
                          <div className="ws-mouse-preset-head">
                            <strong>{info.label}</strong>
                            {active && <Check size={14} style={{ color: 'var(--accent)' }} />}
                          </div>
                          <span>{info.description}</span>
                        </button>
                      );
                    }
                  )}
                </div>

                <div className="ws-settings-section-title">Тонкая (кастомная) настройка мыши</div>
                <div className="ws-mouse-grid">
                  <label className="ws-mouse-field">
                    <span>Выбор 1 объекта в 3D</span>
                    <select
                      className="select-input"
                      value={mouseConfig.select3dTrigger}
                      onChange={(e) =>
                        updateMouseConfig({
                          select3dTrigger: e.target.value as MouseControlConfig['select3dTrigger'],
                        })
                      }
                    >
                      <option value="click">1×ЛКМ (одиночный клик)</option>
                      <option value="dblclick">2×ЛКМ (двойной клик)</option>
                    </select>
                  </label>

                  <label className="ws-mouse-field">
                    <span>Рамка выделения в 2D</span>
                    <select
                      className="select-input"
                      value={mouseConfig.marquee2d}
                      onChange={(e) =>
                        updateMouseConfig({
                          marquee2d: e.target.value as MouseControlConfig['marquee2d'],
                        })
                      }
                    >
                      <option value="lmb">ЛКМ + тянуть</option>
                      <option value="ctrl-lmb">Ctrl + ЛКМ + тянуть</option>
                      <option value="off">Отключена</option>
                    </select>
                  </label>

                  <label className="ws-mouse-field">
                    <span>Рамка выделения в 3D</span>
                    <select
                      className="select-input"
                      value={mouseConfig.marquee3d}
                      onChange={(e) =>
                        updateMouseConfig({
                          marquee3d: e.target.value as MouseControlConfig['marquee3d'],
                        })
                      }
                    >
                      <option value="lmb">ЛКМ + тянуть</option>
                      <option value="ctrl-lmb">Ctrl + ЛКМ + тянуть</option>
                      <option value="off">Отключена</option>
                    </select>
                  </label>

                  <label className="ws-mouse-field">
                    <span>Вращение камеры в 3D</span>
                    <select
                      className="select-input"
                      value={mouseConfig.orbit3d}
                      onChange={(e) =>
                        updateMouseConfig({
                          orbit3d: e.target.value as MouseControlConfig['orbit3d'],
                        })
                      }
                    >
                      <option value="mmb">СКМ (колесо) и Alt+ЛКМ</option>
                      <option value="lmb">ЛКМ + тянуть</option>
                      <option value="alt-lmb">Только Alt + ЛКМ</option>
                      <option value="rmb">ПКМ + тянуть</option>
                    </select>
                  </label>

                  <label className="ws-mouse-field">
                    <span>Сдвиг по осям в 2D (рука)</span>
                    <select
                      className="select-input"
                      value={mouseConfig.pan2d}
                      onChange={(e) =>
                        updateMouseConfig({
                          pan2d: e.target.value as MouseControlConfig['pan2d'],
                        })
                      }
                    >
                      <option value="mmb-or-shift-lmb">СКМ (колесо) и Shift+ЛКМ</option>
                      <option value="lmb-or-rmb">ЛКМ по фону и ПКМ</option>
                    </select>
                  </label>

                  <label className="ws-mouse-field">
                    <span>Сдвиг по осям в 3D</span>
                    <select
                      className="select-input"
                      value={mouseConfig.pan3d}
                      onChange={(e) =>
                        updateMouseConfig({
                          pan3d: e.target.value as MouseControlConfig['pan3d'],
                        })
                      }
                    >
                      <option value="shift-mmb-or-shift-lmb">Shift+СКМ и Shift+ЛКМ</option>
                      <option value="mmb-or-shift-lmb">СКМ (колесо) и Shift+ЛКМ</option>
                      <option value="rmb">ПКМ + тянуть</option>
                    </select>
                  </label>
                </div>

                <label className="check-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={mouseConfig.rmbStrictMenu}
                    onChange={(e) => updateMouseConfig({ rmbStrictMenu: e.target.checked })}
                  />
                  <span>ПКМ открывает строго контекстное меню (никогда не двигает камеру)</span>
                </label>

                <button
                  type="button"
                  className="dock-layout-reset-btn"
                  onClick={resetMouseConfig}
                >
                  <RotateCcw size={13} />
                  Сбросить к «Единый 3D-CAD»
                </button>
              </div>
            )}

            {settingsTab === 'hotkeys' && (
              <div className="ws-settings-pane">
                <div className="ws-settings-pane-title">
                  Горячие клавиши (работают на RU и EN раскладках)
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Кликните по кнопке клавиши справа и нажмите нужную комбинацию. <code>Esc</code> отменяет запись.
                </div>

                {hotkeyGroups.map((grp) => (
                  <div key={grp} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div className="ws-settings-section-title">{grp}</div>
                    {HOTKEY_REGISTRY.filter((h) => h.group === grp).map((h) => {
                      const activeCombo = hotkeyOverrides[h.id] ?? h.defaultCombo;
                      const isCustom = hotkeyOverrides[h.id] !== undefined;
                      const isRec = recordingActionId === h.id;
                      const owners = comboOwners.get(activeCombo) ?? [];
                      const hasConflict = owners.length > 1;
                      return (
                        <div key={h.id} className="ws-hotkey-row">
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="ws-hotkey-label">{h.label}</div>
                            {hasConflict && (
                              <div className="ws-hotkey-conflict">
                                <AlertTriangle size={11} />
                                Конфликт: {owners.filter((l) => l !== h.label).join(', ')}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className={`ws-hotkey-btn ${isRec ? 'recording' : ''} ${isCustom ? 'custom' : ''}`}
                            onClick={() => setRecordingActionId(isRec ? null : h.id)}
                          >
                            {isRec ? 'Нажмите клавишу...' : formatHotkeyCombo(activeCombo)}
                          </button>
                          {isCustom && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Вернуть клавишу по умолчанию"
                              onClick={() => resetHotkey(h.id)}
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

                <button
                  type="button"
                  className="dock-layout-reset-btn"
                  onClick={() => {
                    setRecordingActionId(null);
                    resetAllHotkeys();
                  }}
                >
                  <RotateCcw size={13} />
                  Сбросить все горячие клавиши
                </button>
              </div>
            )}

            {settingsTab === 'ctx' && (
              <div className="ws-settings-pane">
                <div className="ws-settings-pane-title">Кастомизация контекстного меню (ПКМ)</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Скрывайте лишние пункты или выносите нужные команды из подгрупп сразу на верхний уровень ПКМ.
                </div>

                <select
                  className="select-input"
                  value={ctxFilter}
                  onChange={(e) => setCtxFilter(e.target.value as CtxContextKey)}
                >
                  {(Object.keys(CTX_CONTEXT_LABELS) as CtxContextKey[]).map((k) => (
                    <option key={k} value={k}>
                      Контекст: {CTX_CONTEXT_LABELS[k]}
                    </option>
                  ))}
                </select>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {ctxItems.map((item) => {
                    const visible = !hiddenItemIds.includes(item.id);
                    const promoted = promotedItemIds.includes(item.id);
                    return (
                      <div key={item.id} className={`ws-ctx-row ${item.isGroup ? 'is-group' : ''}`}>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flex: 1,
                            minWidth: 0,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={visible}
                            onChange={() => toggleCtxItemVisible(item.id)}
                          />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontWeight: item.isGroup ? 600 : 400,
                            }}
                          >
                            {item.label}
                          </span>
                        </label>
                        {item.promotable && visible && (
                          <button
                            type="button"
                            className={`ws-ctx-promote-btn ${promoted ? 'active' : ''}`}
                            onClick={() => toggleCtxItemPromoted(item.id)}
                          >
                            {promoted ? 'Наверху' : 'В подгруппе'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="dock-layout-reset-btn"
                  onClick={resetCtxMenuPrefs}
                >
                  <RotateCcw size={13} />
                  Сбросить настройки ПКМ
                </button>
              </div>
            )}

            {settingsTab === 'cables' && (
              <div className="ws-settings-pane">
                <div className="ws-settings-pane-title">Палитра кабелей по типам устройств</div>
                <div className="hint-line" style={{ margin: 0 }}>
                  Цвета применяются одновременно на трассах 2D-плана, в 3D-косе шкафов 19" и при
                  автораспределении патч-панелей.
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {CABLE_PALETTE_META.map((row) => {
                    const hex = cablePalette[row.key];
                    return (
                      <div
                        key={row.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '6px 9px',
                          borderRadius: 7,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <input
                          type="color"
                          value={hex}
                          onChange={(e) => setCablePaletteColor(row.key, e.target.value)}
                          style={{
                            width: 28,
                            height: 24,
                            padding: 0,
                            border: '1px solid var(--border)',
                            borderRadius: 5,
                            background: 'transparent',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                          title={`Выбрать цвет для «${row.label}»`}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 600 }}>{row.label}</div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {row.hint}
                          </div>
                        </div>
                        <span className="mono-badge">{hex.toUpperCase()}</span>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="dock-layout-reset-btn"
                  onClick={resetCablePalette}
                >
                  <RotateCcw size={13} />
                  Сбросить палитру по умолчанию
                </button>

                <div
                  className="ws-settings-pane-title"
                  style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}
                >
                  Кастомные типы устройств ({customFloorplanDevices.length})
                </div>
                <div className="hint-line" style={{ margin: 0 }}>
                  Добавленное устройство появится в каталоге 2D-плана, проложит кабель своим цветом
                  и получит собственную группу при автосборке патч-панелей.
                </div>

                <form
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 78px',
                    gap: 6,
                    padding: 9,
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!customDevName.trim()) return;
                    const poe = Math.max(0, Math.min(90, parseInt(customDevPoeW, 10) || 0));
                    addCustomFloorplanDevice({
                      name: customDevName.trim(),
                      shortName: customDevName.trim().slice(0, 15),
                      codePrefix: customDevPrefix.trim() || 'УСТ',
                      color: customDevColor,
                      cableType: customDevCable,
                      poeW: customDevCable === 'utp-cat6' ? poe : 0,
                      powerW: customDevCable === 'power-vvg' ? 500 : poe,
                    });
                    setCustomDevName('');
                  }}
                >
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Название (напр. Пожарка, IPTV, Аудио)..."
                    value={customDevName}
                    onChange={(e) => setCustomDevName(e.target.value)}
                  />
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Код (ПС)"
                    maxLength={5}
                    value={customDevPrefix}
                    onChange={(e) => setCustomDevPrefix(e.target.value)}
                    title="Префикс маркировки на плане и в патч-панели"
                  />
                  <select
                    className="select-input"
                    value={customDevCable}
                    onChange={(e) =>
                      setCustomDevCable(e.target.value as 'utp-cat6' | 'fiber' | 'power-vvg')
                    }
                  >
                    <option value="utp-cat6">Витая пара UTP (в шкаф 19")</option>
                    <option value="fiber">Оптика (в ODF шкафа 19")</option>
                    <option value="power-vvg">Силовой 220В (в щит ЩР)</option>
                  </select>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <input
                      type="color"
                      value={customDevColor}
                      onChange={(e) => setCustomDevColor(e.target.value)}
                      style={{ width: 32, height: 28, padding: 0, border: 'none', cursor: 'pointer' }}
                      title="Цвет кабеля и УГО"
                    />
                    <input
                      type="number"
                      className="text-input"
                      style={{ width: 42, padding: '3px 4px' }}
                      min={0}
                      max={90}
                      value={customDevPoeW}
                      onChange={(e) => setCustomDevPoeW(e.target.value)}
                      title="Мощность PoE (Вт)"
                      disabled={customDevCable !== 'utp-cat6'}
                    />
                  </div>
                  <button
                    type="submit"
                    className="tool-btn primary"
                    style={{ gridColumn: '1 / -1', justifyContent: 'center' }}
                  >
                    <Plus size={13} />
                    Добавить кастомное устройство
                  </button>
                </form>

                {customFloorplanDevices.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {customFloorplanDevices.map((dev) => (
                      <div
                        key={dev.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 7,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <input
                          type="color"
                          value={dev.color}
                          onChange={(e) =>
                            updateCustomFloorplanDevice(dev.id, { color: e.target.value })
                          }
                          style={{ width: 24, height: 22, padding: 0, border: 'none', cursor: 'pointer' }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 600 }}>
                            {dev.name} <span className="mono-badge">{dev.codePrefix}</span>
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {dev.cableType === 'utp-cat6'
                              ? `UTP${dev.poeW > 0 ? ` · PoE ${dev.poeW} Вт` : ''}`
                              : dev.cableType === 'fiber'
                                ? 'Оптика ODF'
                                : 'Силовой 220В'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="icon-btn danger-hover"
                          onClick={() => removeCustomFloorplanDevice(dev.id)}
                          title="Удалить кастомное устройство"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
