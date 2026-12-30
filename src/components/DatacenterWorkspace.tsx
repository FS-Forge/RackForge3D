import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BatteryCharging,
  Building2,
  Cable,
  ClipboardPaste,
  Copy,
  Eye,
  FileSpreadsheet,
  Flame,
  Layers,
  LayoutGrid,
  Link2,
  Pencil,
  Plus,
  Redo2,
  Ruler,
  Snowflake,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';
import type { ContextMenuNode } from './CascadeContextMenu';
import { CABLE_COLOR_PRESETS, resolveDeviceTemplate } from '../data/catalog';
import { DatacenterScene, DcCameraPreset } from '../scene/DatacenterScene';
import { DragDropHandlers, RackScene, ScreenshotCaptureFn } from '../scene/RackScene';
import { useRackStore } from '../store/useRackStore';
import {
  buildViewportMouseHint,
  getHotkeyLabel,
  useWorkspacePrefsStore,
} from '../store/useWorkspacePrefsStore';
import { CableType } from '../types/rack';
import {
  computeDatacenterLayout,
  estimateInterRackLengthMeters,
} from '../utils/datacenterGeometry';
import { computeRackStats } from '../utils/geometry';
import { computeRackThermalAnalysis } from '../utils/thermal';
import { exportDatacenterXlsx, loadSavedEstimatePrices } from '../utils/xlsxExport';
import { DockWorkspaceLayout } from './DockWorkspaceLayout';
import { GostDrawingWorkspace } from './GostDrawingWorkspace';
import { InspectorPanel } from './InspectorPanel';
import { LeftPanel } from './LeftPanel';
import { Rack2DWorkspace } from './Rack2DWorkspace';
import { ViewportHud } from './ViewportHud';

interface DatacenterWorkspaceProps {
  onRegisterScreenshot: (fn: ScreenshotCaptureFn) => void;
  onRegisterDragDrop: (handlers: DragDropHandlers) => void;
  onViewportDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onViewportDrop: (e: React.DragEvent<HTMLElement>) => void;
}

