import React from 'react';
import { createPortal } from 'react-dom';
import { Cable, Trash2, X } from 'lucide-react';
import {
  CABLE_TYPE_LABELS,
  CABLE_TYPES_BY_MATERIAL,
  STANDARD_CABLE_GAUGES,
} from './pueEngine';
import {
  CableBrandType,
  ConductorMaterial,
  DinWire,
  WireGroup,
} from './types';
import { WIRE_ROLE_COLORS } from './wireRouting';

interface WireEditDialogProps {
  wire: DinWire | null;
  fromLabel: string;
  toLabel: string;
  wireGroups: WireGroup[];
  recommendedMinMm2: number;
  onUpdate: (wireId: string, patch: Partial<DinWire>) => void;
  onDelete: (wireId: string) => void;
  onClose: () => void;
}

const COLOR_PRESETS: { hex: string; name: string }[] = [
  { hex: '#854d0e', name: 'Коричневый (L1)' },
  { hex: '#1e293b', name: 'Чёрный (L2)' },
  { hex: '#dc2626', name: 'Красный (L3)' },
  { hex: '#2563eb', name: 'Синий (N)' },
  { hex: '#84cc16', name: 'Жёлто-зелёный (PE)' },
  { hex: '#f8fafc', name: 'Белый' },
  { hex: '#64748b', name: 'Серый' },
  { hex: '#f59e0b', name: 'Оранжевый' },
];

export const WireEditDialog: React.FC<WireEditDialogProps> = ({
  wire,
  fromLabel,
  toLabel,
  wireGroups,
  recommendedMinMm2,
  onUpdate,
  onDelete,
  onClose,
}) => {
  if (!wire) return null;

  const mat: ConductorMaterial = wire.material ?? 'cu';
  const brand: CableBrandType = wire.wireBrand ?? (mat === 'al' ? 'APV' : 'PuGV');
  const isGaugeLow = wire.kind === 'wire' && wire.gaugeMm2 < recommendedMinMm2;
  const gostColor = WIRE_ROLE_COLORS[wire.role];

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card"
        style={{ width: 430, maxWidth: '94vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <Cable size={16} style={{ color: wire.color }} />
            <div>
              <h3>Настройка соединительного провода</h3>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {fromLabel} → {toLabel}
              </span>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          <div className="field">
            <label>Тип соединения</label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${wire.kind === 'wire' ? 'active' : ''}`}
                onClick={() => onUpdate(wire.id, { kind: 'wire' })}
              >
                Провод (ПуГВ / жила)
              </button>
              <button
                type="button"
                className={`seg-btn ${wire.kind === 'comb' ? 'active' : ''}`}
                onClick={() => onUpdate(wire.id, { kind: 'comb' })}
              >
                Шина-гребёнка PIN
              </button>
            </div>
          </div>

          {wire.kind === 'wire' && (
            <>
              <div className="field">
                <label>Материал жилы</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${mat === 'cu' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdate(wire.id, {
                        material: 'cu',
                        wireBrand: CABLE_TYPES_BY_MATERIAL.cu.includes(brand) ? brand : 'PuGV',
                      })
                    }
                  >
                    Медь (Cu)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${mat === 'al' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdate(wire.id, {
                        material: 'al',
                        wireBrand: CABLE_TYPES_BY_MATERIAL.al.includes(brand) ? brand : 'APV',
                      })
                    }
                  >
                    Алюминий (Al)
                  </button>
                </div>
              </div>

              <div className="elec-row-2">
                <div className="field">
                  <label>Марка провода</label>
                  <select
                    className="text-input"
                    value={brand}
                    onChange={(e) =>
                      onUpdate(wire.id, { wireBrand: e.target.value as CableBrandType })
                    }
                  >
                    {CABLE_TYPES_BY_MATERIAL[mat].map((ct) => (
                      <option key={ct} value={ct}>
                        {CABLE_TYPE_LABELS[ct]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Сечение (мм²)</label>
                  <select
                    className="text-input"
                    value={wire.gaugeMm2}
                    onChange={(e) =>
                      onUpdate(wire.id, { gaugeMm2: Number(e.target.value) })
                    }
                  >
                    {STANDARD_CABLE_GAUGES.filter((g) => g <= 16).map((g) => (
                      <option key={g} value={g}>
                        {g} мм²
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isGaugeLow && (
                <div
                  style={{
                    padding: '6px 9px',
                    borderRadius: 6,
                    fontSize: 11,
                    background: 'rgba(239, 68, 68, 0.14)',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    color: '#fca5a5',
                  }}
                >
                  ПУЭ: для вводного автомата рекомендуется внутренний монтаж не менее {recommendedMinMm2} мм² (медь).
                </div>
              )}

              {mat === 'al' && (
                <div
                  style={{
                    padding: '6px 9px',
                    borderRadius: 6,
                    fontSize: 11,
                    background: 'rgba(245, 158, 11, 0.14)',
                    border: '1px solid rgba(245, 158, 11, 0.4)',
                    color: '#fcd34d',
                  }}
                >
                  Внутреннюю разводку в щите по ПУЭ рекомендуется выполнять гибкой медью ПуГВ с наконечниками НШВИ.
                </div>
              )}
            </>
          )}

          <div className="field">
            <div className="field-row">
              <label>Цвет изоляции ({wire.role})</label>
              <button
                type="button"
                className="cam-btn"
                onClick={() => onUpdate(wire.id, { color: gostColor })}
              >
                По ГОСТ 33542
              </button>
            </div>
            <div className="color-swatches">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={`swatch-btn ${wire.color.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}`}
                  style={{ backgroundColor: c.hex }}
                  title={c.name}
                  onClick={() => onUpdate(wire.id, { color: c.hex })}
                />
              ))}
            </div>
          </div>

          <div className="elec-row-2">
            <div className="field">
              <label>Подпись / Бирка</label>
              <input
                type="text"
                className="text-input"
                placeholder="Напр. L1 ввод -> УЗО"
                value={wire.label ?? ''}
                onChange={(e) => onUpdate(wire.id, { label: e.target.value || undefined })}
              />
            </div>

            {wireGroups.length > 0 && (
              <div className="field">
                <label>Группа проводов</label>
                <select
                  className="text-input"
                  value={wire.groupId ?? ''}
                  onChange={(e) => onUpdate(wire.id, { groupId: e.target.value || undefined })}
                >
                  <option value="">Авто (по логике отключений)</option>
                  {wireGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="danger-btn"
            onClick={() => {
              onDelete(wire.id);
              onClose();
            }}
          >
            <Trash2 size={14} />
            Удалить провод
          </button>
          <button type="button" className="tool-btn primary" onClick={onClose}>
            Готово
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
