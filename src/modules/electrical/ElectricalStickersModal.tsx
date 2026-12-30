import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileImage, Printer, Tag, X } from 'lucide-react';
import { DIN_MODULE_WIDTH_MM, resolveDinTemplate } from './catalog';
import { ElectricalPanelEntry, PhaseId, PlacedDinModule } from './types';

interface ElectricalStickersModalProps {
  open: boolean;
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  onClose: () => void;
}

type StickerIconKind =
  | 'input'
  | 'rcd'
  | 'rkn'
  | 'light'
  | 'socket'
  | 'kitchen'
  | 'wet'
  | 'fridge'
  | 'pc'
  | 'ac'
  | 'heat'
  | 'master'
  | 'meter'
  | 'blank'
  | 'generic';

const PHASE_STRIPE: Record<PhaseId, string> = {
  L1: '#7c2d12',
  L2: '#1e293b',
  L3: '#dc2626',
  '3P': '#4f46e5',
};

function detectStickerIcon(mod: PlacedDinModule, kind: string): StickerIconKind {
  if (kind === 'blank') return 'blank';
  if (kind === 'voltage-relay') return 'rkn';
  if (kind === 'rcd') return 'rcd';
  if (kind === 'meter') return 'meter';
  const lbl = `${mod.label} ${mod.zone ?? ''}`.toLowerCase();
  if (lbl.includes('ввод')) return 'input';
  if (lbl.includes('мастер') || kind === 'load-switch') return 'master';
  if (lbl.includes('свет') || lbl.includes('люстр') || lbl.includes('бра')) return 'light';
  if (lbl.includes('холодил')) return 'fridge';
  if (
    lbl.includes('духов') ||
    lbl.includes('вароч') ||
    lbl.includes('плит') ||
    lbl.includes('кухн') ||
    lbl.includes('посудом')
  ) {
    return 'kitchen';
  }
  if (
    lbl.includes('ванн') ||
    lbl.includes('стирал') ||
    lbl.includes('бойлер') ||
    lbl.includes('водонаг') ||
    lbl.includes('сануз') ||
    mod.isWetZone
  ) {
    return 'wet';
  }
  if (lbl.includes('кондиц') || lbl.includes('сплит') || lbl.includes('вент')) return 'ac';
  if (lbl.includes('котёл') || lbl.includes('котел') || lbl.includes('пол') || lbl.includes('обогрев')) {
    return 'heat';
  }
  if (lbl.includes('пк') || lbl.includes('комп') || lbl.includes('роутер') || lbl.includes('сервер') || lbl.includes('слаботоч')) {
    return 'pc';
  }
  if (lbl.includes('розет')) return 'socket';
  if (kind === 'rcbo') return 'rcd';
  return 'generic';
}

