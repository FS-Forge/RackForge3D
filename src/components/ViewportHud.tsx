import React, { useEffect, useMemo, useState } from 'react';
import { Fan, Flame, Sparkles, X } from 'lucide-react';
import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import { buildViewportMouseHint, useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import { CameraPreset } from '../types/rack';
import { computeRackStats } from '../utils/geometry';
import { computeRackThermalAnalysis } from '../utils/thermal';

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
  const incomingLines = useRackStore((s) => s.incomingLines);
  const placingTemplateId = useRackStore((s) => s.placingTemplateId);
  const movingDeviceId = useRackStore((s) => s.movingDeviceId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const batchPorts = useRackStore((s) => s.batchPorts);
  const batchTargetPorts = useRackStore((s) => s.batchTargetPorts);
  const statusToast = useRackStore((s) => s.statusToast);
  const cameraPreset = useRackStore((s) => s.cameraPreset);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const ambientTempC = useRackStore((s) => s.ambientTempC);
  const roofFansEnabled = useRackStore((s) => s.roofFansEnabled);
  const [thermalExpanded, setThermalExpanded] = useState(true);

  const setMode = useRackStore((s) => s.setMode);
  const triggerCamera = useRackStore((s) => s.triggerCamera);
  const startPlacingDevice = useRackStore((s) => s.startPlacingDevice);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const cancelPendingPort = useRackStore((s) => s.cancelPendingPort);
  const commitBatchPorts = useRackStore((s) => s.commitBatchPorts);
  const autoBuildPatchPanelsFromIncoming = useRackStore(
    (s) => s.autoBuildPatchPanelsFromIncoming
  );
  const setToast = useRackStore((s) => s.setToast);
  const setThermalMode = useRackStore((s) => s.setThermalMode);
  const setAmbientTempC = useRackStore((s) => s.setAmbientTempC);
  const setRoofFansEnabled = useRackStore((s) => s.setRoofFansEnabled);

  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);

  const thermalAnalysis = useMemo(() => {
    if (!thermalMode) return null;
    return computeRackThermalAnalysis(rack, devices, ambientTempC, roofFansEnabled);
  }, [thermalMode, rack, devices, ambientTempC, roofFansEnabled]);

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

  const unterminatedIncomingCount = useMemo(
    () => incomingLines.filter((l) => !l.patchPanelId).length,
    [incomingLines]
  );

  return (
    <div className="viewport-hud">
      {/* Top-center active workflow banner */}
      {!readOnly &&
        unterminatedIncomingCount > 0 &&
        !placingTemplate &&
        !movingDevice &&
        !pendingLabel &&
        batchPorts.length === 0 &&
        mode !== 'cable' && (
          <div className="action-banner build">
            <span>
              В косе шкафа: <strong>{unterminatedIncomingCount}</strong> нерасшитых линий с
              2D-плана (всего {incomingLines.length})
            </span>
            <button
              type="button"
              onClick={() => autoBuildPatchPanelsFromIncoming()}
              title="Автоматически установить патч-панели 24p/48p (и ODF) по подсистемам и расшить все кабели"
            >
              <Sparkles size={13} />
              Собрать патч-панели по кабелям
            </button>
          </div>
        )}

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

      {batchPorts.length > 0 ? (
        <div className="action-banner cable">
          <span>
            Группа портов: <strong>{batchPorts.length}</strong>
            {batchTargetPorts.length > 0 ? (
              <>
                {' '}→ выбрано целей: <strong>{batchTargetPorts.length}</strong> (Enter — соединить)
              </>
            ) : (
              <>
                {' '}— <strong>1 клик</strong> по стартовому порту на 2-м устройстве (или Ctrl+клик для точечных целей)
              </>
            )}
          </span>
          {batchTargetPorts.length > 0 && (
            <button type="button" onClick={() => commitBatchPorts()}>
              Соединить ({Math.min(batchPorts.length, batchTargetPorts.length)})
            </button>
          )}
          <button type="button" onClick={cancelPendingPort}>
            <X size={14} />
            Отмена
          </button>
        </div>
      ) : pendingLabel ? (
        <div className="action-banner cable">
          <span>
            Кабель от <strong>{pendingLabel}</strong> — кликните по порту Б (или Shift+клик для группы)
          </span>
          <button type="button" onClick={cancelPendingPort}>
            <X size={14} />
            Отмена
          </button>
        </div>
      ) : null}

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

      {/* Thermal Heatmap Floating HUD + Scale Legend */}
      {thermalMode && thermalAnalysis && (
        <div className="thermal-hud-panel">
          <div className="thermal-hud-head">
            <div className="thermal-hud-title">
              <Flame size={15} />
              <span>3D-теплокарта</span>
              <span className={`thermal-status-pill ${thermalAnalysis.status}`}>
                {thermalAnalysis.status === 'critical'
                  ? 'Перегрев'
                  : thermalAnalysis.status === 'warning'
                    ? 'Внимание'
                    : 'Норма'}
              </span>
            </div>
            <div className="thermal-hud-actions">
              <button
                type="button"
                className="thermal-mini-btn"
                onClick={() => setThermalExpanded((v) => !v)}
              >
                {thermalExpanded ? 'Свернуть' : 'Детали'}
              </button>
              <button
                type="button"
                className="thermal-mini-btn"
                onClick={() => setThermalMode(false)}
                title="Закрыть теплокарту"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          <div className="thermal-kpi-grid">
            <div className="thermal-kpi">
              <span>T макс ({thermalAnalysis.hotspotUnit}U)</span>
              <strong className={`thermal-val-${thermalAnalysis.status}`}>
                {thermalAnalysis.tMaxC.toFixed(1)} °C
              </strong>
            </div>
            <div className="thermal-kpi">
              <span>T средняя</span>
              <strong>{thermalAnalysis.tAvgC.toFixed(1)} °C</strong>
            </div>
            <div className="thermal-kpi">
              <span>Тепловыделение</span>
              <strong>
                {thermalAnalysis.heatKw} кВт{' '}
                <span style={{ whiteSpace: 'nowrap' }}>
                  ({thermalAnalysis.heatBtuH.toLocaleString('ru-RU')} БТЕ/ч)
                </span>
              </strong>
            </div>
            <div className="thermal-kpi">
              <span>Треб. расход воздуха</span>
              <strong>{thermalAnalysis.requiredAirflowM3h} м³/ч</strong>
            </div>
          </div>

          {thermalExpanded && (
            <>
              <div className="thermal-controls">
                <label className="thermal-slider-row">
                  <span>В помещении: <strong>{ambientTempC}°C</strong></span>
                  <input
                    type="range"
                    min={15}
                    max={35}
                    step={1}
                    value={ambientTempC}
                    onChange={(e) => setAmbientTempC(Number(e.target.value))}
                  />
                </label>

                {(rack.structure === 'cabinet' || rack.structure === 'wall-cabinet') && (
                  <button
                    type="button"
                    className={`thermal-fan-btn ${roofFansEnabled ? 'active' : ''}`}
                    onClick={() => setRoofFansEnabled(!roofFansEnabled)}
                  >
                    <Fan size={13} />
                    Крышные вентиляторы: {roofFansEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                )}
              </div>

              <div className="thermal-scale-wrap">
                <div className="thermal-scale-bar" />
                <div className="thermal-scale-labels">
                  <span>20°C</span>
                  <span>30°C</span>
                  <span>40°C</span>
                  <span>50°C</span>
                  <span>62°C+</span>
                </div>
              </div>

              <div className="thermal-recs">
                {thermalAnalysis.recommendations.slice(0, 3).map((rec, i) => (
                  <div key={i} className={`thermal-rec-item ${rec.severity}`}>
                    {rec.text}
                  </div>
                ))}
              </div>
            </>
          )}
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
          ? `Просмотр · ${buildViewportMouseHint('3d-rack', mouseConfig, hotkeyOverrides)}`
          : buildViewportMouseHint('3d-rack', mouseConfig, hotkeyOverrides)}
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
