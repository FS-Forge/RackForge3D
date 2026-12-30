import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Building2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Database,
  Download,
  Edit3,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Moon,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Server,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  createTemplateProjectFile,
  ProjectTemplateId,
  useRackStore,
} from '../store/useRackStore';
import type { UpdateCheckResult } from '../types/desktop';
import { RackProjectFile } from '../types/rack';
import { exportProjectJson } from '../utils/export';
import {
  computeProjectMeta,
  deleteFolder,
  deleteProjectRecord,
  generateSchematicThumbnail,
  listFolders,
  listProjects,
  ProjectFolder,
  saveFolder,
  saveProjectRecord,
  StoredProjectRecord,
} from '../utils/projectLibrary';
import { checkUpdatesUnified, UpdateModal } from './UpdateModal';

type FilterScope =
  | 'all'
  | 'starred'
  | 'floorplan'
  | 'rack'
  | 'datacenter'
  | 'electrical'
  | `folder:${string}`;
type SortMode = 'updated' | 'name' | 'power';

interface TemplateOption {
  id: ProjectTemplateId;
  title: string;
  subtitle: string;
  badge: string;
  kind: 'floorplan' | 'rack' | 'datacenter' | 'electrical';
}

const TEMPLATE_OPTIONS: TemplateOption[] = [
  {
    id: 'floorplan-empty',
    title: 'Пустой план помещения',
    subtitle: 'Чистый 2D-холст: стены, шкафы 19", электрощиты DIN, розетки, камеры и Wi-Fi',
    badge: '2D План',
    kind: 'floorplan',
  },
  {
    id: 'empty-42u',
    title: 'Пустой шкаф 19"',
    subtitle: 'Чистый корпус 42U (600×1000 мм), настраивается от 6U до 47U и настенный',
    badge: 'Шкаф 19"',
    kind: 'rack',
  },
  {
    id: 'datacenter-empty',
    title: 'Пустой зал ЦОД',
    subtitle: 'Чистый машинный зал с одной пустой стойкой R1-A, готов к сборке рядов',
    badge: 'Зал ЦОД',
    kind: 'datacenter',
  },
  {
    id: 'elec-empty',
    title: 'Пустой электрощит DIN',
    subtitle: 'Чистый корпус 36М (3×12) без аппаратов — свободная сборка или Мастер щитка',
    badge: 'Щит DIN',
    kind: 'electrical',
  },
];

interface ReadyTemplateGroup {
  id: 'electrical' | 'racks' | 'plan';
  label: string;
  items: TemplateOption[];
}

const READY_TEMPLATE_GROUPS: ReadyTemplateGroup[] = [
  {
    id: 'electrical',
    label: 'Электрика',
    items: [
      {
        id: 'elec-apt-2k',
        title: 'Квартирный щит (2-комн. кв.)',
        subtitle: '36М, 230В TN-C-S, РКН 63А, Мастер-выкл., УЗО 30/10мА, неотключаемые линии и провода',
        badge: '230В · 36М',
        kind: 'electrical',
      },
      {
        id: 'elec-house-avr',
        title: 'Щит дома с АВР (380В)',
        subtitle: '54М, ABB АВР 4P 63А (Сеть / Генератор), СИП-4 Al + Al-Cu клемма, баланс L1/L2/L3',
        badge: '380В · АВР',
        kind: 'electrical',
      },
    ],
  },
  {
    id: 'racks',
    label: 'Стойки',
    items: [
      {
        id: 'rack-42u-full-stack',
        title: 'Серверная 42U (полная)',
        subtitle: 'Заполненная и скоммутированная стойка 42U + примеры устройств на корпусах, крыше и дне',
        badge: '42U · Полная',
        kind: 'rack',
      },
      {
        id: 'rack-12u-wall-full',
        title: 'Шкаф настенный 12U (полный)',
        subtitle: 'ШТК-12U с патч-панелью, PoE, маршрутизатором, полкой и приборами на корпусе и крыше',
        badge: '12U · ШТК',
        kind: 'rack',
      },
    ],
  },
  {
    id: 'plan',
    label: 'План',
    items: [
      {
        id: 'floorplan-building',
        title: 'План офиса (1 800 м²)',
        subtitle:
          'Этаж 60×30 м, 16 помещений, 4 шкафа, 4 щита ЩР, 150 розеток 220В, 200 RJ-45, 50 камер, 20 Wi-Fi, 18 выкл., 32 свет. и все трассы',
        badge: '1 800 м²',
        kind: 'floorplan',
      },
    ],
  },
];

const ALL_TEMPLATE_OPTIONS: TemplateOption[] = [
  ...TEMPLATE_OPTIONS,
  ...READY_TEMPLATE_GROUPS.flatMap((g) => g.items),
];

