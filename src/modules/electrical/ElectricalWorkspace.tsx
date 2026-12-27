import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  Download,
  FolderKanban,
  HelpCircle,
  Moon,
  Plus,
  Redo2,
  Save,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';
import {
  DIN_CATALOG,
  DIN_KIND_LABELS,
  DIN_MODULE_WIDTH_MM,
  ENCLOSURE_PRESETS,
  resolveDinTemplate,
} from './catalog';
import './electrical.css';
import { ElectricalWizardModal } from './ElectricalWizardModal';
import { maxBreakerForCopperCable, runPueAudit } from './pueEngine';
import {
  CableCoresMode,
  DinModuleKind,
  EarthingSystem,
  PhaseId,
  PlacedDinModule,
  SupplyType,
} from './types';
import { canPlaceDinModule, useElectricalStore } from './useElectricalStore';

interface ElectricalWorkspaceProps {
  projectName: string;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenProjectManager: () => void;
  onManualSave: () => void;
}

const SLOT_PX = 46; // 1M = 17.5 mm -> 46 px in 2D view

const PHASE_COLORS: Record<PhaseId, string> = {
  L1: '#eab308', // Жёлтый / L1 (ГОСТ 33542)
  L2: '#22c55e', // Зелёный / L2
  L3: '#ef4444', // Красный / L3
  '3P': '#6366f1', // 3-фазный
};

const KIND_ORDER: DinModuleKind[] = [
  'mcb',
  'rcd',
  'rcbo',
  'voltage-relay',
  'load-switch',
  'contactor',
  'cross-module',
  'meter',
  'spd',
  'din-psu',
  'busbar-n',
  'busbar-pe',
];

