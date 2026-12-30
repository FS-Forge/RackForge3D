import React, { useMemo, useState } from 'react';
import {
  Box,
  Cable,
  ChevronDown,
  ChevronRight,
  Layers,
  Plus,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  CABLE_COLOR_PRESETS,
  CATEGORY_LABELS,
  DEVICE_CATALOG,
  resolveDeviceTemplate,
  VENDOR_LABELS,
  VENDOR_ORDER,
} from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import {
  CableType,
  DeviceCategory,
  FrontDoorType,
  RearDoorType,
  TrunkLineCategory,
} from '../types/rack';
import { getUsableDepthMm } from '../utils/geometry';
import { resolveLiveTrunkLineColor, TRUNK_CATEGORY_META } from '../utils/patchPanelLogic';
import { BatchPatchModal } from './BatchPatchModal';
import { CustomDeviceModal } from './CustomDeviceModal';
import { DeviceThumbnail } from './DeviceThumbnail';

const UNIT_PRESETS = [6, 9, 12, 15, 18, 24, 32, 42, 47];
const DEPTH_PRESETS = [350, 450, 600, 800, 1000, 1200];
const RACK_COLOR_PRESETS = [
  { hex: '#cfd4d8', name: 'Светло-серый (RAL 7035, по умолчанию)' },
  { hex: '#262b33', name: 'Темно-серый графит (RAL 7021)' },
  { hex: '#181b20', name: 'Черный матовый (RAL 9005)' },
  { hex: '#46505e', name: 'Серый стальной (RAL 7012)' },
  { hex: '#94a3b8', name: 'Серый телеком (RAL 7040)' },
  { hex: '#1e3a5f', name: 'Синий промышленный (RAL 5005)' },
];
const FRONT_DOOR_OPTIONS: { id: FrontDoorType; label: string }[] = [
  { id: 'none', label: 'Нет' },
  { id: 'glass', label: 'Стекло' },
  { id: 'mesh', label: 'Сетка' },
  { id: 'solid', label: 'Сплошная' },
];
const REAR_DOOR_OPTIONS: { id: RearDoorType; label: string }[] = [
  { id: 'none', label: 'Нет' },
  { id: 'mesh', label: 'Сетка' },
  { id: 'solid', label: 'Сплошная' },
];
const CATEGORIES: DeviceCategory[] = [
  'switches',
  'routers',
  'patching',
  'server',
  'power',
  'accessory',
];

type PoeFilter = 'all' | 'poe' | 'nopoe';
type LayerFilter = 'all' | 'L1' | 'L2' | 'L3';

export interface LeftPanelProps {
  /** When provided, renders only that tab without internal tab bar (used by Adobe-style DockWorkspaceLayout) */
  forcedTab?: 'catalog' | 'rack' | 'cables';
}

