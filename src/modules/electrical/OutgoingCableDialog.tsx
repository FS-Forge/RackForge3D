import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  GripHorizontal,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import { resolveDinTemplate } from './catalog';
import { GlandSlotSpec } from './glandLayout';
import {
  CABLE_TYPE_LABELS,
  CABLE_TYPES_BY_MATERIAL,
  maxBreakerForCable,
  minCableForBreaker,
  STANDARD_CABLE_GAUGES,
} from './pueEngine';
import {
  CableApplianceItem,
  CableBrandType,
  ConductorMaterial,
  EnclosureConfig,
  OutgoingCable,
  PlacedDinModule,
} from './types';

interface ApplianceCatalogItem {
  id: string;
  name: string;
  powerW: number;
  group: 'room' | 'kitchen' | 'wet' | 'workshop';
}

export const CABLE_LOAD_PRESETS: ApplianceCatalogItem[] = [
  // Комната / Офис
  { id: 'pc', name: 'ПК + Монитор', powerW: 600, group: 'room' },
  { id: 'tv', name: 'ТВ + Приставка', powerW: 250, group: 'room' },
  { id: 'iron', name: 'Утюг', powerW: 2400, group: 'room' },
  { id: 'vacuum', name: 'Пылесос', powerW: 1800, group: 'room' },
  { id: 'heater', name: 'Обогреватель', powerW: 2000, group: 'room' },
  { id: 'ac', name: 'Кондиционер', powerW: 1400, group: 'room' },
  { id: 'router-nas', name: 'Роутер / NAS', powerW: 80, group: 'room' },
  // Кухня
  { id: 'kettle', name: 'Электрочайник', powerW: 2200, group: 'kitchen' },
  { id: 'microwave', name: 'Микроволновка', powerW: 1400, group: 'kitchen' },
  { id: 'fridge', name: 'Холодильник', powerW: 350, group: 'kitchen' },
  { id: 'oven', name: 'Духовой шкаф', powerW: 3200, group: 'kitchen' },
  { id: 'cooktop', name: 'Варочная панель', powerW: 5200, group: 'kitchen' },
  { id: 'dishwasher', name: 'Посудомойка', powerW: 2000, group: 'kitchen' },
  { id: 'coffee', name: 'Кофемашина', powerW: 1500, group: 'kitchen' },
  // Ванная / Свет
  { id: 'hairdryer', name: 'Фен (макс.)', powerW: 2000, group: 'wet' },
  { id: 'washer', name: 'Стиральная машина', powerW: 2100, group: 'wet' },
  { id: 'boiler', name: 'Бойлер / Водонагр.', powerW: 2000, group: 'wet' },
  { id: 'warm-floor', name: 'Тёплый пол', powerW: 1200, group: 'wet' },
  { id: 'led-light', name: 'Освещение LED', powerW: 200, group: 'wet' },
  // Гараж / Мастерская
  { id: 'drill', name: 'Перфоратор / УШМ', powerW: 1600, group: 'workshop' },
  { id: 'welder', name: 'Сварочный инвертор', powerW: 3500, group: 'workshop' },
  { id: 'pump', name: 'Скважинный насос', powerW: 1500, group: 'workshop' },
  { id: 'lathe-3p', name: 'Станок 380В', powerW: 4500, group: 'workshop' },
];

const LOAD_GROUPS: { id: ApplianceCatalogItem['group']; label: string }[] = [
  { id: 'room', label: 'Комната / ПК' },
  { id: 'kitchen', label: 'Кухня' },
  { id: 'wet', label: 'Ванная / Свет' },
  { id: 'workshop', label: 'Мастерская' },
];

interface OutgoingCableDialogProps {
  cable: OutgoingCable | null;
  assignedSlot?: GlandSlotSpec | null;
  enclosure: EnclosureConfig;
  modules: PlacedDinModule[];
  otherPanels?: { id: string; code: string; name: string }[];
  onTransferToPanel?: (cableId: string, targetPanelId: string) => void;
  onUpdate: (cableId: string, patch: Partial<OutgoingCable>) => void;
  onRemove: (cableId: string) => void;
  onClose: () => void;
}

/**
 * Draggable non-blocking floating dialog for configuring an outgoing cable (ВВГнг-LS)
 * and toggling its attached real-world appliances (PC, hairdryer, iron, microwave, etc.).
 */