/** Minimalist crisp vector pictogram rendered inside an SVG cell (centered at cx, cy, size ~4.6 mm) */
function renderStickerGlyph(icon: StickerIconKind, cx: number, cy: number, strokeColor: string) {
  const s = strokeColor;
  switch (icon) {
    case 'input':
      return (
        <path
          d={`M ${cx + 0.5} ${cy - 2.3} L ${cx - 1.5} ${cy + 0.2} L ${cx + 0.1} ${cy + 0.2} L ${cx - 0.5} ${cy + 2.3} L ${cx + 1.6} ${cy - 0.3} L ${cx} ${cy - 0.3} Z`}
          fill={s}
        />
      );
    case 'rcd':
      return (
        <g>
          <path
            d={`M ${cx} ${cy - 2.2} L ${cx + 1.8} ${cy - 1.3} V ${cy + 0.4} C ${cx + 1.8} ${cy + 1.5} ${cx} ${cy + 2.3} ${cx} ${cy + 2.3} C ${cx} ${cy + 2.3} ${cx - 1.8} ${cy + 1.5} ${cx - 1.8} ${cy + 0.4} V ${cy - 1.3} Z`}
            fill="none"
            stroke={s}
            strokeWidth={0.42}
          />
          <text x={cx} y={cy + 0.8} textAnchor="middle" fontSize={2.2} fontWeight="bold" fill={s}>
            T
          </text>
        </g>
      );
    case 'rkn':
      return (
        <g>
          <rect x={cx - 2.1} y={cy - 1.6} width={4.2} height={3.2} rx={0.4} fill="none" stroke={s} strokeWidth={0.38} />
          <text x={cx} y={cy + 0.8} textAnchor="middle" fontSize={2.1} fontWeight="bold" fill={s}>
            V
          </text>
        </g>
      );
    case 'light':
      return (
        <g>
          <circle cx={cx} cy={cy - 0.4} r={1.45} fill="none" stroke={s} strokeWidth={0.4} />
          <line x1={cx - 0.7} y1={cy + 1.4} x2={cx + 0.7} y2={cy + 1.4} stroke={s} strokeWidth={0.45} />
          <line x1={cx - 0.5} y1={cy + 2.0} x2={cx + 0.5} y2={cy + 2.0} stroke={s} strokeWidth={0.4} />
        </g>
      );
    case 'socket':
      return (
        <g>
          <circle cx={cx} cy={cy} r={2.0} fill="none" stroke={s} strokeWidth={0.4} />
          <circle cx={cx - 0.75} cy={cy} r={0.35} fill={s} />
          <circle cx={cx + 0.75} cy={cy} r={0.35} fill={s} />
        </g>
      );
    case 'kitchen':
      return (
        <g>
          <rect x={cx - 2.0} y={cy - 1.8} width={4.0} height={3.6} rx={0.4} fill="none" stroke={s} strokeWidth={0.38} />
          <line x1={cx - 2.0} y1={cy - 0.7} x2={cx + 2.0} y2={cy - 0.7} stroke={s} strokeWidth={0.32} />
          <rect x={cx - 1.2} y={cy - 0.1} width={2.4} height={1.3} fill="none" stroke={s} strokeWidth={0.3} />
        </g>
      );
    case 'wet':
      return (
        <path
          d={`M ${cx} ${cy - 2.2} C ${cx + 1.8} ${cy} ${cx + 1.6} ${cy + 2.0} ${cx} ${cy + 2.0} C ${cx - 1.6} ${cy + 2.0} ${cx - 1.8} ${cy} ${cx} ${cy - 2.2} Z`}
          fill="none"
          stroke={s}
          strokeWidth={0.42}
        />
      );
    case 'fridge':
      return (
        <g>
          <rect x={cx - 1.5} y={cy - 2.1} width={3.0} height={4.2} rx={0.35} fill="none" stroke={s} strokeWidth={0.38} />
          <line x1={cx - 1.5} y1={cy - 0.5} x2={cx + 1.5} y2={cy - 0.5} stroke={s} strokeWidth={0.35} />
          <line x1={cx - 0.9} y1={cy - 1.4} x2={cx - 0.9} y2={cy - 0.9} stroke={s} strokeWidth={0.38} />
          <line x1={cx - 0.9} y1={cy + 0.1} x2={cx - 0.9} y2={cy + 0.9} stroke={s} strokeWidth={0.38} />
        </g>
      );
    case 'pc':
      return (
        <g>
          <rect x={cx - 2.1} y={cy - 1.8} width={4.2} height={2.7} rx={0.3} fill="none" stroke={s} strokeWidth={0.38} />
          <line x1={cx} y1={cy + 0.9} x2={cx} y2={cy + 1.8} stroke={s} strokeWidth={0.4} />
          <line x1={cx - 1.1} y1={cy + 1.8} x2={cx + 1.1} y2={cy + 1.8} stroke={s} strokeWidth={0.4} />
        </g>
      );
    case 'ac':
      return (
        <g>
          <rect x={cx - 2.2} y={cy - 1.5} width={4.4} height={2.0} rx={0.35} fill="none" stroke={s} strokeWidth={0.38} />
          <line x1={cx - 1.2} y1={cy + 1.1} x2={cx - 1.5} y2={cy + 2.0} stroke={s} strokeWidth={0.35} />
          <line x1={cx} y1={cy + 1.1} x2={cx} y2={cy + 2.0} stroke={s} strokeWidth={0.35} />
          <line x1={cx + 1.2} y1={cy + 1.1} x2={cx + 1.5} y2={cy + 2.0} stroke={s} strokeWidth={0.35} />
        </g>
      );
    case 'heat':
      return (
        <g>
          {[-1.2, 0, 1.2].map((dx) => (
            <path
              key={dx}
              d={`M ${cx + dx} ${cy + 2.0} Q ${cx + dx - 0.5} ${cy + 0.7} ${cx + dx} ${cy} Q ${cx + dx + 0.5} ${cy - 0.7} ${cx + dx} ${cy - 2.0}`}
              fill="none"
              stroke={s}
              strokeWidth={0.38}
            />
          ))}
        </g>
      );
    case 'master':
      return (
        <g>
          <path
            d={`M ${cx - 1.3} ${cy - 1.3} A 1.9 1.9 0 1 0 ${cx + 1.3} ${cy - 1.3}`}
            fill="none"
            stroke={s}
            strokeWidth={0.42}
          />
          <line x1={cx} y1={cy - 2.2} x2={cx} y2={cy} stroke={s} strokeWidth={0.45} />
        </g>
      );
    case 'meter':
      return (
        <g>
          <rect x={cx - 2.1} y={cy - 1.6} width={4.2} height={3.2} rx={0.3} fill="none" stroke={s} strokeWidth={0.38} />
          <text x={cx} y={cy + 0.7} textAnchor="middle" fontSize={1.7} fontWeight="bold" fill={s}>
            kWh
          </text>
        </g>
      );
    case 'blank':
      return null;
    default:
      return (
        <circle cx={cx} cy={cy} r={1.5} fill="none" stroke={s} strokeWidth={0.4} />
      );
  }
}

