import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Cable,
  Camera,
  DoorClosed,
  DoorOpen,
  Eye,
  FileSpreadsheet,
  FileText,
  Flame,
  Layers,
  LayoutGrid,
  Moon,
  PanelLeft,
  Ruler,
  Server,
  StickyNote,
  Sun,
} from 'lucide-react';
import { resolveDeviceTemplate } from '../data/catalog';
import { DragDropHandlers, RackScene } from '../scene/RackScene';
import { useRackStore } from '../store/useRackStore';
import { FrontDoorType, RackProjectFile, RearDoorType } from '../types/rack';
import { exportScreenshotPng, exportSpecCsv } from '../utils/export';
import {
  buildCableCurve,
  computeRackStats,
  estimateCableLengthMeters,
  getPortWorldTransform,
} from '../utils/geometry';
import { DatacenterWorkspace } from './DatacenterWorkspace';
import { DeviceContextAndSpecs } from './DeviceContextAndSpecs';
import { DeviceThumbnail } from './DeviceThumbnail';
import { GostDrawingWorkspace } from './GostDrawingWorkspace';
import { Rack2DWorkspace } from './Rack2DWorkspace';
import { ViewportHud } from './ViewportHud';

export interface EmbeddedViewerPayload {
  project: RackProjectFile;
  theme?: 'dark' | 'light';
  canvasBgColor?: string | null;
  exportedAt?: string;
}

declare global {
  interface Window {
    __RACKFORGE_VIEWER_DATA__?: EmbeddedViewerPayload;
  }
}

const NOOP_DRAG_HANDLERS: DragDropHandlers = {
  onDragOverPoint: () => {},
  onDropPoint: () => {},
};

