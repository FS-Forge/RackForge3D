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
import { useRackStore } from '../store/useRackStore';
import {
  buildCableCurve,
  estimateCableLengthMeters,
  getPortWorldTransform,
  isDeviceOverDepth,
} from '../utils/geometry';

export const InspectorPanel: React.FC = () => {
  const [bulkDriveGb, setBulkDriveGb] = useState<number>(4000);
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);
  const selectedCableId = useRackStore((s) => s.selectedCableId);
  const pendingPort = useRackStore((s) => s.pendingPort);

  const selectDevice = useRackStore((s) => s.selectDevice);
  const openDeviceSpecs = useRackStore((s) => s.openDeviceSpecs);
  const startMovingDevice = useRackStore((s) => s.startMovingDevice);
  const moveDevice = useRackStore((s) => s.moveDevice);
  const moveDeviceOnShelf = useRackStore((s) => s.moveDeviceOnShelf);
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

  const selectedDevice = devices.find((d) => d.instanceId === selectedDeviceId) ?? null;
  const selectedTemplate = selectedDevice ? resolveDeviceTemplate(selectedDevice) : null;
  const selectedCable = cables.find((c) => c.id === selectedCableId) ?? null;

  if (selectedDevice && selectedTemplate) {
    const isOnShelf = Boolean(selectedDevice.shelfId);
    const overDepth = !isOnShelf && isDeviceOverDepth(selectedTemplate, rack);
    const shelves = devices.filter(
      (d) => resolveDeviceTemplate(d)?.visualStyle === 'shelf'
    );
    const parentShelf = isOnShelf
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
            {isOnShelf ? `Полка ${parentShelf?.startUnit ?? selectedDevice.startUnit}U` : `${selectedDevice.startUnit}U`}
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
            <label htmlFor="dev-notes">Назначение / Примечание</label>
            <input
              id="dev-notes"
              type="text"
              className="text-input"
              placeholder="напр. Ядро 2 этажа, доступ СКУД"
              value={selectedDevice.notes ?? ''}
              onChange={(e) =>
                updateDeviceMeta(selectedDevice.instanceId, { notes: e.target.value })
              }
            />
          </div>

          {isOnShelf ? (
            <>
              <div className="field">
                <div className="field-row">
                  <label>Позиция на полке X (влево / вправо)</label>
                  <span className="mono-value">
                    {Math.round((selectedDevice.shelfOffsetX ?? 0) * 1000)} мм
                  </span>
                </div>
                <div className="unit-mover">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() =>
                      moveDeviceOnShelf(
                        selectedDevice.instanceId,
                        (selectedDevice.shelfOffsetX ?? 0) - 0.02,
                        selectedDevice.shelfOffsetZ
                      )
                    }
                  >
                    <ArrowLeft size={14} />
                    Влево
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() =>
                      moveDeviceOnShelf(
                        selectedDevice.instanceId,
                        (selectedDevice.shelfOffsetX ?? 0) + 0.02,
                        selectedDevice.shelfOffsetZ
                      )
                    }
                  >
                    Вправо
                    <ArrowRight size={14} />
                  </button>
                </div>
                <input
                  type="range"
                  min={-0.16}
                  max={0.16}
                  step={0.005}
                  value={selectedDevice.shelfOffsetX ?? 0}
                  onChange={(e) =>
                    moveDeviceOnShelf(
                      selectedDevice.instanceId,
                      Number(e.target.value),
                      selectedDevice.shelfOffsetZ
                    )
                  }
                />
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Глубина на полке Z (ближе / глубже)</label>
                  <span className="mono-value">
                    {Math.round((selectedDevice.shelfOffsetZ ?? 0.012) * 1000)} мм
                  </span>
                </div>
                <input
                  type="range"
                  min={0.006}
                  max={Math.max(0.02, 0.338 - selectedTemplate.depthMm / 1000)}
                  step={0.005}
                  value={selectedDevice.shelfOffsetZ ?? 0.012}
                  onChange={(e) =>
                    moveDeviceOnShelf(
                      selectedDevice.instanceId,
                      selectedDevice.shelfOffsetX ?? 0,
                      Number(e.target.value)
                    )
                  }
                />
              </div>

              <button
                type="button"
                className="secondary-btn full"
                onClick={() => startMovingDevice(selectedDevice.instanceId)}
              >
                Переместить мышью по полке (2×клик)
              </button>

              {shelves.length > 1 && (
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
              <span>{isOnShelf ? 'Ширина' : 'Высота'}</span>
              <strong>
                {isOnShelf ? `${selectedTemplate.widthMm ?? 120} мм` : `${selectedTemplate.uHeight}U`}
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
              const uLabel = dev.shelfId
                ? `П:${dev.startUnit}U`
                : tpl.uHeight > 1
                  ? `${dev.startUnit}-${endU}U`
                  : `${dev.startUnit}U`;
              const overDepth = !dev.shelfId && isDeviceOverDepth(tpl, rack);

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
                      {dev.shelfId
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
