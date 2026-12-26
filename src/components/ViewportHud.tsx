import React, { useEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { CameraPreset } from '../types/rack';
import { computeRackStats } from '../utils/geometry';

const VIEW_GIZMO_BUTTONS: {
  id: CameraPreset;
  label: string;
  renderIcon: () => React.ReactNode;
}[] = [
  {
    id: 'iso',
    label: 'Изометрия',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <path
          d="M10 2.5L17 6.5V13.5L10 17.5L3 13.5V6.5L10 2.5Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M3 6.5L10 10.5L17 6.5M10 10.5V17.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    id: 'front',
    label: 'Спереди (Front)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <rect
          x="4.5"
          y="3"
          width="11"
          height="14"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <line x1="7" y1="6.5" x2="13" y2="6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="7" y1="10" x2="13" y2="10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="7" y1="13.5" x2="11" y2="13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'rear',
    label: 'Сзади (Rear)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <rect
          x="4.5"
          y="3"
          width="11"
          height="14"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="2.6 1.8"
        />
        <circle cx="10" cy="7.5" r="1.5" fill="currentColor" />
        <rect x="7.5" y="11.5" width="5" height="2.8" rx="0.6" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    id: 'side',
    label: 'Сбоку (Side)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <rect
          x="3.5"
          y="3"
          width="13"
          height="14"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <line x1="7" y1="3.5" x2="7" y2="16.5" stroke="currentColor" strokeWidth="1.4" />
        <line x1="13" y1="3.5" x2="13" y2="16.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" />
      </svg>
    ),
  },
];

export const ViewportHud: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const mode = useRackStore((s) => s.mode);
  const readOnly = useRackStore((s) => s.readOnly);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const statusToast = useRackStore((s) => s.statusToast);
  const cameraPreset = useRackStore((s) => s.cameraPreset);

  const setMode = useRackStore((s) => s.setMode);
  const triggerCamera = useRackStore((s) => s.triggerCamera);
  const startPlacingDevice = useRackStore((s) => s.startPlacingDevice);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const cancelPendingPort = useRackStore((s) => s.cancelPendingPort);
  const setToast = useRackStore((s) => s.setToast);

  useEffect(() => {
    if (!statusToast) return;
    const timer = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(timer);
  }, [statusToast, setToast]);

  const stats = useMemo(
    () => computeRackStats(devices, resolveDeviceTemplate),
    [devices]
  );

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
            {readOnly ? (
              <>
                <strong>Режим трассировки (X-Ray)</strong> — двери скрыты, корпуса полупрозрачны. Клик по кабелю или порту покажет маршрут и длину
              </>
            ) : (
              <>
                <strong>Режим трассировки (X-Ray)</strong> — двери скрыты, корпуса полупрозрачны. Клик по порту А → порт Б
              </>
            )}
          </span>
          <button type="button" onClick={() => setMode('build')}>
            {readOnly ? 'Обычный 3D-вид' : 'Выйти в сборку'}
          </button>
        </div>
      )}

      {/* Blender-style circular camera view buttons under the 3D orientation gizmo */}
      <div className="viewport-gizmo-views" aria-label="Переключение видов камеры">
        {VIEW_GIZMO_BUTTONS.map((btn) => (
          <button
            key={btn.id}
            type="button"
            className={`gizmo-view-btn ${cameraPreset === btn.id ? 'active' : ''}`}
            onClick={() => triggerCamera(btn.id)}
            title={btn.label}
            aria-label={btn.label}
          >
            {btn.renderIcon()}
            <span className="gizmo-view-tooltip">{btn.label}</span>
          </button>
        ))}
      </div>

      {/* Toast message */}
      {statusToast && <div className="toast-pill">{statusToast}</div>}

      {/* Bottom controls hint */}
      <div className="hud-bottom-left">
        {readOnly
          ? 'ЛКМ — вращение / Клик — паспорт и подключения / ПКМ — панорама или меню ТТХ / Колесо — зум к курсору'
          : 'ЛКМ — вращение / 2×ЛКМ — переместить / ПКМ — панорама или меню / Колесо — зум / Esc — отмена'}
      </div>

      {/* Bottom-right telemetry strip */}
      <div className="hud-telemetry">
        <div className="tele-item">
          <span>Фронт</span>
          <strong>
            {stats.frontUsedU} / {rack.units}U
          </strong>
        </div>
        <div className="tele-item">
          <span>Тыл</span>
          <strong>
            {stats.rearUsedU} / {rack.units}U
          </strong>
        </div>
        {stats.shelfDeviceCount > 0 && (
          <div className="tele-item">
            <span>На полках</span>
            <strong>{stats.shelfDeviceCount} шт.</strong>
          </div>
        )}
        <div className="tele-item">
          <span>Нагрузка</span>
          <strong>{stats.totalPowerW} Вт</strong>
        </div>
        <div className="tele-item">
          <span>Вес</span>
          <strong>{stats.totalWeightKg.toFixed(1)} кг</strong>
        </div>
        <div className="tele-item">
          <span>Кабели</span>
          <strong>{cables.length}</strong>
        </div>
      </div>
    </div>
  );
};
