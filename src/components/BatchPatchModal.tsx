import React, { useEffect, useMemo, useState } from 'react';
import { Cable, CheckCircle2, Layers, X } from 'lucide-react';
import {
  CABLE_COLOR_PRESETS,
  checkPortCompatibility,
  resolveDeviceTemplate,
} from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { CableType, PortKind } from '../types/rack';

interface BatchPatchModalProps {
  open: boolean;
  onClose: () => void;
}

type PortGroupFilter = 'rj45' | 'optical' | 'power';

function matchesGroup(kind: PortKind, group: PortGroupFilter): boolean {
  if (group === 'rj45') return kind === 'rj45';
  if (group === 'optical') return kind === 'sfp' || kind === 'fiber-lc';
  return kind === 'power-c13' || kind === 'power-c14';
}

function groupToCableType(group: PortGroupFilter): CableType {
  if (group === 'optical') return 'fiber';
  if (group === 'power') return 'power';
  return 'utp';
}

export const BatchPatchModal: React.FC<BatchPatchModalProps> = ({ open, onClose }) => {
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const addCablesBatch = useRackStore((s) => s.addCablesBatch);

  const [portGroup, setPortGroup] = useState<PortGroupFilter>('rj45');
  const [fromDeviceId, setFromDeviceId] = useState<string>('');
  const [toDeviceId, setToDeviceId] = useState<string>('');
  const [fromStartIdx, setFromStartIdx] = useState<number>(0);
  const [toStartIdx, setToStartIdx] = useState<number>(0);
  const [count, setCount] = useState<number>(8);
  const [skipOccupied, setSkipOccupied] = useState<boolean>(true);
  const [color, setColor] = useState<string>('#38bdf8');
  const [labelTemplate, setLabelTemplate] = useState<string>('Патч #{n}');

  const occupiedPorts = useMemo(() => {
    const set = new Set<string>();
    for (const c of cables) {
      set.add(`${c.fromDeviceId}:${c.fromPortId}`);
      set.add(`${c.toDeviceId}:${c.toPortId}`);
    }
    return set;
  }, [cables]);

  const devicesWithPorts = useMemo(() => {
    return devices
      .map((dev) => {
        const tpl = resolveDeviceTemplate(dev);
        const ports = (tpl?.ports ?? []).filter((p) => matchesGroup(p.kind, portGroup));
        return { dev, tpl, ports };
      })
      .filter((item) => item.ports.length > 0)
      .sort((a, b) => b.dev.startUnit - a.dev.startUnit);
  }, [devices, portGroup]);

  useEffect(() => {
    if (!open) return;
    if (devicesWithPorts.length >= 1 && !devicesWithPorts.some((d) => d.dev.instanceId === fromDeviceId)) {
      setFromDeviceId(devicesWithPorts[0].dev.instanceId);
      setFromStartIdx(0);
    }
    if (devicesWithPorts.length >= 2 && !devicesWithPorts.some((d) => d.dev.instanceId === toDeviceId && d.dev.instanceId !== fromDeviceId)) {
      const second = devicesWithPorts.find((d) => d.dev.instanceId !== devicesWithPorts[0].dev.instanceId);
      setToDeviceId(second?.dev.instanceId ?? '');
      setToStartIdx(0);
    }
  }, [open, devicesWithPorts, fromDeviceId, toDeviceId]);

  useEffect(() => {
    const cType = groupToCableType(portGroup);
    setColor(CABLE_COLOR_PRESETS[cType][0].hex);
    setFromStartIdx(0);
    setToStartIdx(0);
  }, [portGroup]);

  const fromEntry = devicesWithPorts.find((d) => d.dev.instanceId === fromDeviceId) ?? null;
  const toEntry = devicesWithPorts.find((d) => d.dev.instanceId === toDeviceId) ?? null;

  const plannedPairs = useMemo(() => {
    if (!fromEntry || !toEntry || fromEntry.dev.instanceId === toEntry.dev.instanceId) return [];

    const fromPorts = fromEntry.ports.slice(fromStartIdx);
    const toPorts = toEntry.ports.slice(toStartIdx);
    const targetCount = Math.max(1, Math.min(48, count));
    const cType = groupToCableType(portGroup);

    const result: {
      fromDeviceId: string;
      fromPortId: string;
      fromPortLabel: string;
      toDeviceId: string;
      toPortId: string;
      toPortLabel: string;
      type: CableType;
      color: string;
      label: string;
    }[] = [];

    let fi = 0;
    let ti = 0;
    while (result.length < targetCount && fi < fromPorts.length && ti < toPorts.length) {
      const fp = fromPorts[fi];
      const tp = toPorts[ti];
      const fBusy = occupiedPorts.has(`${fromEntry.dev.instanceId}:${fp.id}`);
      const tBusy = occupiedPorts.has(`${toEntry.dev.instanceId}:${tp.id}`);
      const compat = checkPortCompatibility(fp.kind, tp.kind).ok;

      if (skipOccupied) {
        if (fBusy) {
          fi++;
          continue;
        }
        if (tBusy) {
          ti++;
          continue;
        }
        if (!compat) {
          ti++;
          continue;
        }
      } else {
        if (fBusy || tBusy || !compat) {
          fi++;
          ti++;
          continue;
        }
      }

      const num = result.length + 1;
      const customLbl = labelTemplate
        .trim()
        .replace(/\{n\}/g, String(num))
        .replace(/\{a\}/g, fp.label)
        .replace(/\{b\}/g, tp.label);

      result.push({
        fromDeviceId: fromEntry.dev.instanceId,
        fromPortId: fp.id,
        fromPortLabel: fp.label,
        toDeviceId: toEntry.dev.instanceId,
        toPortId: tp.id,
        toPortLabel: tp.label,
        type: cType,
        color,
        label: customLbl || `${fromEntry.dev.label} (${fp.label}) -> ${toEntry.dev.label} (${tp.label})`,
      });
      fi++;
      ti++;
    }

    return result;
  }, [
    fromEntry,
    toEntry,
    fromStartIdx,
    toStartIdx,
    count,
    skipOccupied,
    portGroup,
    color,
    labelTemplate,
    occupiedPorts,
  ]);

  if (!open) return null;

  const cableType = groupToCableType(portGroup);
  const maxPossible =
    fromEntry && toEntry
      ? Math.min(fromEntry.ports.length - fromStartIdx, toEntry.ports.length - toStartIdx)
      : 24;

  const handleApply = () => {
    if (plannedPairs.length === 0) return;
    addCablesBatch(plannedPairs);
    onClose();
  };

  return (
    <div className="update-modal-backdrop" onClick={onClose}>
      <div className="batch-modal" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-header">
          <div className="update-modal-title">
            <Layers size={16} />
            <span>Массовая коммутация диапазоном (Batch Patch)</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="batch-modal-body">
          <div className="field">
            <label>Тип соединяемых интерфейсов</label>
            <div className="segmented full">
              <button
                type="button"
                className={`seg-btn ${portGroup === 'rj45' ? 'active' : ''}`}
                onClick={() => setPortGroup('rj45')}
              >
                Медь RJ-45 (UTP)
              </button>
              <button
                type="button"
                className={`seg-btn ${portGroup === 'optical' ? 'active' : ''}`}
                onClick={() => setPortGroup('optical')}
              >
                Оптика (SFP / LC)
              </button>
              <button
                type="button"
                className={`seg-btn ${portGroup === 'power' ? 'active' : ''}`}
                onClick={() => setPortGroup('power')}
              >
                Питание 220В (C13 ↔ C14)
              </button>
            </div>
          </div>

          <div className="batch-grid-2">
            <div className="field">
              <label>Устройство А (источник)</label>
              <select
                className="text-input"
                value={fromDeviceId}
                onChange={(e) => {
                  setFromDeviceId(e.target.value);
                  setFromStartIdx(0);
                }}
              >
                {devicesWithPorts.map(({ dev, ports }) => (
                  <option key={dev.instanceId} value={dev.instanceId}>
                    {dev.startUnit}U — {dev.label} ({ports.length} п.)
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Устройство Б (получатель)</label>
              <select
                className="text-input"
                value={toDeviceId}
                onChange={(e) => {
                  setToDeviceId(e.target.value);
                  setToStartIdx(0);
                }}
              >
                {devicesWithPorts.map(({ dev, ports }) => (
                  <option key={dev.instanceId} value={dev.instanceId}>
                    {dev.startUnit}U — {dev.label} ({ports.length} п.)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="batch-grid-3">
            <div className="field">
              <label>Стартовый порт А</label>
              <select
                className="text-input"
                value={fromStartIdx}
                onChange={(e) => setFromStartIdx(Number(e.target.value))}
              >
                {(fromEntry?.ports ?? []).map((p, idx) => {
                  const busy = fromEntry
                    ? occupiedPorts.has(`${fromEntry.dev.instanceId}:${p.id}`)
                    : false;
                  return (
                    <option key={p.id} value={idx}>
                      {p.label} {busy ? '(занят)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="field">
              <label>Стартовый порт Б</label>
              <select
                className="text-input"
                value={toStartIdx}
                onChange={(e) => setToStartIdx(Number(e.target.value))}
              >
                {(toEntry?.ports ?? []).map((p, idx) => {
                  const busy = toEntry
                    ? occupiedPorts.has(`${toEntry.dev.instanceId}:${p.id}`)
                    : false;
                  return (
                    <option key={p.id} value={idx}>
                      {p.label} {busy ? '(занят)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="field">
              <label>Количество портов</label>
              <input
                type="number"
                min={1}
                max={48}
                className="text-input"
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(48, Number(e.target.value) || 1)))}
              />
            </div>
          </div>

          <div className="preset-grid">
            {[4, 8, 12, 16, 24].map((n) => (
              <button
                key={n}
                type="button"
                className={`preset-btn ${count === n ? 'active' : ''}`}
                onClick={() => setCount(n)}
              >
                {n} шт.
              </button>
            ))}
            <button
              type="button"
              className="preset-btn"
              onClick={() => setCount(Math.max(1, maxPossible))}
            >
              Макс ({Math.max(0, maxPossible)})
            </button>
          </div>

          <div className="batch-grid-2">
            <div className="field">
              <label>Цвет пучка кабелей</label>
              <div className="color-swatches">
                {CABLE_COLOR_PRESETS[cableType].map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    className={`swatch-btn ${color === p.hex ? 'active' : ''}`}
                    style={{ backgroundColor: p.hex }}
                    title={p.name}
                    onClick={() => setColor(p.hex)}
                  />
                ))}
              </div>
            </div>

            <div className="field">
              <label>Шаблон маркировки ({'{n}'}, {'{a}'}, {'{b}'})</label>
              <input
                type="text"
                className="text-input"
                value={labelTemplate}
                onChange={(e) => setLabelTemplate(e.target.value)}
                placeholder="Линия #{n}"
              />
            </div>
          </div>

          <label className="check-row">
            <input
              type="checkbox"
              checked={skipOccupied}
              onChange={(e) => setSkipOccupied(e.target.checked)}
            />
            Автоматически пропускать уже занятые порты (брать следующие свободные)
          </label>

          {/* Live pairs preview */}
          <div className="batch-preview-box">
            <div className="batch-preview-head">
              <span>Предпросмотр соединений</span>
              <span className="mono-badge">{plannedPairs.length} пар готово</span>
            </div>
            {plannedPairs.length === 0 ? (
              <p className="hint-line">
                Выберите два разных устройства со свободными совместимыми портами.
              </p>
            ) : (
              <div className="batch-preview-list">
                {plannedPairs.slice(0, 12).map((p, idx) => (
                  <div key={idx} className="batch-preview-row">
                    <span className="cable-dot" style={{ backgroundColor: p.color }} />
                    <span>
                      {p.fromPortLabel} → {p.toPortLabel}
                    </span>
                    <span className="batch-preview-lbl">{p.label}</span>
                  </div>
                ))}
                {plannedPairs.length > 12 && (
                  <div className="batch-preview-more">
                    …и ещё {plannedPairs.length - 12} соединений
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="update-modal-footer">
          <button type="button" className="tool-btn" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="tool-btn primary"
            disabled={plannedPairs.length === 0}
            onClick={handleApply}
          >
            {plannedPairs.length > 0 ? <CheckCircle2 size={14} /> : <Cable size={14} />}
            Проложить {plannedPairs.length} кабелей
          </button>
        </div>
      </div>
    </div>
  );
};
