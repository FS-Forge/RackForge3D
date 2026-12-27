export interface AppDesktopInfo {
  version: string;
  shellVersion?: number;
  isDesktop: boolean;
  isPortable: boolean;
  repoUrl: string;
}

export interface StableRollbackInfo {
  version: string;
  releaseName?: string;
  releaseUrl: string;
  updateKind: 'hot' | 'exe';
  assetName?: string | null;
  assetUrl?: string | null;
  assetSize?: number;
  fallbackExeName?: string | null;
  fallbackExeUrl?: string | null;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'available' | 'no-releases' | 'error';
  currentVersion: string;
  bundledVersion?: string;
  isHotOverride?: boolean;
  latestVersion?: string;
  updateKind?: 'hot' | 'exe';
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  assetName?: string | null;
  assetUrl?: string | null;
  assetSize?: number;
  fallbackExeName?: string | null;
  fallbackExeUrl?: string | null;
  stableRollback?: StableRollbackInfo | null;
  message: string;
}

export interface UpdateProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface UpdateInstallPayload {
  assetUrl: string;
  assetName: string;
  updateKind?: 'hot' | 'exe';
  latestVersion?: string;
  fallbackExeUrl?: string | null;
  fallbackExeName?: string | null;
  allowDowngrade?: boolean;
}

export interface RackForgeDesktopBridge {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppDesktopInfo>;
  checkForUpdates: (opts?: { includePrerelease?: boolean }) => Promise<UpdateCheckResult>;
  downloadAndInstall: (
    payload: UpdateInstallPayload
  ) => Promise<{ ok: boolean; hotApplied?: boolean; needFullExe?: boolean; message: string }>;
  resetToBundled?: () => Promise<{ ok: boolean; message: string }>;
  openReleasesPage: (url?: string) => Promise<void>;
  readViewerTemplate?: () => Promise<string | null>;
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void;
}

declare global {
  interface Window {
    rackforgeDesktop?: RackForgeDesktopBridge;
  }
}
