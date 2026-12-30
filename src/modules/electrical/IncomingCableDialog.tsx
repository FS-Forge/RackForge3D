import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  GripHorizontal,
  X,
} from 'lucide-react';
import {
  CABLE_TYPE_LABELS,
  CABLE_TYPES_BY_MATERIAL,
  maxBreakerForCable,
  minCableForBreaker,
  STANDARD_CABLE_GAUGES,
} from './pueEngine';
import {
  AtsReserveKind,
  CableBrandType,
  ConductorMaterial,
  EnclosureConfig,
  SupplyType,
} from './types';

interface IncomingCableDialogProps {
  openTab: 'main' | 'reserve' | null;
  hasAts: boolean;
  enclosure: EnclosureConfig;
  hasBimetallicTerminal: boolean;
  onSwitchTab: (tab: 'main' | 'reserve') => void;
  onUpdateEnclosure: (patch: Partial<EnclosureConfig>) => void;
  onSetIncomingSide: (side: 'top' | 'bottom') => void;
  onMoveAllCables: (side: 'top' | 'bottom') => void;
  onClose: () => void;
}

/**
 * Draggable non-blocking floating dialog for configuring Incoming Feeder Cable #1 (and Reserve #2 when ATS is present).
 * Mirrors OutgoingCableDialog UX so clicking any feeder badge/cable in 3D, 2D or "Провода" tab opens it immediately.
 */