interface StripCell {
  slotStart: number;
  widthM: number;
  label: string;
  rating: string;
  sub: string;
  sysCode?: string;
  color: string;
  icon: StickerIconKind;
  isReserve: boolean;
}

interface RailStrip {
  key: string;
  title: string;
  totalM: number;
  cells: StripCell[];
}

export const ElectricalStickersModal: React.FC<ElectricalStickersModalProps> = ({
  open,
  panels,
  activePanelId,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [bwMode, setBwMode] = useState(false);
  const [stripH, setStripH] = useState<18 | 24>(18);

  const stickerHeightMm = stripH;

  const targetPanels = useMemo(() => {
    if (scope === 'all' && panels.length > 1) return panels;
    const found = panels.find((p) => p.id === activePanelId);
    return found ? [found] : panels.slice(0, 1);
  }, [panels, activePanelId, scope]);

  // Build exact 1:1 physical strips (max 15M = 262.5 mm per horizontal strip on A4 Landscape 297 mm!)
  const strips = useMemo<RailStrip[]>(() => {
    const out: RailStrip[] = [];
    const maxStripM = 14; // 14 * 17.5 = 245 mm fits comfortably inside 297 mm A4 Landscape with 26 mm margins!

    for (const panel of targetPanels) {
      const enc = panel.enclosure;
      for (let r = 0; r < enc.railsCount; r++) {
        const railMods = panel.modules
          .filter((m) => m.railIndex === r)
          .sort((a, b) => a.slotM - b.slotM);

        // Build full 0..modulesPerRail slot coverage (including free reserve slots so strip pitch stays 100% 1:1!)
        const fullCells: StripCell[] = [];
        let cursor = 0;
        for (const mod of railMods) {
          const tpl = resolveDinTemplate(mod.templateId);
          if (!tpl) continue;
          while (cursor < mod.slotM) {
            fullCells.push({
              slotStart: cursor,
              widthM: 1,
              label: 'Резерв',
              rating: '',
              sub: '',
              color: '#cbd5e1',
              icon: 'blank',
              isReserve: true,
            });
            cursor += 1;
          }
          const isBlank = tpl.kind === 'blank';
          const rating =
            tpl.kind === 'mcb'
              ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
              : tpl.kind === 'rcd'
                ? `${tpl.ratedA}/${tpl.diffMa}мА`
                : tpl.kind === 'rcbo'
                  ? `${tpl.curve ?? 'C'}${tpl.ratedA}/${tpl.diffMa}`
                  : isBlank
                    ? ''
                    : tpl.shortName;
          const cableSub = mod.cableMm2
            ? `${mod.cableMaterial === 'al' ? 'Al ' : ''}${mod.phase === '3P' ? '5' : enc.earthing === 'tn-c' && enc.cableCoresMode === '2-wire' ? '2' : '3'}×${mod.cableMm2}`
            : mod.neutralBusId ?? '';
          const color = isBlank
            ? '#cbd5e1'
            : tpl.kind === 'rcd'
              ? '#0284c7'
              : tpl.kind === 'rcbo'
                ? '#0d9488'
                : tpl.kind === 'voltage-relay'
                  ? '#ea580c'
                  : tpl.kind === 'ats' || tpl.kind === 'ats-controller' || tpl.kind === 'transfer-switch'
                    ? '#0f766e'
                    : tpl.kind === 'smart-controller' || tpl.kind === 'smart-relay'
                      ? '#15803d'
                      : mod.zone === 'Ввод' || mod.label.toLowerCase().includes('ввод')
                        ? '#dc2626'
                        : PHASE_STRIPE[mod.phase];

          fullCells.push({
            slotStart: mod.slotM,
            widthM: tpl.widthM,
            label: isBlank ? 'Заглушка' : mod.label,
            rating,
            sub: cableSub,
            sysCode: mod.sysCode,
            color,
            icon: detectStickerIcon(mod, tpl.kind),
            isReserve: isBlank,
          });
          cursor = mod.slotM + tpl.widthM;
        }
        while (cursor < enc.modulesPerRail) {
          fullCells.push({
            slotStart: cursor,
            widthM: 1,
            label: 'Резерв',
            rating: '',
            sub: '',
            color: '#cbd5e1',
            icon: 'blank',
            isReserve: true,
          });
          cursor += 1;
        }

        if (enc.modulesPerRail <= maxStripM) {
          out.push({
            key: `${panel.id}-r${r}`,
            title: `${panel.code} · DIN-рейка #${r + 1} (${enc.modulesPerRail}М = ${(enc.modulesPerRail * DIN_MODULE_WIDTH_MM).toFixed(1)} мм)`,
            totalM: enc.modulesPerRail,
            cells: fullCells,
          });
        } else {
          // Split wide 18M/24M rail into aligned halves so every segment prints 1:1 on A4 Landscape!
          const splitAt = Math.ceil(enc.modulesPerRail / 2);
          const partA: StripCell[] = [];
          const partB: StripCell[] = [];
          for (const c of fullCells) {
            if (c.slotStart < splitAt) {
              partA.push(c);
            } else {
              partB.push({ ...c, slotStart: c.slotStart - splitAt });
            }
          }
          const spanA = partA.reduce((s, c) => s + c.widthM, 0);
          const spanB = partB.reduce((s, c) => s + c.widthM, 0);
          if (partA.length > 0) {
            out.push({
              key: `${panel.id}-r${r}-a`,
              title: `${panel.code} · Рейка #${r + 1} (левая часть 1–${spanA}М · ${(spanA * DIN_MODULE_WIDTH_MM).toFixed(1)} мм)`,
              totalM: spanA,
              cells: partA,
            });
          }
          if (partB.length > 0) {
            out.push({
              key: `${panel.id}-r${r}-b`,
              title: `${panel.code} · Рейка #${r + 1} (правая часть ${spanA + 1}–${enc.modulesPerRail}М · ${(spanB * DIN_MODULE_WIDTH_MM).toFixed(1)} мм)`,
              totalM: spanB,
              cells: partB,
            });
          }
        }
      }
    }
    return out;
  }, [targetPanels]);

  if (!open) return null;

  // A4 Landscape in physical millimeters: 297 x 210 mm
  const sheetW = 297;
  const headerH = 26;
  const rowGap = 11;
  const contentH = headerH + strips.length * (stickerHeightMm + rowGap) + 14;
  const sheetH = Math.max(210, contentH);
  const titleName = targetPanels.map((p) => `${p.code} (${p.enclosure.name})`).join(' + ');

  const serializeSvg = (): string | null => {
    if (!svgRef.current) return null;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  };

  const handlePrintPdf = () => {
    const xml = serializeSvg();
    if (!xml) return;
    const win = window.open('', '_blank', 'width=1050,height=760');
    if (!win) return;
    win.document.open();
    win.document.write(`<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<title>Наклейки на пластрон 1:1 — ${titleName}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  svg { display: block; width: 297mm; height: ${sheetH}mm; }
</style>
</head>
<body>
${xml}
<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 200); };</script>
</body>
</html>`);
    win.document.close();
  };

  const handleDownloadSvg = () => {
    const xml = serializeSvg();
    if (!xml) return;
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${new Date().toISOString().slice(0, 10)}_Nakleyki_Plastron_1to1.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    const xml = serializeSvg();
    if (!xml) return;
    const dpi = 300;
    const pxW = Math.round((sheetW / 25.4) * dpi);
    const pxH = Math.round((sheetH / 25.4) * dpi);
    const img = new Image();
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxW, pxH);
        ctx.drawImage(img, 0, 0, pxW, pxH);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${new Date().toISOString().slice(0, 10)}_Nakleyki_Plastron_300dpi.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(1080px, 95vw)', maxHeight: '92vh' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <Tag size={18} style={{ color: '#f59e0b' }} />
            <h2>Наклейки на пластрон щита (1:1 А4 · шаг 17.5 мм)</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
          }}
        >
          {panels.length > 1 && (
            <div className="segmented">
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

          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${stickerHeightMm === 18 ? 'active' : ''}`}
              onClick={() => setStripH(18)}
            >
              Высота 18 мм
            </button>
            <button
              type="button"
              className={`seg-btn ${stickerHeightMm === 24 ? 'active' : ''}`}
              onClick={() => setStripH(24)}
            >
              Высота 24 мм
            </button>
          </div>

          <label className="check-row" style={{ fontSize: 12, margin: 0 }}>
            <input
              type="checkbox"
              checked={bwMode}
              onChange={(e) => setBwMode(e.target.checked)}
            />
            Ч/Б режим (для лазерного принтера)
          </label>

          <span className="hint-line" style={{ margin: 0, marginLeft: 'auto' }}>
            При печати выберите масштаб <strong>100% (Реальный размер)</strong> — сверьте линейку 50 мм.
          </span>
        </div>

        <div
          className="modal-body"
          style={{
            background: '#1e293b',
            padding: 16,
            overflow: 'auto',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${sheetW} ${sheetH}`}
            style={{
              width: '100%',
              maxWidth: 960,
              height: 'auto',
              background: '#ffffff',
              boxShadow: '0 12px 36px rgba(0,0,0,0.45)',
              fontFamily: 'Arial, Segoe UI, sans-serif',
            }}
          >
            <rect x={0} y={0} width={sheetW} height={sheetH} fill="#ffffff" />

            {/* Sheet Header + 50mm Calibration Ruler */}
            <text x={14} y={11} fontSize={4.2} fontWeight="bold" fill="#0f172a">
              Наклейки на пластрон DIN (1:1 · 17.5 мм) —{' '}
              {titleName.length > 34 ? `${titleName.slice(0, 33)}…` : titleName}
            </text>
            <text x={14} y={16.5} fontSize={3.1} fill="#475569">
              Печатать на А4 (альбомная) в масштабе 100% без подгонки. Отрезать по пунктирной рамке и наклеить над/под модулями.
            </text>

            {/* 50 mm Calibration Ruler top-right */}
            <g transform={`translate(${sheetW - 64}, 7)`}>
              <line x1={0} y1={5} x2={50} y2={5} stroke="#0f172a" strokeWidth={0.4} />
              {[0, 10, 20, 30, 40, 50].map((mm) => (
                <g key={mm}>
                  <line x1={mm} y1={2.5} x2={mm} y2={5.5} stroke="#0f172a" strokeWidth={0.35} />
                  <text x={mm} y={2} textAnchor="middle" fontSize={2.3} fill="#334155">
                    {mm}
                  </text>
                </g>
              ))}
              <text x={25} y={9} textAnchor="middle" fontSize={2.4} fill="#475569">
                Контроль масштаба: ровно 50 мм
              </text>
            </g>

            {/* Exact 1:1 DIN Rail Sticker Strips */}
            {strips.map((strip, sIdx) => {
              const stripW = strip.totalM * DIN_MODULE_WIDTH_MM;
              const x0 = (sheetW - stripW) / 2;
              const y0 = headerH + sIdx * (stickerHeightMm + rowGap);

              return (
                <g key={strip.key}>
                  <text x={x0} y={y0 - 2.2} fontSize={3.1} fontWeight="bold" fill="#334155">
                    {strip.title}
                  </text>

                  {/* Outer dashed cut guide */}
                  <rect
                    x={x0 - 0.5}
                    y={y0 - 0.5}
                    width={stripW + 1}
                    height={stickerHeightMm + 1}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth={0.25}
                    strokeDasharray="1.8 1.2"
                  />

                  {strip.cells.map((cell, cIdx) => {
                    const cx = x0 + cell.slotStart * DIN_MODULE_WIDTH_MM;
                    const cw = cell.widthM * DIN_MODULE_WIDTH_MM;
                    const stripeColor = bwMode
                      ? cell.isReserve
                        ? '#e2e8f0'
                        : '#1e293b'
                      : cell.color;
                    const maxChars = Math.max(7, Math.floor(cw / 1.75));
                    const shortLabel =
                      cell.label.length > maxChars
                        ? `${cell.label.slice(0, maxChars - 1)}…`
                        : cell.label;

                    return (
                      <g key={`${strip.key}-${cIdx}`}>
                        <rect
                          x={cx}
                          y={y0}
                          width={cw}
                          height={stickerHeightMm}
                          fill={cell.isReserve ? '#f8fafc' : '#ffffff'}
                          stroke="#334155"
                          strokeWidth={0.25}
                        />
                        {/* Top Phase / Category Color Bar */}
                        <rect x={cx + 0.15} y={y0 + 0.15} width={cw - 0.3} height={3.2} fill={stripeColor} />
                        {cell.sysCode && !cell.isReserve && (
                          <g>
                            <rect
                              x={cx + 0.4}
                              y={y0 + 3.7}
                              width={Math.min(cw - 0.8, 7.6)}
                              height={2.6}
                              rx={0.4}
                              fill={bwMode ? '#e2e8f0' : '#facc15'}
                            />
                            <text
                              x={cx + 0.4 + Math.min(cw - 0.8, 7.6) / 2}
                              y={y0 + 5.65}
                              textAnchor="middle"
                              fontSize={1.85}
                              fontWeight="bold"
                              fill="#0f172a"
                            >
                              {cell.sysCode}
                            </text>
                          </g>
                        )}
                        {cell.rating && (
                          <text
                            x={cx + cw / 2}
                            y={y0 + 2.55}
                            textAnchor="middle"
                            fontSize={2.35}
                            fontWeight="bold"
                            fill="#ffffff"
                          >
                            {cell.rating}
                          </text>
                        )}

                        {/* Vector Pictogram */}
                        {!cell.isReserve &&
                          renderStickerGlyph(
                            cell.icon,
                            cx + cw / 2,
                            y0 + (stickerHeightMm === 24 ? 8.2 : 6.7),
                            bwMode ? '#0f172a' : stripeColor
                          )}

                        {/* Consumer Label */}
                        <text
                          x={cx + cw / 2}
                          y={y0 + (stickerHeightMm === 24 ? 16.5 : 13.4)}
                          textAnchor="middle"
                          fontSize={cell.widthM >= 2 ? 2.9 : 2.35}
                          fontWeight={cell.isReserve ? 'normal' : 'bold'}
                          fill={cell.isReserve ? '#94a3b8' : '#0f172a'}
                        >
                          {shortLabel}
                        </text>

                        {/* Cable Cross-Section / Bus Tag */}
                        {cell.sub && (
                          <text
                            x={cx + cw / 2}
                            y={y0 + stickerHeightMm - 1.5}
                            textAnchor="middle"
                            fontSize={2.15}
                            fill="#475569"
                          >
                            {cell.sub}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            Шаг модуля: ровно 17.5 мм (1M) · 35 мм (2M) · 52.5 мм (3M) · 70 мм (4M)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="tool-btn" onClick={handleDownloadSvg}>
              <Download size={14} />
              SVG
            </button>
            <button type="button" className="tool-btn" onClick={handleDownloadPng}>
              <FileImage size={14} />
              PNG (300 DPI)
            </button>
            <button type="button" className="tool-btn primary" onClick={handlePrintPdf}>
              <Printer size={14} />
              Печать / PDF (1:1)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
