import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Cable,
  FileImage,
  Printer,
  Search,
  Server,
  Tag,
  X,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';

interface LabelsAndSearchModalProps {
  open: boolean;
  initialTab?: 'search' | 'labels';
  onClose: () => void;
}

type LabelSizeMode = 'standard' | 'flag';

export const LabelsAndSearchModal: React.FC<LabelsAndSearchModalProps> = ({
  open,
  initialTab = 'search',
  onClose,
}) => {
  const [tab, setTab] = useState<'search' | 'labels'>(initialTab);
  const [query, setQuery] = useState('');
  const [labelSize, setLabelSize] = useState<LabelSizeMode>('standard');
  const [duplicateEnds, setDuplicateEnds] = useState(true);
  const svgLabelsRef = useRef<SVGSVGElement | null>(null);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const selectDevice = useRackStore((s) => s.selectDevice);
  const selectCable = useRackStore((s) => s.selectCable);
  const setToast = useRackStore((s) => s.setToast);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const enrichedCables = useMemo(() => {
    return cables.map((c, idx) => {
      const fromDev = devices.find((d) => d.instanceId === c.fromDeviceId);
      const toDev = devices.find((d) => d.instanceId === c.toDeviceId);
      const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
      const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
      const fromPort = fromTpl?.ports.find((p) => p.id === c.fromPortId)?.label ?? c.fromPortId;
      const toPort = toTpl?.ports.find((p) => p.id === c.toPortId)?.label ?? c.toPortId;
      return {
        index: idx + 1,
        cable: c,
        fromLabel: fromDev?.label ?? c.fromDeviceId,
        toLabel: toDev?.label ?? c.toDeviceId,
        fromPort,
        toPort,
      };
    });
  }, [cables, devices]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedDevices = devices
      .map((d) => ({ device: d, tpl: resolveDeviceTemplate(d) }))
      .filter(({ device, tpl }) => {
        if (!tpl) return false;
        if (!q) return true;
        const hay = `${device.label} ${tpl.name} ${tpl.vendor} ${device.mgmtIp ?? ''} ${device.notes ?? ''} ${device.startUnit}u`.toLowerCase();
        return hay.includes(q);
      });

    const matchedCables = enrichedCables.filter((item) => {
      if (!q) return true;
      const c = item.cable;
      const hay = `${c.label} ${c.vlan ?? ''} ${c.ipAddress ?? ''} ${c.endpoint ?? ''} ${item.fromLabel} ${item.fromPort} ${item.toLabel} ${item.toPort}`.toLowerCase();
      return hay.includes(q);
    });

    return { matchedDevices, matchedCables };
  }, [query, devices, enrichedCables]);

  // Build printable label entries (optionally 2 labels per cable — End A & End B)
  const labelEntries = useMemo(() => {
    const out: Array<{
      key: string;
      code: string;
      color: string;
      lineA: string;
      lineB: string;
      meta: string;
    }> = [];
    for (const item of enrichedCables) {
      const c = item.cable;
      const metaParts = [c.vlan, c.ipAddress, c.endpoint].filter(Boolean);
      const meta = metaParts.join(' · ');
      const code = c.label || `C-${String(item.index).padStart(2, '0')}`;
      if (duplicateEnds) {
        out.push({
          key: `${c.id}-a`,
          code: `${code} [A]`,
          color: c.color,
          lineA: `${item.fromLabel} : ${item.fromPort}`,
          lineB: `→ ${item.toLabel} : ${item.toPort}`,
          meta,
        });
        out.push({
          key: `${c.id}-b`,
          code: `${code} [B]`,
          color: c.color,
          lineA: `${item.toLabel} : ${item.toPort}`,
          lineB: `→ ${item.fromLabel} : ${item.fromPort}`,
          meta,
        });
      } else {
        out.push({
          key: c.id,
          code,
          color: c.color,
          lineA: `${item.fromLabel} : ${item.fromPort}`,
          lineB: `↔ ${item.toLabel} : ${item.toPort}`,
          meta,
        });
      }
    }
    return out;
  }, [enrichedCables, duplicateEnds]);

  if (!open) return null;

  // A4 portrait sheet in mm: 210 x 297
  const sheetW = 210;
  const cols = labelSize === 'standard' ? 4 : 5;
  const cellW = labelSize === 'standard' ? 46 : 36;
  const cellH = labelSize === 'standard' ? 18 : 13.5;
  const gapX = 3;
  const gapY = 3;
  const marginX = (sheetW - (cols * cellW + (cols - 1) * gapX)) / 2;
  const marginTop = 18;
  const rows = Math.max(1, Math.ceil(labelEntries.length / cols));
  const sheetH = Math.max(297, marginTop + rows * (cellH + gapY) + 14);

  const serializeSvg = (): string | null => {
    if (!svgLabelsRef.current) return null;
    const clone = svgLabelsRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  };

  const handlePrintPdf = () => {
    const xml = serializeSvg();
    if (!xml) return;
    const win = window.open('', '_blank', 'width=900,height=800');
    if (!win) return;
    win.document.open();
    win.document.write(`<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<title>Бирки кабелей — ${rack.name}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  svg { display: block; width: 210mm; height: ${sheetH}mm; }
</style>
</head>
<body>
${xml}
<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 200); };</script>
</body>
</html>`);
    win.document.close();
  };

  const handleDownloadPng = () => {
    const xml = serializeSvg();
    if (!xml) return;
    const dpi = 240;
    const pxW = Math.round((sheetW / 25.4) * dpi);
    const pxH = Math.round((sheetH / 25.4) * dpi);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxW, pxH);
        ctx.drawImage(img, 0, 0, pxW, pxH);
        const a = document.createElement('a');
        const date = new Date().toISOString().slice(0, 10);
        a.href = canvas.toDataURL('image/png');
        a.download = `${date}_Cable_Labels_${labelSize}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setToast('Лист маркировочных бирок сохранён (PNG)');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card audit-modal-card"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            {tab === 'search' ? <Search size={18} /> : <Tag size={18} />}
            <h2>Паспорт портов, поиск и маркировочные бирки</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="audit-tabs">
          <button
            type="button"
            className={`audit-tab-btn ${tab === 'search' ? 'active' : ''}`}
            onClick={() => setTab('search')}
          >
            <Search size={14} />
            Поиск по стойке (IP / VLAN / Устройства)
          </button>
          <button
            type="button"
            className={`audit-tab-btn ${tab === 'labels' ? 'active' : ''}`}
            onClick={() => setTab('labels')}
          >
            <Tag size={14} />
            Печать бирок кабелей ({labelEntries.length})
          </button>
        </div>

        <div className="modal-body audit-body">
          {tab === 'search' && (
            <div className="audit-power-section">
              <div className="search-box">
                <Search size={14} />
                <input
                  type="text"
                  autoFocus
                  placeholder="Введите IP (192.168...), VLAN, порт, устройство или помещение..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Server size={14} />
                  <h3>Устройства ({searchResults.matchedDevices.length})</h3>
                </div>
                {searchResults.matchedDevices.length === 0 ? (
                  <p className="hint-line">Совпадений среди оборудования нет.</p>
                ) : (
                  <div className="netbox-search-list">
                    {searchResults.matchedDevices.map(({ device, tpl }) => (
                      <button
                        key={device.instanceId}
                        type="button"
                        className="netbox-search-row"
                        onClick={() => {
                          selectDevice(device.instanceId);
                          onClose();
                        }}
                      >
                        <span className="mono-badge">{device.startUnit}U</span>
                        <div className="netbox-search-main">
                          <strong>{device.label}</strong>
                          <span>
                            {tpl?.name}
                            {device.notes ? ` · ${device.notes}` : ''}
                          </span>
                        </div>
                        {device.mgmtIp && <span className="netbox-pill ip">{device.mgmtIp}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Cable size={14} />
                  <h3>Кабельные линии и паспорта портов ({searchResults.matchedCables.length})</h3>
                </div>
                {searchResults.matchedCables.length === 0 ? (
                  <p className="hint-line">Совпадений среди кабелей нет.</p>
                ) : (
                  <div className="netbox-search-list">
                    {searchResults.matchedCables.map((item) => (
                      <button
                        key={item.cable.id}
                        type="button"
                        className="netbox-search-row"
                        onClick={() => {
                          selectCable(item.cable.id);
                          onClose();
                        }}
                      >
                        <span
                          className="cable-dot"
                          style={{ backgroundColor: item.cable.color }}
                        />
                        <div className="netbox-search-main">
                          <strong>
                            {item.cable.label || `Кабель #${item.index}`} — {item.fromLabel} (
                            {item.fromPort}) ↔ {item.toLabel} ({item.toPort})
                          </strong>
                          <span>
                            {item.cable.endpoint || 'Назначение не указано'}
                          </span>
                        </div>
                        <div className="netbox-pills">
                          {item.cable.vlan && (
                            <span className="netbox-pill vlan">{item.cable.vlan}</span>
                          )}
                          {item.cable.ipAddress && (
                            <span className="netbox-pill ip">{item.cable.ipAddress}</span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'labels' && (
            <div className="audit-power-section">
              <div className="labels-toolbar">
                <div className="segmented">
                  <button
                    type="button"
                    className={`seg-btn ${labelSize === 'standard' ? 'active' : ''}`}
                    onClick={() => setLabelSize('standard')}
                  >
                    Стандарт 46×18 мм (4 в ряд)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${labelSize === 'flag' ? 'active' : ''}`}
                    onClick={() => setLabelSize('flag')}
                  >
                    Флажок 36×13.5 мм (5 в ряд)
                  </button>
                </div>

                <label className="check-row" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={duplicateEnds}
                    onChange={(e) => setDuplicateEnds(e.target.checked)}
                  />
                  По 2 бирки на кабель (Конец A и B)
                </label>
              </div>

              {labelEntries.length === 0 ? (
                <div className="empty-box">
                  В стойке пока нет проложенных кабелей для генерации бирок.
                </div>
              ) : (
                <div className="labels-sheet-preview">
                  <svg
                    ref={svgLabelsRef}
                    viewBox={`0 0 ${sheetW} ${sheetH}`}
                    style={{ width: '100%', height: 'auto', background: '#ffffff', display: 'block' }}
                  >
                    <rect x={0} y={0} width={sheetW} height={sheetH} fill="#ffffff" />
                    <text
                      x={marginX}
                      y={10.5}
                      fontSize={4.2}
                      fontWeight={700}
                      fill="#111827"
                      fontFamily="Arial, sans-serif"
                    >
                      Маркировочные бирки кабелей — {rack.name} ({labelEntries.length} шт.)
                    </text>
                    <text
                      x={sheetW - marginX}
                      y={10.5}
                      textAnchor="end"
                      fontSize={3}
                      fill="#64748b"
                      fontFamily="Arial, sans-serif"
                    >
                      Формат A4 · 1:1 · Линии реза отмечены пунктиром
                    </text>
                    <line
                      x1={marginX}
                      y1={13.5}
                      x2={sheetW - marginX}
                      y2={13.5}
                      stroke="#cbd5e1"
                      strokeWidth={0.35}
                    />

                    {labelEntries.map((entry, idx) => {
                      const col = idx % cols;
                      const row = Math.floor(idx / cols);
                      const x = marginX + col * (cellW + gapX);
                      const y = marginTop + row * (cellH + gapY);
                      const isStd = labelSize === 'standard';
                      return (
                        <g key={entry.key} transform={`translate(${x}, ${y})`}>
                          <rect
                            x={0}
                            y={0}
                            width={cellW}
                            height={cellH}
                            rx={1}
                            fill="#ffffff"
                            stroke="#94a3b8"
                            strokeWidth={0.28}
                            strokeDasharray="1.6 1.2"
                          />
                          {/* Left color strip matching cable jacket color */}
                          <rect x={0.4} y={0.4} width={2.8} height={cellH - 0.8} fill={entry.color} rx={0.5} />
                          <text
                            x={4.4}
                            y={isStd ? 4.4 : 3.6}
                            fontSize={isStd ? 2.85 : 2.3}
                            fontWeight={700}
                            fill="#0f172a"
                            fontFamily="Arial, sans-serif"
                          >
                            {trunc(entry.code, isStd ? 24 : 20)}
                          </text>
                          <text
                            x={4.4}
                            y={isStd ? 8.5 : 6.9}
                            fontSize={isStd ? 2.45 : 2.05}
                            fill="#1e293b"
                            fontFamily="Consolas, monospace"
                          >
                            {trunc(entry.lineA, isStd ? 26 : 22)}
                          </text>
                          <text
                            x={4.4}
                            y={isStd ? 12.1 : 9.9}
                            fontSize={isStd ? 2.35 : 1.95}
                            fill="#334155"
                            fontFamily="Consolas, monospace"
                          >
                            {trunc(entry.lineB, isStd ? 26 : 22)}
                          </text>
                          {entry.meta && (
                            <text
                              x={4.4}
                              y={isStd ? 15.8 : 12.4}
                              fontSize={isStd ? 2.1 : 1.75}
                              fill="#0369a1"
                              fontFamily="Arial, sans-serif"
                            >
                              {trunc(entry.meta, isStd ? 30 : 24)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            Совет: поля VLAN, IP и Назначение задаются в Инспекторе справа при клике на кабель или устройство.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {tab === 'labels' && labelEntries.length > 0 && (
              <>
                <button type="button" className="tool-btn" onClick={handleDownloadPng}>
                  <FileImage size={14} />
                  Скачать PNG
                </button>
                <button type="button" className="tool-btn primary" onClick={handlePrintPdf}>
                  <Printer size={14} />
                  Печать / PDF (A4)
                </button>
              </>
            )}
            <button type="button" className="tool-btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