function makeProjectId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatDateRu(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/** Loads user projects and permanently purges any legacy built-in demo seed-* records */
async function loadUserProjectsWithoutDemos(): Promise<StoredProjectRecord[]> {
  const existing = await listProjects();
  const demoSeeds = existing.filter((p) => p.id.startsWith('seed-'));
  for (const s of demoSeeds) {
    await deleteProjectRecord(s.id);
  }
  return existing.filter((p) => !p.id.startsWith('seed-'));
}

export const ProjectManager: React.FC = () => {
  const projectManagerOpen = useRackStore((s) => s.projectManagerOpen);
  const setProjectManagerOpen = useRackStore((s) => s.setProjectManagerOpen);
  const currentProjectId = useRackStore((s) => s.currentProjectId);
  const setCurrentProjectMeta = useRackStore((s) => s.setCurrentProjectMeta);
  const openStoredProject = useRackStore((s) => s.openStoredProject);
  const theme = useRackStore((s) => s.theme);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const setToast = useRackStore((s) => s.setToast);

  const [projects, setProjects] = useState<StoredProjectRecord[]>([]);
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [loading, setLoading] = useState(true);

  const [scope, setScope] = useState<FilterScope>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [cardSize, setCardSize] = useState<number>(232);
  const [sortBy, setSortBy] = useState<SortMode>('updated');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Create Project Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState<ProjectTemplateId>('floorplan-empty');
  const [newFolderId, setNewFolderId] = useState<string>('');
  const [readyOpen, setReadyOpen] = useState(false);
  const [openReadyGroups, setOpenReadyGroups] = useState<Record<string, boolean>>({
    electrical: true,
    racks: true,
    plan: true,
  });

  // App Updater (moved from editor TopBars into Project Manager!)
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    if (!window.rackforgeDesktop) return;
    let active = true;
    const timer = window.setTimeout(() => {
      checkUpdatesUnified().then((res) => {
        if (active) setUpdateInfo(res);
      });
    }, 2000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  // Create Folder Inline
  const [addingFolder, setAddingFolder] = useState(false);
  const [folderDraftName, setFolderDraftName] = useState('');

  // Rename Modal / Inline
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Context Menu
  const [ctxMenu, setCtxMenu] = useState<{
    projectId: string;
    x: number;
    y: number;
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);

  const refreshLibrary = useCallback(async () => {
    setLoading(true);
    const [projList, folderList] = await Promise.all([
      loadUserProjectsWithoutDemos(),
      listFolders(),
    ]);
    setProjects(projList);
    setFolders(folderList);
    setSelectedId((prev) => {
      if (prev && projList.some((p) => p.id === prev)) return prev;
      if (currentProjectId && projList.some((p) => p.id === currentProjectId)) {
        return currentProjectId;
      }
      return projList[0]?.id ?? null;
    });
    setLoading(false);
  }, [currentProjectId]);

  useEffect(() => {
    if (!projectManagerOpen) return;
    void refreshLibrary();
  }, [projectManagerOpen, refreshLibrary]);

  const resolveThumbForTheme = useCallback(
    (proj: StoredProjectRecord): string => {
      const isSvg =
        !proj.thumbnailDataUrl || proj.thumbnailDataUrl.startsWith('data:image/svg+xml');
      if (isSvg) {
        return generateSchematicThumbnail(proj.data, theme);
      }
      return proj.thumbnailDataUrl!;
    },
    [theme]
  );

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (createOpen) {
      window.setTimeout(() => createInputRef.current?.focus(), 30);
    }
  }, [createOpen]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (scope === 'starred' && !p.starred) return false;
      if (scope === 'floorplan' && p.kind !== 'floorplan') return false;
      if (scope === 'rack' && p.kind !== 'rack') return false;
      if (scope === 'datacenter' && p.kind !== 'datacenter') return false;
      if (scope === 'electrical' && p.kind !== 'electrical') return false;
      if (scope.startsWith('folder:')) {
        const fid = scope.slice('folder:'.length);
        if (p.folderId !== fid) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.data.rack?.name ?? ''} ${
          p.kind === 'floorplan'
            ? 'план помещение здание стены розетки wifi'
            : p.kind === 'datacenter'
              ? 'цод зал'
              : p.kind === 'electrical'
                ? 'щит электрощит din электрика'
                : 'шкаф стойка'
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'ru');
      if (sortBy === 'power') return b.meta.powerW - a.meta.powerW;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, scope, search, sortBy]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? null,
    [projects, selectedId]
  );

  const activeScopeTitle = useMemo(() => {
    if (scope === 'all') return 'Проекты';
    if (scope === 'starred') return 'Избранные проекты';
    if (scope === 'floorplan') return 'Планы помещений и зданий';
    if (scope === 'rack') return 'Шкафы 19" (отдельно)';
    if (scope === 'datacenter') return 'Залы ЦОД';
    if (scope === 'electrical') return 'Электрощиты DIN (отдельно)';
    if (scope.startsWith('folder:')) {
      const fid = scope.slice('folder:'.length);
      return folders.find((f) => f.id === fid)?.name ?? 'Папка';
    }
    return 'Проекты';
  }, [scope, folders]);

  if (!projectManagerOpen) return null;

  const handleOpenProject = (proj: StoredProjectRecord) => {
    openStoredProject(proj.id, proj.name, proj.data);
  };

  const handleStartCreate = (defaultTpl?: ProjectTemplateId) => {
    const activeFolderId = scope.startsWith('folder:') ? scope.slice('folder:'.length) : '';
    setNewFolderId(activeFolderId);
    const fallback: ProjectTemplateId =
      defaultTpl ??
      (scope === 'electrical'
        ? 'elec-empty'
        : scope === 'rack'
          ? 'empty-42u'
          : scope === 'datacenter'
            ? 'datacenter-empty'
            : 'floorplan-empty');
    setNewTemplate(fallback);
    setNewName('');
    setCreateOpen(true);
  };

  const handleConfirmCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const tplMeta = ALL_TEMPLATE_OPTIONS.find((t) => t.id === newTemplate);
    const finalName = newName.trim() || `${tplMeta?.title ?? 'Новый проект'} #${projects.length + 1}`;
    const data = createTemplateProjectFile(newTemplate, finalName);
    const { kind, meta } = computeProjectMeta(data);
    const now = new Date().toISOString();
    const record: StoredProjectRecord = {
      id: makeProjectId('proj'),
      name: finalName,
      folderId: newFolderId || null,
      starred: false,
      kind,
      createdAt: now,
      updatedAt: now,
      thumbnailDataUrl: generateSchematicThumbnail(data),
      meta,
      data,
    };
    await saveProjectRecord(record);
    setCreateOpen(false);
    openStoredProject(record.id, record.name, record.data);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = folderDraftName.trim();
    if (!name) return;
    const folder: ProjectFolder = {
      id: makeProjectId('fld'),
      name,
      createdAt: new Date().toISOString(),
    };
    await saveFolder(folder);
    setFolders((prev) => [...prev, folder].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
    setFolderDraftName('');
    setAddingFolder(false);
    setScope(`folder:${folder.id}`);
  };

  const handleDeleteFolder = async (folderId: string) => {
    await deleteFolder(folderId);
    const affected = projects.filter((p) => p.folderId === folderId);
    for (const p of affected) {
      await saveProjectRecord({ ...p, folderId: null });
    }
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    setProjects((prev) =>
      prev.map((p) => (p.folderId === folderId ? { ...p, folderId: null } : p))
    );
    if (scope === `folder:${folderId}`) setScope('all');
  };

  const handleToggleStar = async (proj: StoredProjectRecord, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated: StoredProjectRecord = { ...proj, starred: !proj.starred };
    await saveProjectRecord(updated);
    setProjects((prev) => prev.map((p) => (p.id === proj.id ? updated : p)));
  };

  const handleDuplicate = async (proj: StoredProjectRecord) => {
    const now = new Date().toISOString();
    const copyName = `${proj.name} (копия)`;
    const clonedData: RackProjectFile = JSON.parse(JSON.stringify(proj.data));
    if (clonedData.rack) clonedData.rack.name = copyName;
    if (clonedData.datacenter?.config) clonedData.datacenter.config.name = copyName;
    if (clonedData.electrical?.enclosure) clonedData.electrical.enclosure.name = copyName;
    const copy: StoredProjectRecord = {
      ...proj,
      id: makeProjectId('proj'),
      name: copyName,
      createdAt: now,
      updatedAt: now,
      data: clonedData,
    };
    await saveProjectRecord(copy);
    setProjects((prev) => [copy, ...prev]);
    setSelectedId(copy.id);
    setToast(`Создана копия: ${copyName}`);
  };

  const handleDeleteProject = async (proj: StoredProjectRecord) => {
    await deleteProjectRecord(proj.id);
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== proj.id);
      if (selectedId === proj.id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
    if (currentProjectId === proj.id) {
      setCurrentProjectMeta(null, 'Без проекта');
    }
    setToast(`Удалён проект: ${proj.name}`);
  };

  const handleStartRename = (proj: StoredProjectRecord) => {
    setRenamingId(proj.id);
    setRenameDraft(proj.name);
    setCtxMenu(null);
  };

  const handleCommitRename = async (proj: StoredProjectRecord) => {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (!trimmed || trimmed === proj.name) return;
    const clonedData: RackProjectFile = {
      ...proj.data,
      rack: { ...proj.data.rack, name: trimmed },
      ...(proj.data.datacenter
        ? {
            datacenter: {
              ...proj.data.datacenter,
              config: { ...proj.data.datacenter.config, name: trimmed },
            },
          }
        : {}),
      ...(proj.data.electrical
        ? {
            electrical: {
              ...proj.data.electrical,
              enclosure: { ...proj.data.electrical.enclosure, name: trimmed },
            },
          }
        : {}),
    };
    const updated: StoredProjectRecord = {
      ...proj,
      name: trimmed,
      updatedAt: new Date().toISOString(),
      data: clonedData,
    };
    await saveProjectRecord(updated);
    setProjects((prev) => prev.map((p) => (p.id === proj.id ? updated : p)));
    if (currentProjectId === proj.id) {
      setCurrentProjectMeta(proj.id, trimmed);
    }
  };

  const handleMoveToFolder = async (proj: StoredProjectRecord, folderId: string | null) => {
    const updated: StoredProjectRecord = { ...proj, folderId };
    await saveProjectRecord(updated);
    setProjects((prev) => prev.map((p) => (p.id === proj.id ? updated : p)));
    setCtxMenu(null);
  };

  const handleExportSelected = (proj?: StoredProjectRecord | null) => {
    const target = proj ?? selectedProject;
    if (!target) return;
    exportProjectJson(target.data);
    setToast(`Экспортирован JSON: ${target.name}`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const rawParsed = JSON.parse(String(reader.result));
        let parsed: RackProjectFile;
        if (rawParsed && rawParsed.enclosure && Array.isArray(rawParsed.modules) && !rawParsed.rack) {
          parsed = createTemplateProjectFile('elec-apt-230', rawParsed.enclosure.name);
          parsed.electrical = rawParsed;
        } else if (rawParsed && rawParsed.rack && Array.isArray(rawParsed.devices)) {
          parsed = rawParsed as RackProjectFile;
        } else {
          throw new Error('Неверный формат');
        }
        const name =
          parsed.electrical?.enclosure?.name ||
          parsed.datacenter?.config?.name ||
          parsed.rack.name ||
          file.name.replace(/\.json$/i, '');
        const { kind, meta } = computeProjectMeta(parsed);
        const now = new Date().toISOString();
        const folderId = scope.startsWith('folder:') ? scope.slice('folder:'.length) : null;
        const record: StoredProjectRecord = {
          id: makeProjectId('proj'),
          name,
          folderId,
          starred: false,
          kind,
          createdAt: now,
          updatedAt: now,
          thumbnailDataUrl: generateSchematicThumbnail(parsed),
          meta,
          data: parsed,
        };
        await saveProjectRecord(record);
        setProjects((prev) => [record, ...prev]);
        setSelectedId(record.id);
        setToast(`Импортирован проект: ${name}`);
      } catch {
        setToast('Ошибка импорта: выберите корректный .json файл RackForge 3D');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const ctxProject = ctxMenu ? projects.find((p) => p.id === ctxMenu.projectId) ?? null : null;

  const floorplanCount = projects.filter((p) => p.kind === 'floorplan').length;
  const rackCount = projects.filter((p) => p.kind === 'rack').length;
  const dcCount = projects.filter((p) => p.kind === 'datacenter').length;
  const elecCount = projects.filter((p) => p.kind === 'electrical').length;
  const starredCount = projects.filter((p) => p.starred).length;

  return (
    <div className="pm-overlay" role="dialog" aria-modal="true" aria-label="Менеджер проектов">
      <div className="pm-window">
        {/* Top bar modeled after DaVinci Resolve Project Manager */}
        <header className="pm-header">
          <div className="pm-header-left">
            {currentProjectId && (
              <button
                type="button"
                className="pm-close-btn"
                onClick={() => setProjectManagerOpen(false)}
                title="Вернуться к открытому проекту"
              >
                <X size={16} />
              </button>
            )}
            <button
              type="button"
              className={`pm-top-tab ${scope !== 'starred' ? 'active' : ''}`}
              onClick={() => setScope('all')}
            >
              <HardDrive size={15} />
              Локальная база
            </button>
            <button
              type="button"
              className={`pm-top-tab ${scope === 'starred' ? 'active' : ''}`}
              onClick={() => setScope('starred')}
            >
              <Star size={15} />
              Избранные
              {starredCount > 0 && <span className="pm-tab-count">{starredCount}</span>}
            </button>
          </div>

          <div className="pm-header-center">
            <Server size={17} className="brand-icon" />
            <span className="pm-brand-name">RackForge 3D</span>
            <span className="pm-brand-sub">Менеджер проектов</span>
          </div>

          <div className="pm-header-right">
            <button
              type="button"
              className={`tool-btn ${updateInfo?.status === 'available' ? 'update-ready' : ''}`}
              onClick={() => setUpdateModalOpen(true)}
              title={
                updateInfo?.status === 'available'
                  ? `Доступно обновление v${updateInfo.latestVersion}`
                  : 'Проверить обновления и историю версий'
              }
            >
              <RefreshCw size={13} />
              Обновить
              {updateInfo?.status === 'available' && <span className="update-dot" />}
            </button>
            <span className="pm-db-pill" title="Проекты хранятся локально в базе IndexedDB">
              <Database size={12} />
              {projects.length} пр.
            </span>
            <button
              type="button"
              className="pm-icon-btn"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </header>

        {/* Main 2-column body */}
        <div className="pm-body">
          {/* Left sidebar: Libraries, Filters & Custom Folders */}
          <aside className="pm-sidebar">
            <div className="pm-sidebar-head">
              <span>Библиотеки проектов</span>
              <button
                type="button"
                className="pm-icon-btn sm"
                onClick={() => setAddingFolder((v) => !v)}
                title="Создать папку проектов"
              >
                <FolderPlus size={14} />
              </button>
            </div>

            <div className="pm-sidebar-scroll">
              <div className="pm-side-label">Локальное хранилище</div>
              <button
                type="button"
                className={`pm-db-card ${scope === 'all' ? 'active' : ''}`}
                onClick={() => setScope('all')}
              >
                <div className="pm-db-card-main">
                  <Database size={14} />
                  <span>Локальная база</span>
                </div>
                <span className="pm-count-badge">{projects.length}</span>
              </button>

              <div className="pm-side-label">Категории</div>
              <div className="pm-nav-list">
                <button
                  type="button"
                  className={`pm-nav-item ${scope === 'floorplan' ? 'active' : ''}`}
                  onClick={() => setScope('floorplan')}
                >
                  <Compass size={14} />
                  <span>Планы помещений</span>
                  <span className="pm-count-badge">{floorplanCount}</span>
                </button>
                <button
                  type="button"
                  className={`pm-nav-item ${scope === 'rack' ? 'active' : ''}`}
                  onClick={() => setScope('rack')}
                >
                  <Server size={14} />
                  <span>Шкафы 19&quot;</span>
                  <span className="pm-count-badge">{rackCount}</span>
                </button>
                <button
                  type="button"
                  className={`pm-nav-item ${scope === 'datacenter' ? 'active' : ''}`}
                  onClick={() => setScope('datacenter')}
                >
                  <Building2 size={14} />
                  <span>Залы ЦОД</span>
                  <span className="pm-count-badge">{dcCount}</span>
                </button>
                <button
                  type="button"
                  className={`pm-nav-item ${scope === 'electrical' ? 'active' : ''}`}
                  onClick={() => setScope('electrical')}
                >
                  <Zap size={14} />
                  <span>Электрощиты (DIN)</span>
                  <span className="pm-count-badge">{elecCount}</span>
                </button>
                <button
                  type="button"
                  className={`pm-nav-item ${scope === 'starred' ? 'active' : ''}`}
                  onClick={() => setScope('starred')}
                >
                  <Star size={14} />
                  <span>Избранные</span>
                  <span className="pm-count-badge">{starredCount}</span>
                </button>
              </div>

              <div className="pm-side-label">Папки</div>
              {addingFolder && (
                <form className="pm-folder-form" onSubmit={handleCreateFolder}>
                  <input
                    type="text"
                    placeholder="Название папки..."
                    value={folderDraftName}
                    onChange={(e) => setFolderDraftName(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="pm-btn primary sm">
                    ОК
                  </button>
                </form>
              )}
              <div className="pm-nav-list">
                {folders.length === 0 && !addingFolder && (
                  <div className="pm-empty-folders">Нет пользовательских папок</div>
                )}
                {folders.map((f) => {
                  const count = projects.filter((p) => p.folderId === f.id).length;
                  const active = scope === `folder:${f.id}`;
                  return (
                    <div
                      key={f.id}
                      className={`pm-nav-item ${active ? 'active' : ''}`}
                      onClick={() => setScope(`folder:${f.id}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setScope(`folder:${f.id}`);
                      }}
                    >
                      {active ? <FolderOpen size={14} /> : <Folder size={14} />}
                      <span className="pm-truncate">{f.name}</span>
                      <span className="pm-count-badge">{count}</span>
                      <button
                        type="button"
                        className="pm-folder-del"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteFolder(f.id);
                        }}
                        title="Удалить папку (проекты останутся в базе)"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pm-sidebar-footer">
              <button
                type="button"
                className="pm-btn ghost full"
                onClick={() => setAddingFolder(true)}
              >
                <FolderPlus size={14} />
                Новая папка
              </button>
            </div>
          </aside>

          {/* Right main area */}
          <main className="pm-main">
            {/* Toolbar: folder create, thumbnail scale slider, sort, grid/list, search */}
            <div className="pm-toolbar">
              <div className="pm-toolbar-title">
                <FolderOpen size={15} />
                <span>{activeScopeTitle}</span>
                <span className="pm-toolbar-count">({filteredProjects.length})</span>
              </div>

              <div className="pm-toolbar-controls">
                {viewMode === 'grid' && (
                  <label className="pm-scale-wrap" title="Размер карточек проектов">
                    <span className="pm-scale-label">Размер</span>
                    <input
                      type="range"
                      min={176}
                      max={320}
                      step={8}
                      value={cardSize}
                      onChange={(e) => setCardSize(Number(e.target.value))}
                    />
                  </label>
                )}

                <div className="pm-sort-wrap" title="Сортировка проектов">
                  <ArrowDownUp size={13} />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortMode)}
                    aria-label="Сортировка проектов"
                  >
                    <option value="updated">По дате</option>
                    <option value="name">По названию</option>
                    <option value="power">По мощности</option>
                  </select>
                </div>

                <div className="pm-view-toggle" role="group" aria-label="Режим отображения">
                  <button
                    type="button"
                    className={`pm-icon-btn sm ${viewMode === 'grid' ? 'active' : ''}`}
                    onClick={() => setViewMode('grid')}
                    title="Вид: Плитки"
                  >
                    <LayoutGrid size={14} />
                  </button>
                  <button
                    type="button"
                    className={`pm-icon-btn sm ${viewMode === 'list' ? 'active' : ''}`}
                    onClick={() => setViewMode('list')}
                    title="Вид: Список"
                  >
                    <List size={14} />
                  </button>
                </div>

                <div className="pm-search-box">
                  <Search size={13} />
                  <input
                    type="text"
                    placeholder="Поиск проекта..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="pm-search-clear"
                      onClick={() => setSearch('')}
                      aria-label="Очистить поиск"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Content grid or list */}
            <div className="pm-content">
              {loading ? (
                <div className="pm-loading">Загрузка библиотеки проектов...</div>
              ) : filteredProjects.length === 0 ? (
                <button
                  type="button"
                  className="pm-empty-create-zone"
                  onClick={() => handleStartCreate('floorplan-empty')}
                >
                  <div className="pm-new-badge-icon pm-empty-icon">
                    <Compass size={32} />
                    <span className="pm-new-plus">
                      <Plus size={14} />
                    </span>
                  </div>
                  <div className="pm-empty-create-title">Новый проект</div>
                  <div className="pm-empty-create-sub">
                    {search.trim()
                      ? 'По вашему запросу ничего не найдено — нажмите, чтобы создать новый проект'
                      : '2D-план, шкаф 19", зал ЦОД или электрощит DIN'}
                  </div>
                </button>
              ) : viewMode === 'grid' ? (
                <div
                  className="pm-grid"
                  style={{
                    gridTemplateColumns: `repeat(auto-fill, minmax(${cardSize}px, 1fr))`,
                  }}
                >
                  {/* DaVinci-style first tile: New Project (2D Floorplan by default) */}
                  <button
                    type="button"
                    className="pm-card pm-card-new"
                    onClick={() => handleStartCreate('floorplan-empty')}
                  >
                    <div className="pm-thumb pm-thumb-new">
                      <div className="pm-new-badge-icon">
                        <Compass size={28} />
                        <span className="pm-new-plus">
                          <Plus size={14} />
                        </span>
                      </div>
                    </div>
                    <div className="pm-card-caption">
                      <div className="pm-card-title">Новый проект</div>
                      <div className="pm-card-meta">2D-план, шкаф 19", ЦОД или щит DIN</div>
                    </div>
                  </button>

                  {filteredProjects.map((proj) => {
                    const isSelected = proj.id === selectedId;
                    const isCurrent = proj.id === currentProjectId;
                    const thumbSrc = resolveThumbForTheme(proj);
                    const powerKw = (proj.meta.powerW / 1000).toFixed(2);
                    return (
                      <div
                        key={proj.id}
                        className={`pm-card ${isSelected ? 'selected' : ''} ${isCurrent ? 'current' : ''}`}
                        onClick={() => setSelectedId(proj.id)}
                        onDoubleClick={() => handleOpenProject(proj)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSelectedId(proj.id);
                          setCtxMenu({ projectId: proj.id, x: e.clientX, y: e.clientY });
                        }}
                      >
                        <div className="pm-thumb">
                          <img src={thumbSrc} alt={proj.name} draggable={false} />
                          <span className={`pm-kind-badge ${proj.kind}`}>
                            {proj.kind === 'floorplan'
                              ? `2D План · ${proj.meta.deviceCount} т.`
                              : proj.kind === 'datacenter'
                                ? `ЦОД · ${proj.meta.rackCount} ст.`
                                : proj.kind === 'electrical'
                                  ? `DIN · ${proj.meta.units}М`
                                  : `${proj.meta.units}U`}
                          </span>
                          {isCurrent && <span className="pm-open-dot">Открыт</span>}
                          <div className="pm-thumb-actions">
                            <button
                              type="button"
                              className={`pm-thumb-btn ${proj.starred ? 'starred' : ''}`}
                              onClick={(e) => void handleToggleStar(proj, e)}
                              title={proj.starred ? 'Убрать из избранного' : 'В избранное'}
                            >
                              <Star size={13} fill={proj.starred ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              type="button"
                              className="pm-thumb-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedId(proj.id);
                                const rect = e.currentTarget.getBoundingClientRect();
                                setCtxMenu({
                                  projectId: proj.id,
                                  x: rect.right - 170,
                                  y: rect.bottom + 4,
                                });
                              }}
                              title="Действия с проектом"
                            >
                              <MoreHorizontal size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="pm-card-caption">
                          {renamingId === proj.id ? (
                            <input
                              className="pm-rename-input"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => void handleCommitRename(proj)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleCommitRename(proj);
                                if (e.key === 'Escape') setRenamingId(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              autoFocus
                            />
                          ) : (
                            <div className="pm-card-title" title={proj.name}>
                              {proj.name}
                            </div>
                          )}
                          <div className="pm-card-meta">
                            <span>{proj.meta.deviceCount} устр.</span>
                            <span>·</span>
                            <span>{powerKw} кВт</span>
                            <span>·</span>
                            <span>{formatDateRu(proj.updatedAt)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="pm-list-wrap">
                  <table className="pm-list-table">
                    <thead>
                      <tr>
                        <th style={{ width: 68 }}>Вид</th>
                        <th>Название проекта</th>
                        <th>Тип</th>
                        <th>Устр.</th>
                        <th>Кабели</th>
                        <th>Мощность</th>
                        <th>Изменён</th>
                        <th style={{ width: 92 }}>Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProjects.map((proj) => {
                        const isSelected = proj.id === selectedId;
                        const thumbSrc = resolveThumbForTheme(proj);
                        return (
                          <tr
                            key={proj.id}
                            className={isSelected ? 'selected' : ''}
                            onClick={() => setSelectedId(proj.id)}
                            onDoubleClick={() => handleOpenProject(proj)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setSelectedId(proj.id);
                              setCtxMenu({ projectId: proj.id, x: e.clientX, y: e.clientY });
                            }}
                          >
                            <td>
                              <img
                                src={thumbSrc}
                                alt={proj.name}
                                className="pm-list-thumb"
                                draggable={false}
                              />
                            </td>
                            <td>
                              <div className="pm-list-name-cell">
                                <button
                                  type="button"
                                  className={`pm-star-inline ${proj.starred ? 'starred' : ''}`}
                                  onClick={(e) => void handleToggleStar(proj, e)}
                                >
                                  <Star size={13} fill={proj.starred ? 'currentColor' : 'none'} />
                                </button>
                                <strong>{proj.name}</strong>
                                {proj.id === currentProjectId && (
                                  <span className="pm-open-inline">Открыт</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className={`pm-kind-pill ${proj.kind}`}>
                                {proj.kind === 'floorplan'
                                  ? `2D План (${proj.meta.units} стен)`
                                  : proj.kind === 'datacenter'
                                    ? `ЦОД (${proj.meta.rackCount} ст.)`
                                    : proj.kind === 'electrical'
                                      ? `Электрощит ${proj.meta.units}М`
                                      : `Шкаф ${proj.meta.units}U`}
                              </span>
                            </td>
                            <td className="mono">{proj.meta.deviceCount}</td>
                            <td className="mono">{proj.meta.cableCount}</td>
                            <td className="mono">
                              {(proj.meta.powerW / 1000).toFixed(2)} кВт
                            </td>
                            <td className="mono muted">{formatDateRu(proj.updatedAt)}</td>
                            <td>
                              <div className="pm-list-actions">
                                <button
                                  type="button"
                                  className="pm-icon-btn sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDuplicate(proj);
                                  }}
                                  title="Дублировать"
                                >
                                  <Copy size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="pm-icon-btn sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleExportSelected(proj);
                                  }}
                                  title="Экспорт JSON"
                                >
                                  <Download size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="pm-icon-btn sm danger"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteProject(proj);
                                  }}
                                  title="Удалить"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Bottom bar modeled after DaVinci Resolve */}
            <footer className="pm-footer">
              <div className="pm-footer-left">
                <button
                  type="button"
                  className="pm-btn ghost"
                  disabled={!selectedProject}
                  onClick={() => handleExportSelected()}
                  title="Сохранить выбранный проект в файл .json"
                >
                  <Download size={14} />
                  Экспорт
                </button>
                <button
                  type="button"
                  className="pm-btn ghost"
                  onClick={() => importInputRef.current?.click()}
                  title="Импортировать проект .json в библиотеку"
                >
                  <Upload size={14} />
                  Импорт
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleImportFile}
                />
              </div>

              <div className="pm-footer-right">
                <button
                  type="button"
                  className="pm-btn ghost"
                  onClick={() => handleStartCreate('empty-42u')}
                  title="Создать отдельный серверный шкаф 19 без плана помещения"
                >
                  <Server size={14} />
                  + Шкаф 19&quot;
                </button>
                <button
                  type="button"
                  className="pm-btn ghost"
                  onClick={() => handleStartCreate('elec-apt-230')}
                  title="Создать отдельный электрощит DIN без плана помещения"
                >
                  <Zap size={14} />
                  + Электрощит
                </button>
                <button
                  type="button"
                  className="pm-btn ghost"
                  onClick={() => handleStartCreate('floorplan-empty')}
                  title="Создать проект с 2D-планом помещения (пустой или условное здание)"
                >
                  <Compass size={14} />
                  Создать проект (План)
                </button>
                <button
                  type="button"
                  className="pm-btn primary"
                  disabled={!selectedProject}
                  onClick={() => selectedProject && handleOpenProject(selectedProject)}
                >
                  Открыть
                </button>
              </div>
            </footer>
          </main>
        </div>
      </div>

      {/* Context menu for project cards */}
      {ctxMenu && ctxProject && (
        <div
          className="pm-ctx-menu"
          style={{
            left: Math.min(ctxMenu.x, window.innerWidth - 210),
            top: Math.min(ctxMenu.y, window.innerHeight - 280),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="pm-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              handleOpenProject(ctxProject);
            }}
          >
            <FolderOpen size={13} />
            Открыть проект
          </button>
          <button
            type="button"
            className="pm-ctx-item"
            onClick={() => handleStartRename(ctxProject)}
          >
            <Edit3 size={13} />
            Переименовать
          </button>
          <button
            type="button"
            className="pm-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              void handleDuplicate(ctxProject);
            }}
          >
            <Copy size={13} />
            Дублировать
          </button>
          <button
            type="button"
            className="pm-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              void handleToggleStar(ctxProject);
            }}
          >
            <Star size={13} />
            {ctxProject.starred ? 'Убрать из избранного' : 'В избранное'}
          </button>
          {folders.length > 0 && (
            <>
              <div className="pm-ctx-sep" />
              <div className="pm-ctx-label">Переместить в папку</div>
              <button
                type="button"
                className={`pm-ctx-item ${ctxProject.folderId === null ? 'active' : ''}`}
                onClick={() => void handleMoveToFolder(ctxProject, null)}
              >
                <Database size={13} />
                Корень базы
              </button>
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`pm-ctx-item ${ctxProject.folderId === f.id ? 'active' : ''}`}
                  onClick={() => void handleMoveToFolder(ctxProject, f.id)}
                >
                  <Folder size={13} />
                  {f.name}
                </button>
              ))}
            </>
          )}
          <div className="pm-ctx-sep" />
          <button
            type="button"
            className="pm-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              handleExportSelected(ctxProject);
            }}
          >
            <Download size={13} />
            Экспорт JSON
          </button>
          <button
            type="button"
            className="pm-ctx-item danger"
            onClick={() => {
              setCtxMenu(null);
              void handleDeleteProject(ctxProject);
            }}
          >
            <Trash2 size={13} />
            Удалить проект
          </button>
        </div>
      )}

      {/* New Project Modal */}
      {createOpen && (
        <div
          className="pm-submodal-backdrop"
          onMouseDown={() => setCreateOpen(false)}
        >
          <form
            className="pm-submodal"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={handleConfirmCreate}
          >
            <div className="pm-submodal-head">
              <h3>Создать новый проект</h3>
              <button
                type="button"
                className="pm-icon-btn sm"
                onClick={() => setCreateOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="pm-submodal-body">
              <label className="pm-field">
                <span>Название проекта</span>
                <input
                  ref={createInputRef}
                  type="text"
                  placeholder="Например: Серверная ЖК Скандинавия — Шкаф 1"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </label>

              {folders.length > 0 && (
                <label className="pm-field">
                  <span>Папка</span>
                  <select
                    value={newFolderId}
                    onChange={(e) => setNewFolderId(e.target.value)}
                  >
                    <option value="">Без папки (Локальная база)</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="pm-field">
                <span>Стартовый шаблон</span>
                <div className="pm-template-grid">
                  {TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`pm-template-card ${newTemplate === tpl.id ? 'active' : ''}`}
                      onClick={() => setNewTemplate(tpl.id)}
                    >
                      <div className="pm-tpl-top">
                        {tpl.kind === 'floorplan' ? (
                          <Compass size={15} />
                        ) : tpl.kind === 'datacenter' ? (
                          <Building2 size={15} />
                        ) : tpl.kind === 'electrical' || tpl.id === 'tower-ups-32u' ? (
                          <Zap size={15} />
                        ) : (
                          <Server size={15} />
                        )}
                        <span className={`pm-kind-pill ${tpl.kind}`}>{tpl.badge}</span>
                      </div>
                      <strong>{tpl.title}</strong>
                      <span>{tpl.subtitle}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Collapsible "Готовые шаблоны" with subgroups: Электрика / Стойки / План */}
              <div className="pm-field" style={{ gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setReadyOpen((v) => !v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 7,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {readyOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    Готовые шаблоны
                  </span>
                  <span className="mono-badge">
                    {READY_TEMPLATE_GROUPS.reduce((s, g) => s + g.items.length, 0)}
                  </span>
                </button>

                {readyOpen && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      paddingTop: 2,
                      maxHeight: 280,
                      overflowY: 'auto',
                      paddingRight: 2,
                    }}
                  >
                    {READY_TEMPLATE_GROUPS.map((grp) => {
                      const grpOpen = Boolean(openReadyGroups[grp.id]);
                      return (
                        <div
                          key={grp.id}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 7,
                            padding: '6px 8px',
                            background: 'rgba(15, 23, 42, 0.22)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setOpenReadyGroups((prev) => ({
                                ...prev,
                                [grp.id]: !prev[grp.id],
                              }))
                            }
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              width: '100%',
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-secondary)',
                              fontSize: 11.5,
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              cursor: 'pointer',
                              padding: '2px 0',
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              {grpOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              {grp.label}
                            </span>
                            <span className="mono-badge">{grp.items.length}</span>
                          </button>

                          {grpOpen && (
                            <div className="pm-template-grid" style={{ marginTop: 6 }}>
                              {grp.items.map((tpl) => (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  className={`pm-template-card ${newTemplate === tpl.id ? 'active' : ''}`}
                                  onClick={() => setNewTemplate(tpl.id)}
                                >
                                  <div className="pm-tpl-top">
                                    {tpl.kind === 'floorplan' ? (
                                      <Compass size={15} />
                                    ) : tpl.kind === 'datacenter' ? (
                                      <Building2 size={15} />
                                    ) : tpl.kind === 'electrical' ? (
                                      <Zap size={15} />
                                    ) : (
                                      <Server size={15} />
                                    )}
                                    <span className={`pm-kind-pill ${tpl.kind}`}>{tpl.badge}</span>
                                  </div>
                                  <strong>{tpl.title}</strong>
                                  <span>{tpl.subtitle}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="pm-submodal-foot">
              <button
                type="button"
                className="pm-btn ghost"
                onClick={() => setCreateOpen(false)}
              >
                Отмена
              </button>
              <button type="submit" className="pm-btn primary">
                Создать и открыть
              </button>
            </div>
          </form>
        </div>
      )}

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        initialResult={updateInfo}
        onResultChange={setUpdateInfo}
      />
    </div>
  );
};