export const DatacenterWorkspace: React.FC<DatacenterWorkspaceProps> = ({
  onRegisterScreenshot,
  onRegisterDragDrop,
  onViewportDragOver,
  onViewportDrop,
}) => {
  const [dcCamPreset, setDcCamPreset] = useState<DcCameraPreset>('iso');
  const [dcCamTrigger, setDcCamTrigger] = useState(0);
  const [connectMode, setConnectMode] = useState(false);
  const [panelCtxMenu, setPanelCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const dcRmbRef = useRef<{ x: number; y: number } | null>(null);
  const [pendingLinkRackId, setPendingLinkRackId] = useState<string | null>(null);

  // Inter-rack link builder form state
  const [linkFromRackId, setLinkFromRackId] = useState('');
  const [linkToRackId, setLinkToRackId] = useState('');
  const [linkFromDevId, setLinkFromDevId] = useState('');
  const [linkToDevId, setLinkToDevId] = useState('');
  const [linkType, setLinkType] = useState<CableType>('fiber');
  const [linkColor, setLinkColor] = useState('#06b6d4');
  const [linkLabel, setLinkLabel] = useState('TRUNK-10G');
  const [linkVlan, setLinkVlan] = useState('Trunk 10-99');

  const dcSubMode = useRackStore((s) => s.dcSubMode);
  const dcEditViewMode = useRackStore((s) => s.dcEditViewMode);
  const dcConfig = useRackStore((s) => s.dcConfig);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const dcLinks = useRackStore((s) => s.dcLinks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const selectedDcLinkId = useRackStore((s) => s.selectedDcLinkId);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const ambientTempC = useRackStore((s) => s.ambientTempC);
  const roofFansEnabled = useRackStore((s) => s.roofFansEnabled);
  const statusToast = useRackStore((s) => s.statusToast);
  const readOnly = useRackStore((s) => s.readOnly);

  const updateDcConfig = useRackStore((s) => s.updateDcConfig);
  const selectDcRack = useRackStore((s) => s.selectDcRack);
  const enterDcRackEdit = useRackStore((s) => s.enterDcRackEdit);
  const exitDcRackEdit = useRackStore((s) => s.exitDcRackEdit);
  const setDcEditViewMode = useRackStore((s) => s.setDcEditViewMode);
  const addDcRack = useRackStore((s) => s.addDcRack);
  const addDcSpecialUnit = useRackStore((s) => s.addDcSpecialUnit);
  const removeDcRack = useRackStore((s) => s.removeDcRack);
  const moveDcRackRow = useRackStore((s) => s.moveDcRackRow);
  const addDcLink = useRackStore((s) => s.addDcLink);
  const removeDcLink = useRackStore((s) => s.removeDcLink);
  const selectDcLink = useRackStore((s) => s.selectDcLink);
  const toggleThermalMode = useRackStore((s) => s.toggleThermalMode);
  const setToast = useRackStore((s) => s.setToast);

  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);
  const dcClipboardRackId = useWorkspacePrefsStore((s) => s.dcClipboardRackId);
  const setDcClipboard = useWorkspacePrefsStore((s) => s.setDcClipboard);

  const layout = useMemo(
    () => computeDatacenterLayout(dcRacks, dcConfig),
    [dcRacks, dcConfig]
  );

  const activeEntry = useMemo(
    () => dcRacks.find((r) => r.id === activeRackId) ?? dcRacks[0] ?? null,
    [dcRacks, activeRackId]
  );

  // Sync default link builder selectors when racks change
  const effFromRackId =
    dcRacks.some((r) => r.id === linkFromRackId) ? linkFromRackId : dcRacks[0]?.id ?? '';
  const effToRackId =
    dcRacks.some((r) => r.id === linkToRackId && r.id !== effFromRackId)
      ? linkToRackId
      : dcRacks.find((r) => r.id !== effFromRackId)?.id ?? '';

  const fromRackObj = dcRacks.find((r) => r.id === effFromRackId) ?? null;
  const toRackObj = dcRacks.find((r) => r.id === effToRackId) ?? null;

  const effFromDevId = fromRackObj?.devices.some((d) => d.instanceId === linkFromDevId)
    ? linkFromDevId
    : fromRackObj?.devices[0]?.instanceId ?? '';
  const effToDevId = toRackObj?.devices.some((d) => d.instanceId === linkToDevId)
    ? linkToDevId
    : toRackObj?.devices[0]?.instanceId ?? '';

  // Aggregate datacenter hall totals + 380V 3-phase / Cooling / Floor Load engineering calc
  const hallStats = useMemo(() => {
    let totalDevices = 0;
    let totalPowerW = 0;
    let rowAPowerW = 0;
    let rowBPowerW = 0;
    let totalWeightKg = 0;
    let totalInternalCables = 0;
    let totalCoolingKw = 0;
    let totalRollingUpsVa = 0;
    let inRowCount = 0;
    let peakTempC = ambientTempC;
    let hottestRackCode = '';

    for (const r of dcRacks) {
      if (r.unitKind === 'inrow-cooler') {
        inRowCount += 1;
        totalCoolingKw += r.coolingKw ?? 12;
        totalWeightKg += 185;
        continue;
      }
      if (r.unitKind === 'rolling-ups') {
        totalRollingUpsVa += r.upsRatedVa ?? 10000;
        totalWeightKg += 110;
        continue;
      }
    }

    const effAmbient = Math.max(16, ambientTempC - Math.min(7, inRowCount * 3.5));

    for (const r of dcRacks) {
      if (r.unitKind === 'inrow-cooler' || r.unitKind === 'rolling-ups') continue;
      const st = computeRackStats(r.devices, resolveDeviceTemplate);
      totalDevices += r.devices.length;
      totalPowerW += st.totalPowerW;
      if (r.row === 'A') rowAPowerW += st.totalPowerW;
      else rowBPowerW += st.totalPowerW;
      totalWeightKg += st.totalWeightKg + 95; // +~95 kg empty 42U cabinet frame weight
      totalInternalCables += r.cables.length;
      if (thermalMode) {
        const th = computeRackThermalAnalysis(r.rack, r.devices, effAmbient, roofFansEnabled);
        if (th.tMaxC > peakTempC) {
          peakTempC = th.tMaxC;
          hottestRackCode = r.code;
        }
      }
    }

    // 3-phase 400V line current per phase (PF = 0.9): I = P / (sqrt(3) * 400 * 0.9)
    const threePhaseCurrentA = Number((totalPowerW / (1.732 * 400 * 0.9)).toFixed(1));
    const heatKw = Number(((totalPowerW * 0.82) / 1000).toFixed(2));
    const requiredCoolingN1Kw = Number((heatKw * 1.25).toFixed(1));
    const floorAreaM2 = Math.max(4, layout.hallWidthM * layout.hallDepthM * 0.45);
    const floorLoadKgM2 = Math.round(totalWeightKg / floorAreaM2);
    const maxRowW = Math.max(rowAPowerW, rowBPowerW);
    const rowImbalancePct =
      maxRowW > 0 ? Math.round((Math.abs(rowAPowerW - rowBPowerW) / maxRowW) * 100) : 0;

    return {
      totalDevices,
      totalPowerW,
      totalWeightKg,
      totalInternalCables,
      totalCoolingKw,
      totalRollingUpsVa,
      inRowCount,
      threePhaseCurrentA,
      heatKw,
      requiredCoolingN1Kw,
      floorLoadKgM2,
      rowImbalancePct,
      peakTempC,
      hottestRackCode,
    };
  }, [dcRacks, thermalMode, ambientTempC, roofFansEnabled, layout.hallWidthM, layout.hallDepthM]);

  const handleSceneRackClick = (rackId: string) => {
    if (!connectMode) {
      selectDcRack(rackId);
      return;
    }
    if (!pendingLinkRackId) {
      setPendingLinkRackId(rackId);
      const rA = dcRacks.find((r) => r.id === rackId);
      setToast(`Выбрана точка А (${rA?.code ?? rackId}) — кликните по второй стойке в 3D`);
      return;
    }
    if (pendingLinkRackId === rackId) {
      setPendingLinkRackId(null);
      return;
    }
    const rA = dcRacks.find((r) => r.id === pendingLinkRackId);
    const rB = dcRacks.find((r) => r.id === rackId);
    if (rA && rB) {
      addDcLink({
        fromRackId: rA.id,
        fromDeviceId: rA.devices[0]?.instanceId ?? 'trunk-a',
        fromPortId: 'p-1',
        toRackId: rB.id,
        toDeviceId: rB.devices[0]?.instanceId ?? 'trunk-b',
        toPortId: 'p-1',
        type: linkType,
        color: linkColor,
        label: `${linkType === 'power' ? 'FEED' : linkType === 'fiber' ? 'OPT' : 'UTP'}-${rA.code}-${rB.code}`,
        vlan: linkType !== 'power' ? linkVlan.trim() || undefined : undefined,
      });
    }
    setPendingLinkRackId(null);
  };

  const handleAddLink = () => {
    if (!fromRackObj || !toRackObj || fromRackObj.id === toRackObj.id) {
      setToast('Выберите две разные стойки для межшкафной магистрали');
      return;
    }
    const fDev = fromRackObj.devices.find((d) => d.instanceId === effFromDevId);
    const tDev = toRackObj.devices.find((d) => d.instanceId === effToDevId);
    const fPort = fDev ? resolveDeviceTemplate(fDev)?.ports[0]?.id ?? 'p-1' : 'p-1';
    const tPort = tDev ? resolveDeviceTemplate(tDev)?.ports[0]?.id ?? 'p-1' : 'p-1';

    addDcLink({
      fromRackId: fromRackObj.id,
      fromDeviceId: fDev?.instanceId ?? 'trunk-a',
      fromPortId: fPort,
      toRackId: toRackObj.id,
      toDeviceId: tDev?.instanceId ?? 'trunk-b',
      toPortId: tPort,
      type: linkType,
      color: linkColor,
      label: linkLabel.trim() || `TRUNK-${fromRackObj.code}-${toRackObj.code}`,
      vlan: linkVlan.trim() || undefined,
    });
  };

  const handleExportHallExcel = () => {
    const prices = loadSavedEstimatePrices();
    const filename = exportDatacenterXlsx(dcConfig, dcRacks, dcLinks, prices);
    setToast(`Сводная смета ЦОД выгружена: ${filename}`);
  };

  // ================= SUB-MODE 2: SINGLE-CABINET EDITOR INSIDE DATACENTER =================
  if (dcSubMode === 'edit-rack') {
    return (
      <div className="dc-edit-shell">
        {/* Context Breadcrumb Bar: Back to Hall + Quick Rack Switcher + View Mode Tabs */}
        <div className="dc-edit-banner">
          <div className="dc-edit-banner-left">
            <button
              type="button"
              className="tool-btn primary"
              onClick={exitDcRackEdit}
              title="Сохранить изменения шкафа и вернуться в 3D-обзор машинного зала"
            >
              <ArrowLeft size={14} />
              В зал ЦОД
            </button>
            <span className="dc-crumb-sep">/</span>
            <div className="dc-rack-switcher" role="tablist" aria-label="Шкафы зала">
              {dcRacks.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`dc-switch-pill ${r.id === activeRackId ? 'active' : ''}`}
                  onClick={() => selectDcRack(r.id)}
                  title={r.rack.name}
                >
                  {r.code}
                </button>
              ))}
            </div>
            {activeEntry && (
              <span className="dc-editing-name">{activeEntry.rack.name}</span>
            )}
          </div>

          <div className="dc-edit-banner-right">
            <div className="segmented" role="tablist" aria-label="Вид редактирования шкафа">
              <button
                type="button"
                className={`seg-btn ${dcEditViewMode === '2d' ? 'active' : ''}`}
                onClick={() => setDcEditViewMode('2d')}
              >
                <LayoutGrid size={13} />
                2D
              </button>
              <button
                type="button"
                className={`seg-btn ${dcEditViewMode === 'build' ? 'active' : ''}`}
                onClick={() => setDcEditViewMode('build')}
              >
                <Layers size={13} />
                3D
              </button>
              <button
                type="button"
                className={`seg-btn ${dcEditViewMode === 'cable' ? 'active' : ''}`}
                onClick={() => setDcEditViewMode('cable')}
              >
                <Cable size={13} />
                X-Ray
              </button>
              <button
                type="button"
                className={`seg-btn ${dcEditViewMode === 'gost' ? 'active' : ''}`}
                onClick={() => setDcEditViewMode('gost')}
              >
                <Ruler size={13} />
                ГОСТ
              </button>
            </div>
          </div>
        </div>

        {/* Full Cabinet Workspace inside DC Edit Sub-Mode */}
        {dcEditViewMode === 'gost' ? (
          <main className="workspace" style={{ flex: 1, minHeight: 0 }}>
            <GostDrawingWorkspace />
          </main>
        ) : (
          <main className="workspace" style={{ flex: 1, minHeight: 0 }}>
            {!readOnly && <LeftPanel />}
            <div style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0 }}>
              {dcEditViewMode === '2d' ? (
                <Rack2DWorkspace />
              ) : (
                <section
                  className="viewport-stage"
                  onDragOver={onViewportDragOver}
                  onDrop={onViewportDrop}
                >
                  <RackScene
                    onRegisterScreenshot={onRegisterScreenshot}
                    onRegisterDragDrop={onRegisterDragDrop}
                  />
                  <ViewportHud />
                </section>
              )}
            </div>
            {!readOnly && <InspectorPanel />}
          </main>
        )}
      </div>
    );
  }

  // ================= SUB-MODE 1: DATACENTER HALL OVERVIEW (2 ROWS + OVERHEAD TRAYS) =================
  const rowARacks =
    dcConfig.layout === 'single-row' ? dcRacks : dcRacks.filter((r) => r.row === 'A');
  const rowBRacks =
    dcConfig.layout === 'single-row' ? [] : dcRacks.filter((r) => r.row === 'B');

  const renderRackRowCard = (entry: (typeof dcRacks)[number]) => {
    const isCooler = entry.unitKind === 'inrow-cooler';
    const isRollingUps = entry.unitKind === 'rolling-ups';
    const st = computeRackStats(entry.devices, resolveDeviceTemplate);
    const isSel = entry.id === activeRackId;
    return (
      <div
        key={entry.id}
        className={`dc-rack-card ${isSel ? 'active' : ''}`}
        onClick={() => selectDcRack(entry.id)}
      >
        <div className="dc-rack-card-top">
          <span className="mono-badge">{entry.code}</span>
          <strong>{entry.rack.name}</strong>
        </div>
        <div className="dc-rack-card-meta">
          {isCooler ? (
            <>
              <span>Кондиционер InRow</span>
              <span>Холод: {entry.coolingKw ?? 12} кВт</span>
            </>
          ) : isRollingUps ? (
            <>
              <span>Напольный ИБП на колёсах</span>
              <span>{((entry.upsRatedVa ?? 10000) / 1000).toFixed(0)} кВА</span>
            </>
          ) : (
            <>
              <span>
                {st.frontUsedU}/{entry.rack.units}U · {entry.devices.length} устр.
              </span>
              <span>
                {(st.totalPowerW / 1000).toFixed(2)} кВт · {st.totalWeightKg.toFixed(0)} кг
              </span>
            </>
          )}
        </div>
        {!readOnly && (
          <div className="dc-rack-card-actions" onClick={(e) => e.stopPropagation()}>
            {!isCooler && !isRollingUps && (
              <>
                <button
                  type="button"
                  className="tool-btn primary"
                  style={{ padding: '4px 8px', fontSize: 11, flex: 1 }}
                  onClick={() => enterDcRackEdit(entry.id, '2d')}
                  title="Открыть подрежим редактирования этого шкафа (2D / 3D / X-Ray / ГОСТ)"
                >
                  <Pencil size={12} />
                  Редактировать
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => addDcRack(entry.row, entry.id)}
                  title="Дублировать шкаф в этот ряд"
                >
                  <Copy size={13} />
                </button>
              </>
            )}
            {dcConfig.layout === 'cold-aisle' && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => moveDcRackRow(entry.id, entry.row === 'A' ? 'B' : 'A')}
                title={`Перенести в Ряд ${entry.row === 'A' ? 'B' : 'A'}`}
              >
                <ArrowLeftRight size={13} />
              </button>
            )}
            {dcRacks.length > 1 && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => removeDcRack(entry.id)}
                title="Удалить из зала"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const dcLeftAside = (
      <aside className="side-panel left-panel">
        <div className="inspector-header">
          <h2>
            <Building2 size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
            Машинный зал (ЦОД)
          </h2>
          <span className="mono-badge">{dcRacks.length} ст.</span>
        </div>

        <div className="panel-body">
          {!readOnly && (
            <>
              <div className="field">
                <label htmlFor="dc-name">Название машинного зала</label>
                <input
                  id="dc-name"
                  type="text"
                  className="text-input"
                  value={dcConfig.name}
                  onChange={(e) => updateDcConfig({ name: e.target.value })}
                />
              </div>

              <div className="field">
                <label>Компоновка рядов</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${dcConfig.layout === 'cold-aisle' ? 'active' : ''}`}
                    onClick={() => updateDcConfig({ layout: 'cold-aisle' })}
                  >
                    2 ряда (Коридор)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${dcConfig.layout === 'single-row' ? 'active' : ''}`}
                    onClick={() => updateDcConfig({ layout: 'single-row' })}
                  >
                    1 ряд
                  </button>
                </div>
              </div>

              {dcConfig.layout === 'cold-aisle' && (
                <div className="field">
                  <div className="field-row">
                    <label>Ширина холодного коридора</label>
                    <span className="mono-value">{dcConfig.aisleWidthMm} мм</span>
                  </div>
                  <input
                    type="range"
                    min={900}
                    max={2000}
                    step={100}
                    value={dcConfig.aisleWidthMm}
                    onChange={(e) => updateDcConfig({ aisleWidthMm: Number(e.target.value) })}
                  />
                </div>
              )}

              <div className="checkbox-stack">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={dcConfig.showOverheadTrays}
                    onChange={(e) => updateDcConfig({ showOverheadTrays: e.target.checked })}
                  />
                  Верхний кабельрост (оптика + 220В)
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={dcConfig.showRaisedFloor}
                    onChange={(e) => updateDcConfig({ showRaisedFloor: e.target.checked })}
                  />
                  Фальшпол и разметка коридоров
                </label>
              </div>

              <div className="dc-special-add-grid">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => addDcSpecialUnit('A', 'inrow-cooler')}
                  title="Добавить рядный прецизионный кондиционер InRow (12 кВт холода, снижает нагрев на теплокарте)"
                >
                  <Snowflake size={13} />
                  + InRow (12 кВт)
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => addDcSpecialUnit('B', 'rolling-ups')}
                  title="Добавить передвижной шкаф ИБП 10 кВА на колёсиках в ряд зала"
                >
                  <BatteryCharging size={13} />
                  + ИБП на колёсах
                </button>
              </div>
            </>
          )}

          {/* Row A List */}
          <div className="dc-row-section">
            <div className="dc-row-head">
              <span>{dcConfig.layout === 'single-row' ? 'Стойки зала' : 'Ряд A (Север)'}</span>
              {!readOnly && (
                <button
                  type="button"
                  className="cam-btn"
                  onClick={() => addDcRack('A')}
                  title="Добавить стойку в Ряд A"
                >
                  <Plus size={12} />
                  Добавить
                </button>
              )}
            </div>
            <div className="dc-rack-list">{rowARacks.map(renderRackRowCard)}</div>
          </div>

          {/* Row B List */}
          {dcConfig.layout === 'cold-aisle' && (
            <div className="dc-row-section">
              <div className="dc-row-head">
                <span>Ряд B (Юг, напротив)</span>
                {!readOnly && (
                  <button
                    type="button"
                    className="cam-btn"
                    onClick={() => addDcRack('B')}
                    title="Добавить стойку в Ряд B"
                  >
                    <Plus size={12} />
                    Добавить
                  </button>
                )}
              </div>
              <div className="dc-rack-list">
                {rowBRacks.length === 0 ? (
                  <p className="hint-line">В ряду B нет стоек. Нажмите «Добавить».</p>
                ) : (
                  rowBRacks.map(renderRackRowCard)
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
  );

  const dcCenterStage = (
      <section className="viewport-stage">
        <DatacenterScene
          cameraPreset={dcCamPreset}
          cameraTrigger={dcCamTrigger}
          connectMode={connectMode}
          pendingLinkRackId={pendingLinkRackId}
          onRackClick={handleSceneRackClick}
          onRegisterScreenshot={onRegisterScreenshot}
        />

        <div className="viewport-hud">
          {/* Top-left DC camera preset pills + Thermal & Click-Connect toggles */}
          <div className="dc-cam-bar">
            {(
              [
                ['iso', 'Изометрия'],
                ['top', 'План сверху'],
                ['aisle', 'Коридор'],
                ['side', 'Сбоку'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`cam-btn ${dcCamPreset === id ? 'active' : ''}`}
                onClick={() => {
                  setDcCamPreset(id);
                  setDcCamTrigger((n) => n + 1);
                }}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className={`cam-btn ${thermalMode ? 'active' : ''}`}
              onClick={toggleThermalMode}
              title="Включить теплокарту зала и подсветку холодного/горячего коридоров"
            >
              <Flame size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
              Теплокарта зала
            </button>
            {!readOnly && (
              <button
                type="button"
                className={`cam-btn ${connectMode ? 'active' : ''}`}
                onClick={() => {
                  setConnectMode((v) => !v);
                  setPendingLinkRackId(null);
                }}
                title="Соединить две стойки магистралью по кабельросту кликами прямо в 3D-зале"
              >
                <Link2 size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
                {connectMode ? 'Отмена связи' : 'Соединить кликом'}
              </button>
            )}
          </div>

          {/* Quick action banner for connect mode OR selected cabinet */}
          {connectMode && !readOnly ? (
            <div className="action-banner cable" style={{ top: 52 }}>
              <span>
                {pendingLinkRackId
                  ? `Точка А выбрана (${dcRacks.find((r) => r.id === pendingLinkRackId)?.code}) — кликните по второй стойке в 3D для прокладки кабеля (${linkType.toUpperCase()})`
                  : 'Режим соединения стоек: кликните по первой стойке в 3D, затем по второй'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConnectMode(false);
                  setPendingLinkRackId(null);
                }}
              >
                Завершить
              </button>
            </div>
          ) : (
            activeEntry &&
            !readOnly &&
            (!activeEntry.unitKind || activeEntry.unitKind === 'rack') && (
              <div className="action-banner build" style={{ top: 52 }}>
                <span>
                  Выбран шкаф <strong>{activeEntry.code}</strong> ({activeEntry.rack.name}) — двойной
                  клик по шкафу или кнопка справа откроет подрежим редактирования
                </span>
                <button
                  type="button"
                  onClick={() => enterDcRackEdit(activeEntry.id, '2d')}
                >
                  <Pencil size={13} />
                  Редактировать шкаф
                </button>
              </div>
            )
          )}

          {statusToast && <div className="toast-pill">{statusToast}</div>}

          <div className="hud-bottom-left">
            {buildViewportMouseHint('3d-dc', mouseConfig, hotkeyOverrides)}
          </div>

          <div className="hud-telemetry">
            <div className="tele-item">
              <span>Стойки</span>
              <strong>{dcRacks.length} шт.</strong>
            </div>
            <div className="tele-item">
              <span>Оборудование</span>
              <strong>{hallStats.totalDevices} шт.</strong>
            </div>
            <div className="tele-item">
              <span>Мощность зала</span>
              <strong>{(hallStats.totalPowerW / 1000).toFixed(2)} кВт</strong>
            </div>
            <div className="tele-item">
              <span>Масса</span>
              <strong>{hallStats.totalWeightKg.toFixed(0)} кг</strong>
            </div>
            <div className="tele-item">
              <span>Магистрали</span>
              <strong>{dcLinks.length}</strong>
            </div>
            {thermalMode && (
              <div className="tele-item">
                <span>Пик ({hallStats.hottestRackCode || '—'})</span>
                <strong style={{ color: hallStats.peakTempC >= 50 ? '#ef4444' : '#f59e0b' }}>
                  {hallStats.peakTempC.toFixed(1)}°C
                </strong>
              </div>
            )}
          </div>
        </div>
      </section>
  );

  const dcRightAside = (
      <aside className="side-panel right-panel">
        <div className="inspector-header">
          <h2>Управление залом</h2>
          <span className="mono-badge">{activeEntry?.code ?? '—'}</span>
        </div>

        <div className="panel-body">
          {/* Hall Engineering Calculation Card: 380V 3-phase / Cooling N+1 / Raised Floor kg/m2 */}
          <div className="passport-box">
            <div className="passport-box-title">
              <Zap size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              Инженерный расчёт зала (380В / Холод / Пол)
            </div>
            <div className="dc-eng-grid">
              <div>
                <span>Ввод 380В (3 фазы)</span>
                <strong>{hallStats.threePhaseCurrentA} А / фаза</strong>
              </div>
              <div>
                <span>Перекос Ряд A/B</span>
                <strong
                  style={{
                    color: hallStats.rowImbalancePct > 35 ? '#f59e0b' : 'var(--text-primary)',
                  }}
                >
                  {hallStats.rowImbalancePct}%
                </strong>
              </div>
              <div>
                <span>Холод (N+1)</span>
                <strong
                  style={{
                    color:
                      hallStats.totalCoolingKw >= hallStats.requiredCoolingN1Kw
                        ? '#10b981'
                        : '#f59e0b',
                  }}
                >
                  {hallStats.totalCoolingKw} / {hallStats.requiredCoolingN1Kw} кВт
                </strong>
              </div>
              <div>
                <span>Нагрузка на пол</span>
                <strong
                  style={{
                    color: hallStats.floorLoadKgM2 > 600 ? '#ef4444' : 'var(--text-primary)',
                  }}
                >
                  ~{hallStats.floorLoadKgM2} кг/м²
                </strong>
              </div>
            </div>
            {hallStats.totalRollingUpsVa > 0 && (
              <div style={{ fontSize: 10.5, color: '#10b981' }}>
                Напольные ИБП в зале: {(hallStats.totalRollingUpsVa / 1000).toFixed(0)} кВА
              </div>
            )}
          </div>

          {activeEntry && (!activeEntry.unitKind || activeEntry.unitKind === 'rack') && (
            <div className="passport-box">
              <div className="passport-box-title">
                Выбранный шкаф: {activeEntry.code}
              </div>
              <div style={{ fontSize: 12, fontWeight: 600 }}>{activeEntry.rack.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {activeEntry.rack.units}U · {activeEntry.rack.widthMm}×{activeEntry.rack.depthMm} мм ·{' '}
                {activeEntry.devices.length} устр. · {activeEntry.cables.length} внут. каб.
              </div>
              <div className="dc-open-grid">
                <button
                  type="button"
                  className="tool-btn primary"
                  onClick={() => enterDcRackEdit(activeEntry.id, '2d')}
                >
                  <LayoutGrid size={13} />
                  2D Сборка
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => enterDcRackEdit(activeEntry.id, 'build')}
                >
                  <Layers size={13} />
                  3D Шкаф
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => enterDcRackEdit(activeEntry.id, 'cable')}
                >
                  <Cable size={13} />
                  X-Ray
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => enterDcRackEdit(activeEntry.id, 'gost')}
                >
                  <Ruler size={13} />
                  ГОСТ
                </button>
              </div>
            </div>
          )}

          {/* Inter-Rack Overhead Trunk Cable Builder */}
          {!readOnly && dcRacks.length >= 2 && (
            <div className="passport-box">
              <div className="passport-box-title">Межшкафная магистраль (по кабельросту)</div>

              <div className="field">
                <label>Откуда (Стойка / Устройство)</label>
                <select
                  className="text-input"
                  value={effFromRackId}
                  onChange={(e) => setLinkFromRackId(e.target.value)}
                >
                  {dcRacks.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.rack.name}
                    </option>
                  ))}
                </select>
                {fromRackObj && fromRackObj.devices.length > 0 && (
                  <select
                    className="text-input"
                    value={effFromDevId}
                    onChange={(e) => setLinkFromDevId(e.target.value)}
                  >
                    {fromRackObj.devices.map((d) => (
                      <option key={d.instanceId} value={d.instanceId}>
                        {d.startUnit}U · {d.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="field">
                <label>Куда (Стойка / Устройство)</label>
                <select
                  className="text-input"
                  value={effToRackId}
                  onChange={(e) => setLinkToRackId(e.target.value)}
                >
                  {dcRacks
                    .filter((r) => r.id !== effFromRackId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.rack.name}
                      </option>
                    ))}
                </select>
                {toRackObj && toRackObj.devices.length > 0 && (
                  <select
                    className="text-input"
                    value={effToDevId}
                    onChange={(e) => setLinkToDevId(e.target.value)}
                  >
                    {toRackObj.devices.map((d) => (
                      <option key={d.instanceId} value={d.instanceId}>
                        {d.startUnit}U · {d.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="segmented full">
                {(
                  [
                    ['fiber', 'Оптика', '#06b6d4'],
                    ['utp', 'Медь', '#38bdf8'],
                    ['power', '220В', '#dc2626'],
                  ] as const
                ).map(([tp, lbl, defCol]) => (
                  <button
                    key={tp}
                    type="button"
                    className={`seg-btn ${linkType === tp ? 'active' : ''}`}
                    onClick={() => {
                      setLinkType(tp);
                      setLinkColor(defCol);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="color-swatches">
                {CABLE_COLOR_PRESETS[linkType].map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    className={`swatch-btn ${linkColor === p.hex ? 'active' : ''}`}
                    style={{ backgroundColor: p.hex }}
                    title={p.name}
                    onClick={() => setLinkColor(p.hex)}
                  />
                ))}
              </div>

              <div className="field">
                <input
                  type="text"
                  className="text-input"
                  placeholder="Маркировка (напр. TRUNK-10G)"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                />
              </div>
              <div className="field">
                <input
                  type="text"
                  className="text-input"
                  placeholder="VLAN (необязательно)"
                  value={linkVlan}
                  onChange={(e) => setLinkVlan(e.target.value)}
                />
              </div>

              <button type="button" className="tool-btn primary full" onClick={handleAddLink}>
                <Cable size={14} />
                Проложить по кабельросту
              </button>
            </div>
          )}

          {/* Inter-Rack Cable List */}
          <div className="field">
            <label>Межшкафные магистрали ({dcLinks.length})</label>
            {dcLinks.length === 0 ? (
              <p className="hint-line">Межшкафные кабели пока не проложены.</p>
            ) : (
              <div className="dc-links-list">
                {dcLinks.map((lnk) => {
                  const rA = dcRacks.find((r) => r.id === lnk.fromRackId);
                  const rB = dcRacks.find((r) => r.id === lnk.toRackId);
                  const lenM = estimateInterRackLengthMeters(lnk, layout);
                  return (
                    <div
                      key={lnk.id}
                      className={`dc-link-row ${lnk.id === selectedDcLinkId ? 'active' : ''}`}
                      onClick={() => selectDcLink(lnk.id)}
                    >
                      <span className="cable-dot" style={{ backgroundColor: lnk.color }} />
                      <div className="dc-link-info">
                        <strong>{lnk.label}</strong>
                        <span>
                          {rA?.code ?? '?'} ↔ {rB?.code ?? '?'} · ~{lenM.toFixed(1)} м
                          {lnk.vlan ? ` · ${lnk.vlan}` : ''}
                        </span>
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeDcLink(lnk.id);
                          }}
                          title="Удалить магистраль"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            className="secondary-btn full"
            onClick={handleExportHallExcel}
          >
            <FileSpreadsheet size={14} />
            Сводная смета ЦОД (.xlsx)
          </button>
        </div>
      </aside>
  );

  return (
    <DockWorkspaceLayout
      layoutKey="datacenter"
      className="workspace"
      defaultColumnWidthPx={288}
      contextMenu={panelCtxMenu}
      contextMenuItems={((): ContextMenuNode[] => {
        const st = useRackStore.getState();
        const canCopyActive = Boolean(
          activeEntry && (!activeEntry.unitKind || activeEntry.unitKind === 'rack')
        );
        return [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать шкаф',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            disabled: !canCopyActive,
            onClick: () => {
              if (!activeEntry) return;
              setDcClipboard(activeEntry.id);
              setToast(`Скопирован шкаф: ${activeEntry.code}`);
            },
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label: 'Вставить шкаф',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: readOnly || !dcClipboardRackId,
            onClick: () => {
              if (dcClipboardRackId) addDcRack(activeEntry?.row ?? 'A', dcClipboardRackId);
            },
          },
          { kind: 'separator' },
          {
            kind: 'action',
            prefId: 'common.undo',
            label: 'Отменить',
            shortcut: getHotkeyLabel('undo', hotkeyOverrides),
            icon: <Undo2 size={13} />,
            disabled: st.historyPast.length === 0,
            onClick: () => st.undo(),
          },
          {
            kind: 'action',
            prefId: 'common.redo',
            label: 'Повторить',
            shortcut: getHotkeyLabel('redo', hotkeyOverrides),
            icon: <Redo2 size={13} />,
            disabled: st.historyFuture.length === 0,
            onClick: () => st.redo(),
          },
          { kind: 'separator' },
          {
            kind: 'submenu',
            id: 'dc-view',
            prefId: 'group.view',
            label: 'Вид и зал',
            icon: <Eye size={13} />,
            children: [
              {
                kind: 'action',
                label: 'Теплокарта зала',
                checked: st.thermalMode,
                onClick: () => st.toggleThermalMode(),
              },
              {
                kind: 'action',
                label: 'Верхний кабельрост',
                checked: st.dcConfig.showOverheadTrays,
                keepOpen: true,
                onClick: () =>
                  st.updateDcConfig({ showOverheadTrays: !useRackStore.getState().dcConfig.showOverheadTrays }),
              },
              {
                kind: 'action',
                label: 'Фальшпол',
                checked: st.dcConfig.showRaisedFloor,
                keepOpen: true,
                onClick: () =>
                  st.updateDcConfig({ showRaisedFloor: !useRackStore.getState().dcConfig.showRaisedFloor }),
              },
            ],
          },
        ];
      })()}
      onCloseContextMenu={() => setPanelCtxMenu(null)}
      onMouseDown={(e) => {
        if (e.button === 2) dcRmbRef.current = { x: e.clientX, y: e.clientY };
      }}
      onContextMenu={(e) => {
        const st = dcRmbRef.current;
        dcRmbRef.current = null;
        if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
        const rs = useRackStore.getState();
        if (rs.dcContextMenu || rs.contextMenu) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('.ctx-menu, input, textarea, select')) return;
        e.preventDefault();
        setPanelCtxMenu({ x: e.clientX, y: e.clientY });
      }}
      panels={[
        {
          id: 'dc-left',
          title: 'Машинный зал',
          defaultSide: 'left',
          defaultOrder: 0,
          content: dcLeftAside,
        },
        {
          id: 'dc-right',
          title: 'Управление залом',
          defaultSide: 'right',
          defaultOrder: 0,
          content: dcRightAside,
        },
      ]}
    >
      {dcCenterStage}
    </DockWorkspaceLayout>
  );
};
