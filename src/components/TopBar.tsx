import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Cable,
  Camera,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Flame,
  FolderKanban,
  FolderOpen,
  Globe,
  HelpCircle,
  LayoutGrid,
  Layers,
  Moon,
  Palette,
  Redo2,
  RefreshCw,
  Ruler,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  Sun,
  Tag,
  Undo2,
} from 'lucide-react';
import {
  CANVAS_BG_PRESETS,
  resolveCanvasBgColor,
  useRackStore,
} from '../store/useRackStore';
import { RackProjectFile } from '../types/rack';
import type { UpdateCheckResult } from '../types/desktop';
import { runProjectAudit } from '../utils/audit';
import {
  exportProjectJson,
  exportScreenshotPng,
  exportSpecCsv,
  exportStandaloneHtml,
} from '../utils/export';
import { ExcelEstimateModal } from './ExcelEstimateModal';
import {
  FirstLaunchTourPrompt,
  HelpGuideModal,
  InteractiveTourOverlay,
} from './HelpGuideModal';
import { LabelsAndSearchModal } from './LabelsAndSearchModal';
import { ProjectAuditModal } from './ProjectAuditModal';
import { checkUpdatesUnified, UpdateModal } from './UpdateModal';

interface TopBarProps {
  onTakeScreenshot: () => string | null;
  onOpenProjectManager?: () => void;
  onManualSave?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onTakeScreenshot,
  onOpenProjectManager,
  onManualSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bgPopoverRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [searchLabelsModal, setSearchLabelsModal] = useState<{
    open: boolean;
    tab: 'search' | 'labels';
  }>({ open: false, tab: 'search' });
  const [tourActive, setTourActive] = useState(false);
  const [tourPromptOpen, setTourPromptOpen] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
  const projectManagerOpen = useRackStore((s) => s.projectManagerOpen);

  useEffect(() => {
    if (projectManagerOpen || typeof window === 'undefined') return;
    if (window.localStorage.getItem('rackforge-rack-tour-seen-v2') === '1') return;
    const t = window.setTimeout(() => setTourPromptOpen(true), 600);
    return () => window.clearTimeout(t);
  }, [projectManagerOpen]);

