import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileCode2, FileText, Image as ImageIcon, Printer, X } from 'lucide-react';
import { resolveDinTemplate } from './catalog';
import { runPueAudit } from './pueEngine';
import { ElectricalPanelEntry, PlacedDinModule } from './types';

interface ElectricalGostModalProps {
  open: boolean;
  panels: ElectricalPanelEntry[];
  activePanelId: string;
  projectName: string;
  onClose: () => void;
}

interface OutgoingColumn {
  id: string;
  groupNo: number;
  code: string;
  module: PlacedDinModule;
  apparatusShort: string;
  diffLabel?: string;
  phase: string;
  cableText: string;
  powerKw: number;
  currentA: number;
  consumerLabel: string;
  rcdGroupId?: string;
  isRcbo: boolean;
  isWetZone: boolean;
}

interface RcdGroupSpan {
  rcd: PlacedDinModule;
  code: string;
  spec: string;
  diffSpec: string;
  startColIdx: number;
  endColIdx: number;
}

const A3_W = 420;
const A3_H = 297;

function sanitizeName(s: string): string {
  return (s || 'shield_gost')
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'shield_gost';
}

function splitLines(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = text.trim();
  if (!clean) return ['Резерв'];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.length > maxChars ? w.slice(0, maxChars) : w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w.length > maxChars ? w.slice(0, maxChars) : w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

function formatCableSpec(
  panel: ElectricalPanelEntry,
  mod: PlacedDinModule
): { cores: number; mm2: number; text: string; shortText: string } {
  const enc = panel.enclosure;
  const linked = panel.outgoingCables.find((c) => c.linkedModuleId === mod.id);
  const mm2 = linked?.gaugeMm2 ?? mod.cableMm2 ?? 2.5;
  const is3p = mod.phase === '3P' || linked?.phases === 3;

  let cores = is3p ? 5 : 3;
  let note = '';
  if (!is3p && enc.earthing === 'tn-c') {
    if (enc.cableCoresMode === '2-wire') {
      cores = 2;
    } else if (enc.cableCoresMode === '3-wire-future-pe') {
      cores = 3;
      note = '*';
    }
  } else if (is3p && enc.earthing === 'tn-c') {
    cores = 4;
  }

  return {
    cores,
    mm2,
    text: `ВВГнг(А)-LS ${cores}×${mm2}${note}`,
    shortText: `${cores}×${mm2}${note}`,
  };
}

/** GOST 2.755 circuit breaker symbol centered at (cx, cy), height = 16 mm (cy-8 .. cy+8) */
function GostBreakerUgo({
  cx,
  cy,
  hasThermal = true,
  hasMagnetic = true,
  hasDiff = false,
  isSwitchOnly = false,
}: {
  cx: number;
  cy: number;
  hasThermal?: boolean;
  hasMagnetic?: boolean;
  hasDiff?: boolean;
  isSwitchOnly?: boolean;
}) {
  return (
    <g stroke="#111827" strokeWidth={0.42} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* Top lead */}
      <line x1={cx} y1={cy - 8} x2={cx} y2={cy - 4.2} />
      {/* Contact cross / circle */}
      {isSwitchOnly ? (
        <circle cx={cx} cy={cy - 4.2} r={0.65} fill="#ffffff" />
      ) : (
        <g>
          <line x1={cx - 0.85} y1={cy - 5.05} x2={cx + 0.85} y2={cy - 3.35} />
          <line x1={cx + 0.85} y1={cy - 5.05} x2={cx - 0.85} y2={cy - 3.35} />
        </g>
      )}
      {/* Moving blade */}
      <line x1={cx} y1={cy + 2.8} x2={cx - 2.6} y2={cy - 3.8} />
      {/* Bottom lead */}
      <line x1={cx} y1={cy + 2.8} x2={cx} y2={cy + 8} />

      {/* Thermal + Magnetic trip symbol on the left */}
      {!isSwitchOnly && (hasThermal || hasMagnetic) && (
        <g strokeWidth={0.32}>
          <line x1={cx - 1.3} y1={cy - 0.5} x2={cx - 4.2} y2={cy - 0.5} strokeDasharray="0.9 0.7" />
          {hasThermal && (
            <path d={`M ${cx - 4.2} ${cy - 2.8} V ${cy - 1.4} H ${cx - 5.4} V ${cy + 0.2} H ${cx - 4.2}`} />
          )}
          {hasMagnetic && (
            <path d={`M ${cx - 4.2} ${cy + 0.2} A 1.15 1.15 0 0 0 ${cx - 4.2} ${cy + 2.5} V ${cy + 3.4}`} />
          )}
        </g>
      )}

      {/* Differential transformer oval for RCD / RCBO */}
      {hasDiff && (
        <g strokeWidth={0.34}>
          <ellipse cx={cx} cy={cy + 5.1} rx={2.2} ry={0.95} fill="#ffffff" />
          <line x1={cx - 2.2} y1={cy + 5.1} x2={cx - 4.2} y2={cy + 5.1} strokeDasharray="0.8 0.6" />
          <line x1={cx - 4.2} y1={cy + 5.1} x2={cx - 4.2} y2={cy - 0.5} strokeDasharray="0.8 0.6" />
        </g>
      )}
    </g>
  );
}

