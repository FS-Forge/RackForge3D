import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  FileText,
  FlipHorizontal2,
  HardDrive,
  Trash2,
} from 'lucide-react';
import {
  CABLE_COLOR_PRESETS,
  checkPortCompatibility,
  DRIVE_CAPACITY_OPTIONS_GB,
  formatDriveGb,
  getTotalServerStorageGb,
  resolveDeviceTemplate,
} from '../data/catalog';
import { canStackOnHostDevice } from '../store/rackPlacement';
import { useRackStore } from '../store/useRackStore';
import { useWorkspacePrefsStore } from '../store/useWorkspacePrefsStore';
import type { PatchPanelBundleSide } from '../types/rack';
import {
  buildCableCurve,
  estimateCableLengthMeters,
  getDeviceFootprintMeters,
  getPortWorldTransform,
  isDeviceOverDepth,
} from '../utils/geometry';
import {
  isPatchPanelTemplate,
  resolveLiveTrunkLineColor,
  tracePatchPortEndToEnd,
} from '../utils/patchPanelLogic';

export const InspectorPanel: React.FC = () => {
  const [bulkDriveGb, setBulkDriveGb] = useState<number>(4000);
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const incomingLines = useRackStore((s) => s.incomingLines);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);
  const selectedCableId = useRackStore((s) => s.selectedCableId);
  const pendingPort = useRackStore((s) => s.pendingPort);
  const pendingIncomingLineId = useRackStore((s) => s.pendingIncomingLineId);

  const selectDevice = useRackStore((s) => s.selectDevice);
  const openDeviceSpecs = useRackStore((s) => s.openDeviceSpecs);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const moveDevice = useRackStore((s) => s.moveDevice);
  const moveDeviceOnShelf = useRackStore((s) => s.moveDeviceOnShelf);
  const setDeviceSurface = useRackStore((s) => s.setDeviceSurface);
  const updateServerConfig = useRackStore((s) => s.updateServerConfig);
  const setServerDrive = useRackStore((s) => s.setServerDrive);
  const setAllServerDrives = useRackStore((s) => s.setAllServerDrives);
  const flipDeviceMountSide = useRackStore((s) => s.flipDeviceMountSide);
  const renameDevice = useRackStore((s) => s.renameDevice);
  const updateDeviceMeta = useRackStore((s) => s.updateDeviceMeta);
  const removeDevice = useRackStore((s) => s.removeDevice);
  const clickPort = useRackStore((s) => s.clickPort);
  const updateCable = useRackStore((s) => s.updateCable);
  const removeCable = useRackStore((s) => s.removeCable);
  const setPatchPanelBundleSide = useRackStore((s) => s.setPatchPanelBundleSide);
  const autoTerminateIncomingLines = useRackStore((s) => s.autoTerminateIncomingLines);
  const openIncomingLineDialog = useRackStore((s) => s.openIncomingLineDialog);
  const cablePalette = useWorkspacePrefsStore((s) => s.cablePalette);
  const customFloorplanDevices = useWorkspacePrefsStore((s) => s.customFloorplanDevices);

  const selectedDevice = devices.find((d) => d.instanceId === selectedDeviceId) ?? null;
  const selectedTemplate = selectedDevice ? resolveDeviceTemplate(selectedDevice) : null;
  const selectedCable = cables.find((c) => c.id === selectedCableId) ?? null;

  if (selectedDevice && selectedTemplate) {
    const isTower =
      selectedTemplate.formFactor === 'tower' || selectedDevice.surface === 'floor-side';
    const isFreeSurface =
      !isTower &&
      (Boolean(selectedDevice.shelfId) ||
        selectedTemplate.formFactor === 'shelf' ||
        (selectedDevice.surface !== undefined && selectedDevice.surface !== 'rack'));
    const currentSurface = isTower
      ? 'floor-side'
      : selectedDevice.surface ?? (selectedDevice.shelfId ? 'shelf' : 'rack');
    const overDepth =
      !isFreeSurface && !isTower && isDeviceOverDepth(selectedTemplate, rack);
    const shelves = devices.filter(
      (d) => resolveDeviceTemplate(d)?.visualStyle === 'shelf'
    );
    const isDescendantOfSelected = (candidateId: string): boolean => {
      let cur = devices.find((x) => x.instanceId === candidateId);
      const seen = new Set<string>();
      while (cur?.parentDeviceId && !seen.has(cur.instanceId)) {
        if (cur.parentDeviceId === selectedDevice.instanceId) return true;
        seen.add(cur.instanceId);
        cur = devices.find((x) => x.instanceId === cur!.parentDeviceId);
      }
      return false;
    };
    const selFoot = getDeviceFootprintMeters(selectedTemplate, selectedDevice.rotationYDeg ?? 0);
    const stackableHosts = devices.filter((d) => {
      if (d.instanceId === selectedDevice.instanceId || isDescendantOfSelected(d.instanceId)) {
        return false;
      }
      const t = resolveDeviceTemplate(d);
      if (!t) return false;
      if (
        t.formFactor === 'tower' ||
        d.surface === 'floor-side' ||
        t.visualStyle === 'blank' ||
        t.visualStyle === 'organizer' ||
        t.visualStyle === 'shelf'
      ) {
        return false;
      }
      const hostFoot = getDeviceFootprintMeters(t, d.rotationYDeg ?? 0);
      if (hostFoot.effW < selFoot.effW - 0.025 || hostFoot.effD < selFoot.effD - 0.025) {
        return false;
      }
      return canStackOnHostDevice(
        d,
        selFoot.heightM,
        devices,
        rack.units,
        rack.depthMm,
        selectedDevice.instanceId
      );
    });
    const parentShelf = selectedDevice.shelfId
      ? devices.find((d) => d.instanceId === selectedDevice.shelfId) ?? null
      : null;
    const connectedPorts = new Set<string>();
    for (const c of cables) {
      if (c.fromDeviceId === selectedDevice.instanceId) connectedPorts.add(c.fromPortId);
      if (c.toDeviceId === selectedDevice.instanceId) connectedPorts.add(c.toPortId);
    }

    const frontPorts = selectedTemplate.ports.filter((p) => p.face === 'front');
    const rearPorts = selectedTemplate.ports.filter((p) => p.face === 'rear');
    const pendingDev = pendingPort
      ? devices.find((d) => d.instanceId === pendingPort.deviceId)
      : null;
    const pendingKind = pendingDev
      ? resolveDeviceTemplate(pendingDev)?.ports.find((p) => p.id === pendingPort?.portId)?.kind ??
        null
      : null;

    return (
      <aside className="side-panel right-panel">
        <div className="inspector-header">
          <h2>Инспектор устройства</h2>
          <span className="mono-badge">
            {isTower
              ? 'На полу'
              : currentSurface === 'rack-roof'
                ? 'На крыше'
                : currentSurface === 'rack-bottom'
                  ? 'На дне'
                  : currentSurface === 'on-device'
                    ? 'На устр.'
                    : selectedDevice.shelfId
                      ? `Полка ${parentShelf?.startUnit ?? selectedDevice.startUnit}U`
                      : `${selectedDevice.startUnit}U`}
          </span>
        </div>

        <div className="panel-body">
          <div className="device-subtitle">{selectedTemplate.name}</div>

          <button
            type="button"
            className="secondary-btn full"
            onClick={() => openDeviceSpecs(selectedDevice.instanceId)}
          >
            <FileText size={14} />
            Паспорт / Характеристики (ТТХ)
          </button>

          {overDepth && (
            <div className="warning-banner">
              <AlertTriangle size={15} />
              <span>
                Глубина устройства ({selectedTemplate.depthMm} мм) превышает полезную глубину шкафа ({rack.depthMm} мм).
              </span>
            </div>
          )}

          <div className="field">
            <label htmlFor="dev-label">Маркировка на панели</label>
            <input
              id="dev-label"
              type="text"
              className="text-input"
              value={selectedDevice.label}
              onChange={(e) => renameDevice(selectedDevice.instanceId, e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="dev-ip">IP управления (Mgmt / Паспорт)</label>
            <input
              id="dev-ip"
              type="text"
              className="text-input"
              placeholder="напр. 192.168.10.2"
              value={selectedDevice.mgmtIp ?? ''}
              onChange={(e) =>
                updateDeviceMeta(selectedDevice.instanceId, { mgmtIp: e.target.value })
              }
            />
          </div>

          <div className="field">
            <label htmlFor="dev-notes">Заметка / стикер (2D / 3D / HTML)</label>
            <input
              id="dev-notes"
              type="text"
              className="text-input"
              placeholder="напр. Зарезервировано под СКУД"
              value={selectedDevice.notes ?? ''}
              onChange={(e) =>
                updateDeviceMeta(selectedDevice.instanceId, {
                  notes: e.target.value,
                  noteColor: e.target.value.trim()
                    ? selectedDevice.noteColor ?? 'amber'
                    : undefined,
                })
              }
            />
            {selectedDevice.notes?.trim() && (
              <div className="inspector-sticky-colors">
                {(
                  [
                    ['amber', '#f59e0b'],
                    ['sky', '#0ea5e9'],
                    ['emerald', '#10b981'],
                    ['rose', '#f43f5e'],
                    ['violet', '#8b5cf6'],
                  ] as const
                ).map(([cid, hex]) => (
                  <button
                    key={cid}
                    type="button"
                    className={`inspector-sticky-dot ${(selectedDevice.noteColor ?? 'amber') === cid ? 'active' : ''}`}
                    style={{ backgroundColor: hex }}
                    title="Цвет стикера"
                    onClick={() =>
                      updateDeviceMeta(selectedDevice.instanceId, { noteColor: cid })
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {isTower ? (
            <div className="passport-box">
              <div className="passport-box-title">Напольный башенный ИБП (рядом со шкафом)</div>
              <div className="field">
                <label>Сторона установки</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${(selectedDevice.shelfOffsetX ?? 1) < 0 ? 'active' : ''}`}
                    onClick={() =>
                      setDeviceSurface(selectedDevice.instanceId, 'floor-side', {
                        offsetX: -1,
                        offsetZ: selectedDevice.shelfOffsetZ ?? 0.06,
                      })
                    }
                  >
                    Слева от шкафа
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${(selectedDevice.shelfOffsetX ?? 1) >= 0 ? 'active' : ''}`}
                    onClick={() =>
                      setDeviceSurface(selectedDevice.instanceId, 'floor-side', {
                        offsetX: 1,
                        offsetZ: selectedDevice.shelfOffsetZ ?? 0.06,
                      })
                    }
                  >
                    Справа от шкафа
                  </button>
                </div>
              </div>
              <div className="field">
                <div className="field-row">
                  <label>Сдвиг по глубине Z</label>
                  <span className="mono-value">
                    {Math.round((selectedDevice.shelfOffsetZ ?? 0.06) * 1000)} мм
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.15}
                  max={0.35}
                  step={0.01}
                  value={selectedDevice.shelfOffsetZ ?? 0.06}
                  onChange={(e) =>
                    setDeviceSurface(selectedDevice.instanceId, 'floor-side', {
                      offsetX: selectedDevice.shelfOffsetX ?? 1,
                      offsetZ: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>
          ) : isFreeSurface ? (
            <>
              <div className="passport-box">
                <div className="passport-box-title">Место размещения (3D-поверхность)</div>
                <div className="segmented full">
                  {selectedTemplate.formFactor !== 'shelf' && (
                    <button
                      type="button"
                      className={`seg-btn ${currentSurface === 'rack' ? 'active' : ''}`}
                      onClick={() => setDeviceSurface(selectedDevice.instanceId, 'rack')}
                    >
                      В 19&quot;
                    </button>
                  )}
                  {selectedTemplate.formFactor === 'shelf' && shelves.length > 0 && (
                    <button
                      type="button"
                      className={`seg-btn ${currentSurface === 'shelf' ? 'active' : ''}`}
                      onClick={() =>
                        setDeviceSurface(selectedDevice.instanceId, 'shelf', {
                          shelfId: selectedDevice.shelfId ?? shelves[0].instanceId,
                        })
                      }
                    >
                      Полка
                    </button>
                  )}
                  <button
                    type="button"
                    className={`seg-btn ${currentSurface === 'rack-bottom' ? 'active' : ''}`}
                    onClick={() =>
                      setDeviceSurface(selectedDevice.instanceId, 'rack-bottom', {
                        offsetX: selectedDevice.shelfOffsetX ?? 0,
                        offsetZ: 0.04,
                      })
                    }
                  >
                    Дно
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${currentSurface === 'rack-roof' ? 'active' : ''}`}
                    onClick={() =>
                      setDeviceSurface(selectedDevice.instanceId, 'rack-roof', {
                        offsetX: selectedDevice.shelfOffsetX ?? 0,
                        offsetZ: 0.04,
                      })
                    }
                  >
                    Крыша
                  </button>
                  {stackableHosts.length > 0 && (
                    <button
                      type="button"
                      className={`seg-btn ${currentSurface === 'on-device' ? 'active' : ''}`}
                      onClick={() =>
                        setDeviceSurface(selectedDevice.instanceId, 'on-device', {
                          parentDeviceId:
                            selectedDevice.parentDeviceId ?? stackableHosts[0].instanceId,
                          offsetX: selectedDevice.shelfOffsetX ?? 0,
                          offsetZ: 0.02,
                        })
                      }
                    >
                      На устр.
                    </button>
                  )}
                </div>

                {currentSurface === 'on-device' && stackableHosts.length > 0 && (
                  <div className="field">
                    <label htmlFor="host-dev-select">Поставить сверху на устройство</label>
                    <select
                      id="host-dev-select"
                      className="text-input"
                      value={selectedDevice.parentDeviceId ?? stackableHosts[0].instanceId}
                      onChange={(e) =>
                        setDeviceSurface(selectedDevice.instanceId, 'on-device', {
                          parentDeviceId: e.target.value,
                          offsetX: selectedDevice.shelfOffsetX ?? 0,
                          offsetZ: selectedDevice.shelfOffsetZ ?? 0.02,
                        })
                      }
                    >
                      {stackableHosts.map((h) => (
                        <option key={h.instanceId} value={h.instanceId}>
                          {h.surface === 'rack-roof'
                            ? 'Крыша'
                            : h.surface === 'rack-bottom'
                              ? 'Дно'
                              : h.shelfId
                                ? 'Полка'
                                : `${h.startUnit}U`}{' '}
                          — {h.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field" style={{ marginTop: 8 }}>
                  <div className="field-row">
                    <label>Поворот на плоскости (R / ручка в 3D)</label>
                    <span className="mono-value">{Math.round(selectedDevice.rotationYDeg ?? 0)}°</span>
                  </div>
                  <div className="segmented full">
                    {[0, 90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        className={`seg-btn ${Math.round(selectedDevice.rotationYDeg ?? 0) === deg ? 'active' : ''}`}
                        onClick={() =>
                          setDeviceSurface(selectedDevice.instanceId, currentSurface, {
                            shelfId: selectedDevice.shelfId,
                            parentDeviceId: selectedDevice.parentDeviceId,
                            offsetX: selectedDevice.shelfOffsetX ?? 0,
                            offsetZ: selectedDevice.shelfOffsetZ ?? 0.03,
                            rotationYDeg: deg,
                          })
                        }
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Позиция X (влево / вправо)</label>
                  <span className="mono-value">
                    {Math.round((selectedDevice.shelfOffsetX ?? 0) * 1000)} мм
                  </span>
                </div>
                <div className="unit-mover">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      const nx = Math.max(-0.2, (selectedDevice.shelfOffsetX ?? 0) - 0.02);
                      if (currentSurface === 'shelf') {
                        moveDeviceOnShelf(selectedDevice.instanceId, nx, selectedDevice.shelfOffsetZ);
                      } else {
                        setDeviceSurface(selectedDevice.instanceId, currentSurface, {
                          parentDeviceId: selectedDevice.parentDeviceId,
                          offsetX: nx,
                          offsetZ: selectedDevice.shelfOffsetZ ?? 0.03,
                        });
                      }
                    }}
                  >
                    <ArrowLeft size={14} />
                    Влево
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      const nx = Math.min(0.2, (selectedDevice.shelfOffsetX ?? 0) + 0.02);
                      if (currentSurface === 'shelf') {
                        moveDeviceOnShelf(selectedDevice.instanceId, nx, selectedDevice.shelfOffsetZ);
                      } else {
                        setDeviceSurface(selectedDevice.instanceId, currentSurface, {
                          parentDeviceId: selectedDevice.parentDeviceId,
                          offsetX: nx,
                          offsetZ: selectedDevice.shelfOffsetZ ?? 0.03,
                        });
                      }
                    }}
                  >
                    Вправо
                    <ArrowRight size={14} />
                  </button>
                </div>
                <input
                  type="range"
                  min={-0.18}
                  max={0.18}
                  step={0.005}
                  value={selectedDevice.shelfOffsetX ?? 0}
                  onChange={(e) => {
                    const nx = Number(e.target.value);
                    if (currentSurface === 'shelf') {
                      moveDeviceOnShelf(selectedDevice.instanceId, nx, selectedDevice.shelfOffsetZ);
                    } else {
                      setDeviceSurface(selectedDevice.instanceId, currentSurface, {
                        parentDeviceId: selectedDevice.parentDeviceId,
                        offsetX: nx,
                        offsetZ: selectedDevice.shelfOffsetZ ?? 0.03,
                      });
                    }
                  }}
                />
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Глубина Z (ближе / глубже)</label>
                  <span className="mono-value">
                    {Math.round((selectedDevice.shelfOffsetZ ?? 0.012) * 1000)} мм
                  </span>
                </div>
                <input
                  type="range"
                  min={currentSurface === 'rack-roof' ? -0.12 : 0.006}
                  max={
                    currentSurface === 'rack-roof' || currentSurface === 'rack-bottom'
                      ? Math.max(0.08, rack.depthMm / 1000 - 0.16 - selectedTemplate.depthMm / 1000)
                      : Math.max(0.04, 0.35 - selectedTemplate.depthMm / 1000)
                  }
                  step={0.005}
                  value={selectedDevice.shelfOffsetZ ?? 0.012}
                  onChange={(e) => {
                    const nz = Number(e.target.value);
                    if (currentSurface === 'shelf') {
                      moveDeviceOnShelf(
                        selectedDevice.instanceId,
                        selectedDevice.shelfOffsetX ?? 0,
                        nz
                      );
                    } else {
                      setDeviceSurface(selectedDevice.instanceId, currentSurface, {
                        parentDeviceId: selectedDevice.parentDeviceId,
                        offsetX: selectedDevice.shelfOffsetX ?? 0,
                        offsetZ: nz,
                      });
                    }
                  }}
                />
              </div>

              {currentSurface === 'shelf' && (
                <button
                  type="button"
                  className="secondary-btn full"
                  onClick={() => startMovingDevice(selectedDevice.instanceId)}
                >
                  Переместить мышью по полке (2×клик)
                </button>
              )}

              {currentSurface === 'shelf' && shelves.length > 1 && (
                <div className="field">
                  <label htmlFor="shelf-select">Переложить на другую полку</label>
                  <select
                    id="shelf-select"
                    className="text-input"
                    value={selectedDevice.shelfId}
                    onChange={(e) =>
                      moveDeviceOnShelf(selectedDevice.instanceId, 0, 0.012, e.target.value)
                    }
                  >
                    {shelves.map((sh) => (
                      <option key={sh.instanceId} value={sh.instanceId}>
                        {sh.startUnit}U — {sh.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="field">
                <label>Позиция по высоте (юнит)</label>
                <div className="unit-mover">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => moveDevice(selectedDevice.instanceId, selectedDevice.startUnit + 1)}
                  >
                    <ArrowUp size={14} />
                    Выше
                  </button>
                  <span className="mono-value center">
                    {selectedTemplate.uHeight > 1
                      ? `${selectedDevice.startUnit}–${selectedDevice.startUnit + selectedTemplate.uHeight - 1}U`
                      : `${selectedDevice.startUnit}U`}
                  </span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => moveDevice(selectedDevice.instanceId, selectedDevice.startUnit - 1)}
                  >
                    <ArrowDown size={14} />
                    Ниже
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Сторона крепления</label>
                <button
                  type="button"
                  className="secondary-btn full"
                  onClick={() => flipDeviceMountSide(selectedDevice.instanceId)}
                >
                  <FlipHorizontal2 size={14} />
                  {selectedDevice.mountSide === 'front'
                    ? 'Передние направляющие (перевернуть на тыл)'
                    : 'Задние направляющие (перевернуть на фронт)'}
                </button>
              </div>
            </>
          )}

          {/* Configurable 1U-6U Server Builder Section */}
          {selectedTemplate.visualStyle === 'custom-server' && selectedDevice.serverConfig && (
            <div className="server-config-box">
              <div className="server-config-title">
                <HardDrive size={14} />
                <span>Конфигурация сервера</span>
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Высота корпуса (1–6U)</label>
                  <span className="mono-value">{selectedDevice.serverConfig.uHeight}U</span>
                </div>
                <div className="preset-grid">
                  {([1, 2, 3, 4, 5, 6] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      className={`preset-btn ${selectedDevice.serverConfig?.uHeight === u ? 'active' : ''}`}
                      onClick={() => updateServerConfig(selectedDevice.instanceId, { uHeight: u })}
                    >
                      {u}U
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Глубина корпуса</label>
                  <span className="mono-value">{selectedDevice.serverConfig.depthMm} мм</span>
                </div>
                <input
                  type="range"
                  min={450}
                  max={850}
                  step={25}
                  value={selectedDevice.serverConfig.depthMm}
                  onChange={(e) =>
                    updateServerConfig(selectedDevice.instanceId, { depthMm: Number(e.target.value) })
                  }
                />
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Интерфейсы RJ-45 (сзади)</label>
                  <span className="mono-value">{selectedDevice.serverConfig.rj45Count} шт.</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={selectedDevice.serverConfig.rj45Count}
                  onChange={(e) =>
                    updateServerConfig(selectedDevice.instanceId, { rj45Count: Number(e.target.value) })
                  }
                />
              </div>

              <div className="field">
                <label>Блоки питания 220В</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${selectedDevice.serverConfig.psuCount === 1 ? 'active' : ''}`}
                    onClick={() => updateServerConfig(selectedDevice.instanceId, { psuCount: 1 })}
                  >
                    1 БП
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${selectedDevice.serverConfig.psuCount === 2 ? 'active' : ''}`}
                    onClick={() => updateServerConfig(selectedDevice.instanceId, { psuCount: 2 })}
                  >
                    2 БП (резерв)
                  </button>
                </div>
              </div>

              <div className="field">
                <div className="field-row">
                  <label>
                    Дисковые каретки (до {selectedDevice.serverConfig.uHeight * 4})
                  </label>
                  <span className="mono-value">
                    {selectedDevice.serverConfig.bayCount} /{' '}
                    {formatDriveGb(getTotalServerStorageGb(selectedDevice.serverConfig))}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={selectedDevice.serverConfig.uHeight * 4}
                  step={1}
                  value={selectedDevice.serverConfig.bayCount}
                  onChange={(e) =>
                    updateServerConfig(selectedDevice.instanceId, { bayCount: Number(e.target.value) })
                  }
                />
              </div>

              {selectedDevice.serverConfig.bayCount > 0 && (
                <>
                  <div className="bulk-drive-row">
                    <select
                      className="text-input"
                      value={bulkDriveGb}
                      onChange={(e) => setBulkDriveGb(Number(e.target.value))}
                    >
                      {DRIVE_CAPACITY_OPTIONS_GB.map((gb) => (
                        <option key={gb} value={gb}>
                          {formatDriveGb(gb)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setAllServerDrives(selectedDevice.instanceId, bulkDriveGb)}
                    >
                      Ко всем
                    </button>
                  </div>

                  <div className="drive-bays-list">
                    {Array.from({ length: selectedDevice.serverConfig.bayCount }, (_, idx) => {
                      const currentGb = selectedDevice.serverConfig?.drivesGb[idx] ?? 0;
                      return (
                        <div key={`bay-sel-${idx}`} className="drive-bay-row">
                          <span className="drive-bay-num">Отсек {idx + 1}</span>
                          <select
                            className="drive-bay-select"
                            value={currentGb}
                            onChange={(e) =>
                              setServerDrive(selectedDevice.instanceId, idx, Number(e.target.value))
                            }
                          >
                            {DRIVE_CAPACITY_OPTIONS_GB.map((gb) => (
                              <option key={gb} value={gb}>
                                {formatDriveGb(gb)}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="spec-grid">
            <div className="spec-cell">
              <span>{isFreeSurface || isTower ? 'Ширина × Выс.' : 'Высота'}</span>
              <strong>
                {isFreeSurface || isTower
                  ? `${selectedTemplate.widthMm ?? 120}×${selectedTemplate.heightMm ?? 30} мм`
                  : `${selectedTemplate.uHeight}U`}
              </strong>
            </div>
            <div className="spec-cell">
              <span>Глубина</span>
              <strong>{selectedTemplate.depthMm} мм</strong>
            </div>
            <div className="spec-cell">
              <span>Мощность</span>
              <strong>{selectedTemplate.powerW} Вт</strong>
            </div>
            <div className="spec-cell">
              <span>Вес</span>
              <strong>{selectedTemplate.weightKg} кг</strong>
            </div>
          </div>

          {isPatchPanelTemplate(selectedTemplate) && (() => {
            const bundleSide: PatchPanelBundleSide = selectedDevice.patchBundleSide ?? 'split';
            const panelTraces = selectedTemplate.ports.map((p) =>
              tracePatchPortEndToEnd(selectedDevice, p, devices, cables, incomingLines)
            );
            const termCount = panelTraces.filter((t) => Boolean(t.incomingLine)).length;
            const completeCount = panelTraces.filter((t) => t.status === 'complete').length;
            const freeBundleCount = incomingLines.filter((ln) => !ln.patchPanelId).length;
            const activeTraces = panelTraces.filter((t) => t.status !== 'free');
            return (
              <div className="passport-box" style={{ gap: 8 }}>
                <div className="passport-box-title">
                  Сквозная патч-панель (Тыл IDC ↔ Фронт) · {termCount}/{selectedTemplate.ports.length}
                </div>

                {selectedTemplate.visualStyle === 'patch-panel' && (
                  <div className="field">
                    <label>Укладка тыльной косы</label>
                    <div className="segmented full">
                      {(
                        [
                          ['split', '12+12 (Ёлочка)'],
                          ['left', 'Слева'],
                          ['right', 'Справа'],
                        ] as [PatchPanelBundleSide, string][]
                      ).map(([side, lbl]) => (
                        <button
                          key={side}
                          type="button"
                          className={`seg-btn ${bundleSide === side ? 'active' : ''}`}
                          onClick={() => setPatchPanelBundleSide(selectedDevice.instanceId, side)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {freeBundleCount > 0 && (
                  <button
                    type="button"
                    className="secondary-btn full"
                    onClick={() =>
                      autoTerminateIncomingLines({ patchPanelId: selectedDevice.instanceId })
                    }
                  >
                    Расшить косу в эту панель ({freeBundleCount} своб.)
                  </button>
                )}

                {pendingIncomingLineId && (
                  <div className="hint-line" style={{ color: '#f59e0b' }}>
                    Выберите любой свободный порт ниже (или в 3D), чтобы расшить кабель в тыл IDC.
                  </div>
                )}

                {activeTraces.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Сквозных цепей: {completeCount} · Занято портов: {activeTraces.length}
                    </div>
                    {activeTraces.map((tr) => {
                      const liveCol = tr.incomingLine
                        ? resolveLiveTrunkLineColor(
                            tr.incomingLine,
                            cablePalette,
                            customFloorplanDevices
                          )
                        : undefined;
                      return (
                      <div
                        key={`pptr-${tr.patchPortId}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '5px 7px',
                          borderRadius: 6,
                          border: `1px solid ${
                            tr.poeWarning || tr.lengthWarning
                              ? 'rgba(239,68,68,0.5)'
                              : tr.status === 'complete'
                                ? 'rgba(34,197,94,0.35)'
                                : 'var(--border)'
                          }`,
                          background: 'rgba(15,23,42,0.22)',
                          fontSize: 11,
                          cursor: tr.incomingLine ? 'pointer' : 'default',
                        }}
                        onClick={() => {
                          if (tr.incomingLine) openIncomingLineDialog(tr.incomingLine.id);
                        }}
                        title={
                          tr.incomingLine
                            ? 'Клик — перенести кабель на другую патч-панель / распиновка T568B'
                            : undefined
                        }
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="mono-badge">{tr.patchPortLabel}</span>
                            {tr.incomingLine ? (
                              <strong
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <span
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: '50%',
                                    backgroundColor: liveCol,
                                    border: '1px solid rgba(148,163,184,0.55)',
                                    flexShrink: 0,
                                  }}
                                />
                                {tr.incomingLine.label} ({tr.incomingLine.lengthM}м)
                                {tr.incomingLine.splitPairGroupId ? ' [100М]' : ''}
                              </strong>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>Тыл пуст</span>
                            )}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                            {tr.peerDevice
                              ? `Фронт → ${tr.peerDevice.label} (${tr.peerPort?.label ?? '?'})`
                              : 'Фронт: нет патч-корда'}
                            {tr.incomingLine?.room ? ` · ${tr.incomingLine.room}` : ''}
                          </div>
                          {(tr.poeWarning || tr.lengthWarning) && (
                            <div style={{ fontSize: 10, color: '#ef4444' }}>
                              {tr.poeWarning ?? tr.lengthWarning}
                            </div>
                          )}
                        </div>
                        {tr.incomingLine && (
                          <button
                            type="button"
                            className="cam-btn"
                            title="Перенести кабель на другую патч-панель / посмотреть распиновку"
                            onClick={(e) => {
                              e.stopPropagation();
                              openIncomingLineDialog(tr.incomingLine!.id);
                            }}
                          >
                            Перенос
                          </button>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {selectedTemplate.ports.length > 0 && (
            <div className="field">
              <label>Порты (клик для кабеля)</label>
              {frontPorts.length > 0 && (
                <div className="port-group">
                  <div className="port-group-title">Лицевая сторона ({frontPorts.length})</div>
                  <div className="port-chips">
                    {frontPorts.map((p) => {
                      const isPending =
                        pendingPort?.deviceId === selectedDevice.instanceId &&
                        pendingPort?.portId === p.id;
                      const isConn = connectedPorts.has(p.id);
                      const incompatible =
                        Boolean(pendingKind) &&
                        !isPending &&
                        !checkPortCompatibility(pendingKind!, p.kind).ok;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={incompatible}
                          className={`port-chip ${isPending ? 'pending' : ''} ${isConn ? 'connected' : ''}`}
                          style={incompatible ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
                          onClick={() => clickPort(selectedDevice.instanceId, p.id)}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {rearPorts.length > 0 && (
                <div className="port-group">
                  <div className="port-group-title">Тыльная сторона ({rearPorts.length})</div>
                  <div className="port-chips">
                    {rearPorts.map((p) => {
                      const isPending =
                        pendingPort?.deviceId === selectedDevice.instanceId &&
                        pendingPort?.portId === p.id;
                      const isConn = connectedPorts.has(p.id);
                      const incompatible =
                        Boolean(pendingKind) &&
                        !isPending &&
                        !checkPortCompatibility(pendingKind!, p.kind).ok;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={incompatible}
                          className={`port-chip ${p.kind.startsWith('power') ? 'power' : ''} ${isPending ? 'pending' : ''} ${isConn ? 'connected' : ''}`}
                          style={incompatible ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
                          onClick={() => clickPort(selectedDevice.instanceId, p.id)}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="danger-btn full"
            onClick={() => removeDevice(selectedDevice.instanceId)}
          >
            <Trash2 size={14} />
            Удалить устройство
          </button>
        </div>
      </aside>
    );
  }

  if (selectedCable) {
    const fromDev = devices.find((d) => d.instanceId === selectedCable.fromDeviceId);
    const toDev = devices.find((d) => d.instanceId === selectedCable.toDeviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === selectedCable.fromPortId);
    const toPort = toTpl?.ports.find((p) => p.id === selectedCable.toPortId);

    let estLength = '—';
    if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
      const curve = buildCableCurve(
        getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices),
        getPortWorldTransform(toDev, toTpl, toPort, rack, devices),
        rack,
        devices,
        selectedCable,
        0
      );
      estLength = `${estimateCableLengthMeters(curve).toFixed(1)} м`;
    }

    return (
      <aside className="side-panel right-panel">
        <div className="inspector-header">
          <h2>Инспектор кабеля</h2>
          <span className="mono-badge">{estLength}</span>
        </div>

        <div className="panel-body">
          <div className="field">
            <label htmlFor="cab-label">Маркировка кабеля</label>
            <input
              id="cab-label"
              type="text"
              className="text-input"
              value={selectedCable.label}
              onChange={(e) => updateCable(selectedCable.id, { label: e.target.value })}
            />
          </div>

          <div className="passport-box">
            <div className="passport-box-title">Паспорт линии (IP / VLAN / Точка)</div>
            <div className="field">
              <label htmlFor="cab-vlan">VLAN</label>
              <input
                id="cab-vlan"
                type="text"
                className="text-input"
                placeholder="напр. VLAN 20 / Trunk 10,20"
                value={selectedCable.vlan ?? ''}
                onChange={(e) => updateCable(selectedCable.id, { vlan: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cab-ip">IP-адрес / Подсеть</label>
              <input
                id="cab-ip"
                type="text"
                className="text-input"
                placeholder="напр. 10.10.20.14 /24"
                value={selectedCable.ipAddress ?? ''}
                onChange={(e) => updateCable(selectedCable.id, { ipAddress: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cab-endpoint">Конечное устройство / Помещение</label>
              <input
                id="cab-endpoint"
                type="text"
                className="text-input"
                placeholder="напр. Каб. 304, Камера Вход-1"
                value={selectedCable.endpoint ?? ''}
                onChange={(e) => updateCable(selectedCable.id, { endpoint: e.target.value })}
              />
            </div>
          </div>

          <div className="endpoint-card">
            <div>
              <span>Откуда</span>
              <strong>
                {fromDev?.label} / {fromPort?.label}
              </strong>
            </div>
            <div>
              <span>Куда</span>
              <strong>
                {toDev?.label} / {toPort?.label}
              </strong>
            </div>
          </div>

          {(() => {
            const ppTrace =
              fromDev && fromPort && isPatchPanelTemplate(fromTpl)
                ? tracePatchPortEndToEnd(fromDev, fromPort, devices, cables, incomingLines)
                : toDev && toPort && isPatchPanelTemplate(toTpl)
                  ? tracePatchPortEndToEnd(toDev, toPort, devices, cables, incomingLines)
                  : null;
            if (!ppTrace?.incomingLine) return null;
            return (
              <div className="passport-box" style={{ gap: 4 }}>
                <div className="passport-box-title">Сквозная трасса СКС (2D-План)</div>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: ppTrace.incomingLine.color }}>
                  {ppTrace.incomingLine.label}
                  {ppTrace.incomingLine.room ? ` · ${ppTrace.incomingLine.room}` : ''}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {ppTrace.incomingLine.cableSpec} · {ppTrace.incomingLine.lengthM} м (канал ~{ppTrace.totalChannelM} м)
                  {(ppTrace.incomingLine.poeW ?? 0) > 0 ? ` · PoE ${ppTrace.incomingLine.poeW} Вт` : ''}
                </div>
                {(ppTrace.poeWarning || ppTrace.lengthWarning) && (
                  <div style={{ fontSize: 10.5, color: '#ef4444' }}>
                    {ppTrace.poeWarning ?? ppTrace.lengthWarning}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="field">
            <label>Маршрут укладки</label>
            <div className="segmented full">
              {(
                [
                  ['auto', 'Авто'],
                  ['left', 'Левый'],
                  ['right', 'Правый'],
                  ['direct', 'Прямой'],
                ] as const
              ).map(([routeId, label]) => (
                <button
                  key={routeId}
                  type="button"
                  className={`seg-btn ${(selectedCable.route ?? 'auto') === routeId ? 'active' : ''}`}
                  onClick={() => updateCable(selectedCable.id, { route: routeId })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {((fromDev?.surface && fromDev.surface !== 'rack') ||
            fromTpl?.formFactor === 'tower' ||
            (toDev?.surface && toDev.surface !== 'rack') ||
            toTpl?.formFactor === 'tower') && (
            <div className="field">
              <label>Кабельный ввод в шкаф</label>
              <div className="segmented full">
                {(
                  [
                    ['auto', 'Авто'],
                    ['bottom', 'Снизу (дно)'],
                    ['top', 'Сверху (крыша)'],
                  ] as const
                ).map(([entryId, label]) => (
                  <button
                    key={entryId}
                    type="button"
                    className={`seg-btn ${(selectedCable.entry ?? 'auto') === entryId ? 'active' : ''}`}
                    onClick={() => updateCable(selectedCable.id, { entry: entryId })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <label>Цвет кабеля</label>
            <div className="color-swatches">
              {CABLE_COLOR_PRESETS[selectedCable.type].map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  className={`swatch-btn ${selectedCable.color === preset.hex ? 'active' : ''}`}
                  style={{ backgroundColor: preset.hex }}
                  title={preset.name}
                  onClick={() => updateCable(selectedCable.id, { color: preset.hex })}
                />
              ))}
            </div>
          </div>

          <div className="field">
            <div className="field-row">
              <label htmlFor="edit-sag">Провисание</label>
              <span className="mono-value">{Math.round(selectedCable.sag * 100)}%</span>
            </div>
            <input
              id="edit-sag"
              type="range"
              min={0.04}
              max={0.25}
              step={0.01}
              value={selectedCable.sag}
              onChange={(e) => updateCable(selectedCable.id, { sag: Number(e.target.value) })}
            />
          </div>

          <button
            type="button"
            className="danger-btn full"
            onClick={() => removeCable(selectedCable.id)}
          >
            <Trash2 size={14} />
            Удалить кабель
          </button>
        </div>
      </aside>
    );
  }

  // Default state: Compact Rack Elevation List
  const sortedDevices = [...devices].sort((a, b) => b.startUnit - a.startUnit);

  return (
    <aside className="side-panel right-panel">
      <div className="inspector-header">
        <h2>Состав стойки</h2>
        <span className="mono-badge">{devices.length} шт.</span>
      </div>
      <div className="panel-body">
        <p className="hint-line">
          Выберите устройство в 3D или из списка ниже, чтобы переместить, перевернуть или подключить порты.
        </p>

        {sortedDevices.length === 0 ? (
          <div className="empty-box">Стойка пуста. Добавьте оборудование из каталога слева.</div>
        ) : (
          <div className="elevation-list">
            {sortedDevices.map((dev) => {
              const tpl = resolveDeviceTemplate(dev);
              if (!tpl) return null;
              const endU = dev.startUnit + tpl.uHeight - 1;
              const isExternal =
                tpl.formFactor === 'tower' || (dev.surface && dev.surface !== 'rack');
              const uLabel =
                tpl.formFactor === 'tower' || dev.surface === 'floor-side'
                  ? 'Пол'
                  : dev.surface === 'rack-roof'
                    ? 'Крыша'
                    : dev.surface === 'rack-bottom'
                      ? 'Дно'
                      : dev.surface === 'on-device'
                        ? 'Сверх'
                        : dev.shelfId
                          ? `П:${dev.startUnit}U`
                          : tpl.uHeight > 1
                            ? `${dev.startUnit}-${endU}U`
                            : `${dev.startUnit}U`;
              const overDepth = !dev.shelfId && !isExternal && isDeviceOverDepth(tpl, rack);

              return (
                <button
                  key={dev.instanceId}
                  type="button"
                  className={`elevation-item ${overDepth ? 'warn' : ''}`}
                  onClick={() => selectDevice(dev.instanceId)}
                >
                  <span className="elevation-u">{uLabel}</span>
                  <div className="elevation-info">
                    <span className="elevation-label">{dev.label}</span>
                    <span className="elevation-sub">
                      {tpl.formFactor === 'tower' || dev.surface === 'floor-side'
                        ? `На полу рядом / ${tpl.widthMm ?? 200}×${tpl.depthMm} мм`
                        : dev.surface === 'rack-roof'
                          ? `На крыше шкафа / ${tpl.depthMm} мм`
                          : dev.surface === 'rack-bottom'
                            ? `На дне шкафа / ${tpl.depthMm} мм`
                            : dev.surface === 'on-device'
                              ? `Сверху на устр. / ${tpl.depthMm} мм`
                              : dev.shelfId
                                ? `На полке / ${tpl.widthMm ?? 120}×${tpl.depthMm} мм`
                                : `${dev.mountSide === 'rear' ? 'Тыл' : 'Фронт'} / ${tpl.depthMm} мм`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