export const IncomingCableDialog: React.FC<IncomingCableDialogProps> = ({
  openTab,
  hasAts,
  enclosure,
  hasBimetallicTerminal,
  onSwitchTab,
  onUpdateEnclosure,
  onSetIncomingSide,
  onMoveAllCables,
  onClose,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 760) : 180,
    y: 78,
  }));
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

  if (!openTab) return null;

  const isReserve = openTab === 'reserve' && hasAts;
  const mat: ConductorMaterial = isReserve
    ? enclosure.reserveCableMaterial ?? enclosure.incomingCableMaterial ?? 'cu'
    : enclosure.incomingCableMaterial ?? 'cu';
  const cableType: CableBrandType = isReserve
    ? enclosure.reserveCableType ?? (mat === 'al' ? 'AVVGng-LS' : 'VVGng-LS')
    : enclosure.incomingCableType ?? (mat === 'al' ? 'AVVGng-LS' : 'VVGng-LS');
  const gaugeMm2 = isReserve
    ? enclosure.reserveCableMm2 ?? enclosure.incomingCableMm2
    : enclosure.incomingCableMm2;

  const maxSafeA = maxBreakerForCable(gaugeMm2, mat);
  const overloaded = enclosure.incomingBreakerA > maxSafeA;
  const reqGauge = minCableForBreaker(enclosure.incomingBreakerA, mat);
  const minPen = mat === 'al' ? 16 : 10;
  const penWarning = enclosure.earthing === 'tn-c-s' && gaugeMm2 < minPen;
  const galvanicError =
    mat === 'al' && !enclosure.incomingHasCuAlAdapter && !hasBimetallicTerminal;
  const inSide = enclosure.incomingEntrySide ?? 'top';

  const coresLabel =
    enclosure.supplyType === '3p-400'
      ? `5×${gaugeMm2} мм² (L1+L2+L3+N+PE)`
      : enclosure.earthing === 'tn-c'
        ? `2×${gaugeMm2} мм² (L+N, TN-C)`
        : `3×${gaugeMm2} мм² (L+N+PE)`;

  const handleSetMaterial = (nextMat: ConductorMaterial) => {
    const allowed = CABLE_TYPES_BY_MATERIAL[nextMat];
    const nextType = allowed.includes(cableType)
      ? cableType
      : nextMat === 'al'
        ? 'SIP-4'
        : 'VVGng-LS';
    if (isReserve) {
      onUpdateEnclosure({ reserveCableMaterial: nextMat, reserveCableType: nextType });
    } else {
      onUpdateEnclosure({ incomingCableMaterial: nextMat, incomingCableType: nextType });
    }
  };

  return createPortal(
    <div
      className="elec-cable-dialog"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="elec-cable-dialog-head"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragOffsetRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
        }}
        title="Перетащите окно в удобное место экрана"
      >
        <div className="elec-cable-dialog-title">
          <GripHorizontal size={15} style={{ opacity: 0.65 }} />
          <Cable size={15} style={{ color: isReserve ? '#14b8a6' : '#ef4444' }} />
          <strong>
            {isReserve ? 'Резервный ввод 2 (АВР)' : 'Вводной кабель щита'} ·{' '}
            {CABLE_TYPE_LABELS[cableType]}
          </strong>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
          <X size={15} />
        </button>
      </div>

      <div className="elec-cable-dialog-body">
        {hasAts && (
          <div className="segmented full">
            <button
              type="button"
              className={`seg-btn ${!isReserve ? 'active' : ''}`}
              onClick={() => onSwitchTab('main')}
            >
              Ввод 1 (Основная сеть)
            </button>
            <button
              type="button"
              className={`seg-btn ${isReserve ? 'active' : ''}`}
              onClick={() => onSwitchTab('reserve')}
            >
              Ввод 2 ({enclosure.atsReserveKind === 'generator' ? 'Генератор' : 'Резерв'})
            </button>
          </div>
        )}

        <div className="elec-row-2">
          <div className="field">
            <label>Материал жилы</label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${mat === 'cu' ? 'active' : ''}`}
                onClick={() => handleSetMaterial('cu')}
              >
                Медь (Cu)
              </button>
              <button
                type="button"
                className={`seg-btn ${mat === 'al' ? 'active' : ''}`}
                onClick={() => handleSetMaterial('al')}
              >
                Алюминий (Al)
              </button>
            </div>
          </div>

          <div className="field">
            <label>Марка кабеля</label>
            <select
              className="text-input"
              value={cableType}
              onChange={(e) => {
                const v = e.target.value as CableBrandType;
                onUpdateEnclosure(
                  isReserve ? { reserveCableType: v } : { incomingCableType: v }
                );
              }}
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
            <label>Сечение ({mat === 'al' ? 'Al' : 'Cu'})</label>
            <select
              className="text-input"
              value={gaugeMm2}
              onChange={(e) => {
                const g = Number(e.target.value);
                onUpdateEnclosure(isReserve ? { reserveCableMm2: g } : { incomingCableMm2: g });
              }}
            >
              {STANDARD_CABLE_GAUGES.map((g) => (
                <option key={g} value={g}>
                  {g} мм² (до {maxBreakerForCable(g, mat)} А)
                </option>
              ))}
            </select>
          </div>

          {isReserve ? (
            <div className="field">
              <label>Тип резервного источника</label>
              <select
                className="text-input"
                value={enclosure.atsReserveKind ?? 'grid-2'}
                onChange={(e) =>
                  onUpdateEnclosure({ atsReserveKind: e.target.value as AtsReserveKind })
                }
              >
                <option value="grid-2">2-я линия электросети</option>
                <option value="generator">Генератор (автопуск)</option>
              </select>
            </div>
          ) : (
            <div className="field">
              <label>Сеть и вводной автомат</label>
              <div style={{ display: 'flex', gap: 5 }}>
                <select
                  className="text-input"
                  value={enclosure.supplyType}
                  onChange={(e) =>
                    onUpdateEnclosure({ supplyType: e.target.value as SupplyType })
                  }
                >
                  <option value="1p-230">1Ф 230В</option>
                  <option value="3p-400">3Ф 380В</option>
                </select>
                <select
                  className="text-input"
                  value={enclosure.incomingBreakerA}
                  onChange={(e) =>
                    onUpdateEnclosure({ incomingBreakerA: Number(e.target.value) })
                  }
                >
                  {[16, 25, 32, 40, 50, 63, 80, 100].map((a) => (
                    <option key={a} value={a}>
                      {a}А
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {mat === 'al' && (
          <label className="check-row" style={{ fontSize: 11.5 }}>
            <input
              type="checkbox"
              checked={Boolean(enclosure.incomingHasCuAlAdapter)}
              onChange={(e) =>
                onUpdateEnclosure({ incomingHasCuAlAdapter: e.target.checked })
              }
            />
            Переходник Al–Cu (биметаллическая клемма / гильза ГАМ с пастой — по ПУЭ)
          </label>
        )}

        <div className="field">
          <label>Сторона входа вводного кабеля</label>
          <div className="segmented full">
            <button
              type="button"
              className={`seg-btn ${inSide === 'top' ? 'active' : ''}`}
              onClick={() => onSetIncomingSide('top')}
            >
              Сверху
            </button>
            <button
              type="button"
              className={`seg-btn ${inSide === 'bottom' ? 'active' : ''}`}
              onClick={() => onSetIncomingSide('bottom')}
            >
              Снизу
            </button>
          </div>
        </div>

        <div className="elec-row-2">
          <button
            type="button"
            className="secondary-btn"
            style={{ fontSize: 11.5 }}
            onClick={() => onMoveAllCables('bottom')}
          >
            Все кабели вниз
          </button>
          <button
            type="button"
            className="secondary-btn"
            style={{ fontSize: 11.5 }}
            onClick={() => onMoveAllCables('top')}
          >
            Все кабели вверх
          </button>
        </div>

        {/* Live PUE Verification Card */}
        <div
          className={`elec-cable-summary ${overloaded || galvanicError ? 'danger' : 'ok'}`}
        >
          {overloaded || galvanicError ? (
            <AlertTriangle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />
          ) : (
            <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} />
          )}
          <div>
            <strong>
              {coresLabel} · Вводной автомат {enclosure.incomingBreakerA} А
            </strong>
            <span>
              {overloaded
                ? `Кабель ${mat === 'al' ? 'Al' : 'Cu'} ${gaugeMm2} мм² держит до ${maxSafeA} А! Увеличьте сечение до ${reqGauge} мм².`
                : galvanicError
                  ? 'ОШИБКА ПУЭ 2.1.21: прямой контакт Al с медной разводкой — включите переходник Al–Cu или поставьте клемму Al–Cu.'
                  : penWarning
                    ? `Внимание (ПУЭ 1.7.131): для разделения PEN в TN-C-S требуется ≥ ${minPen} мм² (${mat === 'al' ? 'Al' : 'Cu'}).`
                    : `В пределах норм ПУЭ (допустимо до ${maxSafeA} А).`}
            </span>
          </div>
        </div>
      </div>

      <div className="elec-cable-dialog-foot">
        <span className="hint-line" style={{ margin: 0 }}>
          Клик по плашке «ВВОД» в 3D или 2D открывает это окно
        </span>
        <button type="button" className="tool-btn primary" onClick={onClose}>
          Готово
        </button>
      </div>
    </div>,
    document.body
  );
};