export const ElectricalGostModal: React.FC<ElectricalGostModalProps> = ({
  open,
  panels,
  activePanelId,
  projectName,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedPanelId, setSelectedPanelId] = useState<string>(activePanelId);
  const [docCode, setDocCode] = useState('ЭОМ-01-С1');
  const [orgName, setOrgName] = useState('RackForge 3D');
  const [author, setAuthor] = useState('Инженер');
  const [checker, setChecker] = useState('');

  const panel = useMemo(() => {
    return (
      panels.find((p) => p.id === selectedPanelId) ??
      panels.find((p) => p.id === activePanelId) ??
      panels[0]
    );
  }, [panels, selectedPanelId, activePanelId]);

  const diagramData = useMemo(() => {
    if (!panel) return null;
    const { enclosure, modules, outgoingCables } = panel;
    const audit = runPueAudit(enclosure, modules);

    const sorted = [...modules].sort((a, b) =>
      a.railIndex !== b.railIndex ? a.railIndex - b.railIndex : a.slotM - b.slotM
    );

    const inputModule =
      sorted.find((m) => {
        const t = resolveDinTemplate(m.templateId);
        if (!t) return false;
        const lbl = m.label.toLowerCase();
        return (
          (t.kind === 'mcb' || t.kind === 'load-switch') &&
          (lbl.includes('ввод') || (m.railIndex === 0 && t.poles >= 2))
        );
      }) ??
      sorted.find((m) => {
        const t = resolveDinTemplate(m.templateId);
        return t?.kind === 'mcb' || t?.kind === 'load-switch';
      }) ??
      null;

    const voltageRelays = sorted.filter(
      (m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay'
    );
    const meters = sorted.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'meter');
    const spds = sorted.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'spd');
    const masterSwitch =
      sorted.find((m) => {
        if (m.id === inputModule?.id) return false;
        const t = resolveDinTemplate(m.templateId);
        return t?.kind === 'load-switch' || t?.kind === 'contactor';
      }) ?? null;
    const crossModule =
      sorted.find((m) => resolveDinTemplate(m.templateId)?.kind === 'cross-module') ?? null;

    const rcds = sorted.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'rcd');
    const rcdIdSet = new Set(rcds.map((r) => r.id));

    const outgoingRaw = sorted.filter((m) => {
      if (m.id === inputModule?.id) return false;
      const t = resolveDinTemplate(m.templateId);
      if (!t) return false;
      return t.kind === 'mcb' || t.kind === 'rcbo';
    });

    // Order outgoing lines grouped by RCD, then standalone RCBOs, then direct MCBs
    const columns: OutgoingColumn[] = [];
    const rcdSpans: RcdGroupSpan[] = [];
    let qfCounter = 1;
    let qdCounter = 1;
    let qfdCounter = 1;

    const pushOutgoing = (m: PlacedDinModule, rcdGroupId?: string) => {
      const tpl = resolveDinTemplate(m.templateId);
      if (!tpl) return;
      const isRcbo = tpl.kind === 'rcbo';
      const code = isRcbo ? `QD${qdCounter++}` : `QF${qfCounter++}`;
      const cableInfo = formatCableSpec(panel, m);
      const linkedCable = outgoingCables.find((c) => c.linkedModuleId === m.id);
      const cableApplianceW = linkedCable
        ? linkedCable.appliances.reduce((acc, a) => acc + a.powerW, 0)
        : 0;
      const powerW = Math.max(m.loadW ?? 0, cableApplianceW);
      const powerKw = powerW / 1000;
      const is3p = m.phase === '3P';
      const currentA =
        powerW > 0
          ? is3p
            ? powerW / (Math.sqrt(3) * 400 * 0.95)
            : powerW / (230 * 0.95)
          : 0;

      const curveStr = tpl.curve ?? 'C';
      const ratedStr = tpl.ratedA ? `${curveStr}${tpl.ratedA}` : tpl.shortName;
      const polesStr = `${tpl.poles}P`;
      const diffLabel = tpl.diffMa ? `${tpl.diffMa}мА ${tpl.diffType ?? 'AC'}` : undefined;

      columns.push({
        id: m.id,
        groupNo: columns.length + 1,
        code,
        module: m,
        apparatusShort: `${ratedStr} ${polesStr}`,
        diffLabel,
        phase: enclosure.supplyType === '3p-400' ? m.phase : 'L1',
        cableText: cableInfo.shortText,
        powerKw,
        currentA,
        consumerLabel: linkedCable?.name || m.label,
        rcdGroupId,
        isRcbo,
        isWetZone: Boolean(m.isWetZone || linkedCable?.isWetZone),
      });
    };

    for (const rcd of rcds) {
      const children = outgoingRaw.filter((m) => m.rcdGroupId === rcd.id);
      if (children.length === 0) continue;
      const startIdx = columns.length;
      for (const ch of children) {
        pushOutgoing(ch, rcd.id);
      }
      const endIdx = columns.length - 1;
      const rTpl = resolveDinTemplate(rcd.templateId);
      rcdSpans.push({
        rcd,
        code: `QFD${qfdCounter++}`,
        spec: `${rTpl?.ratedA ?? 40}А ${rTpl?.poles ?? 2}P`,
        diffSpec: `${rTpl?.diffMa ?? 30}мА ${rTpl?.diffType ?? 'A'}`,
        startColIdx: startIdx,
        endColIdx: endIdx,
      });
    }

    // Standalone RCBOs and MCBs without RCD parent
    for (const m of outgoingRaw) {
      if (m.rcdGroupId && rcdIdSet.has(m.rcdGroupId)) continue;
      pushOutgoing(m, undefined);
    }

    return {
      enclosure,
      audit,
      inputModule,
      voltageRelays,
      meters,
      spds,
      masterSwitch,
      crossModule,
      columns,
      rcdSpans,
    };
  }, [panel]);

  if (!open || !panel || !diagramData) return null;

  const {
    enclosure,
    audit,
    inputModule,
    voltageRelays,
    meters,
    spds,
    masterSwitch,
    crossModule,
    columns,
    rcdSpans,
  } = diagramData;

  const inputTpl = inputModule ? resolveDinTemplate(inputModule.templateId) : null;
  const is3Phase = enclosure.supplyType === '3p-400';
  const incomingCores =
    is3Phase
      ? enclosure.earthing === 'tn-c'
        ? 4
        : 5
      : enclosure.earthing === 'tn-c'
        ? 2
        : 3;

  // Layout geometry on A3 (420 x 297 mm)
  // Drawing frame: x=20..415 (width 395), y=5..292 (height 287)
  // Stamp Form 3: x=230..415 (w=185), y=237..292 (h=55)
  const TABLE_X = 20;
  const LABEL_COL_W = 24;
  const COLS_START_X = TABLE_X + LABEL_COL_W; // 44
  const COLS_END_X = 412;
  const availW = COLS_END_X - COLS_START_X; // 368 mm
  const colCount = Math.max(1, columns.length);
  const colW = Math.min(24, availW / colCount);
  const totalColsW = colW * colCount;
  const compactFont = colW < 15.5;
  const microFont = colW < 12.5;

  const MAIN_BUS_Y = 76;
  const RCD_Y = 93;
  const SUB_BUS_Y = 107;
  const MCB_Y = 123;
  const TABLE_Y = 146; // Bottom of table = 232 (5mm clear above Form 3 stamp at y=237!)

  const rowHeights = [7, 10, 6.5, 9, 7.5, 7.5, 38.5]; // sum = 86 mm -> 146 + 86 = 232
  const rowLabels = ['№ гр.', 'Аппарат', 'Фаза', 'Кабель', 'Pуст, кВт', 'Iрасч, А', 'Потребитель'];
  const rowYs: number[] = [];
  let ry = TABLE_Y;
  for (const rh of rowHeights) {
    rowYs.push(ry);
    ry += rh;
  }
  const TABLE_BOTTOM_Y = ry; // 232

  const colCenterX = (idx: number) => COLS_START_X + idx * colW + colW / 2;

  const serializeSvg = (): string => {
    if (!svgRef.current) return '';
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', `${A3_W}mm`);
    clone.setAttribute('height', `${A3_H}mm`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  };

  const handleDownloadSvg = () => {
    const svgText = serializeSvg();
    if (!svgText) return;
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${new Date().toISOString().slice(0, 10)}_${sanitizeName(panel.code)}_GOST_2702.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    const svgText = serializeSvg();
    if (!svgText) return;
    const scale = 300 / 25.4; // 300 DPI for A3
    const pxW = Math.round(A3_W * scale);
    const pxH = Math.round(A3_H * scale);
    const img = new Image();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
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
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${new Date().toISOString().slice(0, 10)}_${sanitizeName(panel.code)}_GOST_A3_300dpi.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handlePrintPdf = () => {
    const svgText = serializeSvg();
    if (!svgText) return;
    const win = window.open('', '_blank', 'width=1280,height=900');
    if (!win) return;
    win.document.write(`<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<title>Однолинейная схема ГОСТ — ${panel.code}</title>
<style>
  @page { size: A3 landscape; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  svg { display: block; width: 420mm; height: 297mm; }
</style>
</head>
<body>${svgText}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 260);
  };

  const todayStr = new Date().toLocaleDateString('ru-RU');
  const ksFactor =
    audit.totalLoadW > 0 ? Math.min(1, audit.demandLoadW / audit.totalLoadW).toFixed(2) : '1.00';

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card"
        style={{
          width: 'min(1260px, 96vw)',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <FileText size={18} style={{ color: '#3b82f6' }} />
            <h2>Однолинейная расчётная схема · ГОСТ 2.702 / 21.613 (A3)</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        {/* Editable Stamp Toolbar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            padding: '8px 16px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-subtle)',
            fontSize: 12,
          }}
        >
          {panels.length > 1 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ color: 'var(--text-muted)' }}>Щит:</span>
              <select
                className="select-input"
                style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                value={panel.id}
                onChange={(e) => setSelectedPanelId(e.target.value)}
              >
                {panels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} ({p.enclosure.name})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>Шифр:</span>
            <input
              className="text-input"
              style={{ width: 96, padding: '4px 6px', fontSize: 11.5 }}
              value={docCode}
              onChange={(e) => setDocCode(e.target.value)}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>Организация:</span>
            <input
              className="text-input"
              style={{ width: 120, padding: '4px 6px', fontSize: 11.5 }}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>Разработал:</span>
            <input
              className="text-input"
              style={{ width: 100, padding: '4px 6px', fontSize: 11.5 }}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>Проверил:</span>
            <input
              className="text-input"
              style={{ width: 100, padding: '4px 6px', fontSize: 11.5 }}
              value={checker}
              placeholder="—"
              onChange={(e) => setChecker(e.target.value)}
            />
          </label>
        </div>

        {/* Vector A3 Preview */}
        <div
          style={{
            flex: 1,
            overflow: 'auto',
            padding: 16,
            background: '#1e293b',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${A3_W} ${A3_H}`}
            style={{
              width: '100%',
              maxWidth: 1180,
              height: 'auto',
              background: '#ffffff',
              boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
              fontFamily: 'Arial, "Segoe UI", sans-serif',
            }}
          >
            {/* Paper background */}
            <rect x={0} y={0} width={A3_W} height={A3_H} fill="#ffffff" />

            {/* GOST 2.301 A3 outer thin border + inner 0.7mm main frame (left 20mm binding margin) */}
            <rect x={0.4} y={0.4} width={A3_W - 0.8} height={A3_H - 0.8} fill="none" stroke="#9ca3af" strokeWidth={0.2} />
            <rect x={20} y={5} width={395} height={287} fill="none" stroke="#111827" strokeWidth={0.7} />

            {/* Title Banner (Top Center) */}
            <text x={208} y={12.5} textAnchor="middle" fontSize={4.8} fontWeight="bold" fill="#111827">
              ОДНОЛИНЕЙНАЯ РАСЧЁТНАЯ СХЕМА ЩИТА {panel.code} ({enclosure.name})
            </text>
            <text x={208} y={17.2} textAnchor="middle" fontSize={2.7} fill="#374151">
              Сеть: {is3Phase ? '3~ 380/230В 50Гц' : '1~ 230В 50Гц'} · Система заземления: {enclosure.earthing.toUpperCase()}
              {enclosure.earthing === 'tn-c'
                ? enclosure.cableCoresMode === '3-wire-future-pe'
                  ? ' (старый фонд, кабель 3 жилы — жила PE изолирована на вырост)'
                  : ' (старый фонд 2 провода L+N без PE)'
                : ''}
              {' '}· Корпус: {enclosure.totalModules}М ({enclosure.ipRating})
            </text>

            {/* ==================== INCOMING FEED CHAIN (TOP-LEFT -> MAIN BUS) ==================== */}
            <g>
              {/* Incoming power label */}
              <text x={26} y={24} fontSize={2.7} fontWeight="bold" fill="#111827">
                Ввод: {is3Phase ? '~380/230В (L1,L2,L3,N' : '~230В (L,N'}
                {enclosure.earthing === 'tn-c' ? ')' : ',PE)'}
              </text>
              <text x={26} y={27.8} fontSize={2.5} fill="#374151">
                ВВГнг(А)-LS {incomingCores}×{enclosure.incomingCableMm2} мм²
              </text>

              {/* Incoming horizontal + vertical feeder line */}
              <line x1={26} y1={31} x2={56} y2={31} stroke="#111827" strokeWidth={0.55} />
              {/* Conductor count slash mark */}
              <line x1={38} y1={32.6} x2={41} y2={29.4} stroke="#111827" strokeWidth={0.35} />
              <text x={41.5} y={30.2} fontSize={2.3} fill="#111827">
                {incomingCores}
              </text>

              {/* Drop into Input Breaker QF0 */}
              <line x1={56} y1={31} x2={56} y2={34} stroke="#111827" strokeWidth={0.55} />
              <GostBreakerUgo
                cx={56}
                cy={42}
                isSwitchOnly={inputTpl?.kind === 'load-switch'}
              />
              <text x={60} y={39.5} fontSize={2.8} fontWeight="bold" fill="#111827">
                {inputTpl?.kind === 'load-switch' ? 'QS0' : 'QF0'} (Ввод)
              </text>
              <text x={60} y={43} fontSize={2.5} fill="#111827">
                {inputTpl
                  ? `${inputTpl.curve ?? ''}${inputTpl.ratedA ?? enclosure.incomingBreakerA}А ${inputTpl.poles}P`
                  : `C${enclosure.incomingBreakerA}А ${is3Phase ? '3P' : '2P'}`}
              </text>
              <text x={60} y={46.2} fontSize={2.2} fill="#4b5563">
                {inputTpl?.vendor ?? ''} {inputTpl?.shortName ?? ''}
              </text>

              {/* Horizontal line from QF0 to optional Meter / RKN / Master Switch -> Main Bus */}
              <line x1={56} y1={50} x2={56} y2={58} stroke="#111827" strokeWidth={0.55} />
              <line x1={56} y1={58} x2={220} y2={58} stroke="#111827" strokeWidth={0.55} />

              {/* Optional Meter PI1 */}
              {meters.length > 0 && (
                <g>
                  <rect x={96} y={53.5} width={16} height={9} fill="#ffffff" stroke="#111827" strokeWidth={0.4} />
                  <text x={104} y={59} textAnchor="middle" fontSize={2.7} fontWeight="bold" fill="#111827">
                    Wh
                  </text>
                  <text x={104} y={52.2} textAnchor="middle" fontSize={2.3} fill="#111827">
                    PI1 (Счётчик)
                  </text>
                </g>
              )}

              {/* Optional Voltage Relay KV1 (RKN) */}
              {voltageRelays.length > 0 && (
                <g>
                  <rect x={126} y={53.5} width={24} height={9} fill="#ffffff" stroke="#111827" strokeWidth={0.42} />
                  <text x={138} y={57.6} textAnchor="middle" fontSize={2.5} fontWeight="bold" fill="#111827">
                    U&lt; U&gt;
                  </text>
                  <text x={138} y={60.9} textAnchor="middle" fontSize={2.1} fill="#374151">
                    {voltageRelays.length}× РКН ({resolveDinTemplate(voltageRelays[0].templateId)?.ratedA ?? 63}А)
                  </text>
                  <text x={138} y={52.2} textAnchor="middle" fontSize={2.3} fill="#111827">
                    KV1{voltageRelays.length > 1 ? `..KV${voltageRelays.length}` : ''}
                  </text>
                </g>
              )}

              {/* Optional SPD FV1 (branch to PE) */}
              {spds.length > 0 && (
                <g>
                  <line x1={164} y1={58} x2={164} y2={66} stroke="#111827" strokeWidth={0.38} />
                  <rect x={160} y={61} width={8} height={5} fill="#ffffff" stroke="#111827" strokeWidth={0.38} />
                  <text x={164} y={64.4} textAnchor="middle" fontSize={2.1} fontWeight="bold" fill="#111827">
                    УЗИП
                  </text>
                  {/* PE earth symbol */}
                  <line x1={164} y1={66} x2={164} y2={69} stroke="#111827" strokeWidth={0.38} />
                  <line x1={161.2} y1={69} x2={166.8} y2={69} stroke="#111827" strokeWidth={0.38} />
                  <line x1={162.2} y1={70.2} x2={165.8} y2={70.2} stroke="#111827" strokeWidth={0.35} />
                  <line x1={163.2} y1={71.4} x2={164.8} y2={71.4} stroke="#111827" strokeWidth={0.32} />
                  <text x={169.5} y={64.4} fontSize={2.1} fill="#374151">
                    FV1
                  </text>
                </g>
              )}

              {/* Optional Cross-Module / Master Switch */}
              {(crossModule || masterSwitch) && (
                <g>
                  <rect x={182} y={53.5} width={28} height={9} fill="#ffffff" stroke="#111827" strokeWidth={0.4} />
                  <text x={196} y={57.6} textAnchor="middle" fontSize={2.3} fontWeight="bold" fill="#111827">
                    {crossModule ? 'Кросс-модуль' : 'Мастер-выкл.'}
                  </text>
                  <text x={196} y={61} textAnchor="middle" fontSize={2.0} fill="#374151">
                    {crossModule ? 'XT1 (4×7)' : `QS1 (${resolveDinTemplate(masterSwitch!.templateId)?.ratedA ?? 63}А)`}
                  </text>
                </g>
              )}

              {/* Vertical feed down to Main Distribution Busbar */}
              <line x1={220} y1={58} x2={220} y2={MAIN_BUS_Y} stroke="#111827" strokeWidth={0.55} />
              <circle cx={220} cy={MAIN_BUS_Y} r={0.9} fill="#111827" />

              {/* Main Distribution Busbar (thick horizontal bar) */}
              <line
                x1={COLS_START_X}
                y1={MAIN_BUS_Y}
                x2={Math.max(230, COLS_START_X + totalColsW)}
                y2={MAIN_BUS_Y}
                stroke="#111827"
                strokeWidth={1.0}
              />
              <text x={COLS_START_X} y={MAIN_BUS_Y - 2.2} fontSize={2.4} fontWeight="bold" fill="#111827">
                Сборная шина {is3Phase ? 'L1, L2, L3, N' : 'L, N'} · Внутренний монтаж: ПуГВ {enclosure.internalWireMm2} мм² (НШВИ)
                {enclosure.earthing !== 'tn-c' ? ' · Шины N / PE раздельные' : ' · Без шины PE (TN-C)'}
              </text>
            </g>

            {/* ==================== TOP-RIGHT SP 256 SUMMARY BOX ==================== */}
            <g>
              <rect x={300} y={20} width={111} height={47} fill="#f9fafb" stroke="#111827" strokeWidth={0.4} />
              <line x1={300} y1={26} x2={411} y2={26} stroke="#111827" strokeWidth={0.35} />
              <text x={355.5} y={24.2} textAnchor="middle" fontSize={2.6} fontWeight="bold" fill="#111827">
                СВОДНЫЕ РАСЧЁТНЫЕ ДАННЫЕ (СП 256)
              </text>
              {[
                ['Установленная мощность Pуст:', `${(audit.totalLoadW / 1000).toFixed(2)} кВт`],
                ['Коэффициент спроса Kс:', ksFactor],
                ['Расчётная мощность Pрасч:', `${(audit.demandLoadW / 1000).toFixed(2)} кВт`],
                ['Расчётный ток Iрасч:', `${audit.totalCurrentA.toFixed(1)} А`],
                [
                  'Баланс фаз L1 / L2 / L3:',
                  is3Phase
                    ? `${(audit.phaseLoadW.L1 / 1000).toFixed(1)} / ${(audit.phaseLoadW.L2 / 1000).toFixed(1)} / ${(audit.phaseLoadW.L3 / 1000).toFixed(1)} кВт (${audit.phaseImbalancePct}%)`
                    : `${(audit.totalLoadW / 1000).toFixed(2)} кВт (1Ф)`,
                ],
                ['Занято / Резерв модулей:', `${audit.totalModulesUsed}/${audit.totalModulesCapacity}М (${audit.reservePct}%)`],
                [
                  'Аудит ПУЭ «Анти-авось»:',
                  audit.errorCount === 0
                    ? `OK (${audit.score}/100, предупр.: ${audit.warningCount})`
                    : `ОШИБОК: ${audit.errorCount} (${audit.score}/100)`,
                ],
              ].map(([k, v], i) => (
                <g key={k}>
                  <text x={302.5} y={31 + i * 5.4} fontSize={2.35} fill="#374151">
                    {k}
                  </text>
                  <text
                    x={408.5}
                    y={31 + i * 5.4}
                    textAnchor="end"
                    fontSize={2.35}
                    fontWeight="bold"
                    fill={i === 6 && audit.errorCount > 0 ? '#b91c1c' : '#111827'}
                  >
                    {v}
                  </text>
                </g>
              ))}
            </g>

            {/* ==================== RCD GROUPS (QFD + SUB-BUSBARS) ==================== */}
            {rcdSpans.map((grp) => {
              const xStart = colCenterX(grp.startColIdx);
              const xEnd = colCenterX(grp.endColIdx);
              const xMid = (xStart + xEnd) / 2;
              return (
                <g key={grp.rcd.id}>
                  {/* Tap from Main Bus down to RCD */}
                  <circle cx={xMid} cy={MAIN_BUS_Y} r={0.85} fill="#111827" />
                  <line x1={xMid} y1={MAIN_BUS_Y} x2={xMid} y2={RCD_Y - 8} stroke="#111827" strokeWidth={0.45} />
                  <GostBreakerUgo
                    cx={xMid}
                    cy={RCD_Y}
                    hasThermal={false}
                    hasMagnetic={false}
                    hasDiff={true}
                  />
                  {/* RCD designation */}
                  <text x={xMid + 3.2} y={RCD_Y - 2.2} fontSize={2.5} fontWeight="bold" fill="#111827">
                    {grp.code}
                  </text>
                  <text x={xMid + 3.2} y={RCD_Y + 0.9} fontSize={2.15} fill="#111827">
                    {grp.spec}
                  </text>
                  <text x={xMid + 3.2} y={RCD_Y + 3.8} fontSize={2.05} fill="#374151">
                    {grp.diffSpec}
                  </text>

                  {/* Line down to sub-busbar */}
                  <line x1={xMid} y1={RCD_Y + 8} x2={xMid} y2={SUB_BUS_Y} stroke="#111827" strokeWidth={0.45} />

                  {/* Group Sub-Busbar */}
                  <line
                    x1={xStart - 1.5}
                    y1={SUB_BUS_Y}
                    x2={xEnd + 1.5}
                    y2={SUB_BUS_Y}
                    stroke="#111827"
                    strokeWidth={0.7}
                  />
                  {grp.rcd.neutralBusId && (
                    <text x={xStart - 1} y={SUB_BUS_Y - 1.5} fontSize={1.9} fill="#1d4ed8">
                      Шина {grp.rcd.neutralBusId}
                    </text>
                  )}
                </g>
              );
            })}

            {/* ==================== OUTGOING BRANCHES (QF / QD -> TABLE) ==================== */}
            {columns.length === 0 ? (
              <text
                x={COLS_START_X + 120}
                y={118}
                textAnchor="middle"
                fontSize={4}
                fill="#6b7280"
              >
                Добавьте отходящие автоматы в щит, чтобы сформировать однолинейную схему
              </text>
            ) : (
              columns.map((col, idx) => {
                const cx = colCenterX(idx);
                const topBusY = col.rcdGroupId ? SUB_BUS_Y : MAIN_BUS_Y;
                const colLeft = COLS_START_X + idx * colW;
                const consumerLines = splitLines(
                  col.consumerLabel,
                  microFont ? 12 : compactFont ? 14 : 16,
                  4
                );

                return (
                  <g key={col.id}>
                    {/* Connection dot on busbar */}
                    <circle cx={cx} cy={topBusY} r={0.75} fill="#111827" />
                    {/* Vertical wire from busbar to outgoing breaker */}
                    <line x1={cx} y1={topBusY} x2={cx} y2={MCB_Y - 8} stroke="#111827" strokeWidth={0.4} />

                    {/* Breaker / RCBO UGO */}
                    <GostBreakerUgo
                      cx={cx}
                      cy={MCB_Y}
                      hasThermal={true}
                      hasMagnetic={true}
                      hasDiff={col.isRcbo}
                    />

                    {/* Code next to breaker */}
                    <text
                      x={cx + 2.4}
                      y={MCB_Y - 1.2}
                      fontSize={microFont ? 1.9 : 2.3}
                      fontWeight="bold"
                      fill="#111827"
                    >
                      {col.code}
                    </text>
                    {col.diffLabel && (
                      <text
                        x={cx + 2.4}
                        y={MCB_Y + 2.2}
                        fontSize={microFont ? 1.65 : 1.9}
                        fill="#1d4ed8"
                      >
                        {col.diffLabel}
                      </text>
                    )}

                    {/* Line from breaker down to calculation table with arrow */}
                    <line x1={cx} y1={MCB_Y + 8} x2={cx} y2={TABLE_Y} stroke="#111827" strokeWidth={0.4} />
                    {/* Slash mark on outgoing cable */}
                    <line x1={cx - 1.4} y1={TABLE_Y - 6.5} x2={cx + 1.4} y2={TABLE_Y - 9} stroke="#111827" strokeWidth={0.32} />
                    {/* Downward arrow head */}
                    <polygon
                      points={`${cx},${TABLE_Y} ${cx - 1.1},${TABLE_Y - 2.8} ${cx + 1.1},${TABLE_Y - 2.8}`}
                      fill="#111827"
                    />

                    {/* Column border lines in calculation table */}
                    <line
                      x1={colLeft + colW}
                      y1={TABLE_Y}
                      x2={colLeft + colW}
                      y2={TABLE_BOTTOM_Y}
                      stroke="#111827"
                      strokeWidth={0.3}
                    />

                    {/* Row 0: Group No */}
                    <text
                      x={cx}
                      y={rowYs[0] + 4.7}
                      textAnchor="middle"
                      fontSize={2.4}
                      fontWeight="bold"
                      fill="#111827"
                    >
                      {col.groupNo}
                    </text>

                    {/* Row 1: Apparatus */}
                    <text
                      x={cx}
                      y={rowYs[1] + 4.4}
                      textAnchor="middle"
                      fontSize={microFont ? 1.85 : 2.2}
                      fontWeight="bold"
                      fill="#111827"
                    >
                      {col.apparatusShort}
                    </text>
                    {col.diffLabel && (
                      <text
                        x={cx}
                        y={rowYs[1] + 7.9}
                        textAnchor="middle"
                        fontSize={microFont ? 1.65 : 1.9}
                        fill="#1d4ed8"
                      >
                        {col.diffLabel}
                      </text>
                    )}

                    {/* Row 2: Phase */}
                    <text
                      x={cx}
                      y={rowYs[2] + 4.4}
                      textAnchor="middle"
                      fontSize={2.2}
                      fontWeight="bold"
                      fill="#111827"
                    >
                      {col.phase}
                    </text>

                    {/* Row 3: Cable */}
                    <text
                      x={cx}
                      y={rowYs[3] + 3.8}
                      textAnchor="middle"
                      fontSize={microFont ? 1.65 : 1.85}
                      fill="#374151"
                    >
                      ВВГнг-LS
                    </text>
                    <text
                      x={cx}
                      y={rowYs[3] + 7.2}
                      textAnchor="middle"
                      fontSize={microFont ? 1.85 : 2.15}
                      fontWeight="bold"
                      fill="#111827"
                    >
                      {col.cableText}
                    </text>

                    {/* Row 4: Power kW */}
                    <text
                      x={cx}
                      y={rowYs[4] + 5}
                      textAnchor="middle"
                      fontSize={microFont ? 1.9 : 2.2}
                      fill="#111827"
                    >
                      {col.powerKw > 0 ? col.powerKw.toFixed(2) : '—'}
                    </text>

                    {/* Row 5: Current A */}
                    <text
                      x={cx}
                      y={rowYs[5] + 5}
                      textAnchor="middle"
                      fontSize={microFont ? 1.9 : 2.2}
                      fill="#111827"
                    >
                      {col.currentA > 0 ? col.currentA.toFixed(1) : '—'}
                    </text>

                    {/* Row 6: Consumer name (rotated -90 deg cleanly when columns are narrow!) */}
                    {colW < 18 ? (
                      <g transform={`translate(${cx}, ${rowYs[6] + rowHeights[6] - 2.5}) rotate(-90)`}>
                        <text
                          x={0}
                          y={0.9}
                          fontSize={microFont ? 2.0 : 2.35}
                          fill="#111827"
                        >
                          {col.consumerLabel.slice(0, 26)}
                          {col.isWetZone ? ' (вл.)' : ''}
                        </text>
                      </g>
                    ) : (
                      <g>
                        {consumerLines.map((ln, li) => (
                          <text
                            key={li}
                            x={cx}
                            y={rowYs[6] + 6 + li * 3.8}
                            textAnchor="middle"
                            fontSize={2.2}
                            fill="#111827"
                          >
                            {ln}
                          </text>
                        ))}
                        {col.isWetZone && (
                          <text
                            x={cx}
                            y={rowYs[6] + rowHeights[6] - 3.5}
                            textAnchor="middle"
                            fontSize={1.85}
                            fill="#1d4ed8"
                          >
                            [влажная зона]
                          </text>
                        )}
                      </g>
                    )}
                  </g>
                );
              })
            )}

            {/* ==================== CALCULATION TABLE FRAME & ROW LABELS ==================== */}
            <g>
              <rect
                x={TABLE_X}
                y={TABLE_Y}
                width={LABEL_COL_W + totalColsW}
                height={TABLE_BOTTOM_Y - TABLE_Y}
                fill="none"
                stroke="#111827"
                strokeWidth={0.45}
              />
              <line
                x1={COLS_START_X}
                y1={TABLE_Y}
                x2={COLS_START_X}
                y2={TABLE_BOTTOM_Y}
                stroke="#111827"
                strokeWidth={0.42}
              />
              {rowYs.map((yPos, idx) => (
                <g key={rowLabels[idx]}>
                  {idx > 0 && (
                    <line
                      x1={TABLE_X}
                      y1={yPos}
                      x2={COLS_START_X + totalColsW}
                      y2={yPos}
                      stroke="#111827"
                      strokeWidth={0.3}
                    />
                  )}
                  <text
                    x={TABLE_X + 2}
                    y={yPos + rowHeights[idx] / 2 + 1}
                    fontSize={2.35}
                    fontWeight="bold"
                    fill="#111827"
                  >
                    {rowLabels[idx]}
                  </text>
                </g>
              ))}
            </g>

            {/* ==================== NOTES & PUE DISCLAIMER (BOTTOM-LEFT) ==================== */}
            <g>
              <text x={24} y={244} fontSize={2.5} fontWeight="bold" fill="#111827">
                Примечания и требования безопасности (ПУЭ-7, СП 256.1325800.2016):
              </text>
              <text x={24} y={249} fontSize={2.2} fill="#374151">
                1. Внутренняя разводка щита выполняется гибким медным проводом ПуГВ сечением {enclosure.internalWireMm2} мм² с опрессовкой НШВИ.
              </text>
              <text x={24} y={253.5} fontSize={2.2} fill="#374151">
                2. Проводник PE не разрывается коммутационными аппаратами (ПУЭ 1.7.145). Нулевые шины N разных УЗО разделены.
              </text>
              {enclosure.earthing === 'tn-c' && (
                <text x={24} y={258} fontSize={2.2} fontWeight="bold" fill="#b91c1c">
                  3. ВНИМАНИЕ (TN-C): Запрещено зануление (перемычка N→PE) и заземление на трубы! * — жила PE кабеля заизолирована до реконструкции стояка.
                </text>
              )}
              <rect x={24} y={266} width={200} height={21} fill="#fef2f2" stroke="#dc2626" strokeWidth={0.35} />
              <text x={27} y={271.5} fontSize={2.3} fontWeight="bold" fill="#991b1b">
                ДИСКЛЕЙМЕР БЕЗОПАСНОСТИ:
              </text>
              <text x={27} y={276} fontSize={2.05} fill="#7f1d1d">
                Схема сформирована автоматически и носит справочный характер. Перед сборкой и подачей напряжения
              </text>
              <text x={27} y={280} fontSize={2.05} fill="#7f1d1d">
                проверьте номиналы, протяжку клемм и сопротивление петли «фаза-ноль» силами квалифицированного
              </text>
              <text x={27} y={284} fontSize={2.05} fill="#7f1d1d">
                электротехнического персонала с действующей группой по электробезопасности.
              </text>
            </g>

            {/* ==================== GOST R 21.101-2020 FORM 3 TITLE BLOCK (185 x 55 mm) ==================== */}
            <g transform="translate(230, 237)" stroke="#111827" strokeWidth={0.45} fill="none">
              <rect x={0} y={0} width={185} height={55} strokeWidth={0.65} fill="#ffffff" />
              {/* Left 65mm revision/signature grid */}
              <line x1={65} y1={0} x2={65} y2={55} />
              <line x1={7} y1={0} x2={7} y2={25} strokeWidth={0.3} />
              <line x1={17} y1={0} x2={17} y2={55} strokeWidth={0.3} />
              <line x1={27} y1={0} x2={27} y2={25} strokeWidth={0.3} />
              <line x1={40} y1={0} x2={40} y2={55} strokeWidth={0.3} />
              <line x1={55} y1={0} x2={55} y2={55} strokeWidth={0.3} />
              {[5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((yLine) => (
                <line key={yLine} x1={0} y1={yLine} x2={65} y2={yLine} strokeWidth={0.3} />
              ))}

              {/* Right 120mm title block */}
              <line x1={65} y1={10} x2={185} y2={10} />
              <line x1={65} y1={25} x2={185} y2={25} />
              <line x1={65} y1={40} x2={185} y2={40} />
              <line x1={135} y1={25} x2={135} y2={55} />
              <line x1={150} y1={25} x2={150} y2={40} strokeWidth={0.3} />
              <line x1={165} y1={25} x2={165} y2={40} strokeWidth={0.3} />
              <line x1={135} y1={30} x2={185} y2={30} strokeWidth={0.3} />

              {/* Left grid texts */}
              <g stroke="none" fill="#111827" fontSize={2.3}>
                <text x={3.5} y={23.6} textAnchor="middle">Изм.</text>
                <text x={12} y={23.6} textAnchor="middle">Кол.</text>
                <text x={22} y={23.6} textAnchor="middle">Лист</text>
                <text x={33.5} y={23.6} textAnchor="middle">№ док.</text>
                <text x={47.5} y={23.6} textAnchor="middle">Подп.</text>
                <text x={60} y={23.6} textAnchor="middle">Дата</text>

                <text x={2} y={28.7}>Разраб.</text>
                <text x={19} y={28.7}>{author.slice(0, 14)}</text>
                <text x={56} y={28.7} fontSize={1.9}>{todayStr.slice(0, 5)}</text>

                <text x={2} y={33.7}>Пров.</text>
                <text x={19} y={33.7}>{checker.slice(0, 14)}</text>

                <text x={2} y={43.7}>Н.контр.</text>
                <text x={2} y={48.7}>Утв.</text>
              </g>

              {/* Right title block texts */}
              <g stroke="none" fill="#111827" textAnchor="middle">
                <text x={125} y={6.8} fontSize={3.6} fontWeight="bold">
                  {docCode}
                </text>
                <text x={125} y={16.5} fontSize={3.2} fontWeight="bold">
                  {projectName.slice(0, 42)}
                </text>
                <text x={125} y={21.8} fontSize={2.6} fill="#374151">
                  Электрощит {panel.code} — {enclosure.name}
                </text>
                <text x={100} y={33.5} fontSize={3.0} fontWeight="bold">
                  Однолинейная расчётная схема
                </text>
                <text x={100} y={37.8} fontSize={2.3} fill="#374151">
                  ГОСТ 2.702 / ГОСТ 21.613
                </text>
                <text x={100} y={48.5} fontSize={2.7}>
                  {is3Phase ? '380/230В ~ 50Гц' : '230В ~ 50Гц'} · {enclosure.earthing.toUpperCase()}
                </text>

                {/* Stage / Sheet / Sheets */}
                <text x={142.5} y={28.5} fontSize={2.2}>Стадия</text>
                <text x={157.5} y={28.5} fontSize={2.2}>Лист</text>
                <text x={175} y={28.5} fontSize={2.2}>Листов</text>

                <text x={142.5} y={36.5} fontSize={3.3} fontWeight="bold">Р</text>
                <text x={157.5} y={36.5} fontSize={3.3} fontWeight="bold">
                  {panels.findIndex((p) => p.id === panel.id) + 1}
                </text>
                <text x={175} y={36.5} fontSize={3.3} fontWeight="bold">
                  {panels.length}
                </text>

                {/* Organization */}
                <text x={160} y={49} fontSize={3.2} fontWeight="bold">
                  {orgName.slice(0, 18)}
                </text>
              </g>
            </g>
          </svg>
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            Формат A3 (420×297 мм, альбом) · УГО по ГОСТ 2.755 · Штамп ГОСТ Р 21.101-2020 Форма 3
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="tool-btn" onClick={handleDownloadSvg}>
              <FileCode2 size={14} />
              SVG
            </button>
            <button type="button" className="tool-btn" onClick={handleDownloadPng}>
              <ImageIcon size={14} />
              PNG (300 DPI)
            </button>
            <button type="button" className="tool-btn primary" onClick={handlePrintPdf}>
              <Printer size={14} />
              Печать / PDF (A3)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
