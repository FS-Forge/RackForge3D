import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BatteryCharging,
  Cable,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { runProjectAudit } from '../utils/audit';

interface ProjectAuditModalProps {
  open: boolean;
  onClose: () => void;
}

type AuditTab = 'findings' | 'power' | 'procurement';

export const ProjectAuditModal: React.FC<ProjectAuditModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<AuditTab>('findings');
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const readOnly = useRackStore((s) => s.readOnly);
  const selectDevice = useRackStore((s) => s.selectDevice);
  const autoArrangeRack = useRackStore((s) => s.autoArrangeRack);
  const setToast = useRackStore((s) => s.setToast);

  const report = useMemo(() => {
    if (!open) return null;
    return runProjectAudit(rack, devices, cables, incomingLines);
  }, [open, rack, devices, cables, incomingLines]);

  if (!open || !report) return null;

  const handleFocusDevice = (deviceId?: string) => {
    if (!deviceId) return;
    selectDevice(deviceId);
    onClose();
    setToast('Проблемное устройство выделено в стойке');
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card audit-modal-card"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            {report.status === 'error' ? (
              <ShieldAlert size={18} style={{ color: '#ef4444' }} />
            ) : report.status === 'warning' ? (
              <AlertTriangle size={18} style={{ color: '#f59e0b' }} />
            ) : (
              <ShieldCheck size={18} style={{ color: '#10b981' }} />
            )}
            <h2>Инженерный аудит проекта</h2>
            <span className={`audit-score-pill ${report.status}`}>
              Оценка: {report.score}/100
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="audit-kpi-strip">
          <div className="audit-kpi-box">
            <span>Ошибки</span>
            <strong style={{ color: report.errorCount > 0 ? '#ef4444' : '#10b981' }}>
              {report.errorCount}
            </strong>
          </div>
          <div className="audit-kpi-box">
            <span>Предупреждения</span>
            <strong style={{ color: report.warningCount > 0 ? '#f59e0b' : 'var(--text)' }}>
              {report.warningCount}
            </strong>
          </div>
          <div className="audit-kpi-box">
            <span>Вводной автомат</span>
            <strong>{report.inputFeed.breakerLabel.split(' ')[1] ?? report.inputFeed.breakerLabel}</strong>
          </div>
          <div className="audit-kpi-box">
            <span>Автономия ИБП</span>
            <strong>
              {report.ups.estimatedMinutes !== null
                ? `~${report.ups.estimatedMinutes} мин`
                : 'Нет ИБП'}
            </strong>
          </div>
          <div className="audit-kpi-box">
            <span>Центр тяжести</span>
            <strong>{report.centerOfGravityPct}% высоты</strong>
          </div>
        </div>

        {/* Tabs */}
        <div className="audit-tabs">
          <button
            type="button"
            className={`audit-tab-btn ${tab === 'findings' ? 'active' : ''}`}
            onClick={() => setTab('findings')}
          >
            <ShieldAlert size={14} />
            Проверки ({report.findings.length})
          </button>
          <button
            type="button"
            className={`audit-tab-btn ${tab === 'power' ? 'active' : ''}`}
            onClick={() => setTab('power')}
          >
            <BatteryCharging size={14} />
            ИБП и нагрузка PDU
          </button>
          <button
            type="button"
            className={`audit-tab-btn ${tab === 'procurement' ? 'active' : ''}`}
            onClick={() => setTab('procurement')}
          >
            <Cable size={14} />
            Патч-корды и крепёж M6
          </button>
        </div>

        <div className="modal-body audit-body">
          {tab === 'findings' && (
            <div className="audit-findings-list">
              {!readOnly && report.layoutAdvisor.canImprove && (
                <div className="audit-advisor-banner">
                  <div>
                    <strong>Советник размещения</strong>
                    <p>Можно улучшить компоновку: {report.layoutAdvisor.reasons.join('; ')}.</p>
                  </div>
                  <button
                    type="button"
                    className="tool-btn primary"
                    onClick={() => autoArrangeRack()}
                  >
                    <Sparkles size={14} />
                    Автокомпоновка шкафа
                  </button>
                </div>
              )}
              {report.findings.length === 0 ? (
                <div className="audit-all-ok">
                  <CheckCircle2 size={28} />
                  <div>
                    <strong>Замечаний не обнаружено</strong>
                    <p>
                      Питание, резервирование A+B, нагрузка PDU, центр тяжести и комплектация шкафа
                      в пределах инженерных норм.
                    </p>
                  </div>
                </div>
              ) : (
                report.findings.map((item) => (
                  <div key={item.id} className={`audit-finding-card ${item.severity}`}>
                    <div className="audit-finding-icon">
                      {item.severity === 'error' ? (
                        <ShieldAlert size={16} />
                      ) : item.severity === 'warning' ? (
                        <AlertTriangle size={16} />
                      ) : (
                        <Info size={16} />
                      )}
                    </div>
                    <div className="audit-finding-content">
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                    </div>
                    {item.deviceId && (
                      <button
                        type="button"
                        className="cam-btn"
                        onClick={() => handleFocusDevice(item.deviceId)}
                      >
                        Показать
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'power' && (
            <div className="audit-power-section">
              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Zap size={15} />
                  <h3>Ввод питания шкафа (автомат и сечение кабеля по ПУЭ)</h3>
                </div>
                <div className="audit-kv-grid">
                  <div>
                    <span>Расчётный ток (cos φ = {report.inputFeed.cosPhi})</span>
                    <strong>{report.inputFeed.designCurrentA} А ({report.inputFeed.phaseText})</strong>
                  </div>
                  <div>
                    <span>Рекомендуемый автомат</span>
                    <strong>{report.inputFeed.breakerLabel}</strong>
                  </div>
                  <div>
                    <span>Сечение питающего кабеля</span>
                    <strong>{report.inputFeed.cableLabel}</strong>
                  </div>
                  <div>
                    <span>Полная мощность стойки</span>
                    <strong>{report.totalPowerW} Вт</strong>
                  </div>
                </div>
              </div>

              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <BatteryCharging size={15} />
                  <h3>Калькулятор ИБП (с учётом cos φ) и автономии</h3>
                </div>
                <div className="audit-kv-grid">
                  <div>
                    <span>Установлено ИБП</span>
                    <strong>
                      {report.ups.upsCount > 0
                        ? `${report.ups.upsCount} шт. (${report.ups.upsLabels.join(', ')})`
                        : 'Не установлены'}
                    </strong>
                  </div>
                  <div>
                    <span>Номинал ИБП (cos φ = {report.ups.cosPhi})</span>
                    <strong>
                      {report.ups.upsCount > 0
                        ? `${report.ups.totalRatedVa} ВА / ${report.ups.totalRatedW} Вт`
                        : '—'}
                    </strong>
                  </div>
                  <div>
                    <span>Активная нагрузка стойки</span>
                    <strong>{report.ups.activeLoadW} Вт</strong>
                  </div>
                  <div>
                    <span>Загрузка ИБП / Автономия</span>
                    <strong>
                      {report.ups.upsCount > 0
                        ? `${report.ups.loadPct}% · ~${report.ups.estimatedMinutes ?? '—'} мин (при ~75% тип. нагрузке)`
                        : `Реком. ИБП от ${report.ups.recommendedUpsVa} ВА`}
                    </strong>
                  </div>
                </div>
              </div>

              {report.poeBudgets.length > 0 && (
                <div className="audit-subcard">
                  <div className="audit-subcard-head">
                    <Zap size={15} />
                    <h3>Контроль PoE-бюджета коммутаторов (~12.5 Вт/линия)</h3>
                  </div>
                  <div className="audit-pdu-list">
                    {report.poeBudgets.map((poe) => (
                      <div key={poe.deviceId} className="audit-pdu-row">
                        <div className="audit-pdu-meta">
                          <strong>
                            {poe.label} ({poe.unit}U)
                          </strong>
                          <span>
                            {poe.activePoePorts} лин. · <strong>{poe.estimatedPoeW} Вт</strong> /{' '}
                            {poe.poeBudgetW} Вт ({poe.loadPct}%)
                          </span>
                        </div>
                        <div className="audit-bar-track">
                          <div
                            className={`audit-bar-fill ${poe.status}`}
                            style={{ width: `${Math.min(100, poe.loadPct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Zap size={15} />
                  <h3>Нагрузка по блокам розеток (PDU 16А)</h3>
                </div>
                {report.pduLoads.length === 0 ? (
                  <p className="hint-line">В стойке не установлены блоки розеток PDU.</p>
                ) : (
                  <div className="audit-pdu-list">
                    {report.pduLoads.map((pdu) => (
                      <div key={pdu.deviceId} className="audit-pdu-row">
                        <div className="audit-pdu-meta">
                          <strong>
                            {pdu.label} ({pdu.unit}U)
                          </strong>
                          <span>
                            {pdu.connectedDevicesCount} подкл. · {pdu.loadW} Вт ·{' '}
                            <strong>{pdu.currentA} А</strong> / {pdu.ratedA} А ({pdu.loadPct}%)
                          </span>
                        </div>
                        <div className="audit-bar-track">
                          <div
                            className={`audit-bar-fill ${pdu.status}`}
                            style={{ width: `${Math.min(100, pdu.loadPct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'procurement' && (
            <div className="audit-power-section">
              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Wrench size={15} />
                  <h3>Крепёж 19" (Винт M6×16 + шайба + закладная гайка)</h3>
                </div>
                <div className="audit-kv-grid">
                  <div>
                    <span>Стоечных модулей</span>
                    <strong>{report.mountingHardware.rackDevicesCount} шт.</strong>
                  </div>
                  <div>
                    <span>Точная потребность</span>
                    <strong>{report.mountingHardware.m6SetsRequired} компл.</strong>
                  </div>
                  <div>
                    <span>С монтажным запасом (+10%)</span>
                    <strong>{report.mountingHardware.m6SetsWithSpare} компл.</strong>
                  </div>
                  <div>
                    <span>Упаковок по 50 шт.</span>
                    <strong>{report.mountingHardware.packsOf50} уп.</strong>
                  </div>
                </div>
              </div>

              <div className="audit-subcard">
                <div className="audit-subcard-head">
                  <Cable size={15} />
                  <h3>Заводские патч-корды по стандартным длинам ({report.totalPatchCords} шт.)</h3>
                </div>
                {report.patchCords.length === 0 ? (
                  <p className="hint-line">Кабели пока не проложены.</p>
                ) : (
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th>Тип кабеля</th>
                        <th>Цвет</th>
                        <th>Стандарт. длина</th>
                        <th>Кол-во</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.patchCords.map((row, i) => (
                        <tr key={i}>
                          <td>{row.typeLabel}</td>
                          <td>
                            <span
                              className="cable-dot"
                              style={{
                                backgroundColor: row.color,
                                display: 'inline-block',
                                verticalAlign: 'middle',
                                marginRight: 6,
                              }}
                            />
                            <code>{row.color}</code>
                          </td>
                          <td>
                            <strong>{row.standardLengthM.toFixed(1)} м</strong>
                          </td>
                          <td>
                            <strong>{row.quantity} шт.</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="hint-line" style={{ marginTop: 8 }}>
                  Эта ведомость патч-кордов и крепежа M6 автоматически включается в выгрузку{' '}
                  <strong>BOM / CSV</strong>.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            Шкаф: {rack.name} · {report.totalWeightKg.toFixed(1)} / {report.maxRackLoadKg} кг ·{' '}
            {report.totalPowerW} Вт · {report.inputFeed.breakerLabel}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            {!readOnly && devices.length > 0 && (
              <button
                type="button"
                className="tool-btn"
                onClick={() => autoArrangeRack()}
                title="Оптимизировать расстановку оборудования (ИБП/серверы вниз, коммутация наверх)"
              >
                <Sparkles size={14} />
                Автокомпоновка
              </button>
            )}
            <button type="button" className="tool-btn primary" onClick={onClose}>
              Готово
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
