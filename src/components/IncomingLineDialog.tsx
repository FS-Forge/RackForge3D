import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  Cable,
  Palette,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import {
  isPatchPanelTemplate,
  isPortCompatibleWithIncomingLine,
  resolveLiveTrunkLineColor,
  TRUNK_CATEGORY_META,
} from '../utils/patchPanelLogic';

interface WirePinSpec {
  pin: number;
  label: string;
  base: string;
  stripe?: string;
}

const T568B_FULL_8: WirePinSpec[] = [
  { pin: 1, label: 'Б-Ор', base: '#ffffff', stripe: '#f97316' },
  { pin: 2, label: 'Ор', base: '#f97316' },
  { pin: 3, label: 'Б-Зел', base: '#ffffff', stripe: '#16a34a' },
  { pin: 4, label: 'Син', base: '#2563eb' },
  { pin: 5, label: 'Б-Син', base: '#ffffff', stripe: '#2563eb' },
  { pin: 6, label: 'Зел', base: '#16a34a' },
  { pin: 7, label: 'Б-Кор', base: '#ffffff', stripe: '#78350f' },
  { pin: 8, label: 'Кор', base: '#78350f' },
];

const SPLIT_A_4: Array<WirePinSpec | null> = [
  { pin: 1, label: 'Б-Ор', base: '#ffffff', stripe: '#f97316' },
  { pin: 2, label: 'Ор', base: '#f97316' },
  { pin: 3, label: 'Б-Зел', base: '#ffffff', stripe: '#16a34a' },
  null,
  null,
  { pin: 6, label: 'Зел', base: '#16a34a' },
  null,
  null,
];

const SPLIT_B_4: Array<WirePinSpec | null> = [
  { pin: 1, label: 'Б-Син', base: '#ffffff', stripe: '#2563eb' },
  { pin: 2, label: 'Син', base: '#2563eb' },
  { pin: 3, label: 'Б-Кор', base: '#ffffff', stripe: '#78350f' },
  null,
  null,
  { pin: 6, label: 'Кор', base: '#78350f' },
  null,
  null,
];

