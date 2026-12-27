import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  X,
  AlertTriangle,
  History,
} from 'lucide-react';
import { APP_CHANGELOG } from '../data/changelog';
import type { UpdateCheckResult, UpdateProgress } from '../types/desktop';

const FALLBACK_VERSION = '2.0.0-alpha';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/FS-Forge/RackForge3D/releases/latest';
const GITHUB_RELEASES_PAGE = 'https://github.com/FS-Forge/RackForge3D/releases';

function parseSemver(raw: string): { major: number; minor: number; patch: number; pre: string } {
  const cleaned = raw.trim().replace(/^v/i, '');
  const [core, ...preParts] = cleaned.split('-');
  const parts = core.split('.').map((n) => parseInt(n, 10) || 0);
  return {
    major: parts[0] || 0,
    minor: parts[1] || 0,
    patch: parts[2] || 0,
    pre: preParts.join('-').toLowerCase(),
  };
}

function compareSemver(a: string, b: string): number {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (va[key] > vb[key]) return 1;
    if (va[key] < vb[key]) return -1;
  }
  if (!va.pre && vb.pre) return 1;
  if (va.pre && !vb.pre) return -1;
  if (va.pre !== vb.pre) return va.pre > vb.pre ? 1 : -1;
  return 0;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} МБ` : `${Math.round(bytes / 1024)} КБ`;
}

export async function checkUpdatesUnified(): Promise<UpdateCheckResult> {
  if (window.rackforgeDesktop) {
    return window.rackforgeDesktop.checkForUpdates();
  }

  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) {
      return {
        status: 'no-releases',
        currentVersion: FALLBACK_VERSION,
        releaseUrl: GITHUB_RELEASES_PAGE,
        message: `Текущая версия v${FALLBACK_VERSION}. На GitHub пока нет опубликованных релизов.`,
      };
    }
    if (!res.ok) {
      return {
        status: 'error',
        currentVersion: FALLBACK_VERSION,
        releaseUrl: GITHUB_RELEASES_PAGE,
        message: `Ошибка проверки обновлений (HTTP ${res.status}).`,
      };
    }
    const data = await res.json();
    const latestVersion = String(data.tag_name || '').replace(/^v/i, '') || FALLBACK_VERSION;
    const exeAsset = Array.isArray(data.assets)
      ? data.assets.find(
          (a: { name?: string }) =>
            typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe')
        )
      : null;

    if (compareSemver(latestVersion, FALLBACK_VERSION) > 0) {
      return {
        status: 'available',
        currentVersion: FALLBACK_VERSION,
        latestVersion,
        releaseName: data.name || `RackForge 3D v${latestVersion}`,
        releaseNotes: String(data.body || '').trim(),
        releaseUrl: data.html_url || GITHUB_RELEASES_PAGE,
        assetName: exeAsset?.name || null,
        assetUrl: exeAsset?.browser_download_url || null,
        assetSize: exeAsset?.size || 0,
        message: `Доступна новая версия v${latestVersion} (текущая v${FALLBACK_VERSION}).`,
      };
    }

    const isPrerelease = FALLBACK_VERSION.includes('-');
    const canRollback =
      isPrerelease && compareSemver(latestVersion, FALLBACK_VERSION) < 0 && Boolean(exeAsset?.browser_download_url);

    return {
      status: 'up-to-date',
      currentVersion: FALLBACK_VERSION,
      latestVersion,
      releaseName: data.name || `RackForge 3D v${latestVersion}`,
      releaseNotes: String(data.body || '').trim(),
      releaseUrl: data.html_url || GITHUB_RELEASES_PAGE,
      stableRollback: canRollback
        ? {
            version: latestVersion,
            releaseName: data.name || `RackForge 3D v${latestVersion}`,
            releaseUrl: data.html_url || GITHUB_RELEASES_PAGE,
            updateKind: 'exe',
            assetName: exeAsset?.name || null,
            assetUrl: exeAsset?.browser_download_url || null,
            assetSize: exeAsset?.size || 0,
          }
        : null,
      message: canRollback
        ? `Установлена тестовая версия v${FALLBACK_VERSION}. При необходимости можно откатиться на стабильную v${latestVersion}.`
        : `Установлена актуальная версия v${FALLBACK_VERSION}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion: FALLBACK_VERSION,
      releaseUrl: GITHUB_RELEASES_PAGE,
      message: `Не удалось подключиться к GitHub: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
  initialResult: UpdateCheckResult | null;
  onResultChange: (res: UpdateCheckResult) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  onClose,
  initialResult,
  onResultChange,
}) => {
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialResult);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const isDesktop = Boolean(window.rackforgeDesktop?.isDesktop);
  const currentVersion = result?.currentVersion || FALLBACK_VERSION;

  useEffect(() => {
    if (!window.rackforgeDesktop) return;
    return window.rackforgeDesktop.onUpdateProgress((p) => {
      setProgress(p);
    });
  }, []);

  const runCheck = async () => {
    setChecking(true);
    setInstallError(null);
    const res = await checkUpdatesUnified();
    setResult(res);
    onResultChange(res);
    setChecking(false);
  };

  useEffect(() => {
    if (open) {
      runCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleInstall = async () => {
    if (!result?.assetUrl || !result?.assetName) return;
    if (!window.rackforgeDesktop) {
      window.open(result.assetUrl, '_blank', 'noopener');
      return;
    }
    setDownloading(true);
    setInstallError(null);
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: result.assetSize || 0 });
    const res = await window.rackforgeDesktop.downloadAndInstall({
      assetUrl: result.assetUrl,
      assetName: result.assetName,
      updateKind: result.updateKind,
      latestVersion: result.latestVersion,
      fallbackExeUrl: result.fallbackExeUrl,
      fallbackExeName: result.fallbackExeName,
    });
    if (!res.ok) {
      setDownloading(false);
      setInstallError(res.message);
    }
  };

  const handleRollbackToStable = async () => {
    const rb = result?.stableRollback;
    if (!rb?.assetUrl || !rb?.assetName) return;
    if (!window.rackforgeDesktop) {
      window.open(rb.assetUrl, '_blank', 'noopener');
      return;
    }
    setDownloading(true);
    setInstallError(null);
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: rb.assetSize || 0 });
    const res = await window.rackforgeDesktop.downloadAndInstall({
      assetUrl: rb.assetUrl,
      assetName: rb.assetName,
      updateKind: rb.updateKind,
      latestVersion: rb.version,
      fallbackExeUrl: rb.fallbackExeUrl,
      fallbackExeName: rb.fallbackExeName,
      allowDowngrade: true,
    });
    if (!res.ok) {
      setDownloading(false);
      setInstallError(res.message);
    }
  };

  const handleResetToBundled = async () => {
    if (!window.rackforgeDesktop?.resetToBundled) return;
    setDownloading(true);
    setInstallError(null);
    const res = await window.rackforgeDesktop.resetToBundled();
    if (!res.ok) {
      setDownloading(false);
      setInstallError(res.message);
    }
  };

  const handleOpenReleases = () => {
    const url = result?.releaseUrl || GITHUB_RELEASES_PAGE;
    if (window.rackforgeDesktop) {
      window.rackforgeDesktop.openReleasesPage(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  };

  return (
    <div
      className="update-modal-backdrop"
      onClick={() => {
        if (!downloading) onClose();
      }}
    >
      <div className="update-modal update-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-header">
          <div className="update-modal-title">
            <RefreshCw size={16} className={checking ? 'spin-icon' : ''} />
            <span>Обновление RackForge 3D</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={downloading}
            onClick={onClose}
            title="Закрыть"
          >
            <X size={15} />
          </button>
        </div>

        <div className="update-modal-body">
          <div className="update-meta-row">
            <span>Текущая версия:</span>
            <strong>v{currentVersion}</strong>
            <span className="update-env-tag">{isDesktop ? 'Desktop EXE' : 'Web'}</span>
          </div>

          {checking ? (
            <div className="update-status-box info">
              <RefreshCw size={15} className="spin-icon" />
              <span>Проверяю наличие новых версий на GitHub (FS-Forge/RackForge3D)...</span>
            </div>
          ) : result ? (
            <>
              <div
                className={`update-status-box ${
                  result.status === 'available'
                    ? 'available'
                    : result.status === 'error'
                      ? 'error'
                      : 'ok'
                }`}
              >
                {result.status === 'error' ? (
                  <AlertTriangle size={16} />
                ) : (
                  <CheckCircle2 size={16} />
                )}
                <span>{result.message}</span>
              </div>

              {result.status === 'available' && (
                <div className="update-release-card highlight">
                  <div className="update-release-head">
                    <strong>
                      Что нового в {result.releaseName || `v${result.latestVersion}`}
                    </strong>
                    {result.assetSize ? (
                      <span className="mono-badge">{formatBytes(result.assetSize)}</span>
                    ) : null}
                  </div>
                  {result.releaseNotes ? (
                    <pre className="update-release-notes">{result.releaseNotes}</pre>
                  ) : null}
                </div>
              )}

              {result.stableRollback && (
                <div
                  className="update-release-card"
                  style={{
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    background: 'rgba(245, 158, 11, 0.08)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <strong style={{ fontSize: 12.5 }}>
                      Откат на стабильный релиз v{result.stableRollback.version}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {isDesktop && result.stableRollback.updateKind === 'hot'
                        ? 'Быстрый откат за 2 секунды без переустановки EXE (все сохранённые проекты стоек остаются).'
                        : 'Скачать стабильную сборку до экспериментальных изменений 2.0-alpha.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tool-btn"
                    style={{
                      borderColor: '#f59e0b',
                      color: '#f59e0b',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                    disabled={downloading}
                    onClick={handleRollbackToStable}
                  >
                    <RotateCcw size={13} />
                    Откатить до v{result.stableRollback.version}
                  </button>
                </div>
              )}

              {isDesktop &&
                result.isHotOverride &&
                result.bundledVersion &&
                result.bundledVersion !== currentVersion && (
                  <div
                    className="update-release-card"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      Активна подгруженная версия v{currentVersion}. Встроенная в EXE версия: v
                      {result.bundledVersion}.
                    </span>
                    <button
                      type="button"
                      className="tool-btn"
                      disabled={downloading}
                      onClick={handleResetToBundled}
                    >
                      <RotateCcw size={13} />
                      Вернуть v{result.bundledVersion}
                    </button>
                  </div>
                )}
            </>
          ) : null}

          {downloading && progress && (
            <div className="update-progress-wrap">
              <div className="update-progress-bar">
                <div
                  className="update-progress-fill"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
              <div className="update-progress-label">
                <span>Загрузка обновления...</span>
                <strong>
                  {progress.percent}%
                  {progress.totalBytes > 0
                    ? ` (${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)})`
                    : ''}
                </strong>
              </div>
            </div>
          )}

          {installError && (
            <div className="update-status-box error">
              <AlertTriangle size={15} />
              <span>{installError}</span>
            </div>
          )}

          {/* Persistent Changelog — always visible even after updating to the latest version */}
          <div className="changelog-section">
            <div className="changelog-section-head">
              <History size={14} />
              <span>История изменений версий</span>
            </div>
            <div className="changelog-scroll">
              {APP_CHANGELOG.map((entry) => {
                const isCurrent = entry.version === currentVersion;
                return (
                  <div
                    key={entry.version}
                    className={`changelog-entry ${isCurrent ? 'current' : ''}`}
                  >
                    <div className="changelog-entry-head">
                      <div className="changelog-ver-group">
                        <strong>v{entry.version}</strong>
                        {isCurrent && <span className="changelog-current-tag">Установлена</span>}
                      </div>
                      <span className="changelog-date">{entry.date}</span>
                    </div>
                    <div className="changelog-entry-title">{entry.title}</div>
                    <ul className="changelog-list">
                      {entry.items.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="update-modal-footer">
          <button
            type="button"
            className="tool-btn"
            onClick={handleOpenReleases}
            disabled={downloading}
          >
            <ExternalLink size={14} />
            GitHub Releases
          </button>

          <div className="update-modal-actions">
            <button
              type="button"
              className="tool-btn"
              onClick={runCheck}
              disabled={checking || downloading}
            >
              <RefreshCw size={14} className={checking ? 'spin-icon' : ''} />
              Проверить снова
            </button>

            {result?.status === 'available' && result.assetUrl && (
              <button
                type="button"
                className="tool-btn primary"
                onClick={handleInstall}
                disabled={downloading}
              >
                <Download size={14} />
                {isDesktop
                  ? result.updateKind === 'hot'
                    ? 'Быстро обновить (без переустановки)'
                    : 'Скачать и тихо установить'
                  : 'Скачать EXE'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
