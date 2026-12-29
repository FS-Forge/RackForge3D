import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileSpreadsheet, X } from 'lucide-react';
import { useRackStore } from '../../store/useRackStore';
import {
  buildElectricalEstimateItems,
  ElecPriceMap,
  exportElectricalEstimateXlsx,
  loadSavedElecPrices,
  saveElecPrices,
} from './electricalXlsxExport';
import { ElectricalPanelEntry } from './types';

interface ElectricalEstimateModalProps {
  open: boolean;
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  projectName: string;
  onClose: () => void;
}

export const ElectricalEstimateModal: React.FC<ElectricalEstimateModalProps> = ({
  open,
  panels,
  activePanelId,
  projectName,
  onClose,
}) => {
  const [prices, setPrices] = useState<ElecPriceMap>(() => loadSavedElecPrices());
  const [scope, setScope] = useState<'active' | 'all'>(panels.length > 1 ? 'all' : 'active');
  const setToast = useRackStore((s) => s.setToast);

  const targetPanels = useMemo(() => {
    if (scope === 'all' && panels.length > 1) return panels;
    const found = panels.find((p) => p.id === activePanelId);
    return found ? [found] : panels.slice(0, 1);
  }, [scope, panels, activePanelId]);

  const items = useMemo(() => {
    if (!open) return [];
    return buildElectricalEstimateItems(targetPanels, prices);
  }, [open, targetPanels, prices]);

  const grandTotal = useMemo(
    () => items.reduce((sum, it) => sum + it.qty * (prices[it.key] ?? 0), 0),
    [items, prices]
  );

  if (!open) return null;

  const handlePriceChange = (key: string, raw: string) => {
    const num = Math.max(0, Number(raw.replace(/[^\d.]/g, '')) || 0);
    const next = { ...prices, [key]: num };
    setPrices(next);
    saveElecPrices(next);
  };

  const handleExport = () => {
    const filename = exportElectricalEstimateXlsx(targetPanels, prices, projectName);
    setToast(`Смета электрощита выгружена: ${filename}`);
    onClose();
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card audit-modal-card"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <FileSpreadsheet size={18} style={{ color: '#10b981' }} />
            <h2>Смета электрощита в Excel (.xlsx)</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body audit-body">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              marginBottom: 10,
              flexWrap: 'wrap',
            }}
          >
            <p className="hint-line" style={{ margin: 0, flex: 1 }}>
              Укажите ориентировочные цены (сохраняются автоматически). В книгу Excel попадут{' '}
              <strong>3 листа</strong>: «Смета щита» с формулами <code>=SUM(...)</code>, «Отходящие
              линии» и «Паспорт и аудит ПУЭ».
            </p>
            {panels.length > 1 && (
              <div className="segmented" style={{ flexShrink: 0 }}>
                <button
                  type="button"
                  className={`seg-btn ${scope === 'active' ? 'active' : ''}`}
                  onClick={() => setScope('active')}
                >
                  Текущий щит
                </button>
                <button
                  type="button"
                  className={`seg-btn ${scope === 'all' ? 'active' : ''}`}
                  onClick={() => setScope('all')}
                >
                  Все щиты ({panels.length})
                </button>
              </div>
            )}
          </div>

          <table className="audit-table">
            <thead>
              <tr>
                <th>Раздел</th>
                <th>Позиция</th>
                <th style={{ width: 70 }}>Кол-во</th>
                <th style={{ width: 120 }}>Цена, руб.</th>
                <th style={{ width: 112, textAlign: 'right' }}>Сумма</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const price = prices[it.key] ?? 0;
                const sum = it.qty * price;
                return (
                  <tr key={it.key}>
                    <td>
                      <span className="mono-badge">{it.group}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{it.name}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{it.model}</div>
                    </td>
                    <td>
                      <strong>
                        {it.qty} {it.unit}
                      </strong>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step={50}
                        className="text-input"
                        style={{ padding: '4px 6px', fontSize: 12 }}
                        value={price || ''}
                        placeholder="0"
                        onChange={(e) => handlePriceChange(it.key, e.target.value)}
                      />
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
                      <strong>{sum > 0 ? `${sum.toLocaleString('ru-RU')} ₽` : '—'}</strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="modal-footer">
          <div style={{ fontSize: 13 }}>
            Итого по смете:{' '}
            <strong style={{ fontFamily: 'var(--font-mono)', color: '#10b981' }}>
              {grandTotal.toLocaleString('ru-RU')} ₽
            </strong>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="tool-btn" onClick={onClose}>
              Отмена
            </button>
            <button type="button" className="tool-btn primary" onClick={handleExport}>
              <Download size={14} />
              Скачать смету (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
