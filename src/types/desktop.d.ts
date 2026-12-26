export interface AppDesktopInfo {
  version: string;
  shellVersion?: number;
  isDesktop: boolean;
  isPortable: boolean;
  repoUrl: string;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'available' | 'no-releases' | 'error';
  currentVersion: string;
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
}

export interface RackForgeDesktopBridge {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppDesktopInfo>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadAndInstall: (
    payload: UpdateInstallPayload
  ) => Promise<{ ok: boolean; hotApplied?: boolean; needFullExe?: boolean; message: string }>;
  openReleasesPage: (url?: string) => Promise<void>;
  readViewerTemplate?: () => Promise<string | null>;
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void;
}

declare global {
  interface Window {
    rackforgeDesktop?: RackForgeDesktopBridge;
  }
}
