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
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderKanban,
  FolderPlus,
  HelpCircle,
  Info,
  Layers,
  LayoutGrid,
  Moon,
  Move,
  Palette,
  PanelRightOpen,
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
  Unplug,
  X,
  Zap,
} from 'lucide-react';
import { CascadeContextMenu, type ContextMenuNode } from '../../components/CascadeContextMenu';
import {
  buildOpenSettingsAction,
  buildWorkspacePanelsSubmenu,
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
  buildViewportMouseHint,
  getHotkeyLabel,
  matchesHotkey,
  useWorkspacePrefsStore,
} from '../../store/useWorkspacePrefsStore';
import {
  DIN_CATALOG,
  DIN_MODULE_WIDTH_MM,
  ENCLOSURE_PRESETS,
  formatDinVendor,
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
import { IncomingCableDialog } from './IncomingCableDialog';
import { OutgoingCableDialog } from './OutgoingCableDialog';
import { AUTO_BUILD_VENDORS, AutoBuildVendor } from './panelAutoBuilder';
import { WireEditDialog } from './WireEditDialog';
import {
  CABLE_TYPE_LABELS,
  CABLE_TYPES_BY_MATERIAL,
  maxBreakerForCable,
  runPueAudit,
  STANDARD_CABLE_GAUGES,
} from './pueEngine';
import {
  APPLIANCE_MAP,
  APPLIANCE_PRESETS,
  appendLog,
  AtsInputFault,
  computeEnergizedModules,
  createInitialSimulationState,
  findInputBreakerModule,
  SimulationState,
  stepAtsStateMachine,
  stepSimulationTick,
  TestBenchScope,
  triggerLeakageFault,
  triggerNeutralBreakFault,
  triggerShortCircuitFault,
} from './simulatorEngine';
import {
  AtsPriorityMode,
  AtsReserveKind,
  CableBrandType,
  CableCoresMode,
  ConductorMaterial,
  DinModuleTemplate,
  DinVendor,
  EarthingSystem,
  EnclosureBodyStyle,
  LedBacklightColor,
  PhaseId,
  PlacedDinModule,
  PlastronStyle,
  SupplyType,
  WireRoutingStyle,
} from './types';
import { canPlaceDinModule, useElectricalStore } from './useElectricalStore';
import {
  buildWireGroupsByTripLogic,
  BUS_N_ID,
  BUS_PE_ID,
  getOutgoingCableId,
  IN_FEED_ID,
  IN_RESERVE_FEED_ID,
  isOutgoingCableRef,
  panelHasReserveFeed,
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
  floorplanOtherPanels?: { id: string; code: string; name: string }[];
  onTransferFloorplanCable?: (cableId: string, targetFloorplanItemId: string) => void;
}

const SLOT_PX = 46;

const PHASE_COLORS: Record<PhaseId, string> = {
  L1: '#eab308',
  L2: '#22c55e',
  L3: '#ef4444',
  '3P': '#6366f1',
};

type DinCatGroup = 'mcb' | 'diff' | 'ats' | 'protect' | 'smart' | 'aux';

const DIN_CAT_GROUPS: { id: DinCatGroup; label: string }[] = [
  { id: 'mcb', label: 'Автоматические выключатели (ВА)' },
  { id: 'diff', label: 'УЗО и Дифавтоматы (АВДТ)' },
  { id: 'ats', label: 'АВР и Перекидные рубильники I–0–II' },
  { id: 'protect', label: 'РКН, Рубильники, Контакторы, УЗИП' },
  { id: 'smart', label: 'Умный дом (Wiren Board, Mean Well, Клеммы)' },
  { id: 'aux', label: 'Кросс-модули, Счётчики, Шины и Заглушки' },
];

const VENDOR_ORDER: DinVendor[] = [
  'ABB',
  'Systeme Electric',
  'IEK',
  'EKF',
  'DEKraft',
  'CHINT',
  'Меркурий',
  'Энергомера',
  'НЕВА',
  'Wiren Board',
  'Mean Well',
];

function classifyDinGroup(tpl: DinModuleTemplate): DinCatGroup {
  if (tpl.kind === 'mcb') return 'mcb';
  if (tpl.kind === 'rcd' || tpl.kind === 'rcbo') return 'diff';
  if (tpl.kind === 'ats' || tpl.kind === 'ats-controller' || tpl.kind === 'transfer-switch') {
    return 'ats';
  }
  if (
    tpl.kind === 'smart-controller' ||
    tpl.kind === 'smart-relay' ||
    tpl.kind === 'din-terminal' ||
    tpl.kind === 'din-psu'
  ) {
    return 'smart';
  }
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
  floorplanOtherPanels = [],
  onTransferFloorplanCable,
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
    ats: false,
    protect: false,
    smart: false,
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
  const [incomingDialogTab, setIncomingDialogTab] = useState<'main' | 'reserve' | null>(null);
  const [editingWireId, setEditingWireId] = useState<string | null>(null);
  const [autoBuildVendor, setAutoBuildVendor] = useState<AutoBuildVendor>('Systeme Electric');
  const [showSiblingPanels2D, setShowSiblingPanels2D] = useState(true);
  const [expandedWireGroups, setExpandedWireGroups] = useState<Record<string, boolean>>({});
  const [hiddenWireGroupIds, setHiddenWireGroupIds] = useState<Record<string, boolean>>({});
  const [highlightedWireGroupId, setHighlightedWireGroupId] = useState<string | null>(null);
  const [addingWireGroup, setAddingWireGroup] = useState(false);
  const [newWireGroupName, setNewWireGroupName] = useState('');
  const [newWireGroupColor, setNewWireGroupColor] = useState('#8b5cf6');
  const [draggingWireId, setDraggingWireId] = useState<string | null>(null);
  const [dragOverWireGroupId, setDragOverWireGroupId] = useState<string | null>(null);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [tourPromptOpen, setTourPromptOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [panelCtxMenu, setPanelCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [moduleCtxMenu, setModuleCtxMenu] = useState<{
    moduleId: string;
    x: number;
    y: number;
  } | null>(null);
  const rmbPosRef = useRef<{ x: number; y: number } | null>(null);
  const moduleCtxHandledRef = useRef(false);

  // Shared studio canvas background color & manager state with RackForge 3D
  const projectManagerOpen = useRackStore((s) => s.projectManagerOpen);
  const canvasBgColor = useRackStore((s) => s.canvasBgColor);
  const setCanvasBgColor = useRackStore((s) => s.setCanvasBgColor);
  const effectiveBgColor = resolveCanvasBgColor(theme, canvasBgColor);

  const mouseConfig = useWorkspacePrefsStore((s) => s.mouseConfig);
  const hotkeyOverrides = useWorkspacePrefsStore((s) => s.hotkeyOverrides);
  const elecClipboardModuleIds = useWorkspacePrefsStore((s) => s.elecClipboardModuleIds);
  const setElecClipboard = useWorkspacePrefsStore((s) => s.setElecClipboard);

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
  const wireGroups = useElectricalStore((s) => s.wireGroups);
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
  const updateWire = useElectricalStore((s) => s.updateWire);
  const removeWire = useElectricalStore((s) => s.removeWire);
  const autoRouteWires = useElectricalStore((s) => s.autoRouteWires);
  const clearWires = useElectricalStore((s) => s.clearWires);
  const addWireGroup = useElectricalStore((s) => s.addWireGroup);
  const removeWireGroup = useElectricalStore((s) => s.removeWireGroup);
  const assignWireToGroup = useElectricalStore((s) => s.assignWireToGroup);
  const resetWireGroupsToAuto = useElectricalStore((s) => s.resetWireGroupsToAuto);
  const autoBuildFromOutgoingCables = useElectricalStore((s) => s.autoBuildFromOutgoingCables);
  const clearPanel = useElectricalStore((s) => s.clearPanel);
  const testRcdTrip = useElectricalStore((s) => s.testRcdTrip);
  const openCableDialog = useElectricalStore((s) => s.openCableDialog);
  const setOverflowPromptOpen = useElectricalStore((s) => s.setOverflowPromptOpen);
  const addOutgoingCable = useElectricalStore((s) => s.addOutgoingCable);
  const updateOutgoingCable = useElectricalStore((s) => s.updateOutgoingCable);
  const removeOutgoingCable = useElectricalStore((s) => s.removeOutgoingCable);
  const transferOutgoingCableToPanel = useElectricalStore((s) => s.transferOutgoingCableToPanel);
  const setIncomingEntrySide = useElectricalStore((s) => s.setIncomingEntrySide);
  const moveAllCablesToSide = useElectricalStore((s) => s.moveAllCablesToSide);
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

  // Customizable keyboard shortcuts (RU/EN layout-independent)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const prefs = useWorkspacePrefsStore.getState();
      if (prefs.settingsModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (matchesHotkey(e, 'undo')) {
        e.preventDefault();
        undo();
        return;
      }
      if (matchesHotkey(e, 'redo')) {
        e.preventDefault();
        redo();
        return;
      }
      if (matchesHotkey(e, 'save')) {
        e.preventDefault();
        onManualSave();
        return;
      }
      if (matchesHotkey(e, 'copy')) {
        if (selectedModuleId) {
          e.preventDefault();
          prefs.setElecClipboard([selectedModuleId]);
          const m = modules.find((x) => x.id === selectedModuleId);
          setToast(`Скопировано: ${m?.label ?? 'модуль'}`);
        }
        return;
      }
      if (matchesHotkey(e, 'paste')) {
        if (prefs.elecClipboardModuleIds.length > 0) {
          e.preventDefault();
          for (const id of prefs.elecClipboardModuleIds) duplicateModule(id);
        }
        return;
      }
      if (matchesHotkey(e, 'duplicate')) {
        if (selectedModuleId) {
          e.preventDefault();
          duplicateModule(selectedModuleId);
        }
        return;
      }
      if (matchesHotkey(e, 'fitView') || matchesHotkey(e, 'camIso')) {
        e.preventDefault();
        setElecCamPreset('iso');
        setElecCamTrigger((n) => n + 1);
        return;
      }
      if (matchesHotkey(e, 'camFront')) {
        e.preventDefault();
        setElecCamPreset('front');
        setElecCamTrigger((n) => n + 1);
        return;
      }
      if (matchesHotkey(e, 'camRear')) {
        e.preventDefault();
        setElecCamPreset('closeup');
        setElecCamTrigger((n) => n + 1);
        return;
      }
      if (matchesHotkey(e, 'camSide')) {
        e.preventDefault();
        setElecCamPreset('side');
        setElecCamTrigger((n) => n + 1);
        return;
      }
      if (matchesHotkey(e, 'toggleThermalOrBench')) {
        e.preventDefault();
        setRightTab(rightTab === 'testbench' ? 'inspector' : 'testbench');
        return;
      }
      if (matchesHotkey(e, 'toggleCleanScreen')) {
        e.preventDefault();
        const dStore = useDockLayoutStore.getState();
        const curLayout = dStore.layouts.electrical;
        const allCollapsed = Boolean(
          curLayout && curLayout.groups.every((g) => g.dock === 'collapsed')
        );
        dStore.applyPreset('electrical', allCollapsed ? 'default' : 'clean');
        return;
      }
      if (matchesHotkey(e, 'escape')) {
        cancelPendingTerminal();
        setMovingModuleId(null);
        if (editingWireId) setEditingWireId(null);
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
      if (matchesHotkey(e, 'delete')) {
        if (selectedWireId) {
          e.preventDefault();
          removeWire(selectedWireId);
        } else if (selectedModuleId) {
          e.preventDefault();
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
    modules,
    rightTab,
    wiringMode,
    editingWireId,
    pueModalOpen,
    stickersModalOpen,
    gostModalOpen,
    estimateModalOpen,
    fileMenuOpen,
    helpOpen,
    tourPromptOpen,
    duplicateModule,
    removeModule,
    removeWire,
    cancelPendingTerminal,
    setWiringMode,
    setToast,
    onManualSave,
  ]);

  const hasAts = useMemo(() => panelHasReserveFeed(modules), [modules]);

  const audit = useMemo(
    () => runPueAudit(enclosure, modules, outgoingCables),
    [enclosure, modules, outgoingCables]
  );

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
    () => computeEnergizedModules(modules, sim.rknTripped, sim.ats),
    [modules, sim.rknTripped, sim.ats]
  );

  const hasBimetallicTerminal = useMemo(
    () => modules.some((m) => m.templateId === 'din-term-alcu-35'),
    [modules]
  );

  const resolvedWireGroups = useMemo(
    () =>
      buildWireGroupsByTripLogic(
        wires,
        modules,
        outgoingCables,
        wireGroups,
        energizedMap
      ),
    [wires, modules, outgoingCables, wireGroups, energizedMap]
  );

  const hiddenWireIds = useMemo(() => {
    const s = new Set<string>();
    for (const g of resolvedWireGroups) {
      if (hiddenWireGroupIds[g.id]) {
        for (const w of g.wires) s.add(w.id);
      }
    }
    return s;
  }, [resolvedWireGroups, hiddenWireGroupIds]);

  const highlightedWireIds = useMemo(() => {
    if (!highlightedWireGroupId) return undefined;
    const grp = resolvedWireGroups.find((g) => g.id === highlightedWireGroupId);
    if (!grp) return undefined;
    return new Set(grp.wires.map((w) => w.id));
  }, [resolvedWireGroups, highlightedWireGroupId]);

  const handleToggleAtsMode = () => {
    const nextMode = (enclosure.atsMode ?? 'auto') === 'auto' ? 'manual' : 'auto';
    updateEnclosure({ atsMode: nextMode });
    if (nextMode === 'auto') {
      const atsMod = modules.find((m) => resolveDinTemplate(m.templateId)?.kind === 'ats');
      if (atsMod && !atsMod.isOn) updateModule(atsMod.id, { isOn: true });
    }
    setToast(
      nextMode === 'auto'
        ? 'АВР переведён в режим АВТО (автопереключение при аварии ввода)'
        : 'АВР переведён в РУЧНОЙ режим (клик по ручке меняет I / 0 / II)'
    );
  };

  const handleCycleAtsPosition = (modId: string) => {
    const mod = modules.find((m) => m.id === modId);
    if (!mod) return;
    const tpl = resolveDinTemplate(mod.templateId);
    if (tpl?.kind === 'ats' && (enclosure.atsMode ?? 'auto') !== 'manual') {
      setToast('АВР в режиме АВТО — для ручного поворота I/0/II нажмите кнопку «АВТО» на модуле или в пульте');
      return;
    }
    const curPos: 0 | 1 | 2 = mod.atsManualPosition ?? 1;
    const nextPos: 0 | 1 | 2 = curPos === 1 ? 0 : curPos === 0 ? 2 : 1;
    updateModule(modId, { atsManualPosition: nextPos, isOn: nextPos !== 0 });
    setToast(
      `Переключатель «${mod.label}»: ${nextPos === 1 ? 'I (Ввод 1)' : nextPos === 2 ? 'II (Ввод 2)' : '0 (Откл)'}`
    );
  };

  const handleToggleSmartChannel = (modId: string, chIdx: number) => {
    const mod = modules.find((m) => m.id === modId);
    if (!mod) return;
    const base = [...(mod.smartChannelsOn ?? [true, true, false, true, false, false])];
    if (chIdx < 0 || chIdx >= base.length) return;
    base[chIdx] = !base[chIdx];
    updateModule(modId, { smartChannelsOn: base });
  };

  const handleSetAtsInputFault = (which: 1 | 2, fault: AtsInputFault) => {
    setSim((prev) => ({
      ...prev,
      active: true,
      ats: {
        ...prev.ats,
        ...(which === 1 ? { input1Status: fault } : { input2Status: fault }),
      },
      logs: appendLog(
        prev.logs,
        fault === 'ok' ? 'ok' : 'warn',
        `Ввод ${which}: ${
          fault === 'ok'
            ? 'напряжение восстановлено (Норма)'
            : fault === 'blackout'
              ? 'ПРОПАДАНИЕ СЕТИ (0В)'
              : fault === 'undervoltage'
                ? 'ПРОСАДКА НАПРЯЖЕНИЯ (<170В)'
                : fault === 'overvoltage'
                  ? 'ПЕРЕНАПРЯЖЕНИЕ (>260В)'
                  : 'ОБРЫВ ФАЗЫ (380В)'
        }`
      ),
    }));
  };

  const inputBreakerMod = useMemo(() => findInputBreakerModule(modules), [modules]);

  const circuitModules = useMemo(
    () =>
      modules.filter((m) => {
        const k = resolveDinTemplate(m.templateId)?.kind;
        return (
          k === 'mcb' ||
          k === 'rcbo' ||
          k === 'rcd' ||
          k === 'load-switch' ||
          k === 'contactor' ||
          k === 'voltage-relay'
        );
      }),
    [modules]
  );

  const activeTestCircuitId = useMemo(() => {
    if (selectedModuleId && circuitModules.some((m) => m.id === selectedModuleId)) {
      return selectedModuleId;
    }
    if (sim.targetModuleId && circuitModules.some((m) => m.id === sim.targetModuleId)) {
      return sim.targetModuleId;
    }
    const firstOutgoing = circuitModules.find((m) => {
      if (m.id === inputBreakerMod?.id) return false;
      const k = resolveDinTemplate(m.templateId)?.kind;
      return k === 'mcb' || k === 'rcbo';
    });
    return firstOutgoing?.id ?? circuitModules[0]?.id ?? null;
  }, [selectedModuleId, sim.targetModuleId, circuitModules, inputBreakerMod]);

  // Keep simulation target synced with currently selected / focused testable module
  useEffect(() => {
    if (sim.targetModuleId === activeTestCircuitId) return;
    setSim((prev) => ({
      ...prev,
      targetModuleId: activeTestCircuitId,
    }));
  }, [activeTestCircuitId, sim.targetModuleId]);

  useEffect(() => {
    if (!sim.active && !hasAts) return;
    const timer = window.setInterval(() => {
      const store = useElectricalStore.getState();
      setSim((prev) => {
        if (prev.active) {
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
        }
        // Always tick real-time ATS state machine whenever an ATS is present, even outside Test Bench!
        const { ats, logs } = stepAtsStateMachine(
          prev.ats,
          store.enclosure,
          store.modules,
          0.2,
          prev.logs
        );
        if (
          ats.activeSource === prev.ats.activeSource &&
          ats.phase === prev.ats.phase &&
          ats.countdownSec === prev.ats.countdownSec &&
          ats.statusText === prev.ats.statusText &&
          ats.generatorRunning === prev.ats.generatorRunning
        ) {
          return prev;
        }
        return { ...prev, ats, logs };
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [sim.active, hasAts]);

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
      const scope = prev.scope ?? 'single';
      if (nextActive) {
        setRightTab('testbench');
        return {
          ...prev,
          active: true,
          scope,
          targetModuleId: activeTestCircuitId,
          manualTestCurrentA: prev.manualTestCurrentA ?? {},
          logs: appendLog(
            prev.logs,
            'ok',
            scope === 'single'
              ? 'Точечный тест запущен: выделите аппарат и подайте ток или аварию.'
              : 'Стенд запущен в режиме «Весь щит»: суммируются все активные линии.'
          ),
        };
      }
      return { ...prev, active: false, scope };
    });
  };

  const handleSetTestScope = (scope: TestBenchScope) => {
    setSim((prev) => ({
      ...prev,
      scope,
      targetModuleId: activeTestCircuitId,
      logs: appendLog(
        prev.logs,
        'ok',
        scope === 'single'
          ? 'Режим стенда: Точечный тест (нагружается только выбранный элемент).'
          : 'Режим стенда: Весь щит (суммируются все подключённые линии и кабели).'
      ),
    }));
  };

  const handleSetManualCurrent = (moduleId: string, amps: number, labelNote?: string) => {
    const mod = modules.find((m) => m.id === moduleId);
    const cleanA = Math.max(0, Number(amps.toFixed(1)));
    setSim((prev) => ({
      ...prev,
      active: cleanA > 0 ? true : prev.active,
      scope: prev.scope ?? 'single',
      targetModuleId: moduleId,
      manualTestCurrentA: {
        ...(prev.manualTestCurrentA ?? {}),
        [moduleId]: cleanA,
      },
      logs:
        labelNote && mod
          ? appendLog(
              prev.logs,
              cleanA === 0 ? 'ok' : 'warn',
              `Прогрузка «${mod.label}»: ${labelNote} (${cleanA} А).`
            )
          : prev.logs,
    }));
  };

  const handleAddAppliance = (moduleId: string, applianceId: string) => {
    const app = APPLIANCE_MAP[applianceId];
    const mod = modules.find((m) => m.id === moduleId);
    if (!app || !mod) return;
    setSim((prev) => ({
      ...prev,
      active: true,
      targetModuleId: moduleId,
      lineAppliances: {
        ...prev.lineAppliances,
        [moduleId]: [...(prev.lineAppliances[moduleId] ?? []), applianceId],
      },
      logs: appendLog(
        prev.logs,
        'ok',
        `Включён прибор «${app.name}» (${(app.powerW / 1000).toFixed(1)} кВт) на «${mod.label}».`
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
        { ...prev, active: true, targetModuleId: activeTestCircuitId },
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
        { ...prev, active: true, targetModuleId: activeTestCircuitId },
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
      scope: prev.scope,
      targetModuleId: activeTestCircuitId,
      logs: appendLog(
        [],
        'ok',
        'Стенд сброшен: напряжение 230В, нагрузка 0А, все тумблеры взведены в I (ВКЛ).'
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
      return `Ввод 1 (${terminalId.replace('in-', '').toUpperCase()})`;
    }
    if (moduleId === IN_RESERVE_FEED_ID) {
      return `Ввод 2 Резерв (${terminalId.replace('in-', '').toUpperCase()})`;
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

  const editingWire = useMemo(
    () => wires.find((w) => w.id === editingWireId) ?? null,
    [wires, editingWireId]
  );

  const glandLayout = useMemo(
    () => mapOutgoingCablesToGlands(enclosure, outgoingCables, hasAts),
    [enclosure, outgoingCables, hasAts]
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
        formatDinVendor(item.vendor).toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [catalogSearch]);

  const transferPanelOptions = useMemo(() => {
    const list: { id: string; code: string; name: string }[] = [];
    const loadedFpIds = new Set<string>();
    for (const p of livePanels) {
      if (p.floorplanItemId) loadedFpIds.add(p.floorplanItemId);
      if (p.id === activePanelId) continue;
      list.push({ id: p.id, code: p.code, name: p.enclosure.name });
    }
    for (const fp of floorplanOtherPanels) {
      if (loadedFpIds.has(fp.id)) continue;
      list.push({ id: `fp-remote:${fp.id}`, code: fp.code, name: `${fp.name} (на плане)` });
    }
    return list;
  }, [livePanels, activePanelId, floorplanOtherPanels]);

  const handleTransferCable = (cableId: string, targetKey: string) => {
    if (targetKey.startsWith('fp-remote:')) {
      const targetFpId = targetKey.slice('fp-remote:'.length);
      removeOutgoingCable(cableId);
      onTransferFloorplanCable?.(cableId, targetFpId);
      setToast('Кабель перенесён в другой щит на 2D-плане');
      return;
    }
    const targetPanel = livePanels.find((p) => p.id === targetKey);
    const ok = transferOutgoingCableToPanel(cableId, targetKey);
    if (ok && targetPanel?.floorplanItemId && onTransferFloorplanCable) {
      onTransferFloorplanCable(cableId, targetPanel.floorplanItemId);
    }
  };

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
                                <div className="vendor-subhead">{formatDinVendor(v)}</div>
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
                          p.kind === enclosure.kind &&
                          (p.bodyColorStyle ?? undefined) === (enclosure.bodyColorStyle ?? undefined)
                      )?.id ??
                      ENCLOSURE_PRESETS.find(
                        (p) =>
                          p.railsCount === enclosure.railsCount &&
                          p.modulesPerRail === enclosure.modulesPerRail &&
                          p.kind === enclosure.kind
                      )?.id ??
                      ''
                    }
                    onChange={(e) => applyEnclosurePreset(e.target.value)}
                  >
                    <option value="">Свой размер ({enclosure.railsCount}×{enclosure.modulesPerRail} = {enclosure.totalModules}М)</option>
                    {ENCLOSURE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="elec-row-2">
                  <div className="field">
                    <label>DIN-реек (1–8)</label>
                    <input
                      type="number"
                      className="text-input"
                      min={1}
                      max={8}
                      value={enclosure.railsCount}
                      onChange={(e) =>
                        updateEnclosure({
                          railsCount: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Модулей в ряд (6–24)</label>
                    <input
                      type="number"
                      className="text-input"
                      min={6}
                      max={24}
                      value={enclosure.modulesPerRail}
                      onChange={(e) =>
                        updateEnclosure({
                          modulesPerRail: Math.max(6, Math.min(24, Number(e.target.value) || 12)),
                        })
                      }
                    />
                  </div>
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
                      {[16, 25, 32, 40, 50, 63, 80, 100].map((a) => (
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
                      {[2.5, 4, 6, 10, 16].map((s) => (
                        <option key={s} value={s}>
                          {s} мм²
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Incoming Cable Editor (Cu / Al, Brand, Gauge) + Top/Bottom Entry Controls */}
                {(() => {
                  const inMat: ConductorMaterial = enclosure.incomingCableMaterial ?? 'cu';
                  const inType: CableBrandType =
                    enclosure.incomingCableType ?? (inMat === 'al' ? 'AVVGng-LS' : 'VVGng-LS');
                  const inSide = enclosure.incomingEntrySide ?? 'top';
                  return (
                    <div className="elec-panels-card" style={{ gap: 7 }}>
                      <label style={{ fontSize: 11, fontWeight: 600 }}>Вводной кабель и сторона ввода</label>
                      <div className="segmented full">
                        <button
                          type="button"
                          className={`seg-btn ${inMat === 'cu' ? 'active' : ''}`}
                          onClick={() =>
                            updateEnclosure({
                              incomingCableMaterial: 'cu',
                              incomingCableType: CABLE_TYPES_BY_MATERIAL.cu.includes(inType)
                                ? inType
                                : 'VVGng-LS',
                            })
                          }
                        >
                          Медь (Cu)
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${inMat === 'al' ? 'active' : ''}`}
                          onClick={() =>
                            updateEnclosure({
                              incomingCableMaterial: 'al',
                              incomingCableType: CABLE_TYPES_BY_MATERIAL.al.includes(inType)
                                ? inType
                                : 'SIP-4',
                            })
                          }
                        >
                          Алюминий (Al)
                        </button>
                      </div>
                      <div className="elec-row-2">
                        <div className="field">
                          <label>Марка ввода</label>
                          <select
                            className="text-input"
                            value={inType}
                            onChange={(e) =>
                              updateEnclosure({
                                incomingCableType: e.target.value as CableBrandType,
                              })
                            }
                          >
                            {CABLE_TYPES_BY_MATERIAL[inMat].map((ct) => (
                              <option key={ct} value={ct}>
                                {CABLE_TYPE_LABELS[ct]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label>Сечение ввода</label>
                          <select
                            className="text-input"
                            value={enclosure.incomingCableMm2}
                            onChange={(e) =>
                              updateEnclosure({ incomingCableMm2: Number(e.target.value) })
                            }
                          >
                            {STANDARD_CABLE_GAUGES.map((g) => (
                              <option key={g} value={g}>
                                {g} мм² (≤{maxBreakerForCable(g, inMat)}А)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {inMat === 'al' && (
                        <label className="check-row" style={{ fontSize: 11 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(enclosure.incomingHasCuAlAdapter)}
                            onChange={(e) =>
                              updateEnclosure({ incomingHasCuAlAdapter: e.target.checked })
                            }
                          />
                          Переходник Al–Cu (ГАМ / клемма с пастой)
                        </label>
                      )}
                      <div className="field">
                        <label>Вводной кабель</label>
                        <div className="segmented full">
                          <button
                            type="button"
                            className={`seg-btn ${inSide === 'top' ? 'active' : ''}`}
                            onClick={() => setIncomingEntrySide('top')}
                          >
                            Сверху
                          </button>
                          <button
                            type="button"
                            className={`seg-btn ${inSide === 'bottom' ? 'active' : ''}`}
                            onClick={() => setIncomingEntrySide('bottom')}
                          >
                            Снизу
                          </button>
                        </div>
                      </div>
                      <div className="elec-row-2">
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ fontSize: 11, padding: '5px 7px' }}
                          onClick={() => moveAllCablesToSide('bottom')}
                          title="Перенести вводной кабель и все отходящие кабели на нижние сальники"
                        >
                          Все кабели вниз
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ fontSize: 11, padding: '5px 7px' }}
                          onClick={() => moveAllCablesToSide('top')}
                          title="Перенести вводной кабель и все отходящие кабели на верхние сальники"
                        >
                          Все кабели вверх
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* ATS (АВР) Settings Card (visible when ATS / Transfer Switch is installed) */}
                {hasAts && (
                  <div className="elec-panels-card" style={{ gap: 7 }}>
                    <label style={{ fontSize: 11, fontWeight: 600 }}>Настройки АВР (Ввод 1 / Ввод 2)</label>
                    <div className="elec-row-2">
                      <div className="field">
                        <label>Режим АВР</label>
                        <div className="segmented full">
                          <button
                            type="button"
                            className={`seg-btn ${(enclosure.atsMode ?? 'auto') === 'auto' ? 'active' : ''}`}
                            onClick={() => updateEnclosure({ atsMode: 'auto' })}
                          >
                            АВТО
                          </button>
                          <button
                            type="button"
                            className={`seg-btn ${enclosure.atsMode === 'manual' ? 'active' : ''}`}
                            onClick={() => updateEnclosure({ atsMode: 'manual' })}
                          >
                            РУЧН.
                          </button>
                        </div>
                      </div>
                      <div className="field">
                        <label>Источник 2</label>
                        <select
                          className="text-input"
                          value={enclosure.atsReserveKind ?? 'grid-2'}
                          onChange={(e) =>
                            updateEnclosure({ atsReserveKind: e.target.value as AtsReserveKind })
                          }
                        >
                          <option value="grid-2">2-я линия сети</option>
                          <option value="generator">Генератор (автопуск)</option>
                        </select>
                      </div>
                    </div>
                    <div className="field">
                      <label>Приоритет вводов</label>
                      <select
                        className="text-input"
                        value={enclosure.atsPriority ?? 'input1'}
                        onChange={(e) =>
                          updateEnclosure({ atsPriority: e.target.value as AtsPriorityMode })
                        }
                      >
                        <option value="input1">Приоритет Ввода 1 (возврат на сеть)</option>
                        <option value="equal">Равнозначные вводы (без возврата)</option>
                        <option value="input2">Приоритет Ввода 2</option>
                      </select>
                    </div>
                    <div className="elec-row-2">
                      <div className="field">
                        <label>Ввод 2 (мат.)</label>
                        <select
                          className="text-input"
                          value={enclosure.reserveCableMaterial ?? enclosure.incomingCableMaterial ?? 'cu'}
                          onChange={(e) =>
                            updateEnclosure({
                              reserveCableMaterial: e.target.value as ConductorMaterial,
                            })
                          }
                        >
                          <option value="cu">Медь (Cu)</option>
                          <option value="al">Алюминий (Al)</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>Ввод 2 (мм²)</label>
                        <select
                          className="text-input"
                          value={enclosure.reserveCableMm2 ?? enclosure.incomingCableMm2}
                          onChange={(e) =>
                            updateEnclosure({ reserveCableMm2: Number(e.target.value) })
                          }
                        >
                          {STANDARD_CABLE_GAUGES.map((g) => (
                            <option key={g} value={g}>
                              {g} мм²
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* Designer / Smart Home Cabinet Customization Card (ROADMAP #21) */}
                <div className="elec-panels-card" style={{ gap: 7 }}>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>Дизайн корпуса (Умный дом)</label>
                  <div className="elec-row-2">
                    <div className="field">
                      <label>Цвет корпуса</label>
                      <select
                        className="text-input"
                        value={
                          enclosure.bodyColorStyle ??
                          (enclosure.kind === 'industrial-nku' ? 'nku-gray' : 'white')
                        }
                        onChange={(e) =>
                          updateEnclosure({
                            bodyColorStyle: e.target.value as EnclosureBodyStyle,
                          })
                        }
                      >
                        <option value="white">Белый (классика)</option>
                        <option value="nku-gray">Серый НКУ (RAL 7035)</option>
                        <option value="black-matte">Чёрный матовый (RAL 9005)</option>
                        <option value="graphite">Графит</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Дверца</label>
                      <select
                        className="text-input"
                        value={enclosure.doorType}
                        onChange={(e) =>
                          updateEnclosure({
                            doorType: e.target.value as
                              | 'transparent'
                              | 'smoked-glass'
                              | 'solid'
                              | 'none',
                          })
                        }
                      >
                        <option value="transparent">Прозрачная</option>
                        <option value="smoked-glass">Тонированное стекло</option>
                        <option value="solid">Глухая</option>
                        <option value="none">Без дверцы</option>
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>Пластрон</label>
                    <select
                      className="text-input"
                      value={enclosure.plastronStyle ?? (showPlastron ? 'solid' : 'none')}
                      onChange={(e) => {
                        const val = e.target.value as PlastronStyle;
                        updateEnclosure({ plastronStyle: val });
                        setShowPlastron(val !== 'none');
                      }}
                    >
                      <option value="none">Скрыт (видны провода)</option>
                      <option value="solid">Стандартный глухой</option>
                      <option value="acrylic-hex">Прозрачный акрил (соты Hex)</option>
                    </select>
                  </div>
                  <label className="check-row" style={{ fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(enclosure.ledBacklightEnabled)}
                      onChange={(e) =>
                        updateEnclosure({ ledBacklightEnabled: e.target.checked })
                      }
                    />
                    Внутренняя LED-подсветка шкафа
                  </label>
                  {enclosure.ledBacklightEnabled && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {(
                        [
                          ['blue', '#3b82f6', 'Синий'],
                          ['cyan', '#06b6d4', 'Голубой'],
                          ['white', '#f8fafc', 'Белый'],
                          ['red', '#ef4444', 'Красный'],
                          ['green', '#22c55e', 'Зелёный'],
                          ['amber', '#f59e0b', 'Янтарный'],
                        ] as [LedBacklightColor, string, string][]
                      ).map(([cid, hex, title]) => (
                        <button
                          key={cid}
                          type="button"
                          title={title}
                          onClick={() => updateEnclosure({ ledBacklightColor: cid })}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            backgroundColor: hex,
                            border:
                              (enclosure.ledBacklightColor ?? 'cyan') === cid
                                ? '2px solid #ffffff'
                                : '1px solid rgba(148,163,184,0.5)',
                            boxShadow:
                              (enclosure.ledBacklightColor ?? 'cyan') === cid
                                ? `0 0 0 2px ${hex}`
                                : 'none',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  )}
                  <div className="field">
                    <label>Верхний шильд (мастерская / объект)</label>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="напр. SMART HOME · КВ. 42"
                      value={enclosure.brandPlateText ?? ''}
                      onChange={(e) => updateEnclosure({ brandPlateText: e.target.value })}
                    />
                  </div>
                  <label className="check-row" style={{ fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(enclosure.showHexDecor)}
                      onChange={(e) => updateEnclosure({ showHexDecor: e.target.checked })}
                    />
                    Декоративные 3D-соты на верхней панели
                  </label>
                </div>

                {/* Auto-Build Panel from Incoming/Outgoing Cables */}
                <div className="elec-panels-card" style={{ gap: 7 }}>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>
                    Автосборка по кабелям ({outgoingCables.length})
                  </label>
                  <div className="field">
                    <label>Серия аппаратов</label>
                    <select
                      className="text-input"
                      value={autoBuildVendor}
                      onChange={(e) => setAutoBuildVendor(e.target.value as AutoBuildVendor)}
                    >
                      {AUTO_BUILD_VENDORS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="tool-btn primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    disabled={outgoingCables.length === 0}
                    onClick={() => autoBuildFromOutgoingCables(autoBuildVendor)}
                    title="Подобрать автоматы, УЗО/АВДТ (влажные зоны 10/30мА), РКН и разводку по названиям кабелей"
                  >
                    <Sparkles size={13} />
                    Собрать щит по кабелям
                  </button>
                </div>

                {/* PE / N Wire Routing Style Switch */}
                <div className="field">
                  <label>Трассировка PE и N за автоматами</label>
                  <div className="segmented full">
                    {(
                      [
                        ['direct', 'Прямая за рейками'],
                        ['side-channels', 'По бокам (PE← / N→)'],
                      ] as [WireRoutingStyle, string][]
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${(enclosure.wireRoutingStyle ?? 'direct') === id ? 'active' : ''}`}
                        onClick={() => updateEnclosure({ wireRoutingStyle: id })}
                      >
                        {lbl}
                      </button>
                    ))}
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
                  <label>Трассировка PE и N за автоматами</label>
                  <div className="segmented full">
                    {(
                      [
                        ['direct', 'Прямая за рейками'],
                        ['side-channels', 'По бокам (PE← / N→)'],
                      ] as [WireRoutingStyle, string][]
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${(enclosure.wireRoutingStyle ?? 'direct') === id ? 'active' : ''}`}
                        onClick={() => updateEnclosure({ wireRoutingStyle: id })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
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
                    <label>Ввод и отходящие кабели ({outgoingCables.length + (hasAts ? 2 : 1)})</label>
                    <button
                      type="button"
                      className="cam-btn"
                      onClick={() => addOutgoingCable()}
                      title="Добавить отходящий кабель"
                    >
                      <Plus size={11} />
                      Кабель
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div
                      className="cable-list-item"
                      style={{ cursor: 'pointer', borderLeft: '3px solid #ef4444' }}
                      onClick={() => setIncomingDialogTab('main')}
                      title="Клик — редактировать вводной кабель (Cu/Al, марка, сечение, верх/низ)"
                    >
                      <span className="cable-dot" style={{ backgroundColor: '#ef4444' }} />
                      <div className="cable-list-info">
                        <strong>{hasAts ? 'Ввод 1 (Основная сеть)' : 'Вводной кабель'}</strong>
                        <span>
                          {(enclosure.incomingCableMaterial ?? 'cu') === 'al' ? 'Al' : 'Cu'}{' '}
                          {enclosure.incomingCableMm2} мм² ·{' '}
                          {enclosure.incomingCableType ??
                            ((enclosure.incomingCableMaterial ?? 'cu') === 'al'
                              ? 'AVVGng-LS'
                              : 'VVGng-LS')}{' '}
                          · {(enclosure.incomingEntrySide ?? 'top') === 'bottom' ? 'снизу' : 'сверху'}
                        </span>
                      </div>
                    </div>

                    {hasAts && (
                      <div
                        className="cable-list-item"
                        style={{ cursor: 'pointer', borderLeft: '3px solid #14b8a6' }}
                        onClick={() => setIncomingDialogTab('reserve')}
                        title="Клик — редактировать резервный ввод 2 (АВР)"
                      >
                        <span className="cable-dot" style={{ backgroundColor: '#14b8a6' }} />
                        <div className="cable-list-info">
                          <strong>
                            Ввод 2 ({enclosure.atsReserveKind === 'generator' ? 'Генератор' : 'Резерв'})
                          </strong>
                          <span>
                            {(enclosure.reserveCableMaterial ?? enclosure.incomingCableMaterial ?? 'cu') === 'al'
                              ? 'Al'
                              : 'Cu'}{' '}
                            {enclosure.reserveCableMm2 ?? enclosure.incomingCableMm2} мм² ·{' '}
                            {(enclosure.incomingEntrySide ?? 'top') === 'bottom' ? 'снизу' : 'сверху'}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="elec-row-2" style={{ marginTop: 2 }}>
                      <button
                        type="button"
                        className="cam-btn"
                        style={{ justifyContent: 'center' }}
                        onClick={() => moveAllCablesToSide('bottom')}
                      >
                        Все кабели вниз
                      </button>
                      <button
                        type="button"
                        className="cam-btn"
                        style={{ justifyContent: 'center' }}
                        onClick={() => moveAllCablesToSide('top')}
                      >
                        Все кабели вверх
                      </button>
                    </div>

                    {outgoingCables.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                          maxHeight: 196,
                          overflowY: 'auto',
                          marginTop: 6,
                          paddingTop: 6,
                          borderTop: '1px solid var(--border-subtle)',
                        }}
                      >
                        {outgoingCables.map((cab) => (
                          <div
                            key={cab.id}
                            className={`cable-list-item ${editingCableId === cab.id ? 'active' : ''}`}
                            onClick={() => openCableDialog(cab.id)}
                            title="Клик — редактировать отходящий кабель (Cu/Al, марка, сечение, приборы)"
                          >
                            <span
                              className="cable-dot"
                              style={{
                                backgroundColor: cab.material === 'al' ? '#94a3b8' : '#f59e0b',
                              }}
                            />
                            <div className="cable-list-info">
                              <strong>{cab.name}</strong>
                              <span>
                                {cab.material === 'al' ? 'Al' : 'Cu'} {cab.gaugeMm2} мм² ·{' '}
                                {cab.exitSide === 'bottom' ? 'низ' : 'верх'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="field">
                  <div className="field-row">
                    <label>Группы проводов ({wires.length})</label>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className={`cam-btn ${addingWireGroup ? 'active' : ''}`}
                        onClick={() => setAddingWireGroup((v) => !v)}
                        title="Создать пользовательскую группу проводов"
                      >
                        <FolderPlus size={11} />
                        Группа
                      </button>
                      {wires.some((w) => w.groupId) && (
                        <button
                          type="button"
                          className="cam-btn"
                          onClick={resetWireGroupsToAuto}
                          title="Вернуть все провода в автогруппы по логике отключений"
                        >
                          Авто
                        </button>
                      )}
                      {wires.length > 0 && (
                        <button type="button" className="cam-btn" onClick={clearWires}>
                          Очистить
                        </button>
                      )}
                    </div>
                  </div>

                  {addingWireGroup && (
                    <form
                      className="elec-panels-card"
                      style={{ gap: 6, marginBottom: 6 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const id = addWireGroup(newWireGroupName, newWireGroupColor);
                        setExpandedWireGroups((prev) => ({ ...prev, [id]: true }));
                        setNewWireGroupName('');
                        setAddingWireGroup(false);
                      }}
                    >
                      <input
                        type="text"
                        className="text-input"
                        placeholder="Название группы (напр. Освещение, Котельная)..."
                        value={newWireGroupName}
                        onChange={(e) => setNewWireGroupName(e.target.value)}
                        autoFocus
                      />
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 5 }}>
                          {['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'].map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => setNewWireGroupColor(col)}
                              style={{
                                width: 16,
                                height: 16,
                                borderRadius: '50%',
                                backgroundColor: col,
                                border: newWireGroupColor === col ? '2px solid #fff' : 'none',
                                cursor: 'pointer',
                              }}
                            />
                          ))}
                        </div>
                        <button type="submit" className="cam-btn active">
                          Создать
                        </button>
                      </div>
                    </form>
                  )}

                  {wires.length === 0 && wireGroups.length === 0 ? (
                    <div className="hint-line">Проводов пока нет — нажмите «Авторазводка».</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {resolvedWireGroups.map((grp) => {
                        const isExpanded = Boolean(expandedWireGroups[grp.id]);
                        const isHidden = Boolean(hiddenWireGroupIds[grp.id]);
                        const isHighlighted = highlightedWireGroupId === grp.id;
                        const isDropTarget = dragOverWireGroupId === grp.id;

                        return (
                          <div
                            key={grp.id}
                            style={{
                              border: isDropTarget
                                ? '1px dashed var(--accent)'
                                : isHighlighted
                                  ? `1px solid ${grp.color}`
                                  : '1px solid var(--border-subtle)',
                              borderRadius: 7,
                              background: 'var(--bg-surface)',
                              opacity: isHidden ? 0.52 : 1,
                              overflow: 'hidden',
                            }}
                            onDragOver={(e) => {
                              if (!draggingWireId) return;
                              e.preventDefault();
                              if (dragOverWireGroupId !== grp.id) setDragOverWireGroupId(grp.id);
                            }}
                            onDragLeave={() => {
                              if (dragOverWireGroupId === grp.id) setDragOverWireGroupId(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const wid = draggingWireId;
                              setDraggingWireId(null);
                              setDragOverWireGroupId(null);
                              if (!wid) return;
                              assignWireToGroup(wid, grp.isCustom ? grp.id : undefined);
                              setExpandedWireGroups((prev) => ({ ...prev, [grp.id]: true }));
                              setToast(
                                grp.isCustom
                                  ? `Провод перенесён в группу «${grp.name}»`
                                  : 'Провод возвращён в автогруппы по отключениям'
                              );
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '6px 7px',
                                cursor: 'pointer',
                                userSelect: 'none',
                              }}
                              onClick={() =>
                                setExpandedWireGroups((prev) => ({
                                  ...prev,
                                  [grp.id]: !prev[grp.id],
                                }))
                              }
                            >
                              {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              <span
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: '50%',
                                  backgroundColor: grp.isEnergized ? grp.color : '#64748b',
                                  flexShrink: 0,
                                }}
                              />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                  title={`${grp.name}${grp.subtitle ? ` — ${grp.subtitle}` : ''}`}
                                >
                                  {grp.name}
                                </div>
                                <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                                  {grp.isEnergized ? 'Под напряжением' : 'Обесточена'} · {grp.wires.length} пров.
                                </div>
                              </div>

                              {/* Quick trip/power toggle for auto-groups with a head breaker/RCD */}
                              {grp.controlModuleId && (
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{
                                    color: grp.isControlOn ? '#22c55e' : '#ef4444',
                                    padding: 3,
                                  }}
                                  title={
                                    grp.isControlOn
                                      ? 'Щёлкнуть аппарат: обесточить эту группу'
                                      : 'Взвести аппарат: подать питание на группу'
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleModuleSwitch(grp.controlModuleId!);
                                  }}
                                >
                                  <Power size={12} />
                                </button>
                              )}

                              {/* Highlight group wires in 3D */}
                              <button
                                type="button"
                                className={`icon-btn ${isHighlighted ? 'active' : ''}`}
                                style={{ padding: 3 }}
                                title={
                                  isHighlighted
                                    ? 'Снять подсветку группы в 3D'
                                    : 'Подсветить только провода этой группы в 3D'
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setHighlightedWireGroupId((cur) =>
                                    cur === grp.id ? null : grp.id
                                  );
                                }}
                              >
                                <Sparkles size={12} />
                              </button>

                              {/* Show / hide group wires in 3D */}
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ padding: 3 }}
                                title={isHidden ? 'Показать провода группы в 3D' : 'Скрыть провода группы в 3D'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setHiddenWireGroupIds((prev) => ({
                                    ...prev,
                                    [grp.id]: !prev[grp.id],
                                  }));
                                }}
                              >
                                {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                              </button>

                              {grp.isCustom && (
                                <button
                                  type="button"
                                  className="icon-btn danger-hover"
                                  style={{ padding: 3 }}
                                  title="Удалить группу (провода вернутся в автогруппы)"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeWireGroup(grp.id);
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>

                            {isExpanded && (
                              <div
                                className="cable-list"
                                style={{
                                  padding: '4px 6px 6px',
                                  borderTop: '1px solid var(--border-subtle)',
                                  gap: 3,
                                }}
                              >
                                {grp.wires.length === 0 ? (
                                  <div className="hint-line" style={{ fontSize: 10.5, margin: 0 }}>
                                    Перетащите провод сюда или назначьте из списка
                                  </div>
                                ) : (
                                  grp.wires.map((w) => (
                                    <div
                                      key={w.id}
                                      className={`cable-list-item ${selectedWireId === w.id ? 'active' : ''}`}
                                      draggable
                                      onDragStart={() => setDraggingWireId(w.id)}
                                      onDragEnd={() => {
                                        setDraggingWireId(null);
                                        setDragOverWireGroupId(null);
                                      }}
                                      onClick={() => selectWire(w.id)}
                                      onDoubleClick={() => {
                                        selectWire(w.id);
                                        setEditingWireId(w.id);
                                      }}
                                      title="Клик — выбрать · 2×клик — настроить провод · Перетащите на заголовок группы для переноса"
                                    >
                                      <span
                                        className="cable-dot"
                                        style={{ backgroundColor: w.color || WIRE_ROLE_COLORS[w.role] }}
                                      />
                                      <div className="cable-list-info">
                                        <strong>
                                          {w.kind === 'comb'
                                            ? 'Гребёнка PIN'
                                            : `${w.role} · ${w.material === 'al' ? 'Al' : 'Cu'} ${w.gaugeMm2}мм²`}
                                        </strong>
                                        <span>
                                          {formatTerminalOwner(w.from.moduleId, w.from.terminalId)} →{' '}
                                          {formatTerminalOwner(w.to.moduleId, w.to.terminalId)}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          selectWire(w.id);
                                          setEditingWireId(w.id);
                                        }}
                                        title="Настроить провод (марка, Cu/Al, сечение, цвет)"
                                      >
                                        <Sliders size={12} />
                                      </button>
                                      {wireGroups.length > 0 && (
                                        <select
                                          className="text-input"
                                          style={{
                                            width: 68,
                                            padding: '1px 3px',
                                            fontSize: 10,
                                            height: 22,
                                          }}
                                          value={w.groupId ?? ''}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) =>
                                            assignWireToGroup(w.id, e.target.value || undefined)
                                          }
                                          title="Перенести провод в группу"
                                        >
                                          <option value="">Авто</option>
                                          {wireGroups.map((cg) => (
                                            <option key={cg.id} value={cg.id}>
                                              {cg.name}
                                            </option>
                                          ))}
                                        </select>
                                      )}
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
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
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
                hiddenWireIds={hiddenWireIds}
                highlightedWireIds={highlightedWireIds}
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
                onModuleContextMenu={(moduleId, cx, cy) => {
                  moduleCtxHandledRef.current = true;
                  selectModule(moduleId);
                  setPanelCtxMenu(null);
                  setModuleCtxMenu({ moduleId, x: cx, y: cy });
                }}
                onSelectWire={(id) => {
                  selectWire(id);
                  if (id) setRightTab('inspector');
                }}
                onOpenWireDialog={(wid) => {
                  selectWire(wid);
                  setEditingWireId(wid);
                }}
                onToggleSwitch={(id) => toggleModuleSwitch(id)}
                onTestRcd={(id) => handleTestRcd(id)}
                onCycleAtsPosition={(id) => handleCycleAtsPosition(id)}
                onToggleAtsMode={handleToggleAtsMode}
                onToggleSmartChannel={(id, chIdx) => handleToggleSmartChannel(id, chIdx)}
                onClickTerminal={(ref) => clickTerminal(ref)}
                onOpenCableDialog={(cid) => openCableDialog(cid)}
                onOpenIncomingDialog={(which) => setIncomingDialogTab(which)}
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
                {modules.length === 0 && outgoingCables.length > 0 && (
                  <div className="action-banner build" style={{ gap: 8 }}>
                    <span>
                      Пустой щит · заведено кабелей с плана: <strong>{outgoingCables.length}</strong>
                    </span>
                    <select
                      className="text-input"
                      style={{ width: 215, padding: '2px 6px', fontSize: 11.5, height: 26 }}
                      value={autoBuildVendor}
                      onChange={(e) => setAutoBuildVendor(e.target.value as AutoBuildVendor)}
                    >
                      {AUTO_BUILD_VENDORS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="tool-btn primary"
                      style={{ padding: '3px 10px', height: 26, fontSize: 11.5 }}
                      onClick={() => autoBuildFromOutgoingCables(autoBuildVendor)}
                    >
                      <Sparkles size={13} />
                      Собрать щит по кабелям
                    </button>
                  </div>
                )}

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
                    ? `ЛКМ по клемме / жиле / шине N/PE — проложить ПуГВ · ${getHotkeyLabel('undo', hotkeyOverrides)} — отмена · Esc — выйти`
                    : buildViewportMouseHint('3d-elec', mouseConfig, hotkeyOverrides)}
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
              {livePanels.length > 1 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: 10,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <label className="check-row" style={{ fontSize: 12, margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={showSiblingPanels2D}
                      onChange={(e) => setShowSiblingPanels2D(e.target.checked)}
                    />
                    Показывать соседние щиты рядом ({livePanels.length})
                  </label>
                  <span className="hint-line" style={{ margin: 0 }}>
                    Клик по соседнему щиту переключает редактирование
                  </span>
                </div>
              )}

              {modules.length === 0 && outgoingCables.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 10,
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'rgba(37, 99, 235, 0.14)',
                    border: '1px solid rgba(59, 130, 246, 0.45)',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span style={{ fontSize: 12 }}>
                    Пустой щит · заведено кабелей с плана: <strong>{outgoingCables.length}</strong>
                  </span>
                  <select
                    className="text-input"
                    style={{ width: 230, padding: '3px 6px', fontSize: 11.5 }}
                    value={autoBuildVendor}
                    onChange={(e) => setAutoBuildVendor(e.target.value as AutoBuildVendor)}
                  >
                    {AUTO_BUILD_VENDORS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="tool-btn primary"
                    onClick={() => autoBuildFromOutgoingCables(autoBuildVendor)}
                  >
                    <Sparkles size={13} />
                    Собрать щит по кабелям
                  </button>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 20,
                  flexWrap: 'nowrap',
                }}
              >
                {livePanels.map((panelEntry) => {
                  const isActivePanel2D = panelEntry.id === activePanelId;
                  if (!isActivePanel2D && !showSiblingPanels2D) return null;

                  if (!isActivePanel2D) {
                    const sibEnc = panelEntry.enclosure;
                    const sibTrackW = sibEnc.modulesPerRail * SLOT_PX;
                    return (
                      <div
                        key={panelEntry.id}
                        className={`elec-enclosure-frame ${sibEnc.kind === 'industrial-nku' ? 'nku' : ''}`}
                        style={{
                          opacity: 0.78,
                          cursor: 'pointer',
                          borderStyle: 'dashed',
                          flexShrink: 0,
                        }}
                        title={`Клик — переключиться на редактирование щита ${panelEntry.code}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectPanel(panelEntry.id);
                        }}
                      >
                        <div className="elec-enclosure-head">
                          <div className="elec-enclosure-title">
                            <strong>
                              {panelEntry.code} · {sibEnc.name}
                            </strong>
                            <span>
                              {sibEnc.railsCount}×{sibEnc.modulesPerRail}М = {sibEnc.totalModules}М ·{' '}
                              {panelEntry.modules.length} апп. · {panelEntry.outgoingCables.length}{' '}
                              каб.
                            </span>
                          </div>
                          <span className="mono-badge">Клик — открыть</span>
                        </div>

                        {Array.from({ length: sibEnc.railsCount }, (_, rIdx) => {
                          const rMods = panelEntry.modules
                            .filter((m) => m.railIndex === rIdx)
                            .sort((a, b) => a.slotM - b.slotM);
                          return (
                            <div key={`${panelEntry.id}-rail-${rIdx}`} className="elec-rail-block">
                              <div className="elec-rail-meta">
                                <span>DIN-рейка #{rIdx + 1}</span>
                                <span>{sibEnc.modulesPerRail}М</span>
                              </div>
                              <div
                                className="elec-rail-track"
                                style={{ width: `${sibTrackW}px` }}
                              >
                                <div className="elec-din-metal-bar" />
                                {rMods.map((mod) => {
                                  const tpl = resolveDinTemplate(mod.templateId);
                                  if (!tpl) return null;
                                  const wPx = tpl.widthM * SLOT_PX - 4;
                                  const leftPx = mod.slotM * SLOT_PX + 2;
                                  return (
                                    <div
                                      key={mod.id}
                                      className="elec-din-module"
                                      style={{
                                        left: `${leftPx}px`,
                                        width: `${wPx}px`,
                                        backgroundColor: tpl.bodyColor,
                                        pointerEvents: 'none',
                                      }}
                                    >
                                      <div
                                        className="elec-mod-phase-bar"
                                        style={{ backgroundColor: PHASE_COLORS[mod.phase] }}
                                      />
                                      <div className="elec-mod-vendor-row">
                                        <span>{tpl.vendor.slice(0, 6)}</span>
                                        <span>{mod.phase}</span>
                                      </div>
                                      <div className="elec-mod-rating">{tpl.shortName}</div>
                                      <div className="elec-mod-label">{mod.label}</div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  return (
              <div
                key={panelEntry.id}
                className={`elec-enclosure-frame ${enclosure.kind === 'industrial-nku' ? 'nku' : ''}`}
                style={{ flexShrink: 0 }}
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

                {/* Top Bar in 2D: Clickable Incoming Feeder Badge(s) + Configurable Outgoing Cables + "+" Button */}
                <div className="elec-2d-cables-bar">
                  <button
                    type="button"
                    className="elec-3d-feed-tag"
                    style={{ cursor: 'pointer' }}
                    title="Клик — редактировать вводной кабель (Cu/Al, марка, сечение, верх/низ)"
                    onClick={() => setIncomingDialogTab('main')}
                  >
                    {hasAts ? 'ВВОД 1 ' : 'ВВОД '}
                    {enclosure.supplyType === '3p-400' ? '380В' : '230В'} ·{' '}
                    {(enclosure.incomingCableMaterial ?? 'cu') === 'al' ? 'Al' : 'Cu'}{' '}
                    {enclosure.incomingCableMm2}мм²
                  </button>
                  {hasAts && (
                    <button
                      type="button"
                      className="elec-3d-feed-tag"
                      style={{ background: '#0f766e', borderColor: '#2dd4bf', cursor: 'pointer' }}
                      title="Клик — редактировать резервный ввод 2 (АВР)"
                      onClick={() => setIncomingDialogTab('reserve')}
                    >
                      ВВОД 2 ({enclosure.atsReserveKind === 'generator' ? 'ГЕН' : 'РЕЗ'}) ·{' '}
                      {(enclosure.reserveCableMaterial ?? enclosure.incomingCableMaterial ?? 'cu') === 'al'
                        ? 'Al'
                        : 'Cu'}{' '}
                      {enclosure.reserveCableMm2 ?? enclosure.incomingCableMm2}мм²
                    </button>
                  )}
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
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                moduleCtxHandledRef.current = true;
                                selectModule(mod.id);
                                setPanelCtxMenu(null);
                                setModuleCtxMenu({ moduleId: mod.id, x: e.clientX, y: e.clientY });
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
                  );
                })}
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

                {hasAts && (
                  <div className="elec-tb-circuit-box" style={{ gap: 6 }}>
                    <div className="elec-tb-sublabel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Пульт АВР (2 ввода)</span>
                      <strong style={{ color: sim.ats.activeSource === 0 ? '#ef4444' : '#22c55e' }}>
                        {sim.ats.activeSource === 1
                          ? 'Активен: Ввод 1'
                          : sim.ats.activeSource === 2
                            ? 'Активен: Ввод 2'
                            : 'ОТКЛ (0)'}
                      </strong>
                    </div>
                    <div className="segmented full">
                      <button
                        type="button"
                        className={`seg-btn ${(enclosure.atsMode ?? 'auto') === 'auto' ? 'active' : ''}`}
                        onClick={() => {
                          if ((enclosure.atsMode ?? 'auto') !== 'auto') handleToggleAtsMode();
                        }}
                      >
                        Режим: АВТО
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${enclosure.atsMode === 'manual' ? 'active' : ''}`}
                        onClick={() => {
                          if (enclosure.atsMode !== 'manual') handleToggleAtsMode();
                        }}
                      >
                        Режим: РУЧНОЙ
                      </button>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                      {sim.ats.statusText}
                    </div>
                    <div style={{ fontSize: 10.5, fontWeight: 600 }}>Ввод 1 (Основная сеть):</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                      {(
                        [
                          ['ok', 'Норма'],
                          ['blackout', 'Пропал (0В)'],
                          ['undervoltage', 'Просадка'],
                          ['phase-loss', 'Обрыв фазы'],
                        ] as [AtsInputFault, string][]
                      ).map(([f, lbl]) => (
                        <button
                          key={`in1-${f}`}
                          type="button"
                          className={`cam-btn ${sim.ats.input1Status === f ? 'active' : ''}`}
                          onClick={() => handleSetAtsInputFault(1, f)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div style={{ fontSize: 10.5, fontWeight: 600 }}>
                      Ввод 2 ({enclosure.atsReserveKind === 'generator' ? 'Генератор' : 'Резерв'}):
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                      <button
                        type="button"
                        className={`cam-btn ${sim.ats.input2Status === 'ok' ? 'active' : ''}`}
                        onClick={() => handleSetAtsInputFault(2, 'ok')}
                      >
                        Готов / Норма
                      </button>
                      <button
                        type="button"
                        className={`cam-btn ${sim.ats.input2Status === 'blackout' ? 'active' : ''}`}
                        onClick={() => handleSetAtsInputFault(2, 'blackout')}
                      >
                        Нет питания (0В)
                      </button>
                    </div>
                  </div>
                )}

                <div className="field">
                  <label>Режим тестирования</label>
                  <div className="segmented full">
                    <button
                      type="button"
                      className={`seg-btn ${(sim.scope ?? 'single') === 'single' ? 'active' : ''}`}
                      onClick={() => handleSetTestScope('single')}
                    >
                      Точечный (элемент)
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${(sim.scope ?? 'single') === 'panel' ? 'active' : ''}`}
                      onClick={() => handleSetTestScope('panel')}
                    >
                      Весь щит
                    </button>
                  </div>
                  <div className="hint-line" style={{ marginTop: 4 }}>
                    {(sim.scope ?? 'single') === 'single'
                      ? 'Нагрузка подаётся только на выбранный аппарат. Вводной сработает, если ток превысит его уставку или не сработает групповой.'
                      : 'Суммируются все активные приборы и отходящие кабели по всем фазам щита.'}
                  </div>
                </div>

                <div className="field">
                  <label>Тестируемый элемент (или клик в 3D/2D)</label>
                  <select
                    className="text-input"
                    value={activeTestCircuitId ?? ''}
                    onChange={(e) => {
                      const id = e.target.value || null;
                      selectModule(id);
                      setSim((prev) => ({ ...prev, targetModuleId: id }));
                    }}
                  >
                    {circuitModules.map((m) => {
                      const tpl = resolveDinTemplate(m.templateId);
                      const a = sim.liveCurrentA[m.id] ?? 0;
                      const t = sim.cableTempC[m.id] ?? 24;
                      const isIn = m.id === inputBreakerMod?.id;
                      const roleTag = isIn
                        ? '[Ввод] '
                        : tpl?.kind === 'rcd'
                          ? '[УЗО] '
                          : tpl?.kind === 'voltage-relay'
                            ? '[РКН] '
                            : tpl?.kind === 'load-switch'
                              ? '[Рубильник] '
                              : '';
                      return (
                        <option key={m.id} value={m.id}>
                          {roleTag}
                          {m.sysCode ? `${m.sysCode} · ` : ''}
                          {m.label} ({tpl?.shortName})
                          {!m.isOn ? ' [ОТКЛ]' : a > 0 ? ` — ${a}А / ${t.toFixed(0)}°C` : ''}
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
                    const isInputTarget = mod.id === inputBreakerMod?.id;
                    const isBreaker = tpl.kind === 'mcb' || tpl.kind === 'rcbo';
                    const ratedA =
                      tpl.ratedA ?? (isInputTarget ? enclosure.incomingBreakerA : 16);
                    const magMult =
                      tpl.curve === 'B' ? 3.5 : tpl.curve === 'D' ? 12 : 6.5;
                    const linkedCab = outgoingCables.find((c) => c.linkedModuleId === mod.id);
                    const cabMm2 = isInputTarget
                      ? enclosure.incomingCableMm2
                      : linkedCab?.gaugeMm2 ?? mod.cableMm2 ?? 2.5;
                    const cabMat = isInputTarget
                      ? enclosure.incomingCableMaterial ?? 'cu'
                      : linkedCab?.material ?? mod.cableMaterial ?? 'cu';
                    const plugged = sim.lineAppliances[mod.id] ?? [];
                    const manualA = (sim.manualTestCurrentA ?? {})[mod.id] ?? 0;
                    const liveA = sim.liveCurrentA[mod.id] ?? 0;
                    const therm = sim.thermalTripPct[mod.id] ?? 0;
                    const tempC = sim.cableTempC[mod.id] ?? 24;
                    const reason = sim.tripReason[mod.id];
                    const sliderMaxA = Math.max(80, Math.round(ratedA * (tpl.curve === 'B' ? 4.5 : 8)));
                    const approxKw = ((manualA * (tpl.poles >= 3 ? Math.sqrt(3) * 400 : 230)) / 1000).toFixed(1);

                    return (
                      <div className="elec-tb-circuit-box">
                        <div className="elec-tb-metrics">
                          <div>
                            <span>Ток аппарата</span>
                            <strong>
                              {liveA} А / {ratedA} А
                            </strong>
                          </div>
                          <div>
                            <span>
                              {isBreaker || isInputTarget
                                ? `Кабель (${cabMat === 'al' ? 'Al' : 'Cu'} ${cabMm2}мм²)`
                                : 'Нагрев контактов'}
                            </span>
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

                        {isBreaker ? (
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
                        ) : (
                          <div className="hint-line">
                            У этого аппарата нет теплового расцепителя — при перегрузке сработает вышестоящий вводной автомат (или перегреются контакты).
                          </div>
                        )}

                        {!mod.isOn && (
                          <div className="elec-tb-trip-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span>{reason ?? 'Аппарат отключён (положение O)'}</span>
                            <button
                              type="button"
                              className="cam-btn"
                              onClick={() => toggleModuleSwitch(mod.id)}
                            >
                              Взвести
                            </button>
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                          <div className="elec-tb-sublabel" style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span>Прогрузка током:</span>
                            <strong>
                              {manualA} А (~{approxKw} кВт)
                            </strong>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={sliderMaxA}
                            step={0.5}
                            value={Math.min(sliderMaxA, manualA)}
                            onChange={(e) =>
                              handleSetManualCurrent(mod.id, Number(e.target.value))
                            }
                          />
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
                            <button
                              type="button"
                              className={`cam-btn ${manualA === 0 ? 'active' : ''}`}
                              onClick={() => handleSetManualCurrent(mod.id, 0, 'Сброс нагрузки')}
                            >
                              0 А
                            </button>
                            <button
                              type="button"
                              className="cam-btn"
                              onClick={() =>
                                handleSetManualCurrent(mod.id, ratedA, 'Номинал 1.0×Iн')
                              }
                            >
                              1.0×
                            </button>
                            <button
                              type="button"
                              className="cam-btn"
                              onClick={() =>
                                handleSetManualCurrent(
                                  mod.id,
                                  Math.round(ratedA * 1.45 * 10) / 10,
                                  'Тепловой перегруз 1.45×Iн'
                                )
                              }
                            >
                              1.45×
                            </button>
                            <button
                              type="button"
                              className="cam-btn"
                              onClick={() =>
                                handleSetManualCurrent(
                                  mod.id,
                                  Math.round(ratedA * 2.5 * 10) / 10,
                                  'Сильный перегруз 2.5×Iн'
                                )
                              }
                            >
                              2.5×
                            </button>
                            {tpl.kind === 'rcd' ? (
                              <button
                                type="button"
                                className="cam-btn"
                                onClick={handleInjectLeakage}
                                title="УЗО отключается от тока утечки, а не от перегрузки"
                              >
                                30 мА
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="cam-btn"
                                onClick={() =>
                                  handleSetManualCurrent(
                                    mod.id,
                                    Math.ceil(ratedA * magMult),
                                    `Отсечка ${magMult}×Iн`
                                  )
                                }
                              >
                                {magMult}×
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="elec-tb-sublabel" style={{ paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                          Или подключить бытовые приборы:
                        </div>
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

                {(() => {
                  const trippedMods = modules.filter(
                    (m) => (!m.isOn && sim.tripReason[m.id]) || sim.fireAlarmModuleIds.includes(m.id)
                  );
                  if (trippedMods.length === 0) return null;
                  return (
                    <div className="field">
                      <label>Сработавшие / перегретые аппараты ({trippedMods.length})</label>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {trippedMods.map((tm) => (
                            <div
                              key={`trip-${tm.id}`}
                              className="elec-tb-trip-note"
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 6,
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                selectModule(tm.id);
                                setSim((prev) => ({ ...prev, targetModuleId: tm.id }));
                              }}
                            >
                              <span>
                                <strong>{tm.label}:</strong>{' '}
                                {!tm.isOn && sim.tripReason[tm.id]
                                  ? sim.tripReason[tm.id]
                                  : `Перегрев ${(sim.cableTempC[tm.id] ?? 0).toFixed(0)}°C`}
                              </span>
                              {!tm.isOn && (
                                <button
                                  type="button"
                                  className="cam-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleModuleSwitch(tm.id);
                                  }}
                                >
                                  Вкл
                                </button>
                              )}
                            </div>
                        ))}
                      </div>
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
                    className="tool-btn primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => setEditingWireId(selectedWire.id)}
                  >
                    <Sliders size={14} />
                    Настроить провод (Cu/Al, сечение, цвет)
                  </button>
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
                <div className="elec-row-2">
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
                    <label>Шильдик (код)</label>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="QF1 / A1..."
                      value={selectedModule.sysCode ?? ''}
                      onChange={(e) =>
                        updateModule(selectedModule.id, { sysCode: e.target.value || undefined })
                      }
                    />
                  </div>
                </div>

                {(selectedTemplate.kind === 'ats' || selectedTemplate.kind === 'transfer-switch') && (
                  <div className="field">
                    <label>Положение переключателя (I – 0 – II)</label>
                    <div className="segmented full">
                      {(
                        [
                          [1, 'I · Ввод 1'],
                          [0, '0 · Откл'],
                          [2, 'II · Ввод 2'],
                        ] as [0 | 1 | 2, string][]
                      ).map(([posVal, lbl]) => (
                        <button
                          key={posVal}
                          type="button"
                          className={`seg-btn ${(selectedModule.atsManualPosition ?? 1) === posVal ? 'active' : ''}`}
                          onClick={() => {
                            if (selectedTemplate.kind === 'ats') {
                              updateEnclosure({ atsMode: 'manual' });
                            }
                            updateModule(selectedModule.id, {
                              atsManualPosition: posVal,
                              isOn: posVal !== 0,
                            });
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(selectedTemplate.kind === 'smart-relay' ||
                  selectedTemplate.kind === 'smart-controller') && (
                  <div className="field">
                    <label>Каналы / LED (клик — переключить)</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {(selectedModule.smartChannelsOn ?? [true, true, false, true]).map(
                        (on, idx) => (
                          <button
                            key={`ch-${idx}`}
                            type="button"
                            className={`cam-btn ${on ? 'active' : ''}`}
                            onClick={() => handleToggleSmartChannel(selectedModule.id, idx)}
                          >
                            K{idx + 1}: {on ? 'ON' : 'OFF'}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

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

                {(selectedTemplate.kind === 'mcb' || selectedTemplate.kind === 'rcbo') && (() => {
                  const modMat: ConductorMaterial = selectedModule.cableMaterial ?? 'cu';
                  const modType: CableBrandType =
                    selectedModule.cableType ?? (modMat === 'al' ? 'AVVGng-LS' : 'VVGng-LS');
                  return (
                  <>
                    <div className="elec-row-2">
                      <div className="field">
                        <label>Материал кабеля</label>
                        <select
                          className="text-input"
                          value={modMat}
                          onChange={(e) => {
                            const nextMat = e.target.value as ConductorMaterial;
                            updateModule(selectedModule.id, {
                              cableMaterial: nextMat,
                              cableType: CABLE_TYPES_BY_MATERIAL[nextMat][0],
                            });
                          }}
                        >
                          <option value="cu">Медь (Cu)</option>
                          <option value="al">Алюминий (Al)</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>Марка</label>
                        <select
                          className="text-input"
                          value={modType}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              cableType: e.target.value as CableBrandType,
                            })
                          }
                        >
                          {CABLE_TYPES_BY_MATERIAL[modMat].map((ct) => (
                            <option key={ct} value={ct}>
                              {ct}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="elec-row-2">
                      <div className="field">
                        <label>Кабель ({modMat === 'al' ? 'Al' : 'Cu'} мм²)</label>
                        <select
                          className="text-input"
                          value={selectedModule.cableMm2 ?? 2.5}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              cableMm2: Number(e.target.value),
                            })
                          }
                        >
                          {STANDARD_CABLE_GAUGES.map((s) => (
                            <option key={s} value={s}>
                              {s} мм² (≤{maxBreakerForCable(s, modMat)}А)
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

                    {modMat === 'al' && (
                      <label className="check-row" style={{ fontSize: 11.5 }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedModule.hasCuAlAdapter)}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              hasCuAlAdapter: e.target.checked,
                            })
                          }
                        />
                        Переходник Al–Cu (клемма с пастой / ГАМ)
                      </label>
                    )}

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
                );})()}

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

        const elecBgContextItems: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            disabled: !selectedModuleId || !modules.some((m) => m.id === selectedModuleId),
            onClick: () => {
              if (!selectedModuleId) return;
              setElecClipboard([selectedModuleId]);
              const m = modules.find((x) => x.id === selectedModuleId);
              setToast(`Скопировано: ${m?.label ?? 'модуль'}`);
            },
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label:
              elecClipboardModuleIds.length > 1
                ? `Вставить (${elecClipboardModuleIds.length})`
                : 'Вставить',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: elecClipboardModuleIds.length === 0,
            onClick: () => {
              for (const id of elecClipboardModuleIds) duplicateModule(id);
            },
          },
          { kind: 'separator' },
          {
            kind: 'action',
            prefId: 'common.undo',
            label: 'Отменить',
            shortcut: getHotkeyLabel('undo', hotkeyOverrides),
            icon: <Undo2 size={13} />,
            disabled: !canUndo,
            onClick: () => undo(),
          },
          {
            kind: 'action',
            prefId: 'common.redo',
            label: 'Повторить',
            shortcut: getHotkeyLabel('redo', hotkeyOverrides),
            icon: <Redo2 size={13} />,
            disabled: !canRedo,
            onClick: () => redo(),
          },
          {
            kind: 'action',
            prefId: 'common.save',
            label: 'Сохранить проект',
            shortcut: getHotkeyLabel('save', hotkeyOverrides),
            icon: <Save size={13} />,
            onClick: () => onManualSave(),
          },
          { kind: 'separator' },
          {
            kind: 'submenu',
            id: 'elec-view',
            prefId: 'group.view',
            label: 'Вид и щит',
            icon: <Eye size={13} />,
            children: [
              {
                kind: 'action',
                label: 'Режим: 3D Щит',
                checked: viewMode === '3d',
                onClick: () => setViewMode('3d'),
              },
              {
                kind: 'action',
                label: 'Режим: 2D Схема',
                checked: viewMode === '2d',
                onClick: () => setViewMode('2d'),
              },
              {
                kind: 'action',
                label: 'Открыть Тест-стенд',
                checked: rightTab === 'testbench',
                onClick: () => setRightTab('testbench'),
              },
              { kind: 'separator' },
              {
                kind: 'action',
                label: 'Дверца корпуса',
                checked: showDoor,
                keepOpen: true,
                onClick: () => setShowDoor((v) => !v),
              },
              {
                kind: 'action',
                label: 'Пластрон (защитная крышка)',
                checked: showPlastron,
                keepOpen: true,
                onClick: () => setShowPlastron((v) => !v),
              },
              {
                kind: 'action',
                label: 'Внутренние перемычки ПуГВ',
                checked: showInternalWires,
                keepOpen: true,
                onClick: () => setShowInternalWires((v) => !v),
              },
              { kind: 'separator' },
              {
                kind: 'action',
                label: 'Перенести все кабели вниз',
                onClick: () => moveAllCablesToSide('bottom'),
              },
              {
                kind: 'action',
                label: 'Перенести все кабели вверх',
                onClick: () => moveAllCablesToSide('top'),
              },
            ],
          },
        ];

        return (
          <DockWorkspaceLayout
            layoutKey="electrical"
            className="elec-workspace"
            defaultColumnWidthPx={288}
            contextMenu={panelCtxMenu}
            contextMenuItems={elecBgContextItems}
            onCloseContextMenu={() => setPanelCtxMenu(null)}
            onMouseDown={(e) => {
              if (e.button === 2) rmbPosRef.current = { x: e.clientX, y: e.clientY };
            }}
            onContextMenu={(e) => {
              if (moduleCtxHandledRef.current) {
                moduleCtxHandledRef.current = false;
                return;
              }
              const st = rmbPosRef.current;
              rmbPosRef.current = null;
              if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
              const target = e.target as HTMLElement | null;
              if (target?.closest('.ctx-menu, input, textarea, select')) return;
              e.preventDefault();
              setModuleCtxMenu(null);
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

      {/* Cascade Right-Click Context Menu for 3D DIN Modules */}
      {moduleCtxMenu && (() => {
        const mod = modules.find((m) => m.id === moduleCtxMenu.moduleId);
        const tpl = mod ? resolveDinTemplate(mod.templateId) : null;
        if (!mod || !tpl) return null;
        const hasToggle =
          tpl.kind === 'mcb' ||
          tpl.kind === 'rcd' ||
          tpl.kind === 'rcbo' ||
          tpl.kind === 'load-switch';
        const isRcdKind = tpl.kind === 'rcd' || tpl.kind === 'rcbo';
        const modWires = wires.filter(
          (w) => w.from.moduleId === mod.id || w.to.moduleId === mod.id
        );

        const modItems: ContextMenuNode[] = [
          {
            kind: 'action',
            prefId: 'common.copy',
            label: 'Копировать',
            shortcut: getHotkeyLabel('copy', hotkeyOverrides),
            icon: <Copy size={13} />,
            onClick: () => {
              setElecClipboard([mod.id]);
              setToast(`Скопировано: ${mod.label}`);
            },
          },
          {
            kind: 'action',
            prefId: 'common.paste',
            label:
              elecClipboardModuleIds.length > 1
                ? `Вставить (${elecClipboardModuleIds.length})`
                : 'Вставить',
            shortcut: getHotkeyLabel('paste', hotkeyOverrides),
            icon: <ClipboardPaste size={13} />,
            disabled: elecClipboardModuleIds.length === 0,
            onClick: () => {
              for (const id of elecClipboardModuleIds) duplicateModule(id);
            },
          },
          { kind: 'separator' },
        ];
        if (hasToggle) {
          modItems.push({
            kind: 'action',
            prefId: 'elec.toggleBreaker',
            label: mod.isOn ? 'Выключить тумблер (OFF)' : 'Включить тумблер (ON)',
            icon: <Power size={13} />,
            variant: 'primary',
            onClick: () => toggleModuleSwitch(mod.id),
          });
        }
        if (isRcdKind) {
          modItems.push({
            kind: 'action',
            prefId: 'elec.testRcd',
            label: 'Нажать ТЕСТ УЗО («T»)',
            icon: <Zap size={13} />,
            onClick: () => handleTestRcd(mod.id),
          });
        }
        modItems.push(
          {
            kind: 'action',
            prefId: 'elec.duplicate',
            label: 'Дублировать на рейку',
            shortcut: getHotkeyLabel('duplicate', hotkeyOverrides),
            icon: <Copy size={13} />,
            onClick: () => duplicateModule(mod.id),
          },
          {
            kind: 'action',
            prefId: 'elec.delete',
            label: 'Удалить модуль',
            shortcut: getHotkeyLabel('delete', hotkeyOverrides),
            icon: <Trash2 size={13} />,
            variant: 'danger',
            onClick: () => removeModule(mod.id),
          },
          { kind: 'separator' },
          {
            kind: 'submenu',
            id: 'elec-mod-wires',
            prefId: 'group.elec.wires',
            label: 'Цепи и провода',
            icon: <Cable size={13} />,
            children: [
              {
                kind: 'action',
                prefId: 'elec.selectInspect',
                label: 'Показать цепь и свойства',
                icon: <PanelRightOpen size={13} />,
                onClick: () => {
                  selectModule(mod.id);
                  setRightTab('inspector');
                },
              },
              {
                kind: 'action',
                prefId: 'elec.disconnectWires',
                label: `Снять провода модуля (${modWires.length})`,
                icon: <Unplug size={13} />,
                disabled: modWires.length === 0,
                onClick: () => {
                  for (const w of modWires) removeWire(w.id);
                  setToast(`Снято проводов с «${mod.label}»: ${modWires.length}`);
                },
              },
            ],
          },
          buildWorkspacePanelsSubmenu('electrical'),
          { kind: 'separator' },
          buildOpenSettingsAction('electrical')
        );

        return (
          <CascadeContextMenu
            x={moduleCtxMenu.x}
            y={moduleCtxMenu.y}
            header={{ title: mod.label, subtitle: tpl.shortName }}
            items={modItems}
            onClose={() => setModuleCtxMenu(null)}
          />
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

      <IncomingCableDialog
        openTab={incomingDialogTab}
        hasAts={hasAts}
        enclosure={enclosure}
        hasBimetallicTerminal={hasBimetallicTerminal}
        onSwitchTab={(tab) => setIncomingDialogTab(tab)}
        onUpdateEnclosure={updateEnclosure}
        onSetIncomingSide={setIncomingEntrySide}
        onMoveAllCables={moveAllCablesToSide}
        onClose={() => setIncomingDialogTab(null)}
      />

      <OutgoingCableDialog
        cable={editingCable}
        assignedSlot={editingCable ? glandLayout.cableToSlot.get(editingCable.id) ?? null : null}
        enclosure={enclosure}
        modules={modules}
        otherPanels={transferPanelOptions}
        onTransferToPanel={handleTransferCable}
        onUpdate={updateOutgoingCable}
        onRemove={removeOutgoingCable}
        onClose={() => openCableDialog(null)}
      />

      <WireEditDialog
        wire={editingWire}
        fromLabel={
          editingWire
            ? formatTerminalOwner(editingWire.from.moduleId, editingWire.from.terminalId)
            : ''
        }
        toLabel={
          editingWire
            ? formatTerminalOwner(editingWire.to.moduleId, editingWire.to.terminalId)
            : ''
        }
        wireGroups={wireGroups}
        recommendedMinMm2={audit.minInternalWireMm2}
        onUpdate={updateWire}
        onDelete={(wid) => {
          removeWire(wid);
          setEditingWireId(null);
        }}
        onClose={() => setEditingWireId(null)}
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
