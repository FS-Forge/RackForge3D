import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileSpreadsheet, X } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import {
  buildEstimateItems,
  EstimatePriceMap,
  exportEstimateXlsx,
  loadSavedEstimatePrices,
  saveEstimatePrices,
} from '../utils/xlsxExport';

interface ExcelEstimateModalProps {
  open: boolean;
  onClose: () => void;
}

export const ExcelEstimateModal: React.FC<ExcelEstimateModalProps> = ({ open, onClose }) => {
  const [prices, setPrices] = useState<EstimatePriceMap>(() => loadSavedEstimatePrices());
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const setToast = useRackStore((s) => s.setToast);

  const items = useMemo(() => {
    if (!open) return [];
    return buildEstimateItems(rack, devices, cables, prices);
  }, [open, rack, devices, cables, prices]);

  const grandTotal = useMemo(
    () => items.reduce((sum, it) => sum + it.qty * (prices[it.key] ?? 0), 0),
    [items, prices]
  );

  if (!open) return null;

  const handlePriceChange = (key: string, raw: string) => {
    const num = Math.max(0, Number(raw.replace(/[^\d.]/g, '')) || 0);
    const next = { ...prices, [key]: num };
    setPrices(next);
    saveEstimatePrices(next);
  };

  const handleExport = () => {
    const filename = exportEstimateXlsx(rack, devices, cables, prices);
    setToast(`Смета Excel выгружена: ${filename}`);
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
            <h2>Смета в Excel (.xlsx) с ценами</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body audit-body">
          <p className="hint-line" style={{ marginBottom: 10 }}>
            Укажите ориентировочные цены (необязательно — сохраняются автоматически для следующих проектов). В файл Excel попадут <strong>3 листа</strong>: «Смета и BOM» с живыми формулами <code>=SUM(...)</code>, «Кабельный журнал» (с VLAN/IP) и «Паспорт стойки».
          </p>

          <table className="audit-table">
            <thead>
              <tr>
                <th>Раздел</th>
                <th>Позиция</th>
                <th style={{ width: 64 }}>Кол-во</th>
                <th style={{ width: 120 }}>Цена, руб.</th>
                <th style={{ width: 110, textAlign: 'right' }}>Сумма</th>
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
                        step={100}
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