const ViewerInfoSidebar: React.FC = () => {
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const selectedDeviceId = useRackStore((s) => s.selectedDeviceId);
  const selectedCableId = useRackStore((s) => s.selectedCableId);

  const selectDevice = useRackStore((s) => s.selectDevice);
  const selectCable = useRackStore((s) => s.selectCable);
  const openDeviceSpecs = useRackStore((s) => s.openDeviceSpecs);

  const sortedDevices = useMemo(() => {
    return [...devices].sort((a, b) => {
      if (b.startUnit !== a.startUnit) return b.startUnit - a.startUnit;
      if (Boolean(a.shelfId) !== Boolean(b.shelfId)) return a.shelfId ? 1 : -1;
      return (a.shelfOffsetX ?? 0) - (b.shelfOffsetX ?? 0);
    });
  }, [devices]);

  const summary = useMemo(
    () => computeRackStats(devices, resolveDeviceTemplate),
    [devices]
  );

  const selectedDevice = devices.find((d) => d.instanceId === selectedDeviceId) ?? null;
  const selectedTemplate = selectedDevice ? resolveDeviceTemplate(selectedDevice) : null;
  const selectedCable = cables.find((c) => c.id === selectedCableId) ?? null;

  if (selectedDevice && selectedTemplate) {
    const devCables = cables.filter(
      (c) =>
        c.fromDeviceId === selectedDevice.instanceId ||
        c.toDeviceId === selectedDevice.instanceId
    );
    const s = selectedTemplate.specs;

    return (
      <aside className="side-panel right-panel">
        <div className="inspector-header">
          <h2>Карточка оборудования</h2>
          <button
            type="button"
            className="cam-btn"
            onClick={() => selectDevice(null)}
          >
            К списку
          </button>
        </div>
        <div className="panel-body">
          <div className="viewer-dev-head">
            <DeviceThumbnail template={selectedTemplate} />
            <div>
              <div className="viewer-dev-label">{selectedDevice.label}</div>
              <div className="viewer-dev-model">{selectedTemplate.name}</div>
            </div>
          </div>

          <button
            type="button"
            className="secondary-btn full"
            onClick={() => openDeviceSpecs(selectedDevice.instanceId)}
          >
            <FileText size={14} />
            Полный паспорт (ТТХ)
          </button>

          <div className="viewer-kv-list">
            <div className="viewer-kv-row">
              <span>Позиция</span>
              <strong>
                {selectedDevice.shelfId
                  ? `Полка (${selectedDevice.startUnit}U)`
                  : `${selectedDevice.startUnit}U (${selectedDevice.mountSide === 'front' ? 'Фронт' : 'Тыл'})`}
              </strong>
            </div>
            <div className="viewer-kv-row">
              <span>Производитель</span>
              <strong>{s?.manufacturer ?? selectedTemplate.vendor}</strong>
            </div>
            {selectedTemplate.networkLayer && (
              <div className="viewer-kv-row">
                <span>Уровень</span>
                <strong>{s?.layer ?? selectedTemplate.networkLayer}</strong>
              </div>
            )}
            {s?.poeBudget && (
              <div className="viewer-kv-row">
                <span>Бюджет PoE</span>
                <strong>{s.poeBudget}</strong>
              </div>
            )}
            <div className="viewer-kv-row">
              <span>Глубина / Вес</span>
              <strong>
                {selectedTemplate.depthMm} мм / {selectedTemplate.weightKg} кг
              </strong>
            </div>
            <div className="viewer-kv-row">
              <span>Питание</span>
              <strong>{selectedTemplate.powerW} Вт</strong>
            </div>
          </div>

          {selectedDevice.notes?.trim() && (
            <div className={`viewer-sticky-card sticky-color-${selectedDevice.noteColor ?? 'amber'}`}>
              <strong>Заметка:</strong> {selectedDevice.notes.trim()}
            </div>
          )}

          <div className="field">
            <label>Подключённые кабели ({devCables.length})</label>
            {devCables.length === 0 ? (
              <p className="hint-line">К этому устройству кабели не подключены.</p>
            ) : (
              <div className="viewer-cable-list">
                {devCables.map((c) => {
                  const isFrom = c.fromDeviceId === selectedDevice.instanceId;
                  const peerId = isFrom ? c.toDeviceId : c.fromDeviceId;
                  const peerDev = devices.find((d) => d.instanceId === peerId);
                  const myPortId = isFrom ? c.fromPortId : c.toPortId;
                  const peerPortId = isFrom ? c.toPortId : c.fromPortId;
                  const myPort =
                    selectedTemplate.ports.find((p) => p.id === myPortId)?.label ?? myPortId;
                  const peerTpl = peerDev ? resolveDeviceTemplate(peerDev) : null;
                  const peerPort =
                    peerTpl?.ports.find((p) => p.id === peerPortId)?.label ?? peerPortId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="viewer-cable-row"
                      onClick={() => selectCable(c.id)}
                    >
                      <span className="cable-dot" style={{ backgroundColor: c.color }} />
                      <div className="viewer-cable-text">
                        <strong>
                          {myPort} → {peerDev?.label ?? '—'} ({peerPort})
                        </strong>
                        <span>{c.label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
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

    let estLengthM: number | null = null;
    if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
      const fromTf = getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices);
      const toTf = getPortWorldTransform(toDev, toTpl, toPort, rack, devices);
      const curve = buildCableCurve(fromTf, toTf, rack, devices, selectedCable);
      estLengthM = estimateCableLengthMeters(curve);
    }

    return (
      <aside className="side-panel right-panel">
        <div className="inspector-header">
          <h2>Карточка кабеля</h2>
          <button
            type="button"
            className="cam-btn"
            onClick={() => selectCable(null)}
          >
            К списку
          </button>
        </div>
        <div className="panel-body">
          <div className="viewer-kv-list">
            <div className="viewer-kv-row">
              <span>Маркировка</span>
              <strong>{selectedCable.label}</strong>
            </div>
            <div className="viewer-kv-row">
              <span>Тип линии</span>
              <strong>
                {selectedCable.type === 'power'
                  ? 'Питание 220В'
                  : selectedCable.type === 'fiber'
                    ? 'Оптика'
                    : 'Витая пара (UTP)'}
              </strong>
            </div>
            <div className="viewer-kv-row">
              <span>Откуда</span>
              <strong>
                {fromDev?.label ?? '—'} / {fromPort?.label ?? selectedCable.fromPortId}
              </strong>
            </div>
            <div className="viewer-kv-row">
              <span>Куда</span>
              <strong>
                {toDev?.label ?? '—'} / {toPort?.label ?? selectedCable.toPortId}
              </strong>
            </div>
            {estLengthM !== null && (
              <div className="viewer-kv-row">
                <span>Расчётная длина</span>
                <strong>~{estLengthM.toFixed(2)} м</strong>
              </div>
            )}
          </div>

          <div className="action-stack">
            {fromDev && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => selectDevice(fromDev.instanceId)}
              >
                Открыть: {fromDev.label}
              </button>
            )}
            {toDev && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => selectDevice(toDev.instanceId)}
              >
                Открыть: {toDev.label}
              </button>
            )}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="side-panel right-panel">
      <div className="inspector-header">
        <h2>Состав шкафа</h2>
        <span className="mono-badge">{devices.length} поз.</span>
      </div>
      <div className="panel-body">
        <div className="viewer-summary-grid">
          <div className="viewer-stat-card">
            <span>Фронт</span>
            <strong>
              {summary.frontUsedU} / {rack.units}U
            </strong>
          </div>
          <div className="viewer-stat-card">
            <span>Тыл</span>
            <strong>
              {summary.rearUsedU} / {rack.units}U
            </strong>
          </div>
          <div className="viewer-stat-card">
            <span>На полках</span>
            <strong>{summary.shelfDeviceCount} шт.</strong>
          </div>
          <div className="viewer-stat-card">
            <span>Мощность</span>
            <strong>{summary.totalPowerW} Вт</strong>
          </div>
          <div className="viewer-stat-card">
            <span>Вес оборуд.</span>
            <strong>{summary.totalWeightKg.toFixed(1)} кг</strong>
          </div>
          <div className="viewer-stat-card">
            <span>Кабели</span>
            <strong>{cables.length} шт.</strong>
          </div>
        </div>

        <p className="hint-line">
          Кликните по устройству в 3D, 2D или в списке ниже, чтобы открыть паспорт ТТХ и подключения.
        </p>

        <div className="viewer-dev-list">
          {sortedDevices.map((dev) => {
            const tpl = resolveDeviceTemplate(dev);
            if (!tpl) return null;
            return (
              <button
                key={dev.instanceId}
                type="button"
                className="viewer-dev-row"
                onClick={() => selectDevice(dev.instanceId)}
              >
                <span className="mono-badge">
                  {dev.shelfId ? 'Полка' : `${dev.startUnit}U`}
                </span>
                <div className="viewer-dev-row-info">
                  <strong>{dev.label}</strong>
                  <span>{tpl.shortName}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};

export const ViewerApp: React.FC = () => {
  const screenshotFnRef = useRef<(() => string) | null>(null);
  const savedDoorsRef = useRef<{ front: FrontDoorType; rear: RearDoorType }>({
    front: 'glass',
    rear: 'mesh',
  });
  const [doorsHidden, setDoorsHidden] = useState(false);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const mode = useRackStore((s) => s.mode);
  const theme = useRackStore((s) => s.theme);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const showNotes = useRackStore((s) => s.showNotes);

  const setMode = useRackStore((s) => s.setMode);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const toggleThermalMode = useRackStore((s) => s.toggleThermalMode);
  const toggleShowNotes = useRackStore((s) => s.toggleShowNotes);
  const updateRack = useRackStore((s) => s.updateRack);
  const setToast = useRackStore((s) => s.setToast);

  // Hydrate embedded project once on startup in read-only mode
  useEffect(() => {
    const payload = window.__RACKFORGE_VIEWER_DATA__;
    const store = useRackStore.getState();
    store.setReadOnly(true);
    if (payload?.project) {
      store.importProject(payload.project);
      savedDoorsRef.current = {
        front:
          payload.project.rack.frontDoorType && payload.project.rack.frontDoorType !== 'none'
            ? payload.project.rack.frontDoorType
            : 'glass',
        rear:
          payload.project.rack.rearDoorType && payload.project.rack.rearDoorType !== 'none'
            ? payload.project.rack.rearDoorType
            : 'mesh',
      };
      setDoorsHidden(
        payload.project.rack.frontDoorType === 'none' &&
          payload.project.rack.rearDoorType === 'none'
      );
      if (payload.canvasBgColor !== undefined) {
        store.setCanvasBgColor(payload.canvasBgColor);
      }
      if (payload.theme && payload.theme !== store.theme) {
        store.toggleTheme();
      }
      if (payload.project.datacenter && payload.project.datacenter.racks.length > 0) {
        store.setMode('dc');
      } else {
        store.setMode('build');
      }
      store.setToast(null);
      document.title = `${payload.project.rack.name} — 3D просмотр`;
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const registerScreenshot = useCallback((fn: () => string) => {
    screenshotFnRef.current = fn;
  }, []);

  const registerDragDrop = useCallback((_h: DragDropHandlers) => {
    void _h;
    void NOOP_DRAG_HANDLERS;
  }, []);

  const handleToggleDoors = () => {
    if (doorsHidden) {
      updateRack({
        frontDoorType: savedDoorsRef.current.front,
        rearDoorType: savedDoorsRef.current.rear,
      });
      setDoorsHidden(false);
    } else {
      if (rack.frontDoorType !== 'none') savedDoorsRef.current.front = rack.frontDoorType;
      if (rack.rearDoorType !== 'none') savedDoorsRef.current.rear = rack.rearDoorType;
      updateRack({ frontDoorType: 'none', rearDoorType: 'none' });
      setDoorsHidden(true);
    }
  };

  const handleScreenshot = () => {
    const dataUrl = screenshotFnRef.current ? screenshotFnRef.current() : null;
    if (!dataUrl) {
      setToast('Не удалось снять кадр 3D-сцены');
      return;
    }
    exportScreenshotPng(dataUrl, rack.name);
    setToast('Скриншот 3D-вида сохранён (PNG)');
  };

  const handleExportCsv = () => {
    exportSpecCsv(rack, devices, cables);
    setToast('Спецификация и кабельный журнал выгружены (CSV)');
  };

  return (
    <div className="app-shell viewer-mode">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <Server size={18} className="brand-icon" />
            <span className="brand-title">{rack.name}</span>
          </div>
          <div className="rack-pill-group">
            <span className="mono-badge">{rack.units}U</span>
            <span className="mono-badge">
              {rack.widthMm}×{rack.depthMm} мм
            </span>
            <span className="viewer-readonly-pill">
              <Eye size={12} />
              Просмотр
            </span>
          </div>
        </div>

        <div className="topbar-center">
          <div className="segmented" role="tablist" aria-label="Режим просмотра">
            <button
              type="button"
              className={`seg-btn ${mode === '2d' ? 'active' : ''}`}
              onClick={() => setMode('2d')}
            >
              <LayoutGrid size={14} />
              2D Схема
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'build' ? 'active' : ''}`}
              onClick={() => setMode('build')}
            >
              <Layers size={14} />
              3D Вид
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'cable' ? 'active' : ''}`}
              onClick={() => setMode('cable')}
            >
              <Cable size={14} />
              Трассировка (X-Ray)
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'gost' ? 'active' : ''}`}
              onClick={() => setMode('gost')}
            >
              <Ruler size={14} />
              Чертёж ГОСТ
            </button>
            {dcRacks.length > 0 && (
              <button
                type="button"
                className={`seg-btn ${mode === 'dc' ? 'active' : ''}`}
                onClick={() => setMode('dc')}
              >
                <Building2 size={14} />
                Зал ЦОД ({dcRacks.length})
              </button>
            )}
          </div>
        </div>

        <div className="topbar-right">
          {(mode === 'build' || mode === 'cable') && (
            <>
              <button
                type="button"
                className={`tool-btn ${thermalMode ? 'thermal-active' : ''}`}
                onClick={toggleThermalMode}
                title="Включить 3D-теплокарту шкафа и потоки воздуха"
              >
                <Flame size={14} />
                Теплокарта
              </button>
              <button
                type="button"
                className={`tool-btn ${!doorsHidden ? 'active' : ''}`}
                onClick={handleToggleDoors}
                title="Показать или скрыть двери шкафа"
              >
                {doorsHidden ? <DoorOpen size={14} /> : <DoorClosed size={14} />}
                Двери
              </button>
              <button
                type="button"
                className={`tool-btn ${rack.showSidePanels ? 'active' : ''}`}
                onClick={() => updateRack({ showSidePanels: !rack.showSidePanels })}
                title="Показать или скрыть боковые стенки"
              >
                <PanelLeft size={14} />
                Стенки
              </button>
              <button
                type="button"
                className={`tool-btn ${rack.showCables ? 'active' : ''}`}
                onClick={() => updateRack({ showCables: !rack.showCables })}
                title="Показать или скрыть 3D-кабели"
              >
                <Cable size={14} />
                Кабели
              </button>
              <button
                type="button"
                className={`tool-btn ${showNotes ? 'notes-active' : ''}`}
                onClick={toggleShowNotes}
                title="Показать или скрыть стикеры и заметки"
              >
                <StickyNote size={14} />
                Стикеры
              </button>
              <div className="divider-v" />
            </>
          )}

          <button
            type="button"
            className="tool-btn"
            onClick={toggleTheme}
            title="Переключить светлую/тёмную тему"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          {(mode === 'build' || mode === 'cable') && (
            <button
              type="button"
              className="tool-btn"
              onClick={handleScreenshot}
              title="Сохранить скриншот 3D (PNG)"
            >
              <Camera size={14} />
              PNG
            </button>
          )}

          <button
            type="button"
            className="tool-btn primary"
            onClick={handleExportCsv}
            title="Скачать спецификацию и кабельный журнал (CSV)"
          >
            <FileSpreadsheet size={14} />
            BOM / CSV
          </button>
        </div>
      </header>

      {mode === 'dc' ? (
        <DatacenterWorkspace
          onRegisterScreenshot={registerScreenshot}
          onRegisterDragDrop={registerDragDrop}
          onViewportDragOver={() => {}}
          onViewportDrop={() => {}}
        />
      ) : mode === 'gost' ? (
        <main className="workspace">
          <GostDrawingWorkspace />
        </main>
      ) : (
        <main className="workspace">
          {mode === '2d' ? (
            <Rack2DWorkspace />
          ) : (
            <section className="viewport-stage">
              <RackScene
                onRegisterScreenshot={registerScreenshot}
                onRegisterDragDrop={registerDragDrop}
              />
              <ViewportHud />
            </section>
          )}
          <ViewerInfoSidebar />
        </main>
      )}
      <DeviceContextAndSpecs />
    </div>
  );
};