export const ElectricalWorkspace: React.FC<ElectricalWorkspaceProps> = ({
  projectName,
  saveStatus,
  theme,
  onToggleTheme,
  onOpenProjectManager,
  onManualSave,
}) => {
  const [leftTab, setLeftTab] = useState<'catalog' | 'enclosure' | 'pue'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<DinModuleKind | 'all'>('all');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [dragInfo, setDragInfo] = useState<
    { kind: 'catalog'; templateId: string; widthM: number } | { kind: 'move'; moduleId: string; widthM: number } | null
  >(null);
  const [hoverSlot, setHoverSlot] = useState<{ railIndex: number; slotM: number } | null>(null);

  const enclosure = useElectricalStore((s) => s.enclosure);
  const modules = useElectricalStore((s) => s.modules);
  const wizardInput = useElectricalStore((s) => s.wizardInput);
  const selectedModuleId = useElectricalStore((s) => s.selectedModuleId);
  const showHumanHints = useElectricalStore((s) => s.showHumanHints);
  const disclaimerAccepted = useElectricalStore((s) => s.disclaimerAccepted);
  const statusToast = useElectricalStore((s) => s.statusToast);
  const canUndo = useElectricalStore((s) => s.historyPast.length > 0);
  const canRedo = useElectricalStore((s) => s.historyFuture.length > 0);

  const selectModule = useElectricalStore((s) => s.selectModule);
  const setShowHumanHints = useElectricalStore((s) => s.setShowHumanHints);
  const acceptDisclaimer = useElectricalStore((s) => s.acceptDisclaimer);
  const setToast = useElectricalStore((s) => s.setToast);
  const undo = useElectricalStore((s) => s.undo);
  const redo = useElectricalStore((s) => s.redo);
  const updateEnclosure = useElectricalStore((s) => s.updateEnclosure);
  const applyEnclosurePreset = useElectricalStore((s) => s.applyEnclosurePreset);
  const applyWizard = useElectricalStore((s) => s.applyWizard);
  const addModuleAt = useElectricalStore((s) => s.addModuleAt);
  const moveModule = useElectricalStore((s) => s.moveModule);
  const updateModule = useElectricalStore((s) => s.updateModule);
  const toggleModuleSwitch = useElectricalStore((s) => s.toggleModuleSwitch);
  const removeModule = useElectricalStore((s) => s.removeModule);
  const duplicateModule = useElectricalStore((s) => s.duplicateModule);
  const autoBalancePhases = useElectricalStore((s) => s.autoBalancePhases);
  const exportElectricalProject = useElectricalStore((s) => s.exportElectricalProject);

  // Auto-hide toast
  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [statusToast, setToast]);

  // Keyboard shortcuts (Ctrl+Z / Ctrl+Y / Del)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return;
        }
        if (e.code === 'KeyY') {
          e.preventDefault();
          redo();
          return;
        }
        if (e.code === 'KeyS') {
          e.preventDefault();
          onManualSave();
          return;
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedModuleId) {
        removeModule(selectedModuleId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, selectedModuleId, removeModule, onManualSave]);

  const audit = useMemo(() => runPueAudit(enclosure, modules), [enclosure, modules]);

  // Map moduleId -> highest severity issue
  const moduleIssueMap = useMemo(() => {
    const map = new Map<string, 'error' | 'warning' | 'info'>();
    for (const iss of audit.issues) {
      if (!iss.moduleId) continue;
      const cur = map.get(iss.moduleId);
      if (iss.severity === 'error' || !cur) {
        map.set(iss.moduleId, iss.severity);
      } else if (iss.severity === 'warning' && cur === 'info') {
        map.set(iss.moduleId, 'warning');
      }
    }
    return map;
  }, [audit]);

  // Compute live energized state per module based on input breaker, master switch, and parent RCD
  const energizedMap = useMemo(() => {
    const firstInput = modules.find(
      (m) =>
        m.railIndex === 0 &&
        m.slotM === 0 &&
        (resolveDinTemplate(m.templateId)?.kind === 'mcb' ||
          resolveDinTemplate(m.templateId)?.kind === 'load-switch')
    );
    const inputOn = firstInput ? firstInput.isOn : true;
    const masterSwitch = modules.find(
      (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== firstInput?.id
    );
    const masterOn = masterSwitch ? masterSwitch.isOn : true;

    const rcdState = new Map<string, boolean>();
    for (const m of modules) {
      if (resolveDinTemplate(m.templateId)?.kind === 'rcd') {
        rcdState.set(m.id, m.isOn);
      }
    }

    const res = new Map<string, boolean>();
    for (const m of modules) {
      if (m.id === firstInput?.id) {
        res.set(m.id, m.isOn);
        continue;
      }
      if (!inputOn) {
        res.set(m.id, false);
        continue;
      }
      if (m.id === masterSwitch?.id) {
        res.set(m.id, m.isOn);
        continue;
      }
      const blockedByMaster =
        !masterOn &&
        !m.isNonDisconnectable &&
        resolveDinTemplate(m.templateId)?.kind !== 'voltage-relay' &&
        resolveDinTemplate(m.templateId)?.kind !== 'cross-module' &&
        resolveDinTemplate(m.templateId)?.kind !== 'meter';
      if (blockedByMaster) {
        res.set(m.id, false);
        continue;
      }
      if (m.rcdGroupId && rcdState.get(m.rcdGroupId) === false) {
        res.set(m.id, false);
        continue;
      }
      res.set(m.id, m.isOn);
    }
    return res;
  }, [modules]);

  const rcdList = useMemo(
    () => modules.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'rcd'),
    [modules]
  );

  const selectedModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId) ?? null,
    [modules, selectedModuleId]
  );
  const selectedTemplate = selectedModule
    ? resolveDinTemplate(selectedModule.templateId) ?? null
    : null;

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return DIN_CATALOG.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.vendor.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [catalogSearch, kindFilter]);

  const handleExportJson = () => {
    const payload = exportElectricalProject();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safe = (enclosure.name || 'shield-din').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');
    a.href = url;
    a.download = `${safe}.din.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast('Проект электрощита экспортирован в JSON');
  };

  const trackWidthPx = enclosure.modulesPerRail * SLOT_PX;

  const uniqueNBuses = useMemo(() => {
    const set = new Set<string>(['N-ввод']);
    for (const m of rcdList) {
      if (m.neutralBusId?.trim()) set.add(m.neutralBusId.trim());
    }
    return Array.from(set);
  }, [rcdList]);

  const handleSlotDrop = (railIndex: number, slotM: number) => {
    if (!dragInfo) return;
    if (dragInfo.kind === 'catalog') {
      addModuleAt(dragInfo.templateId, railIndex, slotM);
    } else {
      moveModule(dragInfo.moduleId, railIndex, slotM);
    }
    setDragInfo(null);
    setHoverSlot(null);
  };

  return (
    <div className="elec-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-projects-btn"
            onClick={onOpenProjectManager}
            title="Вернуться в Менеджер проектов"
          >
            <FolderKanban size={14} />
            Проекты
          </button>
          <div className="brand">
            <Zap size={18} className="brand-icon" style={{ color: '#f59e0b' }} />
            <span className="brand-title">RackForge DIN</span>
          </div>
          <button
            type="button"
            className="topbar-project-save-pill"
            onClick={onManualSave}
            title="Сохранить электрощит в локальной базе (Ctrl+S)"
          >
            <span className={`save-dot ${saveStatus === 'saving' ? 'saving' : ''}`} />
            <span className="proj-name">{projectName}</span>
            <Save size={12} />
          </button>
          <div className="rack-pill-group">
            <span className="mono-badge">{enclosure.totalModules}М</span>
            <span className="mono-badge">
              {enclosure.supplyType === '3p-400' ? '380В' : '230В'} · {enclosure.earthing.toUpperCase()}
            </span>
          </div>
          <div className="divider-v" />
          <button
            type="button"
            className="icon-btn"
            disabled={!canUndo}
            style={!canUndo ? { opacity: 0.38 } : undefined}
            onClick={undo}
            title="Отменить (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!canRedo}
            style={!canRedo ? { opacity: 0.38 } : undefined}
            onClick={redo}
            title="Повторить (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>

        <div className="topbar-center">
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => setWizardOpen(true)}
            title="Пошаговый опросник для автосборки безопасного щита по ПУЭ"
          >
            <Sparkles size={14} />
            Мастер щитка
          </button>
          {enclosure.supplyType === '3p-400' && (
            <button
              type="button"
              className="tool-btn"
              onClick={autoBalancePhases}
              title="Автоматически выровнять нагрузку по фазам L1 / L2 / L3"
            >
              <Scale size={14} />
              Баланс фаз
            </button>
          )}
          <button
            type="button"
            className={`tool-btn ${showHumanHints ? 'active' : ''}`}
            onClick={() => setShowHumanHints(!showHumanHints)}
            title="Показывать понятные пояснения к каждому аппарату"
          >
            <HelpCircle size={14} />
            Пояснения
          </button>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className={`tool-btn ${audit.errorCount > 0 ? 'audit-has-errors' : audit.warningCount > 0 ? 'audit-has-warns' : ''}`}
            onClick={() => setLeftTab('pue')}
            title="Открыть панель проверок ПУЭ «Анти-авось»"
          >
            {audit.errorCount > 0 ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
            Анти-авось: {audit.score}/100
            {(audit.errorCount > 0 || audit.warningCount > 0) && (
              <span className={`audit-badge ${audit.errorCount > 0 ? 'error' : 'warning'}`}>
                {audit.errorCount > 0 ? audit.errorCount : audit.warningCount}
              </span>
            )}
          </button>
          <button type="button" className="tool-btn" onClick={handleExportJson}>
            <Download size={14} />
            JSON
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onToggleTheme}
            title="Сменить тему"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Mandatory Electrical Safety Disclaimer */}
      {!disclaimerAccepted && (
        <div className="elec-disclaimer-bar">
          <span>
            <strong>Техника безопасности:</strong> расчёт и компоновка носят справочно-проектный
            характер (ПУЭ-7, СП 256). Любые электромонтажные работы выполняются строго при снятом
            напряжении и проверке индикатором квалифицированным специалистом.
          </span>
          <button type="button" className="cam-btn" onClick={acceptDisclaimer}>
            Понятно
          </button>
        </div>
      )}

      <main className="elec-workspace">
        {/* Left Panel: DIN Catalog / Enclosure & Input / Anti-Avos PUE */}
        <aside className="side-panel left-panel">
          <div className="panel-tabs">
            <button
              type="button"
              className={`panel-tab ${leftTab === 'catalog' ? 'active' : ''}`}
              onClick={() => setLeftTab('catalog')}
            >
              <Box size={14} />
              Модулька
            </button>
            <button
              type="button"
              className={`panel-tab ${leftTab === 'enclosure' ? 'active' : ''}`}
              onClick={() => setLeftTab('enclosure')}
            >
              <Sliders size={14} />
              Щит / Ввод
            </button>
            <button
              type="button"
              className={`panel-tab ${leftTab === 'pue' ? 'active' : ''}`}
              onClick={() => setLeftTab('pue')}
            >
              <ShieldAlert size={14} />
              ПУЭ ({audit.issues.length})
            </button>
          </div>

          <div className="panel-body">
            {leftTab === 'catalog' && (
              <>
                <div className="search-box">
                  <Search size={14} />
                  <input
                    type="text"
                    placeholder="Поиск: C16, УЗО 10мА, РКН, IEK..."
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                  />
                </div>

                <div className="elec-chip-group" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className={`elec-chip ${kindFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setKindFilter('all')}
                  >
                    Все
                  </button>
                  {KIND_ORDER.slice(0, 6).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`elec-chip ${kindFilter === k ? 'active' : ''}`}
                      onClick={() => setKindFilter(k)}
                    >
                      {DIN_KIND_LABELS[k].split(' ')[0]}
                    </button>
                  ))}
                </div>

                <div className="catalog-list">
                  {filteredCatalog.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="catalog-card"
                      draggable
                      onDragStart={() =>
                        setDragInfo({ kind: 'catalog', templateId: tpl.id, widthM: tpl.widthM })
                      }
                      onDragEnd={() => {
                        setDragInfo(null);
                        setHoverSlot(null);
                      }}
                    >
                      <div className="catalog-card-info">
                        <strong>{tpl.name}</strong>
                        <span>
                          {tpl.vendor} · {tpl.widthM}М ({(tpl.widthM * DIN_MODULE_WIDTH_MM).toFixed(1)}{' '}
                          мм)
                        </span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => addModuleAt(tpl.id)}
                        title="Добавить на свободное место DIN-рейки"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            {leftTab === 'enclosure' && (
              <div className="rack-settings">
                <div className="field">
                  <label>Название щита</label>
                  <input
                    type="text"
                    className="text-input"
                    value={enclosure.name}
                    onChange={(e) => updateEnclosure({ name: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Корпус (типоразмер DIN)</label>
                  <select
                    className="text-input"
                    value={
                      ENCLOSURE_PRESETS.find(
                        (p) =>
                          p.railsCount === enclosure.railsCount &&
                          p.modulesPerRail === enclosure.modulesPerRail &&
                          p.kind === enclosure.kind
                      )?.id ?? ''
                    }
                    onChange={(e) => applyEnclosurePreset(e.target.value)}
                  >
                    {ENCLOSURE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Сеть ввода</label>
                  <div className="segmented full">
                    {(
                      [
                        ['1p-230', '1Ф 230В'],
                        ['3p-400', '3Ф 380В'],
                      ] as [SupplyType, string][]
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${enclosure.supplyType === id ? 'active' : ''}`}
                        onClick={() => updateEnclosure({ supplyType: id })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label>Система заземления</label>
                  <div className="segmented full">
                    {(
                      [
                        ['tn-c-s', 'TN-C-S'],
                        ['tn-c', 'TN-C (2-пров.)'],
                        ['tt', 'TT'],
                      ] as [EarthingSystem, string][]
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${enclosure.earthing === id ? 'active' : ''}`}
                        onClick={() => updateEnclosure({ earthing: id })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {enclosure.earthing === 'tn-c' && (
                  <div className="elec-tnc-box">
                    <div className="elec-tnc-head">
                      <AlertTriangle size={14} />
                      <strong>2-проводный старый фонд (без PE)</strong>
                    </div>
                    <div className="segmented full">
                      {(
                        [
                          ['2-wire', '2 жилы (L+N)'],
                          ['3-wire-future-pe', '3 жилы на вырост'],
                        ] as [CableCoresMode, string][]
                      ).map(([id, lbl]) => (
                        <button
                          key={id}
                          type="button"
                          className={`seg-btn ${enclosure.cableCoresMode === id ? 'active' : ''}`}
                          onClick={() => updateEnclosure({ cableCoresMode: id })}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <label className="check-row" style={{ fontSize: 11 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(enclosure.hasPeJumperViolation)}
                        onChange={(e) =>
                          updateEnclosure({ hasPeJumperViolation: e.target.checked })
                        }
                      />
                      Тест «Анти-авось»: перемычка N→PE
                    </label>
                    <label className="check-row" style={{ fontSize: 11 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(enclosure.groundedToPipesViolation)}
                        onChange={(e) =>
                          updateEnclosure({ groundedToPipesViolation: e.target.checked })
                        }
                      />
                      Тест «Анти-авось»: земля на трубы
                    </label>
                  </div>
                )}

                <div className="elec-row-2">
                  <div className="field">
                    <label>Вводной автомат (А)</label>
                    <select
                      className="text-input"
                      value={enclosure.incomingBreakerA}
                      onChange={(e) =>
                        updateEnclosure({ incomingBreakerA: Number(e.target.value) })
                      }
                    >
                      {[16, 25, 32, 40, 50, 63].map((a) => (
                        <option key={a} value={a}>
                          {a} А
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Монтаж ПуГВ (мм²)</label>
                    <select
                      className="text-input"
                      value={enclosure.internalWireMm2}
                      onChange={(e) =>
                        updateEnclosure({ internalWireMm2: Number(e.target.value) })
                      }
                    >
                      {[2.5, 4, 6, 10].map((s) => (
                        <option key={s} value={s}>
                          {s} мм²
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {leftTab === 'pue' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {audit.issues.length === 0 ? (
                  <div className="elec-human-hint-box">
                    <strong>
                      <CheckCircle2 size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                      Проверка ПУЭ пройдена (100/100)
                    </strong>
                    Кабели защищены, УЗО и шины N настроены корректно, опасных ошибок не обнаружено.
                  </div>
                ) : (
                  audit.issues.map((iss) => (
                    <div
                      key={iss.id}
                      className={`elec-issue-card ${iss.severity}`}
                      onClick={() => {
                        if (iss.moduleId) selectModule(iss.moduleId);
                      }}
                    >
                      <div className="elec-issue-head">
                        <span>{iss.ruleRef}</span>
                        <span>
                          {iss.severity === 'error'
                            ? 'ОШИБКА'
                            : iss.severity === 'warning'
                              ? 'ВНИМАНИЕ'
                              : 'СОВЕТ'}
                        </span>
                      </div>
                      <strong>{iss.title}</strong>
                      <p>{iss.detail}</p>
                      <div className="elec-issue-fix">Решение: {iss.fixHint}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Center 2D DIN Enclosure Canvas */}
        <section
          className="elec-stage"
          onClick={() => selectModule(null)}
        >
          <div className="elec-stage-scroll">
            <div
              className={`elec-enclosure-frame ${enclosure.kind === 'industrial-nku' ? 'nku' : ''}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="elec-enclosure-head">
                <div className="elec-enclosure-title">
                  <strong>{enclosure.name}</strong>
                  <span>
                    {enclosure.railsCount} рейки × {enclosure.modulesPerRail}М ={' '}
                    {enclosure.totalModules}М (шаг 17.5 мм) · {enclosure.ipRating} · ПуГВ{' '}
                    {enclosure.internalWireMm2} мм²
                  </span>
                </div>
                <span
                  className={`audit-score-pill ${audit.status}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setLeftTab('pue')}
                >
                  ПУЭ: {audit.score}/100 ({audit.errorCount} ош.)
                </span>
              </div>

              {/* Top Neutral & PE Busbars */}
              <div className="elec-busbar-row">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {uniqueNBuses.map((bus) => (
                    <span key={bus} className="elec-bus-pill n-bus">
                      Шина {bus}
                    </span>
                  ))}
                </div>
                {enclosure.earthing === 'tn-c' ? (
                  <span className="elec-bus-pill pe-disabled">
                    {enclosure.cableCoresMode === '3-wire-future-pe'
                      ? 'PE: жилы изолированы (на вырост, без перемычки!)'
                      : 'PE отсутствует (2-проводный старый фонд TN-C)'}
                  </span>
                ) : (
                  <span className="elec-bus-pill pe-bus">
                    Шина PE (жёлто-зелёная, неразрывная)
                  </span>
                )}
              </div>

              {/* DIN Rails (35 mm) */}
              {Array.from({ length: enclosure.railsCount }, (_, railIndex) => {
                const railMods = modules
                  .filter((m) => m.railIndex === railIndex)
                  .sort((a, b) => a.slotM - b.slotM);
                const usedOnRail = railMods.reduce(
                  (acc, m) => acc + (resolveDinTemplate(m.templateId)?.widthM ?? 1),
                  0
                );

                return (
                  <div key={`rail-${railIndex}`} className="elec-rail-block">
                    <div className="elec-rail-meta">
                      <span>DIN-рейка #{railIndex + 1}</span>
                      <span>
                        Занято {usedOnRail} / {enclosure.modulesPerRail}М
                      </span>
                    </div>

                    <div
                      className="elec-rail-track"
                      style={{ width: `${trackWidthPx}px` }}
                    >
                      <div className="elec-din-metal-bar" />

                      {/* Empty Drop Slots (1M = 17.5mm) */}
                      {Array.from({ length: enclosure.modulesPerRail }, (_, slotM) => {
                        const isHover =
                          hoverSlot?.railIndex === railIndex && hoverSlot?.slotM === slotM;
                        const canFit =
                          isHover && dragInfo
                            ? canPlaceDinModule(
                                modules,
                                enclosure,
                                railIndex,
                                slotM,
                                dragInfo.widthM,
                                dragInfo.kind === 'move' ? dragInfo.moduleId : undefined
                              )
                            : false;
                        return (
                          <div
                            key={`slot-${railIndex}-${slotM}`}
                            className={`elec-slot-cell ${isHover ? (canFit ? 'hover-ok' : 'hover-bad') : ''}`}
                            style={{
                              left: `${slotM * SLOT_PX}px`,
                              width: `${SLOT_PX}px`,
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setHoverSlot({ railIndex, slotM });
                            }}
                            onDragLeave={() => {
                              if (
                                hoverSlot?.railIndex === railIndex &&
                                hoverSlot?.slotM === slotM
                              ) {
                                setHoverSlot(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleSlotDrop(railIndex, slotM);
                            }}
                          >
                            {slotM + 1}
                          </div>
                        );
                      })}

                      {/* Installed DIN Modules */}
                      {railMods.map((mod: PlacedDinModule) => {
                        const tpl = resolveDinTemplate(mod.templateId);
                        if (!tpl) return null;
                        const wPx = tpl.widthM * SLOT_PX - 4;
                        const leftPx = mod.slotM * SLOT_PX + 2;
                        const isSel = selectedModuleId === mod.id;
                        const sev = moduleIssueMap.get(mod.id);
                        const isEnergized = energizedMap.get(mod.id) ?? true;
                        const ratingBadge =
                          tpl.kind === 'mcb'
                            ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
                            : tpl.kind === 'rcd'
                              ? `${tpl.ratedA}A/${tpl.diffMa}мА`
                              : tpl.kind === 'rcbo'
                                ? `${tpl.curve ?? 'C'}${tpl.ratedA}/${tpl.diffMa}`
                                : tpl.shortName;

                        const cableText = mod.cableMm2
                          ? enclosure.earthing === 'tn-c' && enclosure.cableCoresMode === '2-wire'
                            ? `2×${mod.cableMm2}`
                            : `${mod.phase === '3P' ? '5' : '3'}×${mod.cableMm2}`
                          : mod.neutralBusId ?? '';

                        return (
                          <div
                            key={mod.id}
                            className={`elec-din-module ${isSel ? 'selected' : ''} ${sev === 'error' ? 'has-error' : ''} ${!isEnergized ? 'de-energized' : ''}`}
                            style={{
                              left: `${leftPx}px`,
                              width: `${wPx}px`,
                              backgroundColor: tpl.bodyColor,
                            }}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDragInfo({
                                kind: 'move',
                                moduleId: mod.id,
                                widthM: tpl.widthM,
                              });
                              selectModule(mod.id);
                            }}
                            onDragEnd={() => {
                              setDragInfo(null);
                              setHoverSlot(null);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectModule(mod.id);
                            }}
                            title={`${mod.label} (${tpl.name})${mod.humanNote ? '\n' + mod.humanNote : ''}`}
                          >
                            {sev === 'error' && (
                              <span className="elec-mod-err-dot" title="Ошибка ПУЭ — кликните для подробностей">
                                !
                              </span>
                            )}
                            <div
                              className="elec-mod-phase-bar"
                              style={{ backgroundColor: PHASE_COLORS[mod.phase] }}
                            />
                            <div className="elec-mod-vendor-row">
                              <span>{tpl.vendor.slice(0, 6)}</span>
                              <span style={{ color: tpl.accentColor }}>{mod.phase}</span>
                            </div>
                            <div className="elec-mod-rating">{ratingBadge}</div>
                            <button
                              type="button"
                              className={`elec-mod-toggle-btn ${mod.isOn ? 'on' : 'off'}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleModuleSwitch(mod.id);
                              }}
                              title="Клик — переключить тумблер ВКЛ / ВЫКЛ"
                            >
                              <span
                                className={`elec-mod-status-led ${mod.isOn ? 'on' : 'off'}`}
                              />
                              {mod.isOn ? 'I' : 'O'}
                            </button>
                            <div className="elec-mod-label">{mod.label}</div>
                            {cableText && <div className="elec-mod-cable-chip">{cableText}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {showHumanHints && (
              <div
                className="elec-human-hint-box"
                style={{ maxWidth: Math.max(580, trackWidthPx + 36), width: '100%' }}
              >
                <strong>Подсказка по работе в 2D DIN-редакторе</strong>
                Перетаскивайте аппараты по DIN-рейкам или из каталога слева. Кликайте по тумблерам{' '}
                <b>I / O</b>, чтобы увидеть, какие линии обесточиваются при выключении вводного
                автомата, Мастер-выключателя или УЗО (неотключаемые линии останутся активными).
              </div>
            )}
          </div>

          {/* Bottom Load & Phase Balance Strip */}
          <div className="elec-bottom-strip">
            <div className="elec-phase-pills">
              <span className="elec-phase-pill">
                <span className="elec-phase-dot" style={{ background: PHASE_COLORS.L1 }} />
                L1: {(audit.phaseLoadW.L1 / 1000).toFixed(1)} кВт ({audit.phaseCurrentA.L1} А)
              </span>
              {enclosure.supplyType === '3p-400' && (
                <>
                  <span className="elec-phase-pill">
                    <span className="elec-phase-dot" style={{ background: PHASE_COLORS.L2 }} />
                    L2: {(audit.phaseLoadW.L2 / 1000).toFixed(1)} кВт ({audit.phaseCurrentA.L2} А)
                  </span>
                  <span className="elec-phase-pill">
                    <span className="elec-phase-dot" style={{ background: PHASE_COLORS.L3 }} />
                    L3: {(audit.phaseLoadW.L3 / 1000).toFixed(1)} кВт ({audit.phaseCurrentA.L3} А)
                  </span>
                  <span className="elec-phase-pill">
                    Перекос: <strong>{audit.phaseImbalancePct}%</strong>
                  </span>
                </>
              )}
            </div>
            <div className="elec-phase-pills">
              <span className="elec-phase-pill">
                Установлено: <strong>{audit.totalModulesUsed}/{audit.totalModulesCapacity}М</strong>{' '}
                (резерв {audit.reservePct}%)
              </span>
              <span className="elec-phase-pill">
                Расчётная (СП 256): <strong>{(audit.demandLoadW / 1000).toFixed(1)} кВт</strong> (
                {audit.totalCurrentA} А)
              </span>
            </div>
          </div>

          {statusToast && <div className="toast-pill">{statusToast}</div>}
        </section>

        {/* Right Inspector Panel */}
        <aside className="side-panel right-panel">
          <div className="inspector-header">
            <h2>{selectedModule ? 'Параметры модуля' : 'Сводка щита'}</h2>
            {selectedModule && (
              <span className="mono-badge">
                Рейка {selectedModule.railIndex + 1} · слот {selectedModule.slotM + 1}
              </span>
            )}
          </div>

          <div className="panel-body">
            {selectedModule && selectedTemplate ? (
              <>
                <div className="field">
                  <label>Подпись линии (на пластрон)</label>
                  <input
                    type="text"
                    className="text-input"
                    value={selectedModule.label}
                    onChange={(e) =>
                      updateModule(selectedModule.id, { label: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label>Модель</label>
                  <div className="hint-line">
                    <strong>{selectedTemplate.name}</strong> ({selectedTemplate.vendor},{' '}
                    {selectedTemplate.widthM}М)
                  </div>
                </div>

                {enclosure.supplyType === '3p-400' && selectedTemplate.poles < 3 && (
                  <div className="field">
                    <label>Фаза подключения (ГОСТ 33542)</label>
                    <div className="segmented full">
                      {(['L1', 'L2', 'L3'] as PhaseId[]).map((ph) => (
                        <button
                          key={ph}
                          type="button"
                          className={`seg-btn ${selectedModule.phase === ph ? 'active' : ''}`}
                          onClick={() => updateModule(selectedModule.id, { phase: ph })}
                        >
                          {ph}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(selectedTemplate.kind === 'mcb' || selectedTemplate.kind === 'rcbo') && (
                  <>
                    <div className="elec-row-2">
                      <div className="field">
                        <label>Кабель линии (мм²)</label>
                        <select
                          className="text-input"
                          value={selectedModule.cableMm2 ?? 2.5}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              cableMm2: Number(e.target.value),
                            })
                          }
                        >
                          {[1.5, 2.5, 4, 6, 10].map((s) => (
                            <option key={s} value={s}>
                              {s} мм² (макс. {maxBreakerForCopperCable(s)}А)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field">
                        <label>Нагрузка (Вт)</label>
                        <input
                          type="number"
                          className="text-input"
                          min={0}
                          max={15000}
                          step={100}
                          value={selectedModule.loadW ?? 0}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              loadW: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                    </div>

                    {selectedTemplate.kind === 'mcb' && rcdList.length > 0 && (
                      <div className="field">
                        <label>Группа УЗО</label>
                        <select
                          className="text-input"
                          value={selectedModule.rcdGroupId ?? ''}
                          onChange={(e) => {
                            const rcdId = e.target.value || undefined;
                            const rcd = rcdList.find((r) => r.id === rcdId);
                            updateModule(selectedModule.id, {
                              rcdGroupId: rcdId,
                              neutralBusId: rcd?.neutralBusId,
                            });
                          }}
                        >
                          <option value="">Без группового УЗО</option>
                          {rcdList.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label} ({r.neutralBusId ?? 'N'})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="checkbox-stack">
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedModule.isWetZone)}
                          onChange={(e) =>
                            updateModule(selectedModule.id, { isWetZone: e.target.checked })
                          }
                        />
                        Влажная зона (ванная / стиралка / бойлер)
                      </label>
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedModule.isNonDisconnectable)}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              isNonDisconnectable: e.target.checked,
                            })
                          }
                        />
                        Неотключаемая линия (мимо Мастер-выкл.)
                      </label>
                    </div>
                  </>
                )}

                {selectedTemplate.kind === 'rcd' && (
                  <div className="field">
                    <label>Нулевая шина после УЗО (должна быть уникальной!)</label>
                    <input
                      type="text"
                      className="text-input"
                      value={selectedModule.neutralBusId ?? ''}
                      placeholder="напр. N1, N2, N3"
                      onChange={(e) =>
                        updateModule(selectedModule.id, { neutralBusId: e.target.value })
                      }
                    />
                  </div>
                )}

                <div className="field">
                  <label className="check-row" style={{ color: '#f59e0b' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedModule.peBrokenViolation)}
                      onChange={(e) =>
                        updateModule(selectedModule.id, {
                          peBrokenViolation: e.target.checked,
                        })
                      }
                    />
                    Тест ПУЭ 1.7.145: завести PE в аппарат (ошибка)
                  </label>
                </div>

                {showHumanHints && (
                  <div className="elec-human-hint-box">
                    <strong>Зачем этот аппарат здесь</strong>
                    {selectedModule.humanNote || selectedTemplate.humanExplain}
                  </div>
                )}

                <div className="action-stack">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => duplicateModule(selectedModule.id)}
                  >
                    <Copy size={14} />
                    Дублировать модуль
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => removeModule(selectedModule.id)}
                  >
                    <Trash2 size={14} />
                    Удалить с DIN-рейки
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="elec-human-hint-box">
                  <strong>Конструктор электрощитов (v2.0-alpha)</strong>
                  Нажмите <b>«Мастер щитка»</b> для автосборки безопасного щита по ПУЭ или кликните
                  по любому модулю на DIN-рейке, чтобы настроить кабель, фазу и группу УЗО.
                </div>
                <div className="viewer-kv-list">
                  <div className="viewer-kv-row">
                    <span>Ввод</span>
                    <strong>
                      {enclosure.supplyType === '3p-400' ? '380В (3Ф)' : '230В (1Ф)'} ·{' '}
                      {enclosure.incomingBreakerA}А
                    </strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Заземление</span>
                    <strong>{enclosure.earthing.toUpperCase()}</strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Кабель линий</span>
                    <strong>
                      {enclosure.cableCoresMode === '2-wire'
                        ? '2 жилы (L+N)'
                        : enclosure.cableCoresMode === '3-wire-future-pe'
                          ? '3 жилы (PE изолирован)'
                          : '3 жилы (L+N+PE)'}
                    </strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Монтаж щита</span>
                    <strong>
                      ПуГВ {enclosure.internalWireMm2} мм² (мин. {audit.minInternalWireMm2} мм²)
                    </strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Установлено</span>
                    <strong>
                      {modules.length} апп. ({audit.totalModulesUsed}/{audit.totalModulesCapacity}М)
                    </strong>
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </main>

      <ElectricalWizardModal
        open={wizardOpen}
        initialInput={wizardInput}
        onApply={applyWizard}
        onClose={() => setWizardOpen(false)}
      />
    </div>
  );
};

export default ElectricalWorkspace;