  const markRackTourSeen = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('rackforge-rack-tour-seen-v2', '1');
    }
  };

  useEffect(() => {
    if (!bgMenuOpen && !fileMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bgMenuOpen && bgPopoverRef.current && !bgPopoverRef.current.contains(target)) {
        setBgMenuOpen(false);
      }
      if (fileMenuOpen && fileMenuRef.current && !fileMenuRef.current.contains(target)) {
        setFileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [bgMenuOpen, fileMenuOpen]);

  useEffect(() => {
    if (!window.rackforgeDesktop) return;
    let active = true;
    const timer = window.setTimeout(() => {
      checkUpdatesUnified().then((res) => {
        if (active) setUpdateInfo(res);
      });
    }, 3000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const mode = useRackStore((s) => s.mode);
  const theme = useRackStore((s) => s.theme);
  const thermalMode = useRackStore((s) => s.thermalMode);
  const toggleThermalMode = useRackStore((s) => s.toggleThermalMode);
  const showNotes = useRackStore((s) => s.showNotes);
  const toggleShowNotes = useRackStore((s) => s.toggleShowNotes);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const setCanvasBgColor = useRackStore((s) => s.setCanvasBgColor);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);
  const canUndo = useRackStore((s) => s.historyPast.length > 0);
  const canRedo = useRackStore((s) => s.historyFuture.length > 0);
  const undo = useRackStore((s) => s.undo);
  const redo = useRackStore((s) => s.redo);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const setMode = useRackStore((s) => s.setMode);
  const exportProject = useRackStore((s) => s.exportProject);
  const importProject = useRackStore((s) => s.importProject);
  const setToast = useRackStore((s) => s.setToast);
  const currentProjectName = useRackStore((s) => s.currentProjectName);
  const projectSaveStatus = useRackStore((s) => s.projectSaveStatus);

  const auditSummary = useMemo(() => {
    const rep = runProjectAudit(rack, devices, cables);
    return {
      errors: rep.errorCount,
      warnings: rep.warningCount,
      status: rep.status,
    };
  }, [rack, devices, cables]);

  const notesCount = useMemo(() => {
    const devNotes = devices.filter((d) => d.notes?.trim()).length;
    const dcNotes = dcRacks.filter((r) => r.notes?.trim()).length;
    return mode === 'dc' ? dcNotes + devNotes : devNotes;
  }, [devices, dcRacks, mode]);

  const handleSaveJson = () => {
    setFileMenuOpen(false);
    exportProjectJson(exportProject());
    setToast('Проект сохранён в JSON');
  };

  const handleLoadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as RackProjectFile;
        if (!parsed.rack || !Array.isArray(parsed.devices)) {
          throw new Error('Неверный формат файла');
        }
        importProject(parsed);
      } catch {
        setToast('Ошибка чтения JSON: некорректный файл проекта');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleScreenshot = () => {
    setFileMenuOpen(false);
    const dataUrl = onTakeScreenshot();
    if (!dataUrl) {
      setToast('Скриншот доступен в 3D-режиме или Трассировке (X-Ray)');
      return;
    }
    exportScreenshotPng(dataUrl, rack.name);
    setToast('Скриншот 3D-вида сохранён (PNG)');
  };

  const handleExportCsv = () => {
    setFileMenuOpen(false);
    exportSpecCsv(rack, devices, cables);
    setToast('Спецификация и кабельный журнал выгружены (CSV)');
  };

  const handleExportHtml = async () => {
    if (exportingHtml) return;
    setFileMenuOpen(false);
    setExportingHtml(true);
    const res = await exportStandaloneHtml(exportProject(), theme, canvasBgColor);
    setExportingHtml(false);
    if (res.ok) {
      setToast(`Автономный HTML для заказчика сохранён: ${res.filename}`);
    } else {
      setToast(res.error ?? 'Не удалось выгрузить HTML');
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        {onOpenProjectManager && (
          <button
            type="button"
            className="topbar-projects-btn"
            onClick={onOpenProjectManager}
            title="Открыть Менеджер проектов (сохраняет текущий проект и превью)"
          >
            <FolderKanban size={14} />
            Проекты
          </button>
        )}
        <div className="brand">
          <Server size={18} className="brand-icon" />
          <span className="brand-title">RackForge 3D</span>
        </div>
        {onManualSave && (
          <button
            type="button"
            className="topbar-project-save-pill"
            onClick={onManualSave}
            title={
              projectSaveStatus === 'saving'
                ? 'Сохранение изменений...'
                : `Сохранено в библиотеке · Нажмите или Ctrl+S для сохранения (${currentProjectName})`
            }
          >
            <span className={`save-dot ${projectSaveStatus === 'saving' ? 'saving' : ''}`} />
            <span className="proj-name">{currentProjectName}</span>
            <Save size={12} />
          </button>
        )}
        <div className="rack-pill-group">
          <span className="mono-badge">{rack.units}U</span>
          <span className="mono-badge">
            {rack.widthMm}×{rack.depthMm} мм
          </span>
        </div>
        <div className="divider-v" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canUndo}
          style={!canUndo ? { opacity: 0.38, cursor: 'default' } : undefined}
          onClick={undo}
          title="Отменить (Ctrl+Z)"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canRedo}
          style={!canRedo ? { opacity: 0.38, cursor: 'default' } : undefined}
          onClick={redo}
          title="Повторить (Ctrl+Y / Ctrl+Shift+Z)"
        >
          <Redo2 size={14} />
        </button>
      </div>

      <div className="topbar-center">
        <div className="segmented" role="tablist" aria-label="Режим работы" data-tour="mode-tabs">
          <button
            type="button"
            className={`seg-btn ${mode === '2d' ? 'active' : ''}`}
            onClick={() => setMode('2d')}
            title="Двухсторонний 2D-конструктор стойки: Front и Rear на одном экране"
          >
            <LayoutGrid size={14} />
            2D Сборка
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'build' ? 'active' : ''}`}
            onClick={() => setMode('build')}
          >
            <Layers size={14} />
            3D Сборка
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'cable' ? 'active' : ''}`}
            onClick={() => setMode('cable')}
            title="Рентген-режим: скрывает двери, делает корпуса полупрозрачными и подсвечивает все порты и жгуты кабелей"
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
          <button
            type="button"
            className={`seg-btn ${mode === 'dc' ? 'active' : ''}`}
            onClick={() => setMode('dc')}
            title="Машинный зал / ЦОД: 2 ряда (холодный коридор), верхний кабельрост и подрежим редактирования каждого шкафа"
          >
            <Building2 size={14} />
            Зал ЦОД
          </button>
        </div>
      </div>

      <div className="topbar-right">
        <div
          data-tour="rack-analysis-btns"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <button
            type="button"
            className={`tool-btn ${thermalMode ? 'thermal-active' : ''}`}
            onClick={toggleThermalMode}
            title="Включить 3D-теплокарту шкафа, расчёт охлаждения и потоки воздуха"
          >
            <Flame size={14} />
            Теплокарта
          </button>

          <button
            type="button"
            className={`tool-btn ${showNotes ? 'notes-active' : ''}`}
            onClick={toggleShowNotes}
            title={
              showNotes
                ? 'Скрыть стикеры и заметки на оборудовании и шкафах (ПКМ → заметка)'
                : 'Показать стикеры и заметки на оборудовании и шкафах'
            }
          >
            <StickyNote size={14} />
            Стикеры
            {notesCount > 0 && <span className="notes-count-pill">{notesCount}</span>}
          </button>

          <button
            type="button"
            className={`tool-btn ${auditSummary.errors > 0 ? 'audit-has-errors' : auditSummary.warnings > 0 ? 'audit-has-warns' : ''}`}
            onClick={() => setAuditOpen(true)}
            title="Инженерный аудит проекта: питание, A+B, PDU, ИБП, глубина +110 мм, PoE и автокомпоновка"
          >
            {auditSummary.errors > 0 ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
            Аудит
            {(auditSummary.errors > 0 || auditSummary.warnings > 0) && (
              <span
                className={`audit-badge ${auditSummary.errors > 0 ? 'error' : 'warning'}`}
              >
                {auditSummary.errors > 0 ? auditSummary.errors : auditSummary.warnings}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={() => setSearchLabelsModal({ open: true, tab: 'search' })}
          title="Сквозной поиск по IP / VLAN / устройствам и печать бирок"
        >
          <Search size={15} />
        </button>

        <button
          type="button"
          data-tour="help-btn"
          className="icon-btn"
          onClick={() => setHelpOpen(true)}
          title="Быстрый старт, шпаргалка клавиш и интерактивный тур"
        >
          <HelpCircle size={15} />
        </button>

        <button
          type="button"
          data-tour="update-btn"
          className={`tool-btn ${updateInfo?.status === 'available' ? 'update-ready' : ''}`}
          onClick={() => setUpdateModalOpen(true)}
          title={
            updateInfo?.status === 'available'
              ? `Доступно обновление v${updateInfo.latestVersion}`
              : 'Проверить обновления и историю версий'
          }
        >
          <RefreshCw size={14} />
          Обновить
          {updateInfo?.status === 'available' && <span className="update-dot" />}
        </button>

        <div className="bg-picker-wrap" ref={bgPopoverRef}>
          <button
            type="button"
            className={`tool-btn ${bgMenuOpen ? 'active' : ''}`}
            onClick={() => {
              setBgMenuOpen((v) => !v);
              setFileMenuOpen(false);
            }}
            title="Изменить цвет фона сцены (независимо от темы)"
          >
            <Palette size={14} />
            <span
              className="bg-swatch-mini"
              style={{ backgroundColor: effectiveBgColor }}
            />
            Фон
          </button>

          {bgMenuOpen && (
            <div className="bg-popover">
              <div className="bg-popover-head">
                <span>Цвет фона сцены</span>
                <span className="mono-badge">{effectiveBgColor.toUpperCase()}</span>
              </div>
              <div className="bg-popover-swatches">
                {CANVAS_BG_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    className={`swatch ${
                      canvasBgColor?.toLowerCase() === preset.hex.toLowerCase() ? 'active' : ''
                    }`}
                    style={{ backgroundColor: preset.hex }}
                    title={preset.name}
                    onClick={() => setCanvasBgColor(preset.hex)}
                  />
                ))}
              </div>
              <div className="bg-popover-actions">
                <label className="color-picker-btn" title="Выбрать произвольный цвет фона">
                  <input
                    type="color"
                    value={effectiveBgColor}
                    onChange={(e) => setCanvasBgColor(e.target.value)}
                  />
                  Свой цвет
                </label>
                <button
                  type="button"
                  className={`cam-btn ${canvasBgColor === null ? 'active' : ''}`}
                  onClick={() => setCanvasBgColor(null)}
                  title="Использовать стандартный фон текущей темы"
                >
                  По теме
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="tool-btn"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Переключить на светлую тему' : 'Переключить на тёмную тему'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          {theme === 'dark' ? 'Светлая' : 'Тёмная'}
        </button>

        <div className="divider-v" />

        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={handleLoadJson}
        />

        {/* Compact File / Export dropdown menu (replaces 5 separate buttons) */}
        <div className="bg-picker-wrap" ref={fileMenuRef} data-tour="file-menu">
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => {
              setFileMenuOpen((v) => !v);
              setBgMenuOpen(false);
            }}
            title="Открыть, сохранить или экспортировать проект"
          >
            <FolderOpen size={14} />
            {exportingHtml ? 'Экспорт…' : 'Файл / Экспорт'}
            <ChevronDown size={13} />
          </button>

          {fileMenuOpen && (
            <div className="file-dropdown-menu">
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() => {
                  setFileMenuOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                <FolderOpen size={14} />
                <div>
                  <strong>Открыть проект (JSON)</strong>
                  <span>Загрузить сохранённый файл стойки</span>
                </div>
              </button>
              <button type="button" className="ctx-menu-item" onClick={handleSaveJson}>
                <Download size={14} />
                <div>
                  <strong>Сохранить проект (JSON)</strong>
                  <span>Файл проекта со всеми кабелями и ГОСТ</span>
                </div>
              </button>
              <div className="ctx-menu-sep" />
              <button
                type="button"
                className="ctx-menu-item primary"
                disabled={exportingHtml}
                onClick={handleExportHtml}
              >
                <Globe size={14} />
                <div>
                  <strong>Экспорт HTML для заказчика</strong>
                  <span>Один оффлайн-файл: 3D, X-Ray, 2D, ГОСТ</span>
                </div>
              </button>
              {(mode === 'build' || mode === 'cable' || mode === 'dc') && (
                <button type="button" className="ctx-menu-item" onClick={handleScreenshot}>
                  <Camera size={14} />
                  <div>
                    <strong>Скриншот 3D-вида (PNG)</strong>
                    <span>Текущий ракурс камеры в высоком качестве</span>
                  </div>
                </button>
              )}
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() => {
                  setFileMenuOpen(false);
                  setExcelModalOpen(true);
                }}
              >
                <FileSpreadsheet size={14} />
                <div>
                  <strong>Смета Excel (.xlsx) с ценами</strong>
                  <span>3 листа с формулами SUM, кабельный журнал и M6</span>
                </div>
              </button>
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() => {
                  setFileMenuOpen(false);
                  setSearchLabelsModal({ open: true, tab: 'labels' });
                }}
              >
                <Tag size={14} />
                <div>
                  <strong>Печать бирок кабелей (PDF / PNG)</strong>
                  <span>Готовый лист А4 наклеек с цветами и VLAN/IP</span>
                </div>
              </button>
              <button type="button" className="ctx-menu-item" onClick={handleExportCsv}>
                <FileSpreadsheet size={14} />
                <div>
                  <strong>Спецификация BOM / CSV</strong>
                  <span>Состав шкафа, патч-корды и M6 в CSV</span>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        initialResult={updateInfo}
        onResultChange={setUpdateInfo}
      />

      <HelpGuideModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onStartTour={() => setTourActive(true)}
      />

      <ProjectAuditModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
      />

      <ExcelEstimateModal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
      />

      <LabelsAndSearchModal
        open={searchLabelsModal.open}
        initialTab={searchLabelsModal.tab}
        onClose={() => setSearchLabelsModal((s) => ({ ...s, open: false }))}
      />

      <InteractiveTourOverlay
        active={tourActive}
        onFinish={() => {
          markRackTourSeen();
          setTourActive(false);
        }}
      />

      <FirstLaunchTourPrompt
        open={tourPromptOpen}
        title="Добро пожаловать в RackForge 3D"
        description="Пройдите короткий интерактивный тур по сборке шкафов, трассировке кабелей, теплокарте, аудиту и экспорту — займёт меньше минуты. В конце покажем, где в любой момент открыть справку и горячие клавиши."
        stepsCount={8}
        onStart={() => {
          markRackTourSeen();
          setTourPromptOpen(false);
          setTourActive(true);
        }}
        onDismiss={() => {
          markRackTourSeen();
          setTourPromptOpen(false);
        }}
      />
    </header>
  );
};
