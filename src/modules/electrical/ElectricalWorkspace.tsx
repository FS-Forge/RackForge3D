import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Box,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderKanban,
  HelpCircle,
  Info,
  Layers,
  LayoutGrid,
  Moon,
  Move,
  Palette,
  Plus,
  Power,
  Printer,
  Redo2,
  RotateCcw,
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
  X,
  Zap,
} from 'lucide-react';
import {
  DockWorkspaceLayout,
  useDockLayoutStore,
  WorkspaceLayoutButton,
} from '../../components/DockWorkspaceLayout';
import {
  FirstLaunchTourPrompt,
  InteractiveTourOverlay,
} from '../../components/HelpGuideModal';
import {
  CANVAS_BG_PRESETS,
  resolveCanvasBgColor,
  useRackStore,
} from '../../store/useRackStore';
import {
  DIN_CATALOG,
  DIN_MODULE_WIDTH_MM,
  ENCLOSURE_PRESETS,
  resolveDinTemplate,
} from './catalog';
import { DinModuleThumbnail } from './DinModuleThumbnail';
import './electrical.css';
import { ElectricalEstimateModal } from './ElectricalEstimateModal';
import { ElectricalGostModal } from './ElectricalGostModal';
import {
  ELECTRICAL_TOUR_STEPS,
  ElectricalHelpModal,
} from './ElectricalHelpModal';
import {
  DinDragDropHandlers,
  ElecCameraPreset,
  ElectricalScene3D,
} from './ElectricalScene3D';
import { ElectricalStickersModal } from './ElectricalStickersModal';
import { ElectricalWizardModal } from './ElectricalWizardModal';
import { mapOutgoingCablesToGlands } from './glandLayout';
import { OutgoingCableDialog } from './OutgoingCableDialog';
import { maxBreakerForCopperCable, runPueAudit } from './pueEngine';
import {
  APPLIANCE_MAP,
  APPLIANCE_PRESETS,
  appendLog,
  computeEnergizedModules,
  createInitialSimulationState,
  SimulationState,
  stepSimulationTick,
  triggerLeakageFault,
  triggerNeutralBreakFault,
  triggerShortCircuitFault,
} from './simulatorEngine';
import {
  CableCoresMode,
  DinModuleTemplate,
  DinVendor,
  EarthingSystem,
  PhaseId,
  PlacedDinModule,
  SupplyType,
} from './types';
import { canPlaceDinModule, useElectricalStore } from './useElectricalStore';
import {
  BUS_N_ID,
  BUS_PE_ID,
  getOutgoingCableId,
  IN_FEED_ID,
  isOutgoingCableRef,
  WIRE_ROLE_COLORS,
} from './wireRouting';

interface ElectricalWorkspaceProps {
  projectName: string;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenProjectManager: () => void;
  onManualSave: () => void;
  onBackToFloorplan?: () => void;
  floorplanBackLabel?: string;
}

const SLOT_PX = 46;

const PHASE_COLORS: Record<PhaseId, string> = {
  L1: '#eab308',
  L2: '#22c55e',
  L3: '#ef4444',
  '3P': '#6366f1',
};

type DinCatGroup = 'mcb' | 'diff' | 'protect' | 'aux';

const DIN_CAT_GROUPS: { id: DinCatGroup; label: string }[] = [
  { id: 'mcb', label: 'Автоматические выключатели (ВА)' },
  { id: 'diff', label: 'УЗО и Дифавтоматы (АВДТ)' },
  { id: 'protect', label: 'РКН, Рубильники, Контакторы, УЗИП' },
  { id: 'aux', label: 'Кросс-модули, Счётчики, БП, Шины и Заглушки' },
];

const VENDOR_ORDER: DinVendor[] = ['IEK', 'EKF', 'DEKraft', 'CHINT', 'Systeme Electric'];

function classifyDinGroup(tpl: DinModuleTemplate): DinCatGroup {
  if (tpl.kind === 'mcb') return 'mcb';
  if (tpl.kind === 'rcd' || tpl.kind === 'rcbo') return 'diff';
  if (
    tpl.kind === 'voltage-relay' ||
    tpl.kind === 'load-switch' ||
    tpl.kind === 'contactor' ||
    tpl.kind === 'spd'
  ) {
    return 'protect';
  }
  return 'aux';
}

const ELEC_GIZMO_VIEWS: {
  id: ElecCameraPreset;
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
    label: 'Спереди (Фронт)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <rect x="4" y="3" width="12" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        <line x1="6.5" y1="7" x2="13.5" y2="7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="6.5" y1="11.5" x2="13.5" y2="11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'closeup',
    label: 'Крупно (клеммы и шины)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <circle cx="9" cy="9" r="5" stroke="currentColor" strokeWidth="1.5" />
        <line x1="12.8" y1="12.8" x2="16.8" y2="16.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="7" y1="9" x2="11" y2="9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="9" y1="7" x2="9" y2="11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'side',
    label: 'Сбоку (Глубина)',
    renderIcon: () => (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
        <rect x="3.5" y="3" width="13" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        <line x1="8" y1="3.5" x2="8" y2="16.5" stroke="currentColor" strokeWidth="1.4" />
        <line x1="13" y1="3.5" x2="13" y2="16.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" />
      </svg>
    ),
  },
];

