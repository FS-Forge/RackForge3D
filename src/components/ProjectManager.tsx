import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Building2,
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
    subtitle: 'Чистый 2D-холст: стены, шкафы 19", электрощиты DIN, розетки и Wi-Fi',
    badge: '2D План',
    kind: 'floorplan',
  },
  {
    id: 'floorplan-building',
    title: 'Условное здание (Офис 78 м²)',
    subtitle: 'Готовые комнаты, серверная, ШК-1, ШТК-1, ЩР-1, Wi-Fi, камеры и трассы',
    badge: 'План · Демо',
    kind: 'floorplan',
  },
  {
    id: 'empty-42u',
    title: 'Пустой шкаф 42U',
    subtitle: 'Напольный 600×1000 мм, готов к сборке с нуля',
    badge: '42U',
    kind: 'rack',
  },
  {
    id: 'wall-12u',
    title: 'Настенный шкаф 12U',
    subtitle: 'Компактный ШТК 600×450 мм для этажа или офиса',
    badge: '12U',
    kind: 'rack',
  },
  {
    id: 'demo-24u',
    title: 'Демо-стойка 24U',
    subtitle: 'Коммутатор PoE, маршрутизатор, сервер, полка и кабели',
    badge: '24U',
    kind: 'rack',
  },
  {
    id: 'tower-ups-32u',
    title: 'Шкаф 32U + Башенный ИБП',
    subtitle: 'Серверный шкаф с APC SRT 6000 на колёсах и устройствами вне 19"',
    badge: '32U + ИБП',
    kind: 'rack',
  },
  {
    id: 'full-47u',
    title: 'Полная стойка 47U ЦОД',
    subtitle: '29 устройств, 48 патч-кордов, двойное питание A/B',
    badge: '47U',
    kind: 'rack',
  },
  {
    id: 'datacenter-2x2',
    title: 'Машинный зал ЦОД (2×2)',
    subtitle: '2 ряда стоек, холодный коридор, InRow, кабельросты',
    badge: 'ЦОД 2×2',
    kind: 'datacenter',
  },
  {
    id: 'elec-apt-230',
    title: 'Электрощит квартиры (230В)',
    subtitle: 'DIN-рейки, TN-C-S, УЗО 30/10 мА, РКН, Мастер-выключатель',
    badge: 'DIN · 230В',
    kind: 'electrical',
  },
  {
    id: 'elec-old-fund-tnc',
    title: 'Щит старого фонда (2 провода)',
    subtitle: 'Режим TN-C (L+N без PE), 3 жилы «на вырост», защита Анти-авось',
    badge: 'TN-C · L+N',
    kind: 'electrical',
  },
  {
    id: 'elec-house-380',
    title: 'Электрощит дома (380В, 15 кВт)',
    subtitle: '3 фазы L1/L2/L3 с автобалансом, кросс-модуль, 4P/2P УЗО',
    badge: 'DIN · 380В',
    kind: 'electrical',
  },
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

const SEEDED_FLAG_KEY = 'rackforge-lib-seeded-v1';
let seedInFlightPromise: Promise<StoredProjectRecord[]> | null = null;

async function seedStarterProjectsIfEmpty(): Promise<StoredProjectRecord[]> {
  if (seedInFlightPromise) return seedInFlightPromise;

  seedInFlightPromise = (async () => {
    const existing = await listProjects();
    if (existing.length > 0) return existing;

    const alreadySeeded =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(SEEDED_FLAG_KEY) === '1';
    if (alreadySeeded) return [];

    const now = Date.now();
    const seeds: {
      id: string;
      template: ProjectTemplateId;
      name: string;
      starred: boolean;
      offsetMs: number;
    }[] = [
      {
        id: 'seed-demo-24u',
        template: 'demo-24u',
        name: 'Шкаф ТШ-1 (Демо 24U)',
        starred: true,
        offsetMs: 0,
      },
      {
        id: 'seed-tower-ups-32u',
        template: 'tower-ups-32u',
        name: 'Шкаф 32U + Башенный ИБП',
        starred: false,
        offsetMs: 60_000,
      },
      {
        id: 'seed-datacenter-2x2',
        template: 'datacenter-2x2',
        name: 'Машинный зал ЦОД 2×2',
        starred: true,
        offsetMs: 120_000,
      },
    ];

    const created: StoredProjectRecord[] = [];
    for (const s of seeds) {
      const data = createTemplateProjectFile(s.template, s.name);
      const { kind, meta } = computeProjectMeta(data);
      const ts = new Date(now - s.offsetMs).toISOString();
      const record: StoredProjectRecord = {
        id: s.id,
        name: s.name,
        folderId: null,
        starred: s.starred,
        kind,
        createdAt: ts,
        updatedAt: ts,
        thumbnailDataUrl: generateSchematicThumbnail(data),
        meta,
        data,
      };
      await saveProjectRecord(record);
      created.push(record);
    }

    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SEEDED_FLAG_KEY, '1');
    }
    return created;
  })().finally(() => {
    seedInFlightPromise = null;
  });

  return seedInFlightPromise;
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
      seedStarterProjectsIfEmpty(),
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
        ? 'elec-apt-230'
        : scope === 'rack'
          ? 'empty-42u'
          : scope === 'datacenter'
            ? 'datacenter-2x2'
            : 'floorplan-empty');
    setNewTemplate(fallback);
    setNewName('');
    setCreateOpen(true);
  };

  const handleConfirmCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const tplMeta = TEMPLATE_OPTIONS.find((t) => t.id === newTemplate);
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
                      <div className="pm-card-title">Новый проект (План)</div>
                      <div className="pm-card-meta">Пустой 2D-план или условное здание</div>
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

              {!loading && filteredProjects.length === 0 && (
                <div className="pm-empty-state">
                  <p>В этом разделе пока нет проектов.</p>
                  <button type="button" className="pm-btn primary" onClick={() => handleStartCreate()}>
                    <Plus size={14} />
                    Создать проект
                  </button>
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
