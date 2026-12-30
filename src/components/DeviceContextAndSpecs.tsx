import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Box,
  Cable,
  ClipboardPaste,
  Copy,
  FileText,
  FlipHorizontal2,
  Layers,
  Move,
  PanelRightOpen,
  Pencil,
  RotateCw,
  StickyNote,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { getHotkeyLabel, useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import { StickyNoteColor } from '../types/rack';
import { CascadeContextMenu, type ContextMenuNode } from './CascadeContextMenu';
import { DeviceThumbnail } from './DeviceThumbnail';
import {
  buildOpenSettingsAction,
  buildWorkspacePanelsSubmenu,
  useDockLayoutStore,
} from './DockWorkspaceLayout';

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
  const duplicateDeviceSmart = useRackStore((s) => s.duplicateDeviceSmart);
  const disconnectDeviceCables = useRackStore((s) => s.disconnectDeviceCables);
  const setDeviceSurface = useRackStore((s) => s.setDeviceSurface);
  const selectDevice = useRackStore((s) => s.selectDevice);
  const removeDevice = useRackStore((s) => s.removeDevice);
  const enterDcRackEdit = useRackStore((s) => s.enterDcRackEdit);
  const addDcRack = useRackStore((s) => s.addDcRack);
  const removeDcRack = useRackStore((s) => s.removeDcRack);
  const moveDcRackRow = useRackStore((s) => s.moveDcRackRow);
  const setToast = useRackStore((s) => s.setToast);

  const rackClipboardDeviceIds = useWorkspacePrefsStore((s) => s.rackClipboardDeviceIds);
  const dcClipboardRackId = useWorkspacePrefsStore((s) => s.dcClipboardRackId);
  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);
  const setRackClipboard = useWorkspacePrefsStore((s) => s.setRackClipboard);
  const setDcClipboard = useWorkspacePrefsStore((s) => s.setDcClipboard);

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
      {/* Cascade Right-Click Context Menu for any 2D / 3D device */}
      {contextMenu && ctxDevice && ctxTemplate && (() => {
        const isTower =
          ctxTemplate.formFactor === 'tower' || ctxDevice.surface === 'floor-side';
        const isFreeSurface =
          !isTower &&
          (Boolean(ctxDevice.shelfId) ||
            (ctxDevice.surface !== undefined && ctxDevice.surface !== 'rack'));
        const curSurface = isTower
          ? 'floor-side'
          : ctxDevice.surface ?? (ctxDevice.shelfId ? 'shelf' : 'rack');
        const devCableCount = cables.filter(
          (c) => c.fromDeviceId === ctxDevice.instanceId || c.toDeviceId === ctxDevice.instanceId
        ).length;
        const shelves = devices.filter(
          (d) => resolveDeviceTemplate(d)?.visualStyle === 'shelf'
        );
        const canChangeSurface =
          !isTower &&
          ctxTemplate.visualStyle !== 'blank' &&
          ctxTemplate.visualStyle !== 'shelf';

        const devItems: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            onClick: () => {
              setRackClipboard([ctxDevice.instanceId]);
              setToast(`Скопировано: ${ctxDevice.label}`);
            },
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label:
              rackClipboardDeviceIds.length > 1
                ? `Вставить (${rackClipboardDeviceIds.length})`
                : 'Вставить',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: readOnly || rackClipboardDeviceIds.length === 0,
            onClick: () => {
              let okCount = 0;
              for (const id of rackClipboardDeviceIds) {
                if (duplicateDeviceSmart(id)) okCount++;
              }
              if (okCount > 1) setToast(`Вставлено устройств: ${okCount}`);
            },
          },
        ];
        if (!readOnly) {
          devItems.push({
            kind: 'action',
            prefId: 'rack.duplicate',
            label: 'Дублировать',
            shortcut: getHotkeyLabel('duplicate', hotkeyOverrides),
            icon: <Copy size={13} />,
            onClick: () => duplicateDeviceSmart(ctxDevice.instanceId),
          });
          if (isFreeSurface) {
            devItems.push({
              kind: 'action',
              prefId: 'rack.rotateOrFlip',
              label: 'Повернуть +90°',
              shortcut: getHotkeyLabel('rotate90', hotkeyOverrides),
              icon: <RotateCw size={13} />,
              onClick: () =>
                setDeviceSurface(ctxDevice.instanceId, curSurface, {
                  shelfId: ctxDevice.shelfId,
                  parentDeviceId: ctxDevice.parentDeviceId,
                  offsetX: ctxDevice.shelfOffsetX ?? 0,
                  offsetZ: ctxDevice.shelfOffsetZ ?? 0.03,
                  rotationYDeg: ((Math.round(ctxDevice.rotationYDeg ?? 0) + 90) % 360 + 360) % 360,
                }),
            });
          } else if (!isTower) {
            devItems.push({
              kind: 'action',
              prefId: 'rack.rotateOrFlip',
              label: `Перевернуть (${ctxDevice.mountSide === 'front' ? 'на тыл' : 'на фронт'})`,
              icon: <FlipHorizontal2 size={13} />,
              onClick: () => flipDeviceMountSide(ctxDevice.instanceId),
            });
          }
          devItems.push(
            {
              kind: 'action',
              prefId: 'rack.move',
              label: 'Переместить',
              icon: <Move size={13} />,
              onClick: () => startMovingDevice(ctxDevice.instanceId),
            },
            {
              kind: 'action',
              prefId: 'rack.delete',
              label: 'Удалить устройство',
              shortcut: getHotkeyLabel('delete', hotkeyOverrides),
              icon: <Trash2 size={13} />,
              variant: 'danger',
              onClick: () => removeDevice(ctxDevice.instanceId),
            },
            { kind: 'separator' }
          );

          if (canChangeSurface) {
            const surfChildren: ContextMenuNode[] = [];
            if (ctxTemplate.formFactor !== 'shelf') {
              surfChildren.push({
                kind: 'action',
                prefId: 'rack.surf.rack',
                label: 'В 19" направляющие',
                checked: curSurface === 'rack',
                onClick: () => setDeviceSurface(ctxDevice.instanceId, 'rack'),
              });
            }
            surfChildren.push(
              {
                kind: 'action',
                prefId: 'rack.surf.roof',
                label: 'На крышу шкафа',
                checked: curSurface === 'rack-roof',
                onClick: () =>
                  setDeviceSurface(ctxDevice.instanceId, 'rack-roof', {
                    offsetX: 0,
                    offsetZ: 0.04,
                  }),
              },
              {
                kind: 'action',
                prefId: 'rack.surf.bottom',
                label: 'На дно шкафа',
                checked: curSurface === 'rack-bottom',
                onClick: () =>
                  setDeviceSurface(ctxDevice.instanceId, 'rack-bottom', {
                    offsetX: 0,
                    offsetZ: 0.04,
                  }),
              }
            );
            if (ctxTemplate.formFactor === 'shelf' && shelves.length > 0) {
              surfChildren.push({
                kind: 'action',
                prefId: 'rack.surf.shelf',
                label: 'На консольную полку',
                checked: curSurface === 'shelf',
                onClick: () =>
                  setDeviceSurface(ctxDevice.instanceId, 'shelf', {
                    shelfId: ctxDevice.shelfId ?? shelves[0].instanceId,
                  }),
              });
            }
            devItems.push({
              kind: 'submenu',
              id: 'rack-surface',
              prefId: 'group.rack.surface',
              label: 'Поверхность',
              icon: <Layers size={13} />,
              children: surfChildren,
            });
          }
        }

        const passportChildren: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'rack.specs',
            label: 'Характеристики (ТТХ)',
            icon: <FileText size={13} />,
            variant: 'primary',
            onClick: () => openDeviceSpecs(ctxDevice.instanceId),
          },
        ];
        if (!readOnly) {
          passportChildren.push(
            {
              kind: 'action',
              prefId: 'rack.note',
              label: ctxDevice.notes?.trim() ? 'Редактировать заметку' : 'Добавить заметку (стикер)',
              icon: <StickyNote size={13} />,
              onClick: () => openNoteModal({ kind: 'device', deviceId: ctxDevice.instanceId }),
            },
            {
              kind: 'action',
              prefId: 'rack.disconnectCables',
              label: `Отключить все кабели (${devCableCount})`,
              icon: <Unplug size={13} />,
              disabled: devCableCount === 0,
              onClick: () => disconnectDeviceCables(ctxDevice.instanceId),
            }
          );
        }
        passportChildren.push({
          kind: 'action',
          prefId: 'rack.openInspector',
          label: 'Показать в Инспекторе',
          icon: <PanelRightOpen size={13} />,
          onClick: () => {
            selectDevice(ctxDevice.instanceId);
            useDockLayoutStore.getState().activatePanel('rack', 'rack-inspector');
          },
        });

        devItems.push(
          {
            kind: 'submenu',
            id: 'rack-passport',
            prefId: 'group.rack.passport',
            label: 'Кабели и паспорт',
            icon: <Cable size={13} />,
            children: passportChildren,
          },
          buildWorkspacePanelsSubmenu('rack'),
          { kind: 'separator' },
          buildOpenSettingsAction('rack')
        );

        return (
          <CascadeContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            header={{ title: ctxDevice.label, subtitle: ctxTemplate.shortName }}
            items={devItems}
            onClose={closeDeviceContextMenu}
          />
        );
      })()}

      {/* Cascade Right-Click Context Menu for any cabinet / unit in Datacenter Hall */}
      {dcContextMenu && ctxDcRack && !readOnly && (() => {
        const isRackUnit = !ctxDcRack.unitKind || ctxDcRack.unitKind === 'rack';
        const dcItems: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать шкаф',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            disabled: !isRackUnit,
            onClick: () => {
              setDcClipboard(ctxDcRack.id);
              setToast(`Скопирован шкаф: ${ctxDcRack.code}`);
            },
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label: 'Вставить шкаф в ряд',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: !dcClipboardRackId,
            onClick: () => {
              if (dcClipboardRackId) addDcRack(ctxDcRack.row, dcClipboardRackId);
            },
          },
          { kind: 'separator' },
        ];
        if (isRackUnit) {
          dcItems.push(
            {
              kind: 'action',
              prefId: 'dc.editRack',
              label: 'Редактировать шкаф',
              icon: <Pencil size={13} />,
              variant: 'primary',
              onClick: () => enterDcRackEdit(ctxDcRack.id),
            },
            {
              kind: 'action',
              prefId: 'dc.duplicateRack',
              label: 'Дублировать шкаф в ряд',
              icon: <Copy size={13} />,
              onClick: () => addDcRack(ctxDcRack.row, ctxDcRack.id),
            }
          );
        }
        dcItems.push(
          {
            kind: 'action',
            prefId: 'dc.deleteRack',
            label: 'Удалить из зала',
            icon: <Trash2 size={13} />,
            variant: 'danger',
            disabled: dcRacks.length <= 1,
            onClick: () => removeDcRack(ctxDcRack.id),
          },
          { kind: 'separator' },
          {
            kind: 'submenu',
            id: 'dc-actions',
            prefId: 'group.dc.actions',
            label: 'Действия со шкафом',
            icon: <Box size={13} />,
            children: [
              {
                kind: 'action',
                prefId: 'dc.note',
                label: ctxDcRack.notes?.trim() ? 'Редактировать заметку' : 'Добавить заметку (стикер)',
                icon: <StickyNote size={13} />,
                onClick: () => openNoteModal({ kind: 'dc-rack', rackId: ctxDcRack.id }),
              },
              {
                kind: 'action',
                prefId: 'dc.moveRow',
                label: `Перенести в Ряд ${ctxDcRack.row === 'A' ? 'B' : 'A'}`,
                icon: <ArrowLeftRight size={13} />,
                onClick: () => moveDcRackRow(ctxDcRack.id, ctxDcRack.row === 'A' ? 'B' : 'A'),
              },
            ],
          },
          buildWorkspacePanelsSubmenu('datacenter'),
          { kind: 'separator' },
          buildOpenSettingsAction('datacenter')
        );

        return (
          <CascadeContextMenu
            x={dcContextMenu.x}
            y={dcContextMenu.y}
            header={{ title: ctxDcRack.code, subtitle: ctxDcRack.rack.name }}
            items={dcItems}
            onClose={closeDcRackContextMenu}
          />
        );
      })()}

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
