import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  FileText,
  FlipHorizontal2,
  Move,
  Pencil,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { StickyNoteColor } from '../types/rack';
import { DeviceThumbnail } from './DeviceThumbnail';

const STICKY_COLORS: { id: StickyNoteColor; label: string; hex: string }[] = [
  { id: 'amber', label: 'Жёлтый', hex: '#f59e0b' },
  { id: 'sky', label: 'Синий', hex: '#0ea5e9' },
  { id: 'emerald', label: 'Зелёный', hex: '#10b981' },
  { id: 'rose', label: 'Красный', hex: '#f43f5e' },
  { id: 'violet', label: 'Фиолетовый', hex: '#8b5cf6' },
];

const NOTE_PRESETS = [
  'Зарезервировано под СКУД',
  'Пароль в KeePass',
  'Поставка в Q2',
  'Критичный узел — не отключать',
  'Требует согласования с заказчиком',
];

export const DeviceContextAndSpecs: React.FC = () => {
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const readOnly = useRackStore((s) => s.readOnly);
  const contextMenu = useRackStore((s) => s.contextMenu);
  const dcContextMenu = useRackStore((s) => s.dcContextMenu);
  const noteModalTarget = useRackStore((s) => s.noteModalTarget);
  const specsDeviceId = useRackStore((s) => s.specsDeviceId);

  const closeDeviceContextMenu = useRackStore((s) => s.closeDeviceContextMenu);
  const closeDcRackContextMenu = useRackStore((s) => s.closeDcRackContextMenu);
  const openDeviceSpecs = useRackStore((s) => s.openDeviceSpecs);
  const openNoteModal = useRackStore((s) => s.openNoteModal);
  const updateDeviceMeta = useRackStore((s) => s.updateDeviceMeta);
  const updateDcRackNote = useRackStore((s) => s.updateDcRackNote);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const flipDeviceMountSide = useRackStore((s) => s.flipDeviceMountSide);
  const removeDevice = useRackStore((s) => s.removeDevice);
  const enterDcRackEdit = useRackStore((s) => s.enterDcRackEdit);
  const moveDcRackRow = useRackStore((s) => s.moveDcRackRow);
  const setToast = useRackStore((s) => s.setToast);

  const [draftText, setDraftText] = useState('');
  const [draftColor, setDraftColor] = useState<StickyNoteColor>('amber');

  useEffect(() => {
    if (!noteModalTarget) return;
    if (noteModalTarget.kind === 'device') {
      const dev = devices.find((d) => d.instanceId === noteModalTarget.deviceId);
      setDraftText(dev?.notes ?? '');
      setDraftColor(dev?.noteColor ?? 'amber');
    } else {
      const entry = dcRacks.find((r) => r.id === noteModalTarget.rackId);
      setDraftText(entry?.notes ?? '');
      setDraftColor(entry?.noteColor ?? 'amber');
    }
  }, [noteModalTarget, devices, dcRacks]);

  useEffect(() => {
    if (!contextMenu && !dcContextMenu) return;
    const onClose = () => {
      closeDeviceContextMenu();
      closeDcRackContextMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onClose);
    window.addEventListener('wheel', onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu, dcContextMenu, closeDeviceContextMenu, closeDcRackContextMenu]);

  useEffect(() => {
    if (!noteModalTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openNoteModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteModalTarget, openNoteModal]);

  useEffect(() => {
    if (!specsDeviceId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openDeviceSpecs(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [specsDeviceId, openDeviceSpecs]);

  const ctxDevice = contextMenu
    ? devices.find((d) => d.instanceId === contextMenu.deviceId) ?? null
    : null;
  const ctxTemplate = ctxDevice ? resolveDeviceTemplate(ctxDevice) : null;

  const ctxDcRack = dcContextMenu
    ? dcRacks.find((r) => r.id === dcContextMenu.rackId) ?? null
    : null;

  const specsDevice = specsDeviceId
    ? devices.find((d) => d.instanceId === specsDeviceId) ?? null
    : null;
  const specsTemplate = specsDevice ? resolveDeviceTemplate(specsDevice) : null;

  const menuLeft = contextMenu
    ? Math.min(contextMenu.x, window.innerWidth - 246)
    : 0;
  const menuTop = contextMenu
    ? Math.min(contextMenu.y, window.innerHeight - 236)
    : 0;

  const dcMenuLeft = dcContextMenu
    ? Math.min(dcContextMenu.x, window.innerWidth - 246)
    : 0;
  const dcMenuTop = dcContextMenu
    ? Math.min(dcContextMenu.y, window.innerHeight - 196)
    : 0;

  const handleSaveNote = () => {
    if (!noteModalTarget) return;
    const trimmed = draftText.trim();
    if (noteModalTarget.kind === 'device') {
      updateDeviceMeta(noteModalTarget.deviceId, {
        notes: trimmed,
        noteColor: trimmed ? draftColor : undefined,
      });
      setToast(trimmed ? 'Стикер сохранён' : 'Стикер удалён');
    } else {
      updateDcRackNote(noteModalTarget.rackId, trimmed, draftColor);
    }
    openNoteModal(null);
  };

  const handleDeleteNote = () => {
    if (!noteModalTarget) return;
    if (noteModalTarget.kind === 'device') {
      updateDeviceMeta(noteModalTarget.deviceId, { notes: '', noteColor: undefined });
      setToast('Стикер удалён');
    } else {
      updateDcRackNote(noteModalTarget.rackId, '', undefined);
    }
    openNoteModal(null);
  };

  const noteModalTitle =
    noteModalTarget?.kind === 'device'
      ? devices.find((d) => d.instanceId === noteModalTarget.deviceId)?.label ?? 'Устройство'
      : noteModalTarget?.kind === 'dc-rack'
        ? (() => {
            const r = dcRacks.find((x) => x.id === noteModalTarget.rackId);
            return r ? `${r.code} — ${r.rack.name}` : 'Шкаф ЦОД';
          })()
        : '';

  return (
    <>
      {/* Right-click context menu for any 2D / 3D device */}
      {contextMenu && ctxDevice && ctxTemplate && (
        <div
          className="device-context-menu"
          style={{ left: `${Math.max(8, menuLeft)}px`, top: `${Math.max(8, menuTop)}px` }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="ctx-menu-head">
            <strong>{ctxDevice.label}</strong>
            <span>{ctxTemplate.shortName}</span>
          </div>
          <button
            type="button"
            className="ctx-menu-item primary"
            onClick={() => openDeviceSpecs(ctxDevice.instanceId)}
          >
            <FileText size={14} />
            Характеристики (паспорт)
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() =>
                  openNoteModal({ kind: 'device', deviceId: ctxDevice.instanceId })
                }
              >
                <StickyNote size={14} />
                {ctxDevice.notes?.trim() ? 'Редактировать заметку' : 'Добавить заметку (стикер)'}
              </button>
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() => {
                  closeDeviceContextMenu();
                  startMovingDevice(ctxDevice.instanceId);
                }}
              >
                <Move size={14} />
                Переместить
              </button>
              {!ctxDevice.shelfId && (
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    closeDeviceContextMenu();
                    flipDeviceMountSide(ctxDevice.instanceId);
                  }}
                >
                  <FlipHorizontal2 size={14} />
                  Перевернуть ({ctxDevice.mountSide === 'front' ? 'на тыл' : 'на фронт'})
                </button>
              )}
              <div className="ctx-menu-sep" />
              <button
                type="button"
                className="ctx-menu-item danger"
                onClick={() => {
                  closeDeviceContextMenu();
                  removeDevice(ctxDevice.instanceId);
                }}
              >
                <Trash2 size={14} />
                Удалить устройство
              </button>
            </>
          )}
        </div>
      )}

      {/* Right-click context menu for any cabinet / unit in Datacenter Hall */}
      {dcContextMenu && ctxDcRack && !readOnly && (
        <div
          className="device-context-menu"
          style={{ left: `${Math.max(8, dcMenuLeft)}px`, top: `${Math.max(8, dcMenuTop)}px` }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="ctx-menu-head">
            <strong>{ctxDcRack.code}</strong>
            <span>{ctxDcRack.rack.name}</span>
          </div>
          <button
            type="button"
            className="ctx-menu-item primary"
            onClick={() => openNoteModal({ kind: 'dc-rack', rackId: ctxDcRack.id })}
          >
            <StickyNote size={14} />
            {ctxDcRack.notes?.trim() ? 'Редактировать заметку' : 'Добавить заметку (стикер)'}
          </button>
          {(!ctxDcRack.unitKind || ctxDcRack.unitKind === 'rack') && (
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                closeDcRackContextMenu();
                enterDcRackEdit(ctxDcRack.id);
              }}
            >
              <Pencil size={14} />
              Редактировать шкаф
            </button>
          )}
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              closeDcRackContextMenu();
              moveDcRackRow(ctxDcRack.id, ctxDcRack.row === 'A' ? 'B' : 'A');
            }}
          >
            <ArrowLeftRight size={14} />
            Перенести в Ряд {ctxDcRack.row === 'A' ? 'B' : 'A'}
          </button>
        </div>
      )}

      {/* Compact Sticky Note Editor Modal */}
      {noteModalTarget && !readOnly && (
        <div className="update-modal-backdrop" onClick={() => openNoteModal(null)}>
          <div className="sticky-note-modal" onClick={(e) => e.stopPropagation()}>
            <div className="update-modal-header">
              <div className="specs-modal-head-left">
                <StickyNote size={17} style={{ color: '#f59e0b' }} />
                <div>
                  <div className="update-modal-title">Заметка / стикер</div>
                  <div className="specs-modal-sub">{noteModalTitle}</div>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => openNoteModal(null)}
                title="Закрыть (Esc)"
              >
                <X size={15} />
              </button>
            </div>

            <div className="sticky-note-modal-body">
              <div className="field">
                <label htmlFor="sticky-note-textarea">Текст стикера (виден в 2D, 3D, ЦОД и HTML)</label>
                <textarea
                  id="sticky-note-textarea"
                  className="text-input sticky-note-textarea"
                  rows={3}
                  autoFocus
                  placeholder="Например: Зарезервировано под СКУД, пароль в KeePass..."
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      handleSaveNote();
                    }
                  }}
                />
              </div>

              <div className="sticky-preset-chips">
                {NOTE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="sticky-preset-chip"
                    onClick={() => setDraftText(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="field">
                <label>Цвет стикера</label>
                <div className="sticky-color-row">
                  {STICKY_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`sticky-color-btn ${draftColor === c.id ? 'active' : ''}`}
                      style={{ '--sticky-hex': c.hex } as React.CSSProperties}
                      onClick={() => setDraftColor(c.id)}
                      title={c.label}
                    >
                      <span className="sticky-color-dot" style={{ backgroundColor: c.hex }} />
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="update-modal-footer">
              {draftText.trim() ? (
                <button
                  type="button"
                  className="tool-btn danger"
                  onClick={handleDeleteNote}
                >
                  <Trash2 size={13} />
                  Удалить
                </button>
              ) : (
                <span className="specs-footer-note">Ctrl+Enter — сохранить</span>
              )}
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => openNoteModal(null)}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="tool-btn primary"
                  onClick={handleSaveNote}
                >
                  Сохранить стикер
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Technical Datasheet / Characteristics Modal */}
      {specsDevice && specsTemplate && (() => {
        const s = specsTemplate.specs;
        const connectedCount = cables.filter(
          (c) =>
            c.fromDeviceId === specsDevice.instanceId ||
            c.toDeviceId === specsDevice.instanceId
        ).length;
        const totalPorts = specsTemplate.ports.length;

        const rows: { label: string; value?: string }[] = [
          { label: 'Производитель', value: s?.manufacturer ?? specsTemplate.vendor },
          { label: 'Модель / Артикул', value: s?.modelCode ?? specsTemplate.shortName },
          {
            label: 'Форм-фактор',
            value:
              s?.formFactorText ??
              (specsTemplate.formFactor === 'shelf'
                ? 'Настольный (на полку 1U)'
                : `19" ${specsTemplate.uHeight}U`),
          },
          { label: 'Уровень коммутации', value: s?.layer ?? specsTemplate.networkLayer },
          {
            label: 'Интерфейсы и порты',
            value: s?.portsSummary ?? `${totalPorts} портов`,
          },
          { label: 'Коммутационная матрица', value: s?.switchingCapacity },
          { label: 'Скорость пересылки', value: s?.forwardingRate },
          { label: 'Стандарт PoE', value: s?.poeStandard },
          { label: 'Бюджет PoE', value: s?.poeBudget },
          { label: 'Процессор / Память', value: s?.cpuRam },
          { label: 'Электропитание', value: s?.powerSupply ?? 'AC 220 В' },
          { label: 'Макс. энергопотребление', value: s?.maxPowerW ?? `${specsTemplate.powerW} Вт` },
          {
            label: 'Габариты (Ш × Г × В)',
            value: s?.dimensionsMm ?? `442 × ${specsTemplate.depthMm} × ${Math.round(specsTemplate.uHeight * 44.45)} мм`,
          },
          { label: 'Масса', value: s?.weightText ?? `${specsTemplate.weightKg} кг` },
          { label: 'Охлаждение', value: s?.cooling },
          { label: 'Рабочая температура', value: s?.operatingTemp },
        ].filter((r) => Boolean(r.value));

        return (
          <div className="update-modal-backdrop" onClick={() => openDeviceSpecs(null)}>
            <div className="specs-modal" onClick={(e) => e.stopPropagation()}>
              <div className="update-modal-header">
                <div className="specs-modal-head-left">
                  <DeviceThumbnail template={specsTemplate} />
                  <div>
                    <div className="update-modal-title">{specsTemplate.name}</div>
                    <div className="specs-modal-sub">
                      Маркировка: <strong>{specsDevice.label}</strong> ·{' '}
                      {specsDevice.shelfId
                        ? `На полке (${specsDevice.startUnit}U)`
                        : `${specsDevice.startUnit}U (${specsDevice.mountSide === 'front' ? 'Фронт' : 'Тыл'})`}{' '}
                      · Занято портов: {connectedCount} / {totalPorts}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => openDeviceSpecs(null)}
                  title="Закрыть (Esc)"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="specs-modal-body">
                <p className="specs-desc">{specsTemplate.description}</p>

                <table className="specs-table">
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <th>{r.label}</th>
                        <td>{r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {s?.features && s.features.length > 0 && (
                  <div className="specs-features">
                    <div className="specs-features-title">Ключевые особенности</div>
                    <div className="specs-features-tags">
                      {s.features.map((f) => (
                        <span key={f} className="specs-feature-chip">
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="update-modal-footer">
                <span className="specs-footer-note">
                  Данные соответствуют официальным спецификациям производителя
                </span>
                <button
                  type="button"
                  className="tool-btn primary"
                  onClick={() => openDeviceSpecs(null)}
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
};
