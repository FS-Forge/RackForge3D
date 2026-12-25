export interface AppDesktopInfo {
  version: string;
  isDesktop: boolean;
  isPortable: boolean;
  repoUrl: string;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'available' | 'no-releases' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  assetName?: string | null;
  assetUrl?: string | null;
  assetSize?: number;
  message: string;
}

export interface UpdateProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface RackForgeDesktopBridge {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppDesktopInfo>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadAndInstall: (
    assetUrl: string,
    assetName: string
  ) => Promise<{ ok: boolean; message: string }>;
  openReleasesPage: (url?: string) => Promise<void>;
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void;
}

declare global {
  interface Window {
    rackforgeDesktop?: RackForgeDesktopBridge;
  }
}
