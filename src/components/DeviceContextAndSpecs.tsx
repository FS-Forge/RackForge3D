import React, { useEffect } from 'react';
import {
  FileText,
  FlipHorizontal2,
  Move,
  Trash2,
  X,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { DeviceThumbnail } from './DeviceThumbnail';

export const DeviceContextAndSpecs: React.FC = () => {
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const readOnly = useRackStore((s) => s.readOnly);
  const contextMenu = useRackStore((s) => s.contextMenu);
  const specsDeviceId = useRackStore((s) => s.specsDeviceId);

  const closeDeviceContextMenu = useRackStore((s) => s.closeDeviceContextMenu);
  const openDeviceSpecs = useRackStore((s) => s.openDeviceSpecs);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const flipDeviceMountSide = useRackStore((s) => s.flipDeviceMountSide);
  const removeDevice = useRackStore((s) => s.removeDevice);

  useEffect(() => {
    if (!contextMenu) return;
    const onClose = () => closeDeviceContextMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDeviceContextMenu();
    };
    window.addEventListener('mousedown', onClose);
    window.addEventListener('wheel', onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu, closeDeviceContextMenu]);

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

  const specsDevice = specsDeviceId
    ? devices.find((d) => d.instanceId === specsDeviceId) ?? null
    : null;
  const specsTemplate = specsDevice ? resolveDeviceTemplate(specsDevice) : null;

  const menuLeft = contextMenu
    ? Math.min(contextMenu.x, window.innerWidth - 236)
    : 0;
  const menuTop = contextMenu
    ? Math.min(contextMenu.y, window.innerHeight - 196)
    : 0;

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