export const ElectricalWorkspace: React.FC<ElectricalWorkspaceProps> = ({
  projectName,
  saveStatus,
  theme,
  onToggleTheme,
  onOpenProjectManager,
  onManualSave,
  onBackToFloorplan,
  floorplanBackLabel,
}) => {
  const bgPopoverRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const dinDragDropRef = useRef<DinDragDropHandlers | null>(null);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [rightTab, setRightTabState] = useState<'inspector' | 'testbench'>('inspector');
  const setLeftTab = (t: 'catalog' | 'enclosure' | 'wires') => {
    useDockLayoutStore.getState().activatePanel('electrical', `elec-${t}`);
  };
  const setRightTab = (t: 'inspector' | 'testbench') => {
    setRightTabState(t);
    useDockLayoutStore.getState().activatePanel('electrical', `elec-${t}`);
  };
  const [movingModuleId, setMovingModuleId] = useState<string | null>(null);

  // Catalog search, accordions & pill filters (matching rack LeftPanel!)
  const [catalogSearch, setCatalogSearch] = useState('');
  const [openGroups, setOpenGroups] = useState<Record<DinCatGroup, boolean>>({
    mcb: true,
    diff: true,
    protect: false,
    aux: false,
  });
  const [polesFilter, setPolesFilter] = useState<'all' | '1' | '2' | '3'>('all');
  const [curveFilter, setCurveFilter] = useState<'all' | 'B' | 'C'>('all');
  const [diffFilter, setDiffFilter] = useState<'all' | '10' | '30' | '100'>('all');

  // Modals, Tour & Popovers
  const [wizardOpen, setWizardOpen] = useState(false);
  const [pueModalOpen, setPueModalOpen] = useState(false);
  const [stickersModalOpen, setStickersModalOpen] = useState(false);
  const [gostModalOpen, setGostModalOpen] = useState(false);
  const [estimateModalOpen, setEstimateModalOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [tourPromptOpen, setTourPromptOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [panelCtxMenu, setPanelCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const rmbPosRef = useRef<{ x: number; y: number } | null>(null);

  // Shared studio canvas background color & manager state with RackForge 3D
  const projectManagerOpen = useRackStore((s) => s.projectManagerOpen);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const setCanvasBgColor = useRackStore((s) => s.setCanvasBgColor);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);

  useEffect(() => {
    if (projectManagerOpen || typeof window === 'undefined') return;
    if (window.localStorage.getItem('rackforge-elec-tour-seen-v1') === '1') return;
    const t = window.setTimeout(() => setTourPromptOpen(true), 600);
    return () => window.clearTimeout(t);
  }, [projectManagerOpen]);

  const markElecTourSeen = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('rackforge-elec-tour-seen-v1', '1');
    }
  };

  // 3D display toggles (controlled cleanly from LeftPanel "Щит" tab, just like racks!)
  const [elecCamPreset, setElecCamPreset] = useState<ElecCameraPreset>('iso');
  const [elecCamTrigger, setElecCamTrigger] = useState(0);
  const [showDoor, setShowDoor] = useState(true);
  const [doorOpen, setDoorOpen] = useState(true);
  const [showPlastron, setShowPlastron] = useState(false);
  const [showInternalWires, setShowInternalWires] = useState(true);
  const [showOutgoingCables, setShowOutgoingCables] = useState(true);

  // Interactive Test Bench state
  const [sim, setSim] = useState<SimulationState>(() => createInitialSimulationState());

  const [dragInfo, setDragInfo] = useState<
    | { kind: 'catalog'; templateId: string; widthM: number }
    | { kind: 'move'; moduleId: string; widthM: number }
    | null
  >(null);
  const [hoverSlot, setHoverSlot] = useState<{ railIndex: number; slotM: number } | null>(null);

  const panels = useElectricalStore((s) => s.panels);
  const activePanelId = useElectricalStore((s) => s.activePanelId);
  const enclosure = useElectricalStore((s) => s.enclosure);
  const modules = useElectricalStore((s) => s.modules);
  const wires = useElectricalStore((s) => s.wires);
  const outgoingCables = useElectricalStore((s) => s.outgoingCables);
  const editingCableId = useElectricalStore((s) => s.editingCableId);
  const overflowPromptOpen = useElectricalStore((s) => s.overflowPromptOpen);
  const wizardInput = useElectricalStore((s) => s.wizardInput);
  const selectedModuleId = useElectricalStore((s) => s.selectedModuleId);
  const selectedWireId = useElectricalStore((s) => s.selectedWireId);
  const wiringMode = useElectricalStore((s) => s.wiringMode);
  const pendingTerminal = useElectricalStore((s) => s.pendingTerminal);
  const activeWireRole = useElectricalStore((s) => s.activeWireRole);
  const activeWireKind = useElectricalStore((s) => s.activeWireKind);
  const activeWireGaugeMm2 = useElectricalStore((s) => s.activeWireGaugeMm2);
  const disclaimerAccepted = useElectricalStore((s) => s.disclaimerAccepted);
  const statusToast = useElectricalStore((s) => s.statusToast);
  const canUndo = useElectricalStore((s) => s.historyPast.length > 0);
  const canRedo = useElectricalStore((s) => s.historyFuture.length > 0);

  const selectModule = useElectricalStore((s) => s.selectModule);
  const selectWire = useElectricalStore((s) => s.selectWire);
  const setWiringMode = useElectricalStore((s) => s.setWiringMode);
  const setActiveWireKind = useElectricalStore((s) => s.setActiveWireKind);
  const setActiveWireGaugeMm2 = useElectricalStore((s) => s.setActiveWireGaugeMm2);
  const clickTerminal = useElectricalStore((s) => s.clickTerminal);
  const cancelPendingTerminal = useElectricalStore((s) => s.cancelPendingTerminal);
  const removeWire = useElectricalStore((s) => s.removeWire);
  const autoRouteWires = useElectricalStore((s) => s.autoRouteWires);
  const clearWires = useElectricalStore((s) => s.clearWires);
  const clearPanel = useElectricalStore((s) => s.clearPanel);
  const testRcdTrip = useElectricalStore((s) => s.testRcdTrip);
  const openCableDialog = useElectricalStore((s) => s.openCableDialog);
  const setOverflowPromptOpen = useElectricalStore((s) => s.setOverflowPromptOpen);
  const addOutgoingCable = useElectricalStore((s) => s.addOutgoingCable);
  const updateOutgoingCable = useElectricalStore((s) => s.updateOutgoingCable);
  const removeOutgoingCable = useElectricalStore((s) => s.removeOutgoingCable);
  const selectPanel = useElectricalStore((s) => s.selectPanel);
  const addSecondaryPanel = useElectricalStore((s) => s.addSecondaryPanel);
  const removePanel = useElectricalStore((s) => s.removePanel);
  const renamePanelCode = useElectricalStore((s) => s.renamePanelCode);
  const setPanelFeedSource = useElectricalStore((s) => s.setPanelFeedSource);
  const acceptDisclaimer = useElectricalStore((s) => s.acceptDisclaimer);
  const setToast = useElectricalStore((s) => s.setToast);
  const undo = useElectricalStore((s) => s.undo);
  const redo = useElectricalStore((s) => s.redo);
  const updateEnclosure = useElectricalStore((s) => s.updateEnclosure);
  const applyEnclosurePreset = useElectricalStore((s) => s.applyEnclosurePreset);
  const applyWizard = useElectricalStore((s) => s.applyWizard);
  const loadPresetOldFund = useElectricalStore((s) => s.loadPresetOldFund);
  const loadPresetHouse3P = useElectricalStore((s) => s.loadPresetHouse3P);
  const addModuleAt = useElectricalStore((s) => s.addModuleAt);
  const moveModule = useElectricalStore((s) => s.moveModule);
  const updateModule = useElectricalStore((s) => s.updateModule);
  const toggleModuleSwitch = useElectricalStore((s) => s.toggleModuleSwitch);
  const removeModule = useElectricalStore((s) => s.removeModule);
  const duplicateModule = useElectricalStore((s) => s.duplicateModule);
  const autoBalancePhases = useElectricalStore((s) => s.autoBalancePhases);
  const exportElectricalProject = useElectricalStore((s) => s.exportElectricalProject);

  // Close bg & file popovers on outside click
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

  // Auto-hide toast
  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [statusToast, setToast]);

  // Keyboard shortcuts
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
      if (e.key === 'Escape') {
        cancelPendingTerminal();
        setMovingModuleId(null);
        if (wiringMode) setWiringMode(false);
        if (pueModalOpen) setPueModalOpen(false);
        if (stickersModalOpen) setStickersModalOpen(false);
        if (gostModalOpen) setGostModalOpen(false);
        if (estimateModalOpen) setEstimateModalOpen(false);
        if (fileMenuOpen) setFileMenuOpen(false);
        if (helpOpen) setHelpOpen(false);
        if (tourPromptOpen) setTourPromptOpen(false);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWireId) {
          removeWire(selectedWireId);
        } else if (selectedModuleId) {
          removeModule(selectedModuleId);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    undo,
    redo,
    selectedModuleId,
    selectedWireId,
    wiringMode,
    pueModalOpen,
    removeModule,
    removeWire,
    cancelPendingTerminal,
    setWiringMode,
    onManualSave,
  ]);

  const audit = useMemo(() => runPueAudit(enclosure, modules), [enclosure, modules]);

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

  const energizedMap = useMemo(
    () => computeEnergizedModules(modules, sim.rknTripped),
    [modules, sim.rknTripped]
  );

  const circuitModules = useMemo(
    () =>
      modules.filter((m) => {
        if (m.railIndex === 0 && m.slotM === 0) return false;
        const k = resolveDinTemplate(m.templateId)?.kind;
        return k === 'mcb' || k === 'rcbo';
      }),
    [modules]
  );

  const activeTestCircuitId =
    selectedModuleId && circuitModules.some((m) => m.id === selectedModuleId)
      ? selectedModuleId
      : circuitModules[0]?.id ?? null;

  useEffect(() => {
    if (!sim.active) return;
    const timer = window.setInterval(() => {
      const store = useElectricalStore.getState();
      setSim((prev) => {
        const { nextSim, trippedModuleIds } = stepSimulationTick(
          prev,
          store.enclosure,
          store.modules,
          0.2,
          store.outgoingCables
        );
        if (trippedModuleIds.length > 0) {
          trippedModuleIds.forEach((id) => {
            const m = store.modules.find((x) => x.id === id);
            if (m && m.isOn) store.toggleModuleSwitch(id);
          });
        }
        return nextSim;
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [sim.active]);

  const handleTestRcd = (moduleId: string) => {
    const isLive = energizedMap.get(moduleId) ?? false;
    const tripped = testRcdTrip(moduleId, isLive);
    if (sim.active) {
      const mod = modules.find((m) => m.id === moduleId);
      setSim((prev) => ({
        ...prev,
        logs: appendLog(
          prev.logs,
          tripped ? 'ok' : 'warn',
          tripped
            ? `Кнопка ТЕСТ («T») на «${mod?.label ?? moduleId}»: механизм расцепления сработал, группа обесточена.`
            : `Кнопка ТЕСТ («T») на «${mod?.label ?? moduleId}» не сработала — нет питания на вводе УЗО.`
        ),
      }));
    }
  };

  const handleToggleTestBench = () => {
    setSim((prev) => {
      const nextActive = !prev.active;
      if (nextActive) {
        setRightTab('testbench');
        return {
          ...prev,
          active: true,
          logs: appendLog(
            prev.logs,
            'ok',
            'Тест-стенд запущен: подключайте приборы в линии или запускайте аварийные сценарии.'
          ),
        };
      }
      return { ...prev, active: false };
    });
  };

  const handleAddAppliance = (moduleId: string, applianceId: string) => {
    const app = APPLIANCE_MAP[applianceId];
    const mod = modules.find((m) => m.id === moduleId);
    if (!app || !mod) return;
    setSim((prev) => ({
      ...prev,
      active: true,
      lineAppliances: {
        ...prev.lineAppliances,
        [moduleId]: [...(prev.lineAppliances[moduleId] ?? []), applianceId],
      },
      logs: appendLog(
        prev.logs,
        'ok',
        `Включён прибор «${app.name}» (${(app.powerW / 1000).toFixed(1)} кВт) в линию «${mod.label}».`
      ),
    }));
  };

  const handleRemoveAppliance = (moduleId: string, index: number) => {
    setSim((prev) => {
      const cur = prev.lineAppliances[moduleId] ?? [];
      return {
        ...prev,
        lineAppliances: {
          ...prev.lineAppliances,
          [moduleId]: cur.filter((_, i) => i !== index),
        },
      };
    });
  };

  const handleInjectShortCircuit = () => {
    if (!activeTestCircuitId) return;
    setSim((prev) => {
      const { nextSim, trippedModuleIds } = triggerShortCircuitFault(
        { ...prev, active: true },
        modules,
        activeTestCircuitId
      );
      trippedModuleIds.forEach((id) => {
        const m = modules.find((x) => x.id === id);
        if (m && m.isOn) toggleModuleSwitch(id);
      });
      return nextSim;
    });
  };

  const handleInjectLeakage = () => {
    if (!activeTestCircuitId) return;
    setSim((prev) => {
      const { nextSim, trippedModuleIds } = triggerLeakageFault(
        { ...prev, active: true },
        enclosure,
        modules,
        activeTestCircuitId
      );
      trippedModuleIds.forEach((id) => {
        const m = modules.find((x) => x.id === id);
        if (m && m.isOn) toggleModuleSwitch(id);
      });
      return nextSim;
    });
  };

  const handleInjectNeutralBreak = () => {
    setSim((prev) => triggerNeutralBreakFault({ ...prev, active: true }, modules));
  };

  const handleResetTestBench = () => {
    modules.forEach((m) => {
      if (!m.isOn) toggleModuleSwitch(m.id);
    });
    setSim((prev) => ({
      ...createInitialSimulationState(),
      active: prev.active,
      logs: appendLog(
        [],
        'ok',
        'Стенд сброшен: напряжение 230В, все тумблеры взведены в положение I (ВКЛ).'
      ),
    }));
  };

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
  const selectedWire = useMemo(
    () => wires.find((w) => w.id === selectedWireId) ?? null,
    [wires, selectedWireId]
  );

  // Direct upstream (feeding) & downstream (fed) neighbors for selected module (highlighted in 2D + clickable in Inspector!)
  const selectedNeighbors = useMemo(() => {
    const upstreamIds = new Set<string>();
    const downstreamIds = new Set<string>();
    const wireIds = new Set<string>();
    if (!selectedModuleId) {
      return { upstreamIds, downstreamIds, wireIds };
    }
    for (const w of wires) {
      const fromSel = w.from.moduleId === selectedModuleId;
      const toSel = w.to.moduleId === selectedModuleId;
      if (!fromSel && !toSel) continue;
      wireIds.add(w.id);
      const myRef = fromSel ? w.from : w.to;
      const peerRef = fromSel ? w.to : w.from;
      if (peerRef.moduleId === BUS_N_ID || peerRef.moduleId === BUS_PE_ID) continue;
      if (w.kind === 'comb') {
        if (toSel) upstreamIds.add(peerRef.moduleId);
        else downstreamIds.add(peerRef.moduleId);
      } else if (myRef.terminalId.startsWith('top')) {
        upstreamIds.add(peerRef.moduleId);
      } else if (myRef.terminalId.startsWith('bot')) {
        downstreamIds.add(peerRef.moduleId);
      } else if (toSel) {
        upstreamIds.add(peerRef.moduleId);
      } else {
        downstreamIds.add(peerRef.moduleId);
      }
    }
    return { upstreamIds, downstreamIds, wireIds };
  }, [selectedModuleId, wires]);

  const formatTerminalOwner = (moduleId: string, terminalId: string) => {
    if (moduleId === IN_FEED_ID) {
      return `Вводной кабель (${terminalId.replace('in-', '').toUpperCase()})`;
    }
    if (isOutgoingCableRef(moduleId)) {
      const cid = getOutgoingCableId(moduleId);
      const cab = outgoingCables.find((c) => c.id === cid);
      return `Кабель «${cab?.name ?? cid}» (${terminalId.replace('out-', '').toUpperCase()})`;
    }
    if (moduleId === BUS_N_ID) return `Шина N (#${Number(terminalId.split('-')[1] ?? 0) + 1})`;
    if (moduleId === BUS_PE_ID) return `Шина PE (#${Number(terminalId.split('-')[1] ?? 0) + 1})`;
    const mod = modules.find((m) => m.id === moduleId);
    const side = terminalId.startsWith('top') ? 'верх' : 'низ';
    const pole = (Number(terminalId.split('-')[1] ?? 0) || 0) + 1;
    return `${mod?.label ?? moduleId} (${side} #${pole})`;
  };

  const editingCable = useMemo(
    () => outgoingCables.find((c) => c.id === editingCableId) ?? null,
    [outgoingCables, editingCableId]
  );

  const glandLayout = useMemo(
    () => mapOutgoingCablesToGlands(enclosure, outgoingCables),
    [enclosure, outgoingCables]
  );

  const livePanels = useMemo(
    () =>
      panels.map((p) =>
        p.id === activePanelId
          ? { ...p, enclosure, modules, wires, outgoingCables }
          : p
      ),
    [panels, activePanelId, enclosure, modules, wires, outgoingCables]
  );

  const activePanelEntry = useMemo(
    () => livePanels.find((p) => p.id === activePanelId) ?? livePanels[0],
    [livePanels, activePanelId]
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return DIN_CATALOG.filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.vendor.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [catalogSearch]);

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

  const handleSelectMode = (next: '2d' | '3d' | 'wire') => {
    if (next === 'wire') {
      setViewMode('3d');
      setWiringMode(true);
      setShowPlastron(false);
      setShowInternalWires(true);
      setLeftTab('wires');
      return;
    }
    setWiringMode(false);
    setViewMode(next);
  };

  const toggleGroup = (g: DinCatGroup) => {
    setOpenGroups((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  return (
    <div className="elec-shell">
      {/* Unified TopBar matching RackForge 3D cabinets */}
      <header className="topbar">
        <div className="topbar-left">
          {onBackToFloorplan ? (
            <button
              type="button"
              className="topbar-projects-btn"
              style={{ background: '#2563eb', color: '#ffffff', borderColor: '#3b82f6' }}
              onClick={onBackToFloorplan}
              title="Сохранить щит и вернуться на 2D-план помещения"
            >
              <ArrowLeft size={14} />
              {floorplanBackLabel || 'На план'}
            </button>
          ) : (
            <button
              type="button"
              className="topbar-projects-btn"
              onClick={onOpenProjectManager}
              title="Открыть Менеджер проектов"
            >
              <FolderKanban size={14} />
              Проекты
            </button>
          )}
          <div className="brand">
            <Zap size={18} className="brand-icon" style={{ color: '#f59e0b' }} />
            <span className="brand-title">RackForge DIN</span>
          </div>
          <button
            type="button"
            className="topbar-project-save-pill"
            onClick={onManualSave}
            title="Сохранить электрощит в библиотеке (Ctrl+S)"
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
            title="Повторить (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>

        <div className="topbar-center">
          <div className="segmented" role="tablist" aria-label="Режим работы щита" data-tour="elec-mode-tabs">
            <button
              type="button"
              className={`seg-btn ${viewMode === '2d' && !wiringMode ? 'active' : ''}`}
              onClick={() => handleSelectMode('2d')}
            >
              <LayoutGrid size={14} />
              2D Сборка
            </button>
            <button
              type="button"
              className={`seg-btn ${viewMode === '3d' && !wiringMode ? 'active' : ''}`}
              onClick={() => handleSelectMode('3d')}
            >
              <Layers size={14} />
              3D Щит
            </button>
            <button
              type="button"
              className={`seg-btn ${wiringMode ? 'active' : ''}`}
              onClick={() => handleSelectMode(wiringMode ? '3d' : 'wire')}
              title="Режим прокладки ПуГВ: подсвечивает винтовые клеммы в 3D для ручного подключения"
            >
              <Cable size={14} />
              Трассировка ПуГВ
            </button>
          </div>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            data-tour="elec-wizard-btn"
            className="tool-btn"
            onClick={() => setWizardOpen(true)}
            title="Мастер щитка — пошаговая безопасная автосборка по ПУЭ"
          >
            <Sparkles size={14} />
            Мастер
          </button>

          <button
            type="button"
            data-tour="elec-testbench-btn"
            className={`tool-btn ${sim.active ? 'elec-sim-active' : ''}`}
            onClick={handleToggleTestBench}
            title="Интерактивный тест-стенд: приборы в розетки, кривые B/C/D, КЗ, УЗО, обрыв нуля 380В"
          >
            <Activity size={14} />
            Тест-стенд
          </button>

          <button
            type="button"
            data-tour="elec-pue-btn"
            className={`tool-btn ${audit.errorCount > 0 ? 'audit-has-errors' : audit.warningCount > 0 ? 'audit-has-warns' : ''}`}
            onClick={() => setPueModalOpen(true)}
            title="Инженерный аудит ПУЭ «Анти-авось»: кабели, УЗО, PE, ПуГВ, баланс фаз"
          >
            {audit.errorCount > 0 ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
            ПУЭ
            {(audit.errorCount > 0 || audit.warningCount > 0) && (
              <span className={`audit-badge ${audit.errorCount > 0 ? 'error' : 'warning'}`}>
                {audit.errorCount > 0 ? audit.errorCount : audit.warningCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-tour="elec-help-btn"
            className="icon-btn"
            onClick={() => setHelpOpen(true)}
            title="Быстрый старт, горячие клавиши и интерактивный тур по электрощитам"
          >
            <HelpCircle size={15} />
          </button>

          {/* Unified Canvas Background Picker (same as Rack TopBar!) */}
          <div className="bg-picker-wrap" ref={bgPopoverRef}>
            <button
              type="button"
              className={`tool-btn ${bgMenuOpen ? 'active' : ''}`}
              onClick={() => setBgMenuOpen((v) => !v)}
              title="Изменить цвет фона 3D-сцены"
            >
              <Palette size={14} />
              <span className="bg-swatch-mini" style={{ backgroundColor: effectiveBgColor }} />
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
                  <label className="color-picker-btn">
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
                  >
                    По теме
                  </button>
                </div>
              </div>
            )}
          </div>

          <WorkspaceLayoutButton layoutKey="electrical" />

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Переключить на светлую тему' : 'Переключить на тёмную тему'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <div className="divider-v" />

          <div className="bg-picker-wrap" ref={fileMenuRef}>
            <button
              type="button"
              data-tour="elec-export-btn"
              className={`tool-btn primary ${fileMenuOpen ? 'active' : ''}`}
              onClick={() => setFileMenuOpen((v) => !v)}
              title="Выгрузка: наклейки 1:1 А4, однолинейная схема ГОСТ, смета (.xlsx) и .json"
            >
              <Download size={14} />
              Экспорт
              <ChevronDown size={13} />
            </button>
            {fileMenuOpen && (
              <div className="file-dropdown-menu" style={{ right: 0, minWidth: 268 }}>
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setStickersModalOpen(true);
                  }}
                >
                  <Printer size={14} />
                  <span>Наклейки на пластрон (1:1 А4 · 17.5 мм)</span>
                </button>
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setGostModalOpen(true);
                  }}
                >
                  <FileText size={14} />
                  <span>Однолинейная схема ГОСТ (2.702 · A3)</span>
                </button>
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setEstimateModalOpen(true);
                  }}
                >
                  <FileSpreadsheet size={14} />
                  <span>Смета щита (.xlsx) с ценами</span>
                </button>
                <div className="ctx-menu-sep" />
                <button
                  type="button"
                  className="ctx-menu-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    handleExportJson();
                  }}
                >
                  <Download size={14} />
                  <span>Экспорт проекта щита (.din.json)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Multi-Panel Switcher Strip (always accessible when >1 panel or to manage panels) */}
      {livePanels.length > 1 && (
        <div className="elec-panels-bar">
          <div className="elec-panels-tabs">
            {livePanels.map((p) => {
              const src = p.feedFromPanelId
                ? livePanels.find((x) => x.id === p.feedFromPanelId)
                : null;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`elec-panel-tab ${p.id === activePanelId ? 'active' : ''}`}
                  onClick={() => selectPanel(p.id)}
                >
                  <strong>{p.code}</strong>
                  <span>{p.enclosure.totalModules}М</span>
                  {src && <span className="elec-panel-feed-pill">← {src.code}</span>}
                </button>
              );
            })}
            {livePanels.length < 6 && (
              <button
                type="button"
                className="elec-panel-add-btn"
                onClick={() => addSecondaryPanel({ feedFromActive: true })}
                title="Добавить ещё один щит рядом в 3D"
              >
                <Plus size={12} />
                Щит
              </button>
            )}
          </div>
          <span className="hint-line" style={{ margin: 0 }}>
            Щитов в проекте: {livePanels.length} · клик по щиту в 3D или вкладке переключает
            редактирование
          </span>
        </div>
      )}

      {/* Mandatory Electrical Safety Disclaimer */}
      {!disclaimerAccepted && (
        <div className="elec-disclaimer-bar">
          <span>
            <strong>Техника безопасности:</strong> расчёт и компоновка носят справочно-проектный
            характер (ПУЭ-7, СП 256). Электромонтаж выполняется строго при снятом напряжении
            квалифицированным специалистом.
          </span>
          <button type="button" className="cam-btn" onClick={acceptDisclaimer}>
            Понятно
          </button>
        </div>
      )}

      {/* Unified Workspace Body with Adobe-style Atomic Tabbed Docking */}
      {(() => {
        const elecCatalogPanel = (
        <aside className="side-panel left-panel">
          <div className="panel-body">
              <div className="catalog-view">
                <div className="search-box">
                  <Search size={14} />
                  <input
                    type="text"
                    placeholder="Поиск: C16, УЗО 10мА, РКН, IEK..."
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                  />
                </div>

                <p className="hint-line">
                  Перетащите аппарат мышью прямо на DIN-рейку в 3D/2D (можно в разрыв) или нажмите «+».
                </p>

                {DIN_CAT_GROUPS.map((grp) => {
                  const rawItems = filteredCatalog.filter(
                    (tpl) => classifyDinGroup(tpl) === grp.id
                  );
                  if (rawItems.length === 0) return null;

                  const items = rawItems.filter((tpl) => {
                    if (grp.id === 'mcb') {
                      if (polesFilter !== 'all' && String(tpl.poles) !== polesFilter) return false;
                      if (curveFilter !== 'all' && tpl.curve !== curveFilter) return false;
                    }
                    if (grp.id === 'diff') {
                      if (diffFilter !== 'all' && String(tpl.diffMa ?? '') !== diffFilter) {
                        return false;
                      }
                    }
                    return true;
                  });

                  const isOpen = catalogSearch.trim().length > 0 || openGroups[grp.id];
                  const vendorsPresent = VENDOR_ORDER.filter((v) =>
                    items.some((item) => item.vendor === v)
                  );
                  const showVendorHeaders = vendorsPresent.length > 1;

                  const renderCard = (tpl: DinModuleTemplate) => (
                    <div
                      key={tpl.id}
                      className="catalog-item"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', tpl.id);
                        e.dataTransfer.effectAllowed = 'copy';
                        setDragInfo({ kind: 'catalog', templateId: tpl.id, widthM: tpl.widthM });
                      }}
                      onDragEnd={() => {
                        setDragInfo(null);
                        setHoverSlot(null);
                        dinDragDropRef.current?.onDragLeave();
                      }}
                      onClick={() => addModuleAt(tpl.id)}
                      title={tpl.description}
                    >
                      <DinModuleThumbnail template={tpl} />
                      <div className="catalog-info">
                        <div className="catalog-name">{tpl.name}</div>
                        <div className="catalog-meta">
                          <span>{tpl.widthM}М</span>
                          <span>{Math.round(tpl.widthM * DIN_MODULE_WIDTH_MM)} мм</span>
                          {tpl.curve && <span className="cat-tag layer">{tpl.curve}{tpl.ratedA}</span>}
                          {tpl.diffMa && (
                            <span className="cat-tag poe">
                              {tpl.diffMa}мА {tpl.diffType ?? 'A'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="catalog-item-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Установить на свободное место DIN-рейки"
                          onClick={(e) => {
                            e.stopPropagation();
                            addModuleAt(tpl.id);
                          }}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  );

                  return (
                    <section key={grp.id} className="catalog-group">
                      <button
                        type="button"
                        className={`accordion-header ${isOpen ? 'open' : ''}`}
                        onClick={() => toggleGroup(grp.id)}
                      >
                        <span className="accordion-title">
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          {grp.label}
                        </span>
                        <span className="mono-badge">{items.length}</span>
                      </button>

                      {isOpen && (
                        <div className="catalog-list">
                          {grp.id === 'mcb' && (
                            <div className="switch-filters">
                              <div className="filter-pill-row">
                                {(
                                  [
                                    ['all', 'Все полюса'],
                                    ['1', '1P'],
                                    ['2', '2P'],
                                    ['3', '3P'],
                                  ] as const
                                ).map(([id, lbl]) => (
                                  <button
                                    key={id}
                                    type="button"
                                    className={`filter-pill ${polesFilter === id ? 'active' : ''}`}
                                    onClick={() => setPolesFilter(id)}
                                  >
                                    {lbl}
                                  </button>
                                ))}
                              </div>
                              <div className="filter-pill-row">
                                {(
                                  [
                                    ['all', 'Все кривые'],
                                    ['B', 'Кривая B'],
                                    ['C', 'Кривая C'],
                                  ] as const
                                ).map(([id, lbl]) => (
                                  <button
                                    key={id}
                                    type="button"
                                    className={`filter-pill ${curveFilter === id ? 'active' : ''}`}
                                    onClick={() => setCurveFilter(id)}
                                  >
                                    {lbl}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {grp.id === 'diff' && (
                            <div className="switch-filters">
                              <div className="filter-pill-row">
                                {(
                                  [
                                    ['all', 'Все'],
                                    ['10', '10 мА'],
                                    ['30', '30 мА'],
                                    ['100', '100 мА S'],
                                  ] as const
                                ).map(([id, lbl]) => (
                                  <button
                                    key={id}
                                    type="button"
                                    className={`filter-pill ${diffFilter === id ? 'active' : ''}`}
                                    onClick={() => setDiffFilter(id)}
                                  >
                                    {lbl}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {items.length === 0 ? (
                            <div className="catalog-empty-filter">
                              Нет моделей по выбранным фильтрам
                            </div>
                          ) : showVendorHeaders ? (
                            vendorsPresent.map((v) => (
                              <div key={`${grp.id}-${v}`} className="vendor-subgroup">
                                <div className="vendor-subhead">{v}</div>
                                {items.filter((i) => i.vendor === v).map(renderCard)}
                              </div>
                            ))
                          ) : (
                            items.map(renderCard)
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
          </div>
        </aside>
        );

        const elecEnclosurePanel = (
        <aside className="side-panel left-panel">
          <div className="panel-body">
              <div className="rack-settings">
                <div className="elec-panels-card">
                  <div className="field-row">
                    <label>Щиты проекта ({livePanels.length}/6)</label>
                    {livePanels.length < 6 && (
                      <button
                        type="button"
                        className="cam-btn"
                        onClick={() => addSecondaryPanel({ feedFromActive: true })}
                      >
                        <Plus size={12} />
                        Добавить щит
                      </button>
                    )}
                  </div>
                  <div className="elec-row-2">
                    <div className="field">
                      <label>Код щита</label>
                      <input
                        type="text"
                        className="text-input"
                        value={activePanelEntry?.code ?? 'ЩР-1'}
                        onChange={(e) =>
                          activePanelEntry && renamePanelCode(activePanelEntry.id, e.target.value)
                        }
                      />
                    </div>
                    {livePanels.length > 1 && activePanelEntry && (
                      <div className="field">
                        <label>Источник ввода</label>
                        <select
                          className="text-input"
                          value={activePanelEntry.feedFromPanelId ?? ''}
                          onChange={(e) =>
                            setPanelFeedSource(
                              activePanelEntry.id,
                              e.target.value || undefined
                            )
                          }
                        >
                          <option value="">Внешний ввод</option>
                          {livePanels
                            .filter((p) => p.id !== activePanelEntry.id)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                От {p.code}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                  {livePanels.length > 1 && activePanelEntry && (
                    <button
                      type="button"
                      className="cam-btn"
                      style={{ color: '#ef4444' }}
                      onClick={() => removePanel(activePanelEntry.id)}
                    >
                      Удалить щит {activePanelEntry.code}
                    </button>
                  )}
                </div>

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
                    <label>Вводной (А)</label>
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
                    <label>ПуГВ (мм²)</label>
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

                <div className="field">
                  <label>Отображение элементов 3D</label>
                  <div className="checkbox-stack">
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={showDoor}
                        onChange={(e) => setShowDoor(e.target.checked)}
                      />
                      Передняя дверца щита
                    </label>
                    {showDoor && (
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={doorOpen}
                          onChange={(e) => setDoorOpen(e.target.checked)}
                        />
                        Дверца открыта
                      </label>
                    )}
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={showPlastron}
                        onChange={(e) => setShowPlastron(e.target.checked)}
                      />
                      Лицевой пластрон с подписями
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={showInternalWires}
                        onChange={(e) => setShowInternalWires(e.target.checked)}
                      />
                      Провода ПуГВ и шины-гребёнки
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={showOutgoingCables}
                        onChange={(e) => setShowOutgoingCables(e.target.checked)}
                      />
                      Отходящие кабели ВВГнг и кнопка «+»
                    </label>
                  </div>
                </div>

                <div className="action-stack">
                  {enclosure.supplyType === '3p-400' && (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={autoBalancePhases}
                    >
                      <Scale size={14} />
                      Автобаланс фаз L1 / L2 / L3
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setWizardOpen(true)}
                  >
                    <Sparkles size={14} />
                    Мастер щитка (автосборка)
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={loadPresetOldFund}
                  >
                    <RotateCcw size={14} />
                    Пример: Старый фонд (2 провода)
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={loadPresetHouse3P}
                  >
                    <Layers size={14} />
                    Пример: Дом 380В (15 кВт)
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={clearPanel}
                  >
                    <Trash2 size={14} />
                    Очистить щиток
                  </button>
                </div>
              </div>
          </div>
        </aside>
        );

        const elecWiresPanel = (
        <aside className="side-panel left-panel">
          <div className="panel-body">
              <div className="cables-panel">
                <p className="hint-line">
                  В режиме «Трассировка ПуГВ» кликните по винтовой клемме А, затем по клемме Б (или шине N/PE).
                </p>

                <div className="action-stack">
                  <button
                    type="button"
                    className="secondary-btn full"
                    onClick={autoRouteWires}
                  >
                    <Sparkles size={14} />
                    Авторазводка ПуГВ + гребёнки
                  </button>
                  <button
                    type="button"
                    className={`secondary-btn full ${wiringMode ? 'active' : ''}`}
                    onClick={() => handleSelectMode(wiringMode ? '3d' : 'wire')}
                  >
                    <Cable size={14} />
                    {wiringMode ? 'Завершить ручную прокладку' : 'Проложить провод вручную'}
                  </button>
                </div>

                <div className="field">
                  <label>Тип соединения</label>
                  <div className="segmented full">
                    <button
                      type="button"
                      className={`seg-btn ${activeWireKind === 'wire' ? 'active' : ''}`}
                      onClick={() => setActiveWireKind('wire')}
                    >
                      Провод ПуГВ
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${activeWireKind === 'comb' ? 'active' : ''}`}
                      onClick={() => setActiveWireKind('comb')}
                    >
                      Гребёнка PIN
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label>Цвет провода (ГОСТ 33542)</label>
                  <div className="hint-line">
                    Определяется <strong>автоматически</strong> по клемме: фаза L1 (коричневый), L2
                    (чёрный), L3 (красный), ноль N (синий), земля PE (жёлто-зелёный). Соединение
                    разных проводников (L↔N, L↔PE, N↔PE, L1↔L2) блокируется.
                  </div>
                </div>

                <div className="field">
                  <label>Сечение ПуГВ</label>
                  <select
                    className="text-input"
                    value={activeWireGaugeMm2}
                    onChange={(e) => setActiveWireGaugeMm2(Number(e.target.value))}
                  >
                    {[2.5, 4, 6, 10].map((g) => (
                      <option key={g} value={g}>
                        {g} мм²
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <div className="field-row">
                    <label>Проложенные соединения ({wires.length})</label>
                    {wires.length > 0 && (
                      <button type="button" className="cam-btn" onClick={clearWires}>
                        Очистить
                      </button>
                    )}
                  </div>
                  <div className="cable-list">
                    {wires.length === 0 ? (
                      <div className="hint-line">Проводов пока нет — нажмите «Авторазводка».</div>
                    ) : (
                      wires.map((w) => (
                        <div
                          key={w.id}
                          className={`cable-list-item ${selectedWireId === w.id ? 'active' : ''}`}
                          onClick={() => selectWire(w.id)}
                        >
                          <span
                            className="cable-dot"
                            style={{ backgroundColor: WIRE_ROLE_COLORS[w.role] || w.color }}
                          />
                          <div className="cable-list-info">
                            <strong>
                              {w.kind === 'comb' ? 'Гребёнка PIN' : `${w.role} · ${w.gaugeMm2}мм²`}
                            </strong>
                            <span>
                              {formatTerminalOwner(w.from.moduleId, w.from.terminalId)} →{' '}
                              {formatTerminalOwner(w.to.moduleId, w.to.terminalId)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="icon-btn danger-hover"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeWire(w.id);
                            }}
                            title="Удалить провод"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
          </div>
        </aside>
        );

        const elecCenterStage = (
        <section className="elec-stage" data-tour="elec-viewport" onClick={() => selectModule(null)}>
          {(sim.fireAlarmModuleIds.length > 0 || sim.appliancesBurned) && (
            <div className="elec-emergency-banner">
              <Flame size={16} />
              <span>
                {sim.appliancesBurned
                  ? 'АВАРИЯ 380В (ОБРЫВ НУЛЯ): в щите нет РКН — подключённая техника сгорела!'
                  : 'ОПАСНОСТЬ ПОЖАРА: кабель перегрет выше 70°C! Изоляция плавится раньше срабатывания автомата!'}
              </span>
              <button type="button" className="cam-btn" onClick={handleResetTestBench}>
                Сбросить
              </button>
            </div>
          )}

          {viewMode === '3d' ? (
            <section
              className="viewport-stage"
              onClick={(e) => e.stopPropagation()}
              onDragOver={(e) => {
                const tplId =
                  (dragInfo?.kind === 'catalog' ? dragInfo.templateId : null) ||
                  e.dataTransfer.getData('text/plain');
                if (!tplId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                dinDragDropRef.current?.onDragOverPoint(e.clientX, e.clientY, tplId);
              }}
              onDragLeave={() => {
                dinDragDropRef.current?.onDragLeave();
              }}
              onDrop={(e) => {
                e.preventDefault();
                const tplId =
                  e.dataTransfer.getData('text/plain') ||
                  (dragInfo?.kind === 'catalog' ? dragInfo.templateId : null);
                if (!tplId) return;
                dinDragDropRef.current?.onDropPoint(e.clientX, e.clientY, tplId);
                setDragInfo(null);
              }}
            >
              <ElectricalScene3D
                panels={livePanels}
                activePanelId={activePanelId}
                enclosure={enclosure}
                modules={modules}
                wires={wires}
                outgoingCables={outgoingCables}
                editingCableId={editingCableId}
                selectedModuleId={selectedModuleId}
                selectedWireId={selectedWireId}
                movingModuleId={movingModuleId}
                wiringMode={wiringMode}
                pendingTerminal={pendingTerminal}
                energizedMap={energizedMap}
                moduleIssueMap={moduleIssueMap}
                sim={sim}
                showDoor={showDoor}
                doorOpen={doorOpen}
                showPlastron={showPlastron}
                showInternalWires={showInternalWires}
                showOutgoingCables={showOutgoingCables}
                theme={theme}
                canvasBgColor={canvasBgColor}
                cameraPreset={elecCamPreset}
                cameraTrigger={elecCamTrigger}
                onRegisterDragDrop={(handlers) => {
                  dinDragDropRef.current = handlers;
                }}
                onSelectPanel={(pid) => selectPanel(pid)}
                onSelectModule={(id) => {
                  selectModule(id);
                  if (id && rightTab !== 'testbench') setRightTab('inspector');
                }}
                onSelectWire={(id) => {
                  selectWire(id);
                  if (id) setRightTab('inspector');
                }}
                onToggleSwitch={(id) => toggleModuleSwitch(id)}
                onTestRcd={(id) => handleTestRcd(id)}
                onClickTerminal={(ref) => clickTerminal(ref)}
                onOpenCableDialog={(cid) => openCableDialog(cid)}
                onAddOutgoingCable={() => addOutgoingCable()}
                onAddCableAtSlot={(side, glandSlotId) =>
                  addOutgoingCable({ exitSide: side, glandSlotId })
                }
                onDropTemplateAt={(templateId, railIndex, slotM) =>
                  addModuleAt(templateId, railIndex, slotM)
                }
                onMoveModuleAt={(moduleId, railIndex, slotM) =>
                  moveModule(moduleId, railIndex, slotM)
                }
                onCancelMove={() => setMovingModuleId(null)}
              />

              {/* Unified Viewport HUD (matching RackScene ViewportHud!) */}
              <div className="viewport-hud">
                {movingModuleId && (
                  <div className="action-banner build">
                    <span>
                      Перемещение{' '}
                      <strong>
                        {modules.find((m) => m.id === movingModuleId)?.label ?? 'модуля'}
                      </strong>{' '}
                      — наведите на любую DIN-рейку и кликните (можно ставить в разрыв)
                    </span>
                    <button type="button" onClick={() => setMovingModuleId(null)}>
                      <X size={14} />
                      Отмена
                    </button>
                  </div>
                )}

                {wiringMode && (
                  <div className="action-banner cable">
                    <span>
                      {pendingTerminal ? (
                        <>
                          Провод <strong>{activeWireRole}</strong> от{' '}
                          <strong>
                            {formatTerminalOwner(
                              pendingTerminal.moduleId,
                              pendingTerminal.terminalId
                            )}
                          </strong>{' '}
                          — кликните по целевой клемме Б
                        </>
                      ) : (
                        <>
                          <strong>Трассировка ПуГВ</strong> — кликните по зелёному кольцу клеммы А → клемме Б (выбор фазы/гребёнки во вкладке «Провода»)
                        </>
                      )}
                    </span>
                    <button type="button" onClick={() => setWiringMode(false)}>
                      <X size={14} />
                      Выйти
                    </button>
                  </div>
                )}

                {/* 4 Circular Blender Camera Buttons under 3D Orientation Gizmo */}
                <div className="viewport-gizmo-views" aria-label="Переключение видов камеры">
                  {ELEC_GIZMO_VIEWS.map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      className={`gizmo-view-btn ${elecCamPreset === btn.id ? 'active' : ''}`}
                      onClick={() => {
                        setElecCamPreset(btn.id);
                        setElecCamTrigger((n) => n + 1);
                      }}
                      title={btn.label}
                      aria-label={btn.label}
                    >
                      {btn.renderIcon()}
                      <span className="gizmo-view-tooltip">{btn.label}</span>
                    </button>
                  ))}
                </div>

                {statusToast && <div className="toast-pill">{statusToast}</div>}

                <div className="hud-bottom-left">
                  {wiringMode
                    ? 'ЛКМ по клемме / жиле на срезе / винту шины N/PE — проложить ПуГВ / Ctrl+Z — отмена / Esc — выйти'
                    : 'Тянуть корпус ЛКМ — перенос по рейке / Клик тумблер или «T» — щёлкнуть / 2×ЛКМ — выбрать / Ctrl+Z, Ctrl+S, Del, Esc'}
                </div>

                <div className="hud-telemetry">
                  <div className="tele-item">
                    <span>Модули</span>
                    <strong>
                      {audit.totalModulesUsed} / {audit.totalModulesCapacity}М
                    </strong>
                  </div>
                  <div className="tele-item">
                    <span>Резерв</span>
                    <strong>{audit.reservePct}%</strong>
                  </div>
                  <div className="tele-item">
                    <span>Расчёт (СП 256)</span>
                    <strong>
                      {(audit.demandLoadW / 1000).toFixed(1)} кВт ({audit.totalCurrentA} А)
                    </strong>
                  </div>
                  {enclosure.supplyType === '3p-400' && (
                    <div className="tele-item">
                      <span>Перекос фаз</span>
                      <strong>{audit.phaseImbalancePct}%</strong>
                    </div>
                  )}
                  <div className="tele-item">
                    <span>Провода</span>
                    <strong>{wires.length}</strong>
                  </div>
                </div>
              </div>
            </section>
          ) : (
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
                    onClick={() => setPueModalOpen(true)}
                  >
                    ПУЭ: {audit.score}/100 ({audit.errorCount} ош.)
                  </span>
                </div>

                {/* Top Bar in 2D: Incoming Feeder Badge + Configurable Outgoing Cables + "+" Button */}
                <div className="elec-2d-cables-bar">
                  <span className="elec-3d-feed-tag">
                    ВВОД {enclosure.supplyType === '3p-400' ? '380В (5ж)' : enclosure.earthing === 'tn-c' ? '230В (2ж)' : '230В (3ж)'}
                  </span>
                  {outgoingCables.map((cab) => {
                    const activeW = cab.appliances
                      .filter((a) => a.active)
                      .reduce((s, a) => s + a.powerW, 0);
                    return (
                      <button
                        key={cab.id}
                        type="button"
                        className={`elec-2d-cable-chip ${editingCableId === cab.id ? 'active' : ''}`}
                        onClick={() => openCableDialog(cab.id)}
                      >
                        <Cable size={11} style={{ color: '#f59e0b' }} />
                        <strong>{cab.name}</strong>
                        <span className="mono-badge">
                          {activeW > 0 ? `${(activeW / 1000).toFixed(1)}кВт` : `${cab.gaugeMm2}мм²`}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="cam-btn"
                    onClick={() => addOutgoingCable()}
                    title="Добавить отходящий кабель и задать нагрузки"
                  >
                    <Plus size={12} />
                    Кабель
                  </button>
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

                        {railMods.map((mod: PlacedDinModule) => {
                          const tpl = resolveDinTemplate(mod.templateId);
                          if (!tpl) return null;
                          const wPx = tpl.widthM * SLOT_PX - 4;
                          const leftPx = mod.slotM * SLOT_PX + 2;
                          const isSel = selectedModuleId === mod.id;
                          const sev = moduleIssueMap.get(mod.id);
                          const isEnergized = energizedMap.get(mod.id) ?? true;
                          const isRcd = tpl.kind === 'rcd' || tpl.kind === 'rcbo';
                          const ratingBadge =
                            tpl.kind === 'mcb'
                              ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
                              : tpl.kind === 'rcd'
                                ? `${tpl.ratedA}A/${tpl.diffMa}мА`
                                : tpl.kind === 'rcbo'
                                  ? `${tpl.curve ?? 'C'}${tpl.ratedA}/${tpl.diffMa}`
                                  : tpl.shortName;

                          const cableText = mod.cableMm2
                            ? enclosure.earthing === 'tn-c' &&
                              enclosure.cableCoresMode === '2-wire'
                              ? `2×${mod.cableMm2}`
                              : `${mod.phase === '3P' ? '5' : '3'}×${mod.cableMm2}`
                            : mod.neutralBusId ?? '';
                          const liveA = sim.liveCurrentA[mod.id] ?? 0;
                          const cableT = sim.cableTempC[mod.id] ?? 24;
                          const isCableHot = cableT >= 70;
                          const thermPct = sim.thermalTripPct[mod.id] ?? 0;
                          const isUpstream = selectedNeighbors.upstreamIds.has(mod.id);
                          const isDownstream = selectedNeighbors.downstreamIds.has(mod.id);

                          return (
                            <div
                              key={mod.id}
                              className={`elec-din-module ${isSel ? 'selected' : ''} ${isUpstream ? 'trace-upstream' : isDownstream ? 'trace-downstream' : ''} ${sev === 'error' || isCableHot ? 'has-error' : ''} ${!isEnergized ? 'de-energized' : ''}`}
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
                              title={`${mod.label} (${tpl.name})`}
                            >
                              {tpl.kind === 'blank' ? (
                                <div
                                  style={{
                                    flex: 1,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 4,
                                    color: '#64748b',
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                  }}
                                >
                                  <span>ЗАГЛУШКА</span>
                                  <span style={{ fontSize: 8.5, opacity: 0.75 }}>{tpl.widthM}M</span>
                                </div>
                              ) : (
                                <>
                                  {sev === 'error' && (
                                    <span className="elec-mod-err-dot" title="Ошибка ПУЭ">
                                      !
                                    </span>
                                  )}
                                  <div
                                    className="elec-mod-phase-bar"
                                    style={{ backgroundColor: PHASE_COLORS[mod.phase] }}
                                  />
                                  <div className="elec-mod-vendor-row">
                                    <span>{tpl.vendor.slice(0, 6)}</span>
                                    {isRcd ? (
                                      <button
                                        type="button"
                                        className="elec-2d-test-btn"
                                        title="Кнопка ТЕСТ УЗО — проверить срабатывание"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleTestRcd(mod.id);
                                        }}
                                      >
                                        T
                                      </button>
                                    ) : (
                                      <span style={{ color: tpl.accentColor }}>{mod.phase}</span>
                                    )}
                                  </div>
                                  <div className="elec-mod-rating">{ratingBadge}</div>
                                  <button
                                    type="button"
                                    className={`elec-mod-toggle-btn ${mod.isOn ? 'on' : 'off'}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleModuleSwitch(mod.id);
                                    }}
                                    title="Переключить тумблер ВКЛ / ВЫКЛ"
                                  >
                                    <span
                                      className={`elec-mod-status-led ${mod.isOn ? 'on' : 'off'}`}
                                    />
                                    {mod.isOn ? 'I' : 'O'}
                                  </button>
                                  <div className="elec-mod-label">{mod.label}</div>
                                  {sim.active && (liveA > 0 || thermPct > 5 || isCableHot) ? (
                                    <div
                                      className={`elec-mod-cable-chip ${isCableHot ? 'fire' : liveA > 0 ? 'live' : ''}`}
                                    >
                                      {isCableHot
                                        ? `${cableT.toFixed(0)}°C!`
                                        : `${liveA}А${thermPct > 10 ? ` · ${Math.round(thermPct)}%` : ''}`}
                                    </div>
                                  ) : (
                                    cableText && <div className="elec-mod-cable-chip">{cableText}</div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* Bottom Neutral & PE Busbars (matching 3D!) */}
                <div className="elec-busbar-row">
                  {enclosure.earthing === 'tn-c' ? (
                    <span className="elec-bus-pill pe-disabled">
                      {enclosure.cableCoresMode === '3-wire-future-pe'
                        ? 'PE: жилы изолированы (на вырост)'
                        : 'PE отсутствует (2-пров. TN-C)'}
                    </span>
                  ) : (
                    <span className="elec-bus-pill pe-bus">Шина PE (жёлто-зелёная)</span>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {uniqueNBuses.map((bus) => (
                      <span key={bus} className="elec-bus-pill n-bus">
                        Шина {bus}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              {statusToast && <div className="toast-pill">{statusToast}</div>}
            </div>
          )}
        </section>
        );

        const elecTestbenchPanel = (
        <aside className="side-panel right-panel">
          <div className="panel-body">
              <div className="elec-testbench-panel">
                <div className="elec-tb-head-row">
                  <button
                    type="button"
                    className={`tool-btn ${sim.active ? 'elec-sim-active' : 'primary'}`}
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={handleToggleTestBench}
                  >
                    <Power size={14} />
                    {sim.active ? 'Стенд активен (стоп)' : 'Запустить стенд'}
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    onClick={handleResetTestBench}
                    title="Взвести все автоматы и сбросить аварии"
                  >
                    <RotateCcw size={14} />
                    Сброс
                  </button>
                </div>

                <div className={`elec-tb-volt-card ${sim.supplyVoltageV > 255 ? 'danger' : ''}`}>
                  <span>Напряжение на вводе</span>
                  <strong>
                    {sim.supplyVoltageV} В{' '}
                    {sim.rknTripped
                      ? '(РКН отсёк)'
                      : sim.appliancesBurned
                        ? '(АВАРИЯ 380В!)'
                        : '(Норма)'}
                  </strong>
                </div>

                <div className="field">
                  <label>Линия для подключения приборов</label>
                  <select
                    className="text-input"
                    value={activeTestCircuitId ?? ''}
                    onChange={(e) => selectModule(e.target.value || null)}
                  >
                    {circuitModules.map((m) => {
                      const tpl = resolveDinTemplate(m.templateId);
                      const a = sim.liveCurrentA[m.id] ?? 0;
                      const t = sim.cableTempC[m.id] ?? 24;
                      return (
                        <option key={m.id} value={m.id}>
                          {m.label} ({tpl?.shortName} · {m.cableMm2 ?? 2.5}мм²)
                          {a > 0 ? ` — ${a}А / ${t.toFixed(0)}°C` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {activeTestCircuitId &&
                  (() => {
                    const mod = modules.find((m) => m.id === activeTestCircuitId);
                    const tpl = mod ? resolveDinTemplate(mod.templateId) : null;
                    if (!mod || !tpl) return null;
                    const plugged = sim.lineAppliances[mod.id] ?? [];
                    const liveA = sim.liveCurrentA[mod.id] ?? 0;
                    const therm = sim.thermalTripPct[mod.id] ?? 0;
                    const tempC = sim.cableTempC[mod.id] ?? 24;
                    const reason = sim.tripReason[mod.id];

                    return (
                      <div className="elec-tb-circuit-box">
                        <div className="elec-tb-metrics">
                          <div>
                            <span>Ток линии</span>
                            <strong>
                              {liveA} А / {tpl.ratedA ?? 16} А
                            </strong>
                          </div>
                          <div>
                            <span>Т кабеля ({mod.cableMm2 ?? 2.5}мм²)</span>
                            <strong
                              style={{
                                color:
                                  tempC >= 70 ? '#ef4444' : tempC >= 55 ? '#f59e0b' : undefined,
                              }}
                            >
                              {tempC.toFixed(1)} °C
                            </strong>
                          </div>
                        </div>
                        <div className="elec-tb-bar-wrap">
                          <span>
                            Прогрев расцепителя ({tpl.curve ?? 'C'}): {Math.round(therm)}%
                          </span>
                          <div className="audit-bar-track">
                            <div
                              className={`audit-bar-fill ${therm >= 75 ? 'overload' : therm >= 40 ? 'warning' : 'ok'}`}
                              style={{ width: `${Math.min(100, therm)}%` }}
                            />
                          </div>
                        </div>
                        {!mod.isOn && reason && (
                          <div className="elec-tb-trip-note">{reason}</div>
                        )}

                        <div className="elec-tb-sublabel">Включить прибор в эту линию:</div>
                        <div className="elec-appliance-grid">
                          {APPLIANCE_PRESETS.slice(0, 8).map((ap) => (
                            <button
                              key={ap.id}
                              type="button"
                              className="elec-appliance-btn"
                              onClick={() => handleAddAppliance(mod.id, ap.id)}
                            >
                              <strong>+ {ap.name}</strong>
                              <span>{(ap.powerW / 1000).toFixed(1)} кВт</span>
                            </button>
                          ))}
                        </div>

                        {plugged.length > 0 && (
                          <div className="elec-plugged-list">
                            <div className="elec-tb-sublabel">Подключено ({plugged.length}):</div>
                            {plugged.map((aid, idx) => {
                              const ap = APPLIANCE_MAP[aid];
                              if (!ap) return null;
                              return (
                                <div key={`${aid}-${idx}`} className="elec-plugged-row">
                                  <span>
                                    {ap.name} ({(ap.powerW / 1000).toFixed(1)} кВт)
                                  </span>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => handleRemoveAppliance(mod.id, idx)}
                                    title="Отключить прибор"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                <div className="field">
                  <label>Аварийные стресс-тесты в 1 клик</label>
                  <div className="action-stack">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleInjectShortCircuit}
                      disabled={!activeTestCircuitId}
                    >
                      <Zap size={14} style={{ color: '#f59e0b' }} />
                      Короткое замыкание (КЗ ~180А)
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleInjectLeakage}
                      disabled={!activeTestCircuitId}
                    >
                      <ShieldAlert size={14} style={{ color: '#0ea5e9' }} />
                      Утечка / Пробой на корпус (30 мА)
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={handleInjectNeutralBreak}
                    >
                      <Flame size={14} />
                      Обрыв нуля в стояке (380В!)
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label>Журнал стенда ({sim.logs.length})</label>
                  <div className="elec-log-list">
                    {sim.logs.length === 0 ? (
                      <div className="hint-line">
                        Подключите 2–3 прибора или нажмите стресс-тест.
                      </div>
                    ) : (
                      sim.logs.map((entry) => (
                        <div key={entry.id} className={`elec-log-item ${entry.severity}`}>
                          <span className="elec-log-time">{entry.time}</span>
                          <span>{entry.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
          </div>
        </aside>
        );

        const elecInspectorPanel = (
        <aside className="side-panel right-panel">
          <div className="panel-body">
            {selectedWire ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="viewer-kv-list">
                  <div className="viewer-kv-row">
                    <span>Соединение</span>
                    <strong>
                      {selectedWire.kind === 'comb'
                        ? 'Шина-гребёнка PIN'
                        : `ПуГВ ${selectedWire.gaugeMm2} мм²`}
                    </strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Проводник</span>
                    <strong>{selectedWire.role}</strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Откуда</span>
                    <strong>
                      {formatTerminalOwner(selectedWire.from.moduleId, selectedWire.from.terminalId)}
                    </strong>
                  </div>
                  <div className="viewer-kv-row">
                    <span>Куда</span>
                    <strong>
                      {formatTerminalOwner(selectedWire.to.moduleId, selectedWire.to.terminalId)}
                    </strong>
                  </div>
                </div>
                <div className="action-stack">
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => removeWire(selectedWire.id)}
                  >
                    <Trash2 size={14} />
                    Удалить провод (Del)
                  </button>
                  <button type="button" className="secondary-btn" onClick={autoRouteWires}>
                    <Sparkles size={14} />
                    Перестроить авторазводку
                  </button>
                </div>
              </div>
            ) : selectedModule && selectedTemplate ? (
              <>
                <div className="field">
                  <label>Подпись на пластрон</label>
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
                    <label>Фаза подключения</label>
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
                        <label>Кабель (мм²)</label>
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
                              {s} мм² (≤{maxBreakerForCopperCable(s)}А)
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
                    <label>Нулевая шина после УЗО</label>
                    <input
                      type="text"
                      className="text-input"
                      value={selectedModule.neutralBusId ?? ''}
                      placeholder="напр. N1, N2"
                      onChange={(e) =>
                        updateModule(selectedModule.id, { neutralBusId: e.target.value })
                      }
                    />
                  </div>
                )}

                {(selectedTemplate.kind === 'rcd' || selectedTemplate.kind === 'rcbo') && (
                  <button
                    type="button"
                    className="secondary-btn full"
                    onClick={() => handleTestRcd(selectedModule.id)}
                  >
                    <Zap size={14} style={{ color: '#f59e0b' }} />
                    Нажать кнопку ТЕСТ («T»)
                  </button>
                )}

                {(selectedNeighbors.upstreamIds.size > 0 ||
                  selectedNeighbors.downstreamIds.size > 0) && (
                  <div className="elec-trace-card">
                    <div className="elec-trace-title">
                      Прямые связи цепи ({selectedNeighbors.wireIds.size} пров.)
                    </div>
                    {selectedNeighbors.upstreamIds.size > 0 && (
                      <div className="elec-trace-row">
                        <span className="elec-trace-lbl upstream">↓ Питание от:</span>
                        <div className="elec-trace-chips">
                          {Array.from(selectedNeighbors.upstreamIds).map((uid) => {
                            const m = modules.find((x) => x.id === uid);
                            if (!m) return null;
                            return (
                              <button
                                key={uid}
                                type="button"
                                className="elec-trace-chip upstream"
                                onClick={() => selectModule(uid)}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {selectedNeighbors.downstreamIds.size > 0 && (
                      <div className="elec-trace-row">
                        <span className="elec-trace-lbl downstream">↑ Питает далее:</span>
                        <div className="elec-trace-chips">
                          {Array.from(selectedNeighbors.downstreamIds).map((did) => {
                            const m = modules.find((x) => x.id === did);
                            if (!m) return null;
                            return (
                              <button
                                key={did}
                                type="button"
                                className="elec-trace-chip downstream"
                                onClick={() => selectModule(did)}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="elec-human-hint-box">
                  <strong>Назначение аппарата</strong>
                  {selectedModule.humanNote || selectedTemplate.humanExplain}
                </div>

                <div className="action-stack">
                  {viewMode === '3d' && (
                    <button
                      type="button"
                      className={`secondary-btn ${movingModuleId === selectedModule.id ? 'active' : ''}`}
                      onClick={() =>
                        setMovingModuleId((cur) =>
                          cur === selectedModule.id ? null : selectedModule.id
                        )
                      }
                    >
                      <Move size={14} />
                      {movingModuleId === selectedModule.id
                        ? 'Отменить перенос (Esc)'
                        : 'Переместить на DIN-рейке'}
                    </button>
                  )}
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
            ) : selectedModuleId === BUS_N_ID || selectedModuleId === BUS_PE_ID ? (
              (() => {
                const isN = selectedModuleId === BUS_N_ID;
                const connectedWires = wires.filter(
                  (w) => w.from.moduleId === selectedModuleId || w.to.moduleId === selectedModuleId
                );
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="elec-human-hint-box">
                      <strong>{isN ? 'Шина рабочего нуля N' : 'Шина заземления PE'}</strong>
                      {isN
                        ? 'Синяя клеммная шина (10 винтов) для подключения нулевых проводников N. В режиме «Трассировка ПуГВ» кликайте по любому винту шины для подключения.'
                        : 'Жёлто-зелёная латунная шина заземления (10 винтов) для вводного и отходящих проводников PE. Соединение с N или фазой заблокировано по ПУЭ.'}
                    </div>
                    <div className="viewer-kv-list">
                      <div className="viewer-kv-row">
                        <span>Подключено проводов</span>
                        <strong>{connectedWires.length} / 10</strong>
                      </div>
                    </div>
                    {connectedWires.length > 0 && (
                      <div className="cable-list">
                        {connectedWires.map((w) => {
                          const peer = w.from.moduleId === selectedModuleId ? w.to : w.from;
                          return (
                            <div
                              key={w.id}
                              className="cable-list-item"
                              onClick={() => selectWire(w.id)}
                            >
                              <span
                                className="cable-dot"
                                style={{ backgroundColor: isN ? '#2563eb' : '#84cc16' }}
                              />
                              <div className="cable-list-info">
                                <strong>{formatTerminalOwner(peer.moduleId, peer.terminalId)}</strong>
                                <span>
                                  Клемма #{Number((w.from.moduleId === selectedModuleId ? w.from.terminalId : w.to.terminalId).split('-')[1] ?? 0) + 1} · {w.gaugeMm2} мм²
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      className="secondary-btn full"
                      onClick={() => handleSelectMode('wire')}
                    >
                      <Cable size={14} />
                      Подключить провод к шине
                    </button>
                  </div>
                );
              })()
            ) : (
              <>
                <div className="elec-human-hint-box">
                  <strong>Сводка электрощита</strong>
                  В 3D кликайте по тумблеру или жёлтой кнопке <b>T</b> (УЗО), чтобы щёлкнуть
                  аппарат. Для редактирования параметров сделайте <b>2×клик</b> по корпусу автомата.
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
                  <div className="viewer-kv-row">
                    <span>Провода / гребёнки</span>
                    <strong>{wires.length} шт.</strong>
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
        );

        return (
          <DockWorkspaceLayout
            layoutKey="electrical"
            className="elec-workspace"
            defaultColumnWidthPx={288}
            contextMenu={panelCtxMenu}
            onCloseContextMenu={() => setPanelCtxMenu(null)}
            onMouseDown={(e) => {
              if (e.button === 2) rmbPosRef.current = { x: e.clientX, y: e.clientY };
            }}
            onContextMenu={(e) => {
              const st = rmbPosRef.current;
              rmbPosRef.current = null;
              if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
              const target = e.target as HTMLElement | null;
              if (target?.closest('input, textarea, select')) return;
              e.preventDefault();
              setPanelCtxMenu({ x: e.clientX, y: e.clientY });
            }}
            panels={[
              {
                id: 'elec-catalog',
                title: 'Каталог',
                defaultSide: 'left',
                defaultGroupKey: 'elec-left',
                defaultOrder: 0,
                dataTour: 'elec-left-panel',
                content: elecCatalogPanel,
              },
              {
                id: 'elec-enclosure',
                title: 'Щит',
                defaultSide: 'left',
                defaultGroupKey: 'elec-left',
                defaultOrder: 0,
                content: elecEnclosurePanel,
              },
              {
                id: 'elec-wires',
                title: `Провода (${wires.length})`,
                defaultSide: 'left',
                defaultGroupKey: 'elec-left',
                defaultOrder: 0,
                content: elecWiresPanel,
              },
              {
                id: 'elec-inspector',
                title: 'Инспектор',
                defaultSide: 'right',
                defaultGroupKey: 'elec-right',
                defaultOrder: 0,
                dataTour: 'elec-right-panel',
                content: elecInspectorPanel,
              },
              {
                id: 'elec-testbench',
                title: 'Тест-стенд',
                defaultSide: 'right',
                defaultGroupKey: 'elec-right',
                defaultOrder: 0,
                content: elecTestbenchPanel,
              },
            ]}
          >
            {elecCenterStage}
          </DockWorkspaceLayout>
        );
      })()}

      {/* PUE Anti-Avos Audit Modal (matching ProjectAuditModal in racks!) */}
      {pueModalOpen &&
        createPortal(
          <div className="modal-backdrop" onMouseDown={() => setPueModalOpen(false)}>
            <div
              className="modal-card audit-modal-card"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div className="modal-title-row">
                  {audit.status === 'error' ? (
                    <ShieldAlert size={18} style={{ color: '#ef4444' }} />
                  ) : audit.status === 'warning' ? (
                    <AlertTriangle size={18} style={{ color: '#f59e0b' }} />
                  ) : (
                    <ShieldCheck size={18} style={{ color: '#10b981' }} />
                  )}
                  <h2>Проверка ПУЭ «Анти-авось»</h2>
                  <span className={`audit-score-pill ${audit.status}`}>
                    Оценка: {audit.score}/100
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPueModalOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="audit-kpi-strip">
                <div className="audit-kpi-box">
                  <span>Ошибки</span>
                  <strong style={{ color: audit.errorCount > 0 ? '#ef4444' : '#10b981' }}>
                    {audit.errorCount}
                  </strong>
                </div>
                <div className="audit-kpi-box">
                  <span>Предупреждения</span>
                  <strong style={{ color: audit.warningCount > 0 ? '#f59e0b' : undefined }}>
                    {audit.warningCount}
                  </strong>
                </div>
                <div className="audit-kpi-box">
                  <span>Расчёт (СП 256)</span>
                  <strong>{(audit.demandLoadW / 1000).toFixed(1)} кВт</strong>
                </div>
                <div className="audit-kpi-box">
                  <span>ПуГВ щита</span>
                  <strong>{enclosure.internalWireMm2} мм²</strong>
                </div>
                <div className="audit-kpi-box">
                  <span>Резерв мест</span>
                  <strong>{audit.reservePct}%</strong>
                </div>
              </div>

              <div className="modal-body audit-body">
                <div className="audit-findings-list">
                  {audit.issues.length === 0 ? (
                    <div className="audit-all-ok">
                      <CheckCircle2 size={28} />
                      <div>
                        <strong>Замечаний по ПУЭ не обнаружено</strong>
                        <p>
                          Кабели защищены по номиналам, УЗО и нули N разделены, проводка ПуГВ и
                          запас места соответствуют нормам.
                        </p>
                      </div>
                    </div>
                  ) : (
                    audit.issues.map((iss) => (
                      <div key={iss.id} className={`audit-finding-card ${iss.severity}`}>
                        <div className="audit-finding-icon">
                          {iss.severity === 'error' ? (
                            <ShieldAlert size={16} />
                          ) : iss.severity === 'warning' ? (
                            <AlertTriangle size={16} />
                          ) : (
                            <Info size={16} />
                          )}
                        </div>
                        <div className="audit-finding-content">
                          <strong>
                            [{iss.ruleRef}] {iss.title}
                          </strong>
                          <p>{iss.detail}</p>
                          <p style={{ color: '#10b981', marginTop: 3 }}>
                            Решение: {iss.fixHint}
                          </p>
                        </div>
                        {iss.moduleId && (
                          <button
                            type="button"
                            className="cam-btn"
                            onClick={() => {
                              selectModule(iss.moduleId!);
                              setRightTab('inspector');
                              setPueModalOpen(false);
                            }}
                          >
                            Показать
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <span className="hint-line">
                  Нормы: ПУЭ-7, СП 256.1325800.2016, ГОСТ Р 50571, ГОСТ 33542
                </span>
                <button
                  type="button"
                  className="tool-btn primary"
                  onClick={() => setPueModalOpen(false)}
                >
                  Готово
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <ElectricalWizardModal
        open={wizardOpen}
        initialInput={wizardInput}
        onApply={applyWizard}
        onClose={() => setWizardOpen(false)}
      />

      <ElectricalStickersModal
        open={stickersModalOpen}
        panels={livePanels}
        activePanelId={activePanelId}
        onClose={() => setStickersModalOpen(false)}
      />

      <ElectricalGostModal
        open={gostModalOpen}
        panels={livePanels}
        activePanelId={activePanelId}
        projectName={projectName}
        onClose={() => setGostModalOpen(false)}
      />

      <ElectricalEstimateModal
        open={estimateModalOpen}
        panels={livePanels}
        activePanelId={activePanelId}
        projectName={projectName}
        onClose={() => setEstimateModalOpen(false)}
      />

      <OutgoingCableDialog
        cable={editingCable}
        assignedSlot={editingCable ? glandLayout.cableToSlot.get(editingCable.id) ?? null : null}
        enclosure={enclosure}
        modules={modules}
        onUpdate={updateOutgoingCable}
        onRemove={removeOutgoingCable}
        onClose={() => openCableDialog(null)}
      />

      <ElectricalHelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onStartTour={() => {
          markElecTourSeen();
          setTourActive(true);
        }}
      />

      <InteractiveTourOverlay
        active={tourActive}
        steps={ELECTRICAL_TOUR_STEPS}
        onFinish={() => {
          markElecTourSeen();
          setTourActive(false);
        }}
      />

      <FirstLaunchTourPrompt
        open={tourPromptOpen}
        title="Добро пожаловать в «Электрощиты DIN»"
        description="Пройдите короткий интерактивный экскурс по сборке щита, перетаскиванию аппаратов на 3D DIN-рейки, трассировке ПуГВ, Тест-стенду и проверке ПУЭ. В конце покажем, где всегда открыть справку и горячие клавиши."
        stepsCount={ELECTRICAL_TOUR_STEPS.length}
        onStart={() => {
          markElecTourSeen();
          setTourPromptOpen(false);
          setTourActive(true);
        }}
        onDismiss={() => {
          markElecTourSeen();
          setTourPromptOpen(false);
        }}
      />

      {/* Cable Gland Overflow Prompt Modal (offers bottom gland / wider 54М enclosure / 2nd panel ЩР-2) */}
      {overflowPromptOpen &&
        createPortal(
          <div className="modal-backdrop" onMouseDown={() => setOverflowPromptOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 480 }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div className="modal-title-row">
                  <AlertTriangle size={18} style={{ color: '#f59e0b' }} />
                  <h2>Все верхние кабельные вводы заняты</h2>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setOverflowPromptOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
                  На верхней стенке щита <strong>{activePanelEntry?.code ?? 'ЩР-1'}</strong>{' '}
                  заняты все свободные вводы в 2 шахматных ряда (свободно сверху:{' '}
                  <strong>{glandLayout.freeTopSlots.length}</strong>, снизу:{' '}
                  <strong>{glandLayout.freeBottomSlots.length}</strong>). Выберите безопасный
                  вариант:
                </p>
                <div className="elec-overflow-actions">
                  {glandLayout.freeBottomSlots.length > 0 && (
                    <button
                      type="button"
                      className="secondary-btn full"
                      onClick={() => addOutgoingCable({ exitSide: 'bottom' })}
                    >
                      <Cable size={14} />
                      Добавить кабель в нижний ввод (свободно {glandLayout.freeBottomSlots.length})
                    </button>
                  )}
                  {enclosure.modulesPerRail < 18 && (
                    <button
                      type="button"
                      className="secondary-btn full"
                      onClick={() => {
                        applyEnclosurePreset('box-54m');
                        addOutgoingCable({ exitSide: 'top' });
                      }}
                    >
                      <Layers size={14} />
                      Увеличить корпус до 54М (18М в ряд — больше вводов)
                    </button>
                  )}
                  {livePanels.length < 6 && (
                    <button
                      type="button"
                      className="tool-btn primary"
                      style={{ justifyContent: 'center', padding: '9px 12px' }}
                      onClick={() => addSecondaryPanel({ feedFromActive: true })}
                    >
                      <Plus size={14} />
                      Добавить второй щит (ЩР-{livePanels.length + 1}) с питанием от{' '}
                      {activePanelEntry?.code ?? 'ЩР-1'}
                    </button>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => setOverflowPromptOpen(false)}
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ElectricalWorkspace;