export const OutgoingCableDialog: React.FC<OutgoingCableDialogProps> = ({
  cable,
  assignedSlot,
  enclosure,
  modules,
  otherPanels = [],
  onTransferToPanel,
  onUpdate,
  onRemove,
  onClose,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 760) : 180,
    y: 78,
  }));
  const [loadTab, setLoadTab] = useState<ApplianceCatalogItem['group']>('room');
  const [customName, setCustomName] = useState('');
  const [customWatts, setCustomWatts] = useState('1000');
  const [transferTargetId, setTransferTargetId] = useState('');

  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragOffsetRef.current) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 360, e.clientX - dragOffsetRef.current.dx));
      const ny = Math.max(52, Math.min(window.innerHeight - 120, e.clientY - dragOffsetRef.current.dy));
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      dragOffsetRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const breakerOptions = useMemo(
    () =>
      modules.filter((m) => {
        if (m.railIndex === 0 && m.slotM === 0) return false;
        const k = resolveDinTemplate(m.templateId)?.kind;
        return k === 'mcb' || k === 'rcbo';
      }),
    [modules]
  );

  if (!cable) return null;

  const activePowerW = cable.appliances
    .filter((a) => a.active)
    .reduce((sum, a) => sum + a.powerW, 0);
  const totalPowerW = cable.appliances.reduce((sum, a) => sum + a.powerW, 0);
  const currentA =
    cable.phases === 3
      ? Number((activePowerW / (Math.sqrt(3) * 400)).toFixed(1))
      : Number((activePowerW / 230).toFixed(1));
  const mat: ConductorMaterial = cable.material ?? 'cu';
  const cableType: CableBrandType =
    cable.cableType ?? (mat === 'al' ? 'AVVGng-LS' : 'VVGng-LS');
  const maxSafeA = maxBreakerForCable(cable.gaugeMm2, mat);
  const cableOverloaded = currentA > maxSafeA;
  const recGauge = minCableForBreaker(Math.ceil(currentA), mat);
  const alSmallWarning = mat === 'al' && cable.gaugeMm2 < 16;

  const coresText =
    cable.phases === 3
      ? `5×${cable.gaugeMm2} мм² (${mat === 'al' ? 'Al' : 'Cu'} · L1+L2+L3+N+PE)`
      : enclosure.earthing === 'tn-c' && enclosure.cableCoresMode === '2-wire'
        ? `2×${cable.gaugeMm2} мм² (${mat === 'al' ? 'Al' : 'Cu'} · L+N, без PE)`
        : enclosure.earthing === 'tn-c' && enclosure.cableCoresMode === '3-wire-future-pe'
          ? `3×${cable.gaugeMm2} мм² (${mat === 'al' ? 'Al' : 'Cu'} · PE изолирован)`
          : `3×${cable.gaugeMm2} мм² (${mat === 'al' ? 'Al' : 'Cu'} · L+N+PE)`;

  const handleAddPreset = (item: ApplianceCatalogItem) => {
    const nextItem: CableApplianceItem = {
      id: `ap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      presetId: item.id,
      name: item.name,
      powerW: item.powerW,
      active: true,
    };
    onUpdate(cable.id, { appliances: [...cable.appliances, nextItem] });
  };

  const handleAddCustom = () => {
    const w = Math.max(10, Math.min(20000, parseInt(customWatts, 10) || 0));
    const nm = customName.trim() || `Нагрузка ${w} Вт`;
    const nextItem: CableApplianceItem = {
      id: `ap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      presetId: 'custom',
      name: nm,
      powerW: w,
      active: true,
    };
    onUpdate(cable.id, { appliances: [...cable.appliances, nextItem] });
    setCustomName('');
  };

  const handleToggleApp = (appId: string) => {
    onUpdate(cable.id, {
      appliances: cable.appliances.map((a) =>
        a.id === appId ? { ...a, active: !a.active } : a
      ),
    });
  };

  const handleDeleteApp = (appId: string) => {
    onUpdate(cable.id, {
      appliances: cable.appliances.filter((a) => a.id !== appId),
    });
  };

  return createPortal(
    <div
      className="elec-cable-dialog"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Draggable Header Bar */}
      <div
        className="elec-cable-dialog-head"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragOffsetRef.current = {
            dx: e.clientX - pos.x,
            dy: e.clientY - pos.y,
          };
        }}
        title="Перетащите окно в удобное место экрана"
      >
        <div className="elec-cable-dialog-title">
          <GripHorizontal size={15} style={{ opacity: 0.65 }} />
          <Cable size={15} style={{ color: '#f59e0b' }} />
          <strong>Отходящий кабель ({CABLE_TYPE_LABELS[cableType]})</strong>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
          <X size={15} />
        </button>
      </div>

      <div className="elec-cable-dialog-body">
        <div className="field">
          <label>Название линии (подпись на бирке)</label>
          <input
            type="text"
            className="text-input"
            value={cable.name}
            placeholder="напр. Кабинет (ПК), Розетки кухня..."
            onChange={(e) => onUpdate(cable.id, { name: e.target.value })}
          />
        </div>

        <div className="elec-row-2">
          <div className="field">
            <label>Материал жилы</label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${mat === 'cu' ? 'active' : ''}`}
                onClick={() =>
                  onUpdate(cable.id, {
                    material: 'cu',
                    cableType: CABLE_TYPES_BY_MATERIAL.cu.includes(cableType)
                      ? cableType
                      : 'VVGng-LS',
                  })
                }
              >
                Медь (Cu)
              </button>
              <button
                type="button"
                className={`seg-btn ${mat === 'al' ? 'active' : ''}`}
                onClick={() =>
                  onUpdate(cable.id, {
                    material: 'al',
                    cableType: CABLE_TYPES_BY_MATERIAL.al.includes(cableType)
                      ? cableType
                      : 'AVVGng-LS',
                  })
                }
              >
                Алюминий (Al)
              </button>
            </div>
          </div>

          <div className="field">
            <label>Тип / марка кабеля</label>
            <select
              className="text-input"
              value={cableType}
              onChange={(e) =>
                onUpdate(cable.id, { cableType: e.target.value as CableBrandType })
              }
            >
              {CABLE_TYPES_BY_MATERIAL[mat].map((ct) => (
                <option key={ct} value={ct}>
                  {CABLE_TYPE_LABELS[ct]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="elec-row-2">
          <div className="field">
            <label>Сечение ({mat === 'al' ? 'алюминий' : 'медь'})</label>
            <select
              className="text-input"
              value={cable.gaugeMm2}
              onChange={(e) => onUpdate(cable.id, { gaugeMm2: Number(e.target.value) })}
            >
              {STANDARD_CABLE_GAUGES.map((g) => (
                <option key={g} value={g}>
                  {g} мм² (до {maxBreakerForCable(g, mat)} А)
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Фазность / Жилы</label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${cable.phases === 1 ? 'active' : ''}`}
                onClick={() => onUpdate(cable.id, { phases: 1 })}
              >
                1Ф (230В)
              </button>
              <button
                type="button"
                className={`seg-btn ${cable.phases === 3 ? 'active' : ''}`}
                disabled={enclosure.supplyType !== '3p-400'}
                onClick={() => onUpdate(cable.id, { phases: 3 })}
              >
                3Ф (380В)
              </button>
            </div>
          </div>
        </div>

        {mat === 'al' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label className="check-row" style={{ fontSize: 11.5 }}>
              <input
                type="checkbox"
                checked={Boolean(cable.hasCuAlAdapter)}
                onChange={(e) => onUpdate(cable.id, { hasCuAlAdapter: e.target.checked })}
              />
              Переходник Al–Cu (клемма с пастой / гильза ГАМ — исключает гальваническую пару)
            </label>
            {alSmallWarning && (
              <div style={{ fontSize: 11, color: '#f59e0b', lineHeight: 1.35 }}>
                ПУЭ п. 7.1.34: в новых жилых линиях алюминий &lt;16 мм² запрещён (допустим только для старого фонда с ограничением автомата до {maxSafeA}А).
              </div>
            )}
          </div>
        )}

        <div className="elec-row-2">
          <div className="field">
            <label>Привязка к автомату</label>
            <select
              className="text-input"
              value={cable.linkedModuleId ?? ''}
              onChange={(e) =>
                onUpdate(cable.id, { linkedModuleId: e.target.value || undefined })
              }
            >
              <option value="">Не привязан (вручную в 3D)</option>
              {breakerOptions.map((m) => {
                const tpl = resolveDinTemplate(m.templateId);
                return (
                  <option key={m.id} value={m.id}>
                    {m.label} ({tpl?.shortName})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="field">
            <label>
              Вывод из корпуса
              {assignedSlot
                ? ` (${assignedSlot.row === 0 ? 'задний' : 'передний'} ряд #${assignedSlot.indexInRow + 1})`
                : ''}
            </label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${cable.exitSide === 'top' ? 'active' : ''}`}
                onClick={() => onUpdate(cable.id, { exitSide: 'top', glandSlotId: undefined })}
              >
                Сверху
              </button>
              <button
                type="button"
                className={`seg-btn ${cable.exitSide === 'bottom' ? 'active' : ''}`}
                onClick={() => onUpdate(cable.id, { exitSide: 'bottom', glandSlotId: undefined })}
              >
                Снизу
              </button>
            </div>
          </div>
        </div>

        <label className="check-row" style={{ fontSize: 11.5 }}>
          <input
            type="checkbox"
            checked={Boolean(cable.isWetZone)}
            onChange={(e) => onUpdate(cable.id, { isWetZone: e.target.checked })}
          />
          Влажная зона (ванная / стиралка / улица — требует УЗО ≤30 мА)
        </label>

        {otherPanels.length > 0 && onTransferToPanel && (
          <div className="field">
            <label>Перенести кабель в другой щит</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                className="text-input"
                style={{ flex: 1 }}
                value={transferTargetId || otherPanels[0]?.id || ''}
                onChange={(e) => setTransferTargetId(e.target.value)}
              >
                {otherPanels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="tool-btn"
                onClick={() => {
                  const targetId = transferTargetId || otherPanels[0]?.id;
                  if (targetId) onTransferToPanel(cable.id, targetId);
                }}
              >
                Перенести
              </button>
            </div>
          </div>
        )}

        {/* Live Electrical Summary Card */}
        <div className={`elec-cable-summary ${cableOverloaded ? 'danger' : 'ok'}`}>
          {cableOverloaded ? (
            <AlertTriangle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />
          ) : (
            <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} />
          )}
          <div>
            <strong>
              Включено: {(activePowerW / 1000).toFixed(2)} кВт ({currentA} А)
              {totalPowerW > activePowerW ? ` · всего ${(totalPowerW / 1000).toFixed(2)} кВт` : ''}
            </strong>
            <span>
              {cableOverloaded
                ? `Перегрузка кабеля ${cable.gaugeMm2} мм² (макс. ${maxSafeA} А)! Увеличьте сечение до ${recGauge} мм² или разделите линии.`
                : `Кабель ${coresText} — в пределах нормы (до ${maxSafeA} А).`}
            </span>
          </div>
        </div>

        {/* Attached Appliances List with Individual Live ON/OFF Toggles */}
        <div className="field">
          <label>Подключённые приборы на этом кабеле ({cable.appliances.length})</label>
          {cable.appliances.length === 0 ? (
            <div className="hint-line">
              Выберите приборы ниже (ПК, фен, утюг, микроволновка...) — они сразу передадутся в
              Тест-стенд.
            </div>
          ) : (
            <div className="elec-cable-app-list">
              {cable.appliances.map((ap) => (
                <div
                  key={ap.id}
                  className={`elec-cable-app-row ${ap.active ? 'active' : 'off'}`}
                >
                  <button
                    type="button"
                    className={`elec-app-power-btn ${ap.active ? 'on' : ''}`}
                    onClick={() => handleToggleApp(ap.id)}
                    title={ap.active ? 'Выключить прибор' : 'Включить прибор'}
                  >
                    <Power size={12} />
                  </button>
                  <span className="elec-cable-app-name">{ap.name}</span>
                  <span className="mono-badge">{ap.powerW} Вт</span>
                  <button
                    type="button"
                    className="icon-btn danger-hover"
                    onClick={() => handleDeleteApp(ap.id)}
                    title="Убрать прибор"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add Appliances by Room Category */}
        <div className="field">
          <label>Добавить нагрузку на линию</label>
          <div className="filter-pill-row" style={{ marginBottom: 6 }}>
            {LOAD_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`filter-pill ${loadTab === g.id ? 'active' : ''}`}
                onClick={() => setLoadTab(g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div className="elec-appliance-grid">
            {CABLE_LOAD_PRESETS.filter((p) => p.group === loadTab).map((item) => (
              <button
                key={item.id}
                type="button"
                className="elec-appliance-btn"
                onClick={() => handleAddPreset(item)}
              >
                <strong>+ {item.name}</strong>
                <span>{item.powerW >= 1000 ? `${(item.powerW / 1000).toFixed(1)} кВт` : `${item.powerW} Вт`}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Custom Power Input */}
        <div className="elec-custom-load-row">
          <input
            type="text"
            className="text-input"
            placeholder="Свой прибор..."
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
          />
          <input
            type="number"
            className="text-input"
            style={{ width: 82 }}
            min={10}
            max={20000}
            step={50}
            value={customWatts}
            onChange={(e) => setCustomWatts(e.target.value)}
          />
          <button type="button" className="tool-btn" onClick={handleAddCustom}>
            <Plus size={13} />
            Вт
          </button>
        </div>
      </div>

      <div className="elec-cable-dialog-foot">
        <button
          type="button"
          className="tool-btn danger"
          onClick={() => onRemove(cable.id)}
        >
          <Trash2 size={13} />
          Удалить кабель
        </button>
        <button type="button" className="tool-btn primary" onClick={onClose}>
          Готово
        </button>
      </div>
    </div>,
    document.body
  );
};
