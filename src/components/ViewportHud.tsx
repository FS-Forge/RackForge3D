import React, { useEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';

export const ViewportHud: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const mode = useRackStore((s) => s.mode);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const statusToast = useRackStore((s) => s.statusToast);

  const setMode = useRackStore((s) => s.setMode);
  const startPlacingDevice = useRackStore((s) => s.startPlacingDevice);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const cancelPendingPort = useRackStore((s) => s.cancelPendingPort);
  const setToast = useRackStore((s) => s.setToast);

  useEffect(() => {
    if (!statusToast) return;
    const timer = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(timer);
  }, [statusToast, setToast]);

  const stats = useMemo(() => {
    let usedU = 0;
    let totalW = 0;
    let totalKg = 0;
    for (const dev of devices) {
      const tpl = resolveDeviceTemplate(dev);
      if (!tpl) continue;
      if (!dev.shelfId) usedU += tpl.uHeight;
      totalW += tpl.powerW;
      totalKg += tpl.weightKg;
    }
    return { usedU, totalW, totalKg };
  }, [devices]);

  const placingTemplate = placingTemplateId ? DEVICE_CATALOG_MAP[placingTemplateId] : null;
  const movingDevice = movingDeviceId
    ? devices.find((d) => d.instanceId === movingDeviceId) ?? null
    : null;

  const pendingLabel = useMemo(() => {
    if (!pendingPort) return null;
    const dev = devices.find((d) => d.instanceId === pendingPort.deviceId);
    const tpl = dev ? resolveDeviceTemplate(dev) : null;
    const port = tpl?.ports.find((p) => p.id === pendingPort.portId);
    return dev && port ? `${dev.label} / ${port.label}` : null;
  }, [pendingPort, devices]);

  return (
    <div className="viewport-hud">
      {/* Top-center active workflow banner */}
      {placingTemplate && (
        <div className="action-banner build">
          <span>
            {placingTemplate.formFactor === 'shelf' ? (
              <>
                Установка на полку: <strong>{placingTemplate.name}</strong> — наведите и кликните в любую точку на полке 1U
              </>
            ) : (
              <>
                Установка: <strong>{placingTemplate.name}</strong> ({placingTemplate.uHeight}U) — наведите на нужный юнит и кликните
              </>
            )}
          </span>
          <button type="button" onClick={() => startPlacingDevice(null)}>
            <X size={14} />
            Отмена
          </button>
        </div>
      )}

      {movingDevice && (
        <div className="action-banner cable">
          <span>
            {movingDevice.shelfId ? (
              <>
                Перемещение <strong>{movingDevice.label}</strong> — наведите и кликните в любую свободную точку на полке
              </>
            ) : (
              <>
                Перемещение <strong>{movingDevice.label}</strong> — наведите на нужный юнит на стойке и кликните
              </>
            )}
          </span>
          <button type="button" onClick={() => startMovingDevice(null)}>
            <X size={14} />
            Отмена
          </button>
        </div>
      )}

      {pendingLabel && (
        <div className="action-banner cable">
          <span>
            Кабель от <strong>{pendingLabel}</strong> — кликните по подсвеченному совместимому порту Б
          </span>
          <button type="button" onClick={cancelPendingPort}>
            <X size={14} />
            Отмена
          </button>
        </div>
      )}

      {mode === 'cable' && !pendingLabel && !placingTemplate && (
        <div className="action-banner cable">
          <span>
            <strong>Режим трассировки (X-Ray)</strong> — двери скрыты, корпуса полупрозрачны. Клик по порту А → порт Б
          </span>
          <button type="button" onClick={() => setMode('build')}>
            Выйти в сборку
          </button>
        </div>
      )}

      {/* Toast message */}
      {statusToast && <div className="toast-pill">{statusToast}</div>}

      {/* Bottom controls hint */}
      <div className="hud-bottom-left">
        ЛКМ — вращение / 2×ЛКМ — переместить / ПКМ — панорама / Колесо — зум / Esc — отмена
      </div>

      {/* Bottom-right telemetry strip */}
      <div className="hud-telemetry">
        <div className="tele-item">
          <span>Юниты</span>
          <strong>
            {stats.usedU} / {rack.units}U
          </strong>
        </div>
        <div className="tele-item">
          <span>Нагрузка</span>
          <strong>{stats.totalW} Вт</strong>
        </div>
        <div className="tele-item">
          <span>Вес</span>
          <strong>{stats.totalKg.toFixed(1)} кг</strong>
        </div>
        <div className="tele-item">
          <span>Кабели</span>
          <strong>{cables.length}</strong>
        </div>
      </div>
    </div>
  );
};