export const LeftPanel: React.FC<LeftPanelProps> = ({ forcedTab }) => {
  const [search, setSearch] = useState('');
  const [poeFilter, setPoeFilter] = useState<PoeFilter>('all');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [trunkCatFilter, setTrunkCatFilter] = useState<'all' | TrunkLineCategory>('all');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [openCategories, setOpenCategories] = useState<Record<DeviceCategory, boolean>>({
    switches: false,
    routers: false,
    patching: false,
    server: false,
    power: false,
    accessory: false,
  });

  const toggleCategory = (cat: DeviceCategory) => {
    setOpenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const storeActiveTab = useRackStore((s) => s.activeLeftTab);
  const setActiveTab = useRackStore((s) => s.setActiveLeftTab);
  const activeTab = forcedTab ?? storeActiveTab;

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const customTemplates = useRackStore((s) => s.customTemplates);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const selectedCableId = useRackStore((s) => s.selectedCableId);
  const selectedIncomingLineId = useRackStore((s) => s.selectedIncomingLineId);

  const activeCableType = useRackStore((s) => s.activeCableType);
  const activeCableColor = useRackStore((s) => s.activeCableColor);
  const activeCableSag = useRackStore((s) => s.activeCableSag);

  const updateRack = useRackStore((s) => s.updateRack);
  const startPlacingDevice = useRackStore((s) => s.startPlacingDevice);
  const setHoveredUnit = useRackStore((s) => s.setHoveredUnit);
  const quickAddDevice = useRackStore((s) => s.quickAddDevice);
  const removeCustomTemplate = useRackStore((s) => s.removeCustomTemplate);
  const setCableSettings = useRackStore((s) => s.setCableSettings);
  const selectCable = useRackStore((s) => s.selectCable);
  const removeCable = useRackStore((s) => s.removeCable);
  const addManualIncomingLine = useRackStore((s) => s.addManualIncomingLine);
  const removeIncomingLine = useRackStore((s) => s.removeIncomingLine);
  const openIncomingLineDialog = useRackStore((s) => s.openIncomingLineDialog);
  const autoBuildPatchPanelsFromIncoming = useRackStore(
    (s) => s.autoBuildPatchPanelsFromIncoming
  );
  const rebuildAllPatchPanels = useRackStore((s) => s.rebuildAllPatchPanels);
  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);
  const openSettingsModal = useWorkspacePrefsStore((s) => s.openSettingsModal);
  const clearRack = useRackStore((s) => s.clearRack);
  const autoArrangeRack = useRackStore((s) => s.autoArrangeRack);

  const allCatalog = useMemo(
    () => [...DEVICE_CATALOG, ...customTemplates],
    [customTemplates]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allCatalog;
    return allCatalog.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.vendor.toLowerCase().includes(q) ||
        (item.networkLayer ?? '').toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [search, allCatalog]);

  const usableDepth = getUsableDepthMm(rack.depthMm);

  const handleCableTypeChange = (type: CableType) => {
    const defaultColor = CABLE_COLOR_PRESETS[type][0].hex;
    setCableSettings({ type, color: defaultColor });
  };

  return (
    <aside className="side-panel left-panel">
      {!forcedTab && (
        <div className="panel-tabs">
          <button
            type="button"
            className={`panel-tab ${activeTab === 'catalog' ? 'active' : ''}`}
            onClick={() => setActiveTab('catalog')}
          >
            <Box size={14} />
            Каталог
          </button>
          <button
            type="button"
            className={`panel-tab ${activeTab === 'rack' ? 'active' : ''}`}
            onClick={() => setActiveTab('rack')}
          >
            <Sliders size={14} />
            Стойка
          </button>
          <button
            type="button"
            className={`panel-tab ${activeTab === 'cables' ? 'active' : ''}`}
            onClick={() => setActiveTab('cables')}
          >
            <Cable size={14} />
            Кабели ({cables.length})
          </button>
        </div>
      )}

      <div className="panel-body">
        {activeTab === 'catalog' && (
          <div className="catalog-view">
            <div className="search-box">
              <Search size={14} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск оборудования..."
              />
            </div>

            <button
              type="button"
              className="secondary-btn full"
              onClick={() => setCustomModalOpen(true)}
            >
              <Wrench size={14} />
              + Конструктор своей модели
              {customTemplates.length > 0 ? ` (${customTemplates.length})` : ''}
            </button>

            <p className="hint-line">
              Перетащите модель на нужный юнит в 3D или кликните по ней для выбора слота. Кнопка «+» — автоустановка.
            </p>

            {CATEGORIES.map((cat) => {
              const rawItems = filteredCatalog.filter((item) => item.category === cat);
              if (rawItems.length === 0) return null;

              const items =
                cat === 'switches'
                  ? rawItems.filter((item) => {
                      if (poeFilter === 'poe' && !item.hasPoe) return false;
                      if (poeFilter === 'nopoe' && item.hasPoe) return false;
                      if (layerFilter === 'L1' && item.networkLayer !== 'L1') return false;
                      if (
                        layerFilter === 'L2' &&
                        item.networkLayer !== 'L2' &&
                        item.networkLayer !== 'L2+'
                      ) {
                        return false;
                      }
                      if (layerFilter === 'L3' && item.networkLayer !== 'L3') return false;
                      return true;
                    })
                  : rawItems;

              const isOpen = search.trim().length > 0 || openCategories[cat];
              const vendorsPresent = VENDOR_ORDER.filter((v) =>
                items.some((item) => item.vendor === v)
              );
              const showVendorHeaders = vendorsPresent.length > 1;

              const renderCatalogCard = (item: (typeof DEVICE_CATALOG)[number]) => {
                const isPlacing = placingTemplateId === item.id;
                const tooDeep =
                  item.formFactor !== 'shelf' &&
                  item.formFactor !== 'tower' &&
                  item.depthMm > usableDepth;
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', item.id);
                      e.dataTransfer.effectAllowed = 'copy';
                      startPlacingDevice(item.id);
                    }}
                    onDragEnd={() => {
                      setHoveredUnit(null);
                    }}
                    className={`catalog-item ${isPlacing ? 'placing' : ''}`}
                    onClick={() => {
                      if (item.formFactor === 'tower') {
                        quickAddDevice(item.id);
                      } else {
                        startPlacingDevice(isPlacing ? null : item.id);
                      }
                    }}
                    title={item.description}
                  >
                    <DeviceThumbnail template={item} />
                    <div className="catalog-info">
                      <div className="catalog-name">{item.name}</div>
                      <div className="catalog-meta">
                        {item.formFactor === 'tower' ? (
                          <span className="cat-tag poe">
                            {item.hasWheels ? 'На колёсах' : 'Башенный'}
                          </span>
                        ) : item.formFactor === 'shelf' ? (
                          <span className="cat-tag shelf">На полку</span>
                        ) : (
                          <span>{item.uHeight}U</span>
                        )}
                        {item.networkLayer && (
                          <span className="cat-tag layer">{item.networkLayer}</span>
                        )}
                        {item.category === 'switches' && (
                          <span className={`cat-tag ${item.hasPoe ? 'poe' : 'nopoe'}`}>
                            {item.hasPoe
                              ? item.poeBudgetW
                                ? `PoE ${item.poeBudgetW}Вт`
                                : 'PoE'
                              : 'Без PoE'}
                          </span>
                        )}
                        <span className={tooDeep ? 'text-danger' : ''}>
                          {item.formFactor === 'shelf' && item.widthMm
                            ? `${item.widthMm}×${item.depthMm} мм`
                            : `${item.depthMm} мм`}
                        </span>
                        {item.powerW > 0 && <span>{item.powerW} Вт</span>}
                      </div>
                    </div>
                    <div className="catalog-item-actions">
                      {item.isCustom && (
                        <button
                          type="button"
                          className="icon-btn danger-hover"
                          title="Удалить пользовательскую модель из библиотеки"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeCustomTemplate(item.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        title="Быстро установить в свободный юнит"
                        onClick={(e) => {
                          e.stopPropagation();
                          quickAddDevice(item.id);
                        }}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                );
              };

              return (
                <section key={cat} className="catalog-group">
                  <button
                    type="button"
                    className={`accordion-header ${isOpen ? 'open' : ''}`}
                    onClick={() => toggleCategory(cat)}
                  >
                    <span className="accordion-title">
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {CATEGORY_LABELS[cat]}
                    </span>
                    <span className="mono-badge">{items.length}</span>
                  </button>

                  {isOpen && (
                    <div className="catalog-list">
                      {cat === 'switches' && (
                        <div className="switch-filters">
                          <div className="filter-pill-row">
                            {(
                              [
                                ['all', 'Все'],
                                ['poe', 'С PoE'],
                                ['nopoe', 'Без PoE'],
                              ] as const
                            ).map(([id, lbl]) => (
                              <button
                                key={id}
                                type="button"
                                className={`filter-pill ${poeFilter === id ? 'active' : ''}`}
                                onClick={() => setPoeFilter(id)}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                          <div className="filter-pill-row">
                            {(
                              [
                                ['all', 'Все уровни'],
                                ['L1', 'L1'],
                                ['L2', 'L2 / L2+'],
                                ['L3', 'L3'],
                              ] as const
                            ).map(([id, lbl]) => (
                              <button
                                key={id}
                                type="button"
                                className={`filter-pill ${layerFilter === id ? 'active' : ''}`}
                                onClick={() => setLayerFilter(id)}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {items.length === 0 ? (
                        <div className="catalog-empty-filter">
                          Нет моделей по выбранным фильтрам
                        </div>
                      ) : showVendorHeaders ? (
                        vendorsPresent.map((vendor) => (
                          <div key={`${cat}-${vendor}`} className="vendor-subgroup">
                            <div className="vendor-subhead">{VENDOR_LABELS[vendor]}</div>
                            {items
                              .filter((item) => item.vendor === vendor)
                              .map(renderCatalogCard)}
                          </div>
                        ))
                      ) : (
                        items.map(renderCatalogCard)
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}

        {activeTab === 'rack' && (
          <div className="rack-settings">
            <div className="field">
              <label htmlFor="rack-name">Название шкафа / объекта</label>
              <input
                id="rack-name"
                type="text"
                className="text-input"
                value={rack.name}
                onChange={(e) => updateRack({ name: e.target.value })}
              />
            </div>

            <div className="field">
              <div className="field-row">
                <label htmlFor="rack-units">Высота стойки</label>
                <span className="mono-value">{rack.units}U</span>
              </div>
              <input
                id="rack-units"
                type="range"
                min={6}
                max={47}
                step={1}
                value={rack.units}
                onChange={(e) => updateRack({ units: Number(e.target.value) })}
              />
              <div className="preset-grid">
                {UNIT_PRESETS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    className={`preset-btn ${rack.units === u ? 'active' : ''}`}
                    onClick={() => updateRack({ units: u })}
                  >
                    {u}U
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="field-row">
                <label>Ширина шкафа</label>
                <span className="mono-value">{rack.widthMm} мм</span>
              </div>
              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${rack.widthMm === 600 ? 'active' : ''}`}
                  onClick={() => updateRack({ widthMm: 600 })}
                >
                  600 мм (компакт)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.widthMm === 800 ? 'active' : ''}`}
                  onClick={() => updateRack({ widthMm: 800 })}
                >
                  800 мм (боковые каналы)
                </button>
              </div>
            </div>

            <div className="field">
              <div className="field-row">
                <label>Глубина стойки</label>
                <span className="mono-value">{rack.depthMm} мм</span>
              </div>
              <div className="preset-grid">
                {DEPTH_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`preset-btn ${rack.depthMm === d ? 'active' : ''}`}
                    onClick={() => updateRack({ depthMm: d })}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <span className="field-note">
                Полезная глубина монтажа: ~{Math.round(usableDepth)} мм
              </span>
            </div>

            <div className="field">
              <div className="field-row">
                <label htmlFor="rack-color">Цвет стойки</label>
                <span className="mono-value">{rack.color.toUpperCase()}</span>
              </div>
              <div className="rack-color-row">
                <div className="color-swatches">
                  {RACK_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      className={`swatch-btn ${rack.color.toLowerCase() === preset.hex ? 'active' : ''}`}
                      style={{ backgroundColor: preset.hex }}
                      title={preset.name}
                      onClick={() => updateRack({ color: preset.hex })}
                    />
                  ))}
                </div>
                <label className="color-picker-btn" title="Выбрать произвольный цвет">
                  <input
                    id="rack-color"
                    type="color"
                    value={rack.color}
                    onChange={(e) => updateRack({ color: e.target.value })}
                  />
                  Свой
                </label>
              </div>
            </div>

            <div className="field">
              <label>Конструкция</label>
              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${rack.structure === 'cabinet' ? 'active' : ''}`}
                  onClick={() => updateRack({ structure: 'cabinet' })}
                >
                  Напольный
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.structure === 'wall-cabinet' ? 'active' : ''}`}
                  onClick={() =>
                    updateRack({
                      structure: 'wall-cabinet',
                      units: Math.max(6, Math.min(18, rack.units)),
                      widthMm: 600,
                      depthMm: Math.min(600, Math.max(350, rack.depthMm)),
                      rearDoorType: 'solid',
                    })
                  }
                >
                  Настенный
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.structure === 'open-frame' ? 'active' : ''}`}
                  onClick={() => updateRack({ structure: 'open-frame' })}
                >
                  Рама
                </button>
              </div>
              {rack.structure === 'wall-cabinet' && (
                <span className="field-note">
                  Настенный шкаф 19": 6–18U, глубина 350–600 мм, анкерное крепление к стене (до 80 кг).
                </span>
              )}
            </div>

            {(rack.structure === 'cabinet' || rack.structure === 'wall-cabinet') && (
              <>
                <div className="field">
                  <label>Передняя дверь</label>
                  <div className="segmented full">
                    {FRONT_DOOR_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`seg-btn ${rack.frontDoorType === opt.id ? 'active' : ''}`}
                        onClick={() => updateRack({ frontDoorType: opt.id })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label>
                    {rack.structure === 'wall-cabinet' ? 'Задняя стенка' : 'Задняя дверь'}
                  </label>
                  <div className="segmented full">
                    {(rack.structure === 'wall-cabinet'
                      ? ([
                          { id: 'none', label: 'Нет (открытый тыл)' },
                          { id: 'solid', label: 'Сплошная стенка' },
                        ] as const)
                      : REAR_DOOR_OPTIONS
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`seg-btn ${rack.rearDoorType === opt.id ? 'active' : ''}`}
                        onClick={() => updateRack({ rearDoorType: opt.id })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="field">
              <label>Отображение элементов</label>
              <div className="checkbox-stack">
                {(rack.structure === 'cabinet' || rack.structure === 'wall-cabinet') && (
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={rack.showSidePanels}
                      onChange={(e) => updateRack({ showSidePanels: e.target.checked })}
                    />
                    Боковые стенки
                  </label>
                )}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={rack.showVerticalManagers}
                    onChange={(e) => updateRack({ showVerticalManagers: e.target.checked })}
                  />
                  Вертикальные боковые органайзеры
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={rack.showUnitLabels}
                    onChange={(e) => updateRack({ showUnitLabels: e.target.checked })}
                  />
                  Нумерация юнитов (1U..{rack.units}U)
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={rack.showCables}
                    onChange={(e) => updateRack({ showCables: e.target.checked })}
                  />
                  Показывать 3D-кабели
                </label>
              </div>
            </div>

            <div className="action-stack">
              <button
                type="button"
                className="secondary-btn"
                onClick={autoArrangeRack}
                disabled={devices.length === 0}
                title="Оптимизировать расстановку: тяжёлые ИБП и серверы вниз, патч-панели/органайзеры/коммутаторы наверх"
              >
                <Sparkles size={14} />
                Автокомпоновка шкафа
              </button>
              <button type="button" className="danger-btn" onClick={clearRack}>
                <Trash2 size={14} />
                Очистить стойку
              </button>
            </div>
          </div>
        )}

        {activeTab === 'cables' && (
          <div className="cables-panel">
            <p className="hint-line">
              Кликните по любому порту на 3D-модели или в инспекторе справа, затем по второму порту.
            </p>

            <button
              type="button"
              className="secondary-btn full"
              onClick={() => setBatchModalOpen(true)}
              title="Соединить сразу диапазон портов (например, PP 1–24 → SW 1–24) за один клик"
            >
              <Layers size={14} />
              Массовый патч диапазоном (1–24)
            </button>

            <div className="field">
              <label>Схема укладки в стойке</label>
              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${rack.cableRoutingMode === 'tia-942' ? 'active' : ''}`}
                  onClick={() => updateRack({ cableRoutingMode: 'tia-942' })}
                  title="Слаботочка в левом вертикальном жгуте, питание 220В в правом"
                >
                  ЦОД (TIA-942)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.cableRoutingMode === 'nearest' ? 'active' : ''}`}
                  onClick={() => updateRack({ cableRoutingMode: 'nearest' })}
                >
                  Ближайший
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.cableRoutingMode === 'direct' ? 'active' : ''}`}
                  onClick={() => updateRack({ cableRoutingMode: 'direct' })}
                >
                  Прямой
                </button>
              </div>
              <span className="field-note">
                TIA-942: данные и оптика идут в левом вертикальном жгуте, питание 220В — в правом; соседние патчи проходят через 1U органайзеры.
              </span>
            </div>

            <div className="field">
              <label>Тип кабеля</label>
              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${activeCableType === 'utp' ? 'active' : ''}`}
                  onClick={() => handleCableTypeChange('utp')}
                >
                  Витая пара
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeCableType === 'fiber' ? 'active' : ''}`}
                  onClick={() => handleCableTypeChange('fiber')}
                >
                  Оптика
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeCableType === 'power' ? 'active' : ''}`}
                  onClick={() => handleCableTypeChange('power')}
                >
                  220В
                </button>
              </div>
            </div>

            <div className="field">
              <label>Цвет оболочки</label>
              <div className="color-swatches">
                {CABLE_COLOR_PRESETS[activeCableType].map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    className={`swatch-btn ${activeCableColor === preset.hex ? 'active' : ''}`}
                    style={{ backgroundColor: preset.hex }}
                    title={preset.name}
                    onClick={() => setCableSettings({ color: preset.hex })}
                  />
                ))}
              </div>
            </div>

            <div className="field">
              <div className="field-row">
                <label htmlFor="cable-sag">Провисание кабеля</label>
                <span className="mono-value">{Math.round(activeCableSag * 100)}%</span>
              </div>
              <input
                id="cable-sag"
                type="range"
                min={0.04}
                max={0.25}
                step={0.01}
                value={activeCableSag}
                onChange={(e) => setCableSettings({ sag: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <div className="field-row">
                <label>
                  Входящая коса ({incomingLines.filter((l) => Boolean(l.patchPanelId)).length}/
                  {incomingLines.length} расшито)
                </label>
                <button
                  type="button"
                  className="cam-btn"
                  onClick={() =>
                    addManualIncomingLine(
                      trunkCatFilter !== 'all' ? { category: trunkCatFilter } : undefined
                    )
                  }
                  title="Добавить внешнюю линию (розетку, камеру, Wi-Fi или оптику) в косу шкафа"
                >
                  <Plus size={12} />
                  Линия
                </button>
              </div>

              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${(rack.trunkEntrySide ?? 'top') === 'top' ? 'active' : ''}`}
                  onClick={() => updateRack({ trunkEntrySide: 'top' })}
                >
                  Ввод сверху
                </button>
                <button
                  type="button"
                  className={`seg-btn ${rack.trunkEntrySide === 'bottom' ? 'active' : ''}`}
                  onClick={() => updateRack({ trunkEntrySide: 'bottom' })}
                >
                  Ввод снизу
                </button>
              </div>

              {incomingLines.length > 0 && (() => {
                const filteredLines =
                  trunkCatFilter === 'all'
                    ? incomingLines
                    : incomingLines.filter((l) => l.category === trunkCatFilter);
                const totalUnterm = incomingLines.filter((l) => !l.patchPanelId).length;
                return (
                  <>
                    <div className="filter-pill-row" style={{ marginTop: 2 }}>
                      {(
                        ['all', 'lan', 'cctv', 'wifi', 'skud', 'intercom', 'custom', 'fiber'] as const
                      ).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          className={`filter-pill ${trunkCatFilter === cat ? 'active' : ''}`}
                          onClick={() => setTrunkCatFilter(cat)}
                        >
                          {cat === 'all' ? 'Все' : TRUNK_CATEGORY_META[cat].shortLabel}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: 5 }}>
                      {totalUnterm > 0 ? (
                        <button
                          type="button"
                          className="tool-btn primary"
                          style={{ flex: 1, justifyContent: 'center' }}
                          onClick={() => autoBuildPatchPanelsFromIncoming()}
                        >
                          <Sparkles size={13} />
                          Дорасшить ({totalUnterm})
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ flex: 1, justifyContent: 'center' }}
                          onClick={() => rebuildAllPatchPanels()}
                          title="Заново оптимально распределить патч-панели 24p/48p по подсистемам"
                        >
                          <Sparkles size={13} />
                          Пересобрать панели
                        </button>
                      )}
                      <button
                        type="button"
                        className="cam-btn"
                        onClick={() => openSettingsModal('cables', 'rack')}
                        title="Настроить палитру цветов кабелей и кастомные устройства"
                      >
                        Палитра
                      </button>
                    </div>

                    <div className="cable-list" style={{ maxHeight: 220, overflowY: 'auto' }}>
                      {filteredLines.map((ln) => {
                        const panel = ln.patchPanelId
                          ? devices.find((d) => d.instanceId === ln.patchPanelId)
                          : null;
                        const portLbl = panel
                          ? resolveDeviceTemplate(panel)?.ports.find((p) => p.id === ln.patchPortId)
                              ?.label ?? ln.patchPortId
                          : null;
                        const liveCol = resolveLiveTrunkLineColor(
                          ln,
                          cablePalette,
                          customFloorplanDevices
                        );
                        return (
                          <div
                            key={ln.id}
                            className={`cable-row ${selectedIncomingLineId === ln.id ? 'selected' : ''}`}
                            onClick={() => openIncomingLineDialog(ln.id)}
                            title="Клик — открыть перенос на другую патч-панель и распиновку T568B"
                          >
                            <span
                              className="cable-dot"
                              style={{
                                backgroundColor: liveCol,
                                border: '1px solid rgba(148,163,184,0.55)',
                              }}
                            />
                            <div className="cable-row-info">
                              <div className="cable-row-label">
                                {ln.label} · {ln.lengthM}м
                                {ln.splitPairGroupId ? ' · 100М' : ''}
                              </div>
                              <div className="cable-row-sub">
                                {panel && portLbl
                                  ? `${panel.label} (${portLbl})`
                                  : 'В косе (не расшита)'}
                                {ln.room ? ` · ${ln.room}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="cam-btn"
                              title="Перенести на другую патч-панель / посмотреть распиновку"
                              onClick={(e) => {
                                e.stopPropagation();
                                openIncomingLineDialog(ln.id);
                              }}
                            >
                              Порт
                            </button>
                            {!ln.floorplanRouteId && (
                              <button
                                type="button"
                                className="icon-btn danger"
                                title="Удалить ручную линию"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeIncomingLine(ln.id);
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="field">
              <label>Подключения в стойке ({cables.length})</label>
              {cables.length === 0 ? (
                <div className="empty-box">Кабелей пока нет</div>
              ) : (
                <div className="cable-list">
                  {cables.map((cab) => {
                    const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
                    const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
                    const fromPort = fromDev
                      ? resolveDeviceTemplate(fromDev)?.ports.find(
                          (p) => p.id === cab.fromPortId
                        )
                      : null;
                    const toPort = toDev
                      ? resolveDeviceTemplate(toDev)?.ports.find(
                          (p) => p.id === cab.toPortId
                        )
                      : null;

                    return (
                      <div
                        key={cab.id}
                        className={`cable-row ${selectedCableId === cab.id ? 'selected' : ''}`}
                        onClick={() => selectCable(cab.id)}
                      >
                        <span className="cable-dot" style={{ backgroundColor: cab.color }} />
                        <div className="cable-row-info">
                          <div className="cable-row-label">{cab.label}</div>
                          <div className="cable-row-sub">
                            {fromPort?.label ?? cab.fromPortId} → {toPort?.label ?? cab.toPortId}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Удалить кабель"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeCable(cab.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <BatchPatchModal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
      />

      <CustomDeviceModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
      />
    </aside>
  );
};