const PinoutStripSvg: React.FC<{
  title: string;
  subtitle: string;
  pins: Array<WirePinSpec | null>;
  highlight?: boolean;
}> = ({ title, subtitle, pins, highlight }) => (
  <div
    style={{
      padding: '7px 8px',
      borderRadius: 7,
      background: highlight ? 'rgba(245, 158, 11, 0.1)' : 'var(--bg-surface)',
      border: `1px solid ${highlight ? 'rgba(245, 158, 11, 0.5)' : 'var(--border-subtle)'}`,
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
      <strong style={{ fontSize: 11 }}>{title}</strong>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{subtitle}</span>
    </div>
    <svg width="100%" viewBox="0 0 360 58" style={{ display: 'block' }}>
      <rect x={2} y={4} width={356} height={50} rx={6} fill="rgba(15,23,42,0.35)" stroke="#475569" strokeWidth={1} />
      {pins.map((spec, idx) => {
        const pinNum = idx + 1;
        const x = 10 + idx * 43;
        return (
          <g key={pinNum}>
            <rect
              x={x}
              y={9}
              width={36}
              height={22}
              rx={4}
              fill={spec ? spec.base : 'rgba(100,116,139,0.12)'}
              stroke={spec ? '#334155' : '#475569'}
              strokeDasharray={spec ? undefined : '3 2'}
              strokeWidth={1}
            />
            {spec?.stripe && (
              <rect x={x + 12} y={9.5} width={12} height={21} fill={spec.stripe} />
            )}
            <text
              x={x + 18}
              y={42}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={700}
              fill={spec ? '#e2e8f0' : '#64748b'}
            >
              {pinNum}: {spec ? spec.label : '—'}
            </text>
          </g>
        );
      })}
    </svg>
  </div>
);

export const IncomingLineDialog: React.FC = () => {
  const editingIncomingLineId = useRackStore((s) => s.editingIncomingLineId);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const devices = useRackStore((s) => s.devices);
  const readOnly = useRackStore((s) => s.readOnly);

  const openIncomingLineDialog = useRackStore((s) => s.openIncomingLineDialog);
  const moveIncomingLineToPatchPort = useRackStore((s) => s.moveIncomingLineToPatchPort);
  const toggleIncomingLineSplit100M = useRackStore((s) => s.toggleIncomingLineSplit100M);
  const removeIncomingLine = useRackStore((s) => s.removeIncomingLine);

  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);
  const openSettingsModal = useWorkspacePrefsStore((s) => s.openSettingsModal);

  const line = useMemo(
    () => incomingLines.find((l) => l.id === editingIncomingLineId) ?? null,
    [incomingLines, editingIncomingLineId]
  );

  const compatiblePanels = useMemo(() => {
    if (!line) return [];
    return devices
      .filter((d) => {
        const tpl = resolveDeviceTemplate(d);
        if (!tpl || !isPatchPanelTemplate(tpl)) return false;
        return tpl.ports.some((p) => isPortCompatibleWithIncomingLine(p, line));
      })
      .sort((a, b) => b.startUnit - a.startUnit);
  }, [devices, line]);

  const [targetPanelId, setTargetPanelId] = useState('');
  const [targetPortId, setTargetPortId] = useState('');

  useEffect(() => {
    if (!line) return;
    const defPanel =
      line.patchPanelId && compatiblePanels.some((p) => p.instanceId === line.patchPanelId)
        ? line.patchPanelId
        : compatiblePanels[0]?.instanceId ?? '';
    setTargetPanelId(defPanel);
    setTargetPortId('');
  }, [line?.id, line?.patchPanelId, compatiblePanels]);

  useEffect(() => {
    if (!editingIncomingLineId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openIncomingLineDialog(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingIncomingLineId, openIncomingLineDialog]);

  if (!line) return null;

  const liveColor = resolveLiveTrunkLineColor(line, cablePalette, customFloorplanDevices);
  const catMeta = TRUNK_CATEGORY_META[line.category];
  const curPanel = line.patchPanelId
    ? devices.find((d) => d.instanceId === line.patchPanelId) ?? null
    : null;
  const curPortLbl =
    curPanel && line.patchPortId
      ? resolveDeviceTemplate(curPanel)?.ports.find((p) => p.id === line.patchPortId)?.label ??
        line.patchPortId
      : null;

  const selPanel = compatiblePanels.find((p) => p.instanceId === targetPanelId) ?? null;
  const selPanelTpl = selPanel ? resolveDeviceTemplate(selPanel) : null;

  const occupiedByPort = new Map<string, string>();
  if (selPanel) {
    for (const ln of incomingLines) {
      if (ln.id !== line.id && ln.patchPanelId === selPanel.instanceId && ln.patchPortId) {
        occupiedByPort.set(ln.patchPortId, ln.label);
      }
    }
  }

  const compatiblePorts =
    selPanelTpl?.ports.filter((p) => isPortCompatibleWithIncomingLine(p, line)) ?? [];
  const freePortsCount = compatiblePorts.filter((p) => !occupiedByPort.has(p.id)).length;

  const isSplit = Boolean(line.splitPairGroupId) || line.splitMode === 'split-A' || line.splitMode === 'split-B';
  const splitMate = line.splitPairGroupId
    ? incomingLines.find((l) => l.id !== line.id && l.splitPairGroupId === line.splitPairGroupId) ?? null
    : null;

  return createPortal(
    <div className="modal-backdrop" onMouseDown={() => openIncomingLineDialog(null)}>
      <div
        className="modal-card"
        style={{ width: 470, maxWidth: '94vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: '50%',
                backgroundColor: liveColor,
                border: '1px solid rgba(148,163,184,0.65)',
                flexShrink: 0,
              }}
            />
            <div>
              <h3 style={{ margin: 0 }}>{line.label}</h3>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {line.customTypeName || catMeta.label} · {line.lengthM} м
                {line.room ? ` · ${line.room}` : ''}
                {line.poeW ? ` · PoE ${line.poeW} Вт` : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => openIncomingLineDialog(null)}
            title="Закрыть (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          {/* Current termination summary */}
          <div className="viewer-kv-list">
            <div className="viewer-kv-row">
              <span>Текущая расшивка</span>
              <strong>
                {curPanel && curPortLbl
                  ? `${curPanel.label} (${curPortLbl})`
                  : 'Не расшита (в косе)'}
              </strong>
            </div>
            <div className="viewer-kv-row">
              <span>Канал / Скорость</span>
              <strong style={{ color: isSplit ? '#f59e0b' : '#10b981' }}>
                {line.medium === 'fiber'
                  ? 'Оптика 10 Гбит/с'
                  : isSplit
                    ? `100 Мбит/с · Сплит 4+4ж (${line.splitMode === 'split-B' ? 'Канал B' : 'Канал A'})`
                    : '1 000 Мбит/с · 8 жил (T568B)'}
              </strong>
            </div>
          </div>

          {/* Move to another patch panel / port (occupied ports strictly blocked!) */}
          {!readOnly && compatiblePanels.length > 0 && (
            <div
              style={{
                padding: '9px 10px',
                borderRadius: 8,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <ArrowRightLeft size={14} style={{ color: 'var(--accent)' }} />
                Перенести кабель на другую патч-панель / порт
              </div>

              <div className="field">
                <label>Целевая патч-панель ({compatiblePanels.length})</label>
                <select
                  className="select-input"
                  value={targetPanelId}
                  onChange={(e) => {
                    setTargetPanelId(e.target.value);
                    setTargetPortId('');
                  }}
                >
                  {compatiblePanels.map((p) => {
                    const tpl = resolveDeviceTemplate(p);
                    const totalP =
                      tpl?.ports.filter((pt) => isPortCompatibleWithIncomingLine(pt, line)).length ??
                      0;
                    const usedP = incomingLines.filter(
                      (ln) => ln.id !== line.id && ln.patchPanelId === p.instanceId && ln.patchPortId
                    ).length;
                    const freeP = Math.max(0, totalP - usedP);
                    return (
                      <option key={p.instanceId} value={p.instanceId}>
                        {p.startUnit}U · {p.label} (своб. {freeP} из {totalP})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="field">
                <label>Порт (занятые порты заблокированы)</label>
                <select
                  className="select-input"
                  value={targetPortId}
                  onChange={(e) => setTargetPortId(e.target.value)}
                >
                  <option value="">
                    Авто — первый свободный порт ({freePortsCount} своб.)
                  </option>
                  {compatiblePorts.map((pt) => {
                    const occ = occupiedByPort.get(pt.id);
                    const isCurrent =
                      selPanel?.instanceId === line.patchPanelId && pt.id === line.patchPortId;
                    return (
                      <option key={pt.id} value={pt.id} disabled={Boolean(occ)}>
                        {pt.label}
                        {isCurrent ? ' (текущий)' : occ ? ` — занят: ${occ}` : ' — свободен'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <button
                type="button"
                className="tool-btn primary"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={!targetPanelId || (targetPortId === '' && freePortsCount === 0)}
                onClick={() => {
                  if (!targetPanelId) return;
                  moveIncomingLineToPatchPort(
                    line.id,
                    targetPanelId,
                    targetPortId || undefined
                  );
                }}
              >
                <ArrowRightLeft size={13} />
                Перенести кабель
              </button>
            </div>
          )}

          {/* Visual T568B Pinout & Economy 2x100Mbps Split Toggle (for UTP lines) */}
          {line.medium === 'utp' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600 }}>
                  <Split size={14} style={{ color: '#f59e0b' }} />
                  Распиновка T568B {isSplit ? '(Сплит 2×100 Мбит/с · 4+4ж)' : '(1 Гбит/с · 8ж)'}
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    className="cam-btn"
                    onClick={() => toggleIncomingLineSplit100M(line.id)}
                  >
                    {isSplit ? 'Вернуть 8 жил (1 Гбит)' : 'Разделить на 2×100М'}
                  </button>
                )}
              </div>

              {isSplit ? (
                <>
                  <PinoutStripSvg
                    title="Канал A · 100 Мбит/с (4 жилы)"
                    subtitle="1-2: Б-Ор/Ор · 3-6: Б-Зел/Зел"
                    pins={SPLIT_A_4}
                    highlight={line.splitMode !== 'split-B'}
                  />
                  <PinoutStripSvg
                    title="Канал B · 100 Мбит/с (4 жилы)"
                    subtitle="1-2: Б-Син/Син · 3-6: Б-Кор/Кор"
                    pins={SPLIT_B_4}
                    highlight={line.splitMode === 'split-B'}
                  />
                  {splitMate && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span>
                        Вторая пара в этой оболочке: <strong>{splitMate.label}</strong>
                      </span>
                      <button
                        type="button"
                        className="cam-btn"
                        onClick={() => openIncomingLineDialog(splitMate.id)}
                      >
                        Открыть
                      </button>
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      fontSize: 10.5,
                      color: '#f59e0b',
                      lineHeight: 1.35,
                    }}
                  >
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Ограничение: макс. 100 Мбит/с (100BASE-TX). PoE работает только по Mode A
                      (жилы 1-2/3-6); 4-парный PoE 802.3bt и Mode B на расщеплённом кабеле не
                      поддерживаются.
                    </span>
                  </div>
                </>
              ) : (
                <PinoutStripSvg
                  title="Стандарт T568B · 1 000 Мбит/с (все 8 жил)"
                  subtitle="4 витые пары · 1000BASE-T + PoE Mode A/B/bt"
                  pins={T568B_FULL_8}
                />
              )}
            </div>
          )}

          {/* Quick link to Cable Palette Settings */}
          <button
            type="button"
            className="secondary-btn full"
            onClick={() => {
              openIncomingLineDialog(null);
              openSettingsModal('cables', 'rack');
            }}
          >
            <Palette size={13} />
            Настроить палитру кабелей и кастомные устройства…
          </button>
        </div>

        <div className="modal-footer">
          {!readOnly && !line.floorplanRouteId ? (
            <button
              type="button"
              className="tool-btn danger"
              onClick={() => {
                removeIncomingLine(line.id);
                openIncomingLineDialog(null);
              }}
            >
              <Trash2 size={13} />
              Удалить линию
            </button>
          ) : (
            <span className="hint-line" style={{ margin: 0 }}>
              <Cable size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
              Линия с 2D-плана
            </span>
          )}
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => openIncomingLineDialog(null)}
          >
            Готово
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
