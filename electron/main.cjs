const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const https = require('node:https');
const { spawn, execFile } = require('node:child_process');

// Prefer discrete high-performance GPU for smooth 3D WebGL rendering on 47U+ racks
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('enable-gpu-rasterization');

const GITHUB_OWNER = 'FS-Forge';
const GITHUB_REPO = 'RackForge3D';
const RELEASES_LIST_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=15`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const HOT_ASSET_NAME = 'RackForge3D-app-dist.zip';
const SHELL_VERSION = 2;

let mainWindow = null;

function parseSemver(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const [core, ...preParts] = cleaned.split('-');
  const parts = core.split('.').map((n) => parseInt(n, 10) || 0);
  return {
    major: parts[0] || 0,
    minor: parts[1] || 0,
    patch: parts[2] || 0,
    pre: preParts.join('-').toLowerCase(),
  };
}

function compareSemver(a, b) {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  for (const key of ['major', 'minor', 'patch']) {
    if (va[key] > vb[key]) return 1;
    if (va[key] < vb[key]) return -1;
  }
  // Stable release (empty pre) is ALWAYS newer than prerelease (e.g. 2.0.0 > 2.0.0-alpha)
  if (!va.pre && vb.pre) return 1;
  if (va.pre && !vb.pre) return -1;
  if (va.pre !== vb.pre) return va.pre > vb.pre ? 1 : -1;
  return 0;
}

function getHotUpdatesRoot() {
  return path.join(app.getPath('userData'), 'hot-updates');
}

function getActiveHotUpdate() {
  try {
    const activeFile = path.join(getHotUpdatesRoot(), 'active.json');
    if (!fs.existsSync(activeFile)) return null;
    const data = JSON.parse(fs.readFileSync(activeFile, 'utf8'));
    if (!data?.version || !data?.dir) return null;
    if (data.shellVersion !== SHELL_VERSION) return null;
    // Allow explicit user rollback (allowDowngrade: true) to persist across restarts!
    if (!data.allowDowngrade && compareSemver(data.version, app.getVersion()) <= 0) return null;
    const indexHtml = path.join(data.dir, 'index.html');
    if (!fs.existsSync(indexHtml)) return null;
    return {
      version: String(data.version),
      dir: String(data.dir),
      indexHtml,
      allowDowngrade: Boolean(data.allowDowngrade),
    };
  } catch {
    return null;
  }
}

function getEffectiveVersion() {
  const hot = getActiveHotUpdate();
  return hot ? hot.version : app.getVersion();
}

function extractZipArchive(zipPath, destDir) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    if (process.platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
        ],
        { windowsHide: true },
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
      return;
    }

    // macOS: prefer native `ditto -x -k`, fallback to `unzip` and `python3 -m zipfile`
    if (process.platform === 'darwin') {
      execFile('ditto', ['-x', '-k', zipPath, destDir], (dittoErr) => {
        if (!dittoErr) {
          resolve();
          return;
        }
        execFile('unzip', ['-o', '-q', zipPath, '-d', destDir], (unzipErr) => {
          if (!unzipErr) {
            resolve();
            return;
          }
          execFile('python3', ['-m', 'zipfile', '-e', zipPath, destDir], (pyErr) => {
            if (pyErr) reject(pyErr);
            else resolve();
          });
        });
      });
      return;
    }

    // Linux: use unzip, fallback to python3 -m zipfile
    execFile('unzip', ['-o', '-q', zipPath, '-d', destDir], (err) => {
      if (!err) {
        resolve();
        return;
      }
      execFile('python3', ['-m', 'zipfile', '-e', zipPath, destDir], (pyErr) => {
        if (pyErr) reject(pyErr);
        else resolve();
      });
    });
  });
}

function fetchJson(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `RackForge3D/${getEffectiveVersion()}`,
          Accept: 'application/vnd.github+json',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          fetchJson(res.headers.location, maxRedirects - 1).then(resolve, reject);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode || 0, body });
        });
      }
    );
    req.setTimeout(15000, () => {
      req.destroy(new Error('Превышено время ожидания ответа от GitHub'));
    });
    req.on('error', reject);
  });
}

function downloadFile(url, destPath, onProgress, maxRedirects = 6) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `RackForge3D/${getEffectiveVersion()}`,
          Accept: 'application/octet-stream',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          downloadFile(res.headers.location, destPath, onProgress, maxRedirects - 1).then(
            resolve,
            reject
          );
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Ошибка загрузки файла обновления (HTTP ${res.statusCode})`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let downloadedBytes = 0;
        const fileStream = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          const percent =
            totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          onProgress({ percent, downloadedBytes, totalBytes });
        });

        res.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => resolve(destPath));
        });

        fileStream.on('error', (err) => {
          fs.unlink(destPath, () => {});
          reject(err);
        });
      }
    );

    req.setTimeout(30000, () => {
      req.destroy(new Error('Превышено время ожидания загрузки обновления'));
    });
    req.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

function pickBestBinaryAsset(assets, isPortable) {
  if (!Array.isArray(assets)) return null;

  if (process.platform === 'darwin') {
    const preferredArch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const dmgAssets = assets.filter(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.dmg')
    );
    if (dmgAssets.length > 0) {
      return (
        dmgAssets.find((a) => a.name.toLowerCase().includes(preferredArch)) ||
        dmgAssets[0]
      );
    }
    // Fallback to portable macOS .zip built on Linux runner (arm64 / x64)
    const macZipAssets = assets.filter(
      (a) =>
        typeof a?.name === 'string' &&
        a.name.toLowerCase().includes('macos') &&
        a.name.toLowerCase().endsWith('.zip')
    );
    if (macZipAssets.length === 0) return null;
    return (
      macZipAssets.find((a) => a.name.toLowerCase().includes(preferredArch)) ||
      macZipAssets[0]
    );
  }

  if (process.platform === 'linux') {
    const appImage = assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.appimage')
    );
    const deb = assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.deb')
    );
    return process.env.APPIMAGE ? appImage || deb || null : deb || appImage || null;
  }

  const exeAssets = assets.filter(
    (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe')
  );
  if (exeAssets.length === 0) return null;

  if (isPortable) {
    const portable = exeAssets.find((a) => a.name.toLowerCase().includes('portable'));
    if (portable) return portable;
  } else {
    const setup = exeAssets.find(
      (a) =>
        a.name.toLowerCase().includes('setup') || a.name.toLowerCase().includes('installer')
    );
    if (setup) return setup;
  }
  return exeAssets[0];
}

function pickHotBundleAsset(assets) {
  if (!Array.isArray(assets)) return null;
  return (
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        (a.name.toLowerCase() === HOT_ASSET_NAME.toLowerCase() ||
          a.name.toLowerCase().endsWith('app-dist.zip'))
    ) || null
  );
}

function loadAppEntry(win) {
  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
    return;
  }
  const hot = getActiveHotUpdate();
  if (hot) {
    win.setTitle(`RackForge 3D v${hot.version}`);
    win.loadFile(hot.indexHtml);
    return;
  }
  win.setTitle(`RackForge 3D v${app.getVersion()}`);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function createWindow() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const iconPath = path.join(__dirname, '..', 'build', iconFile);

  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: `RackForge 3D v${getEffectiveVersion()}`,
    backgroundColor: '#14181f',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === 'darwin') {
    const macMenu = Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about', label: 'О программе RackForge 3D' },
          { type: 'separator' },
          { role: 'hide', label: 'Скрыть' },
          { role: 'hideOthers', label: 'Скрыть остальные' },
          { role: 'unhide', label: 'Показать все' },
          { type: 'separator' },
          { role: 'quit', label: 'Выход' },
        ],
      },
      {
        label: 'Правка',
        submenu: [
          { role: 'undo', label: 'Отменить' },
          { role: 'redo', label: 'Повторить' },
          { type: 'separator' },
          { role: 'cut', label: 'Вырезать' },
          { role: 'copy', label: 'Копировать' },
          { role: 'paste', label: 'Вставить' },
          { role: 'selectAll', label: 'Выделить всё' },
        ],
      },
      {
        label: 'Окно',
        submenu: [
          { role: 'minimize', label: 'Свернуть' },
          { role: 'zoom', label: 'На весь экран' },
          { role: 'close', label: 'Закрыть окно' },
        ],
      },
    ]);
    Menu.setApplicationMenu(macMenu);
  } else {
    Menu.setApplicationMenu(null);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1120,
          height: 820,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  loadAppEntry(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// === IPC: App info & Hot / Full GitHub Releases updater ===
ipcMain.handle('app:get-info', () => ({
  version: getEffectiveVersion(),
  shellVersion: SHELL_VERSION,
  isDesktop: true,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  repoUrl: RELEASES_PAGE_URL,
}));

ipcMain.handle('updater:check', async (_event, opts) => {
  const currentVersion = getEffectiveVersion();
  const bundledVersion = app.getVersion();
  const isHotOverride = Boolean(getActiveHotUpdate());
  const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  const includePrerelease =
    typeof opts?.includePrerelease === 'boolean'
      ? opts.includePrerelease
      : currentVersion.includes('-');

  try {
    const { statusCode, body } = await fetchJson(RELEASES_LIST_API_URL);

    if (statusCode === 404) {
      return {
        status: 'no-releases',
        currentVersion,
        bundledVersion,
        isHotOverride,
        releaseUrl: RELEASES_PAGE_URL,
        message: `Текущая версия v${currentVersion}. На GitHub пока нет опубликованных релизов.`,
      };
    }

    if (statusCode !== 200) {
      return {
        status: 'error',
        currentVersion,
        bundledVersion,
        isHotOverride,
        releaseUrl: RELEASES_PAGE_URL,
        message: `Не удалось проверить обновления (GitHub HTTP ${statusCode}).`,
      };
    }

    const allReleases = JSON.parse(body);
    const validReleases = Array.isArray(allReleases)
      ? allReleases.filter((r) => r && !r.draft && typeof r.tag_name === 'string')
      : [];

    if (validReleases.length === 0) {
      return {
        status: 'no-releases',
        currentVersion,
        bundledVersion,
        isHotOverride,
        releaseUrl: RELEASES_PAGE_URL,
        message: `Текущая версия v${currentVersion}. На GitHub пока нет опубликованных релизов.`,
      };
    }

    const tagVer = (r) => String(r.tag_name || '').trim().replace(/^v/i, '');
    const isStableRel = (r) => !r.prerelease && !tagVer(r).includes('-');

    const sortedAll = [...validReleases].sort((a, b) => compareSemver(tagVer(b), tagVer(a)));
    const stableList = sortedAll.filter(isStableRel);
    const latestStable = stableList[0] || null;
    const candidate = includePrerelease ? sortedAll[0] : latestStable || sortedAll[0];

    const latestVersion = tagVer(candidate) || currentVersion;
    const hotAsset = pickHotBundleAsset(candidate.assets);
    const exeAsset = pickBestBinaryAsset(candidate.assets, isPortable);
    const preferredAsset = hotAsset || exeAsset;
    const updateKind = hotAsset ? 'hot' : 'exe';

    // Build stable rollback descriptor whenever running a prerelease (e.g. 2.0.0-alpha) and a stable release (e.g. 1.3.0) exists
    let stableRollback = null;
    if (currentVersion.includes('-') && latestStable) {
      const stableVer = tagVer(latestStable);
      if (compareSemver(stableVer, currentVersion) < 0) {
        const stHot = pickHotBundleAsset(latestStable.assets);
        const stExe = pickBestBinaryAsset(latestStable.assets, isPortable);
        const stPref = stHot || stExe;
        if (stPref?.browser_download_url) {
          stableRollback = {
            version: stableVer,
            releaseName: latestStable.name || `RackForge 3D v${stableVer}`,
            releaseUrl: latestStable.html_url || RELEASES_PAGE_URL,
            updateKind: stHot ? 'hot' : 'exe',
            assetName: stPref.name || null,
            assetUrl: stPref.browser_download_url || null,
            assetSize: stPref.size || 0,
            fallbackExeName: stExe?.name || null,
            fallbackExeUrl: stExe?.browser_download_url || null,
          };
        }
      }
    }

    if (compareSemver(latestVersion, currentVersion) > 0) {
      return {
        status: 'available',
        currentVersion,
        bundledVersion,
        isHotOverride,
        latestVersion,
        updateKind,
        releaseName: candidate.name || `RackForge 3D v${latestVersion}`,
        releaseNotes: String(candidate.body || '').trim(),
        releaseUrl: candidate.html_url || RELEASES_PAGE_URL,
        assetName: preferredAsset?.name || null,
        assetUrl: preferredAsset?.browser_download_url || null,
        assetSize: preferredAsset?.size || 0,
        fallbackExeName: exeAsset?.name || null,
        fallbackExeUrl: exeAsset?.browser_download_url || null,
        stableRollback,
        message:
          updateKind === 'hot'
            ? `Доступно быстрое обновление v${latestVersion} (без переустановки приложения).`
            : `Доступна новая версия v${latestVersion} (установлена v${currentVersion}).`,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion,
      bundledVersion,
      isHotOverride,
      latestVersion,
      releaseName: candidate.name || `RackForge 3D v${latestVersion}`,
      releaseNotes: String(candidate.body || '').trim(),
      releaseUrl: candidate.html_url || RELEASES_PAGE_URL,
      stableRollback,
      message: stableRollback
        ? `Установлена тестовая версия v${currentVersion}. При необходимости можно откатиться на стабильную v${stableRollback.version}.`
        : `Установлена актуальная версия v${currentVersion}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      bundledVersion,
      isHotOverride,
      releaseUrl: RELEASES_PAGE_URL,
      message: `Ошибка сети при проверке обновлений: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
});

ipcMain.handle('updater:download-and-install', async (_event, payload) => {
  const {
    assetUrl,
    assetName,
    updateKind,
    latestVersion,
    fallbackExeUrl,
    fallbackExeName,
    allowDowngrade,
  } = payload || {};
  if (!assetUrl || !assetName) {
    return { ok: false, message: 'В релизе не найден файл обновления.' };
  }

  try {
    const updateDir = path.join(os.tmpdir(), 'RackForge3D-Update');
    fs.mkdirSync(updateDir, { recursive: true });
    const safeName = path.basename(assetName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const targetFile = path.join(updateDir, safeName);

    await downloadFile(assetUrl, targetFile, (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:progress', progress);
      }
    });

    // === FAST HOT-UPDATE (dist.zip ~500 KB, no reinstall!) ===
    if (updateKind === 'hot' && safeName.toLowerCase().endsWith('.zip')) {
      const verFolder = `v${String(latestVersion || Date.now()).replace(/[^0-9A-Za-z._-]/g, '')}`;
      const hotRoot = getHotUpdatesRoot();
      const extractDir = path.join(hotRoot, verFolder);

      if (fs.existsSync(extractDir)) {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
      await extractZipArchive(targetFile, extractDir);
      fs.unlink(targetFile, () => {});

      const newIndex = path.join(extractDir, 'index.html');
      if (!fs.existsSync(newIndex)) {
        throw new Error('Архив обновления повреждён (отсутствует index.html).');
      }

      // Check whether the new release requires a newer Electron shell binary
      const manifestPath = path.join(extractDir, 'hot-manifest.json');
      let manifestShell = SHELL_VERSION;
      let resolvedVer = String(latestVersion || getEffectiveVersion());
      if (fs.existsSync(manifestPath)) {
        try {
          const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (typeof m.shellVersion === 'number') manifestShell = m.shellVersion;
          if (m.version) resolvedVer = String(m.version);
        } catch {
          // ignore
        }
      }

      if (manifestShell > SHELL_VERSION && fallbackExeUrl && fallbackExeName) {
        fs.rmSync(extractDir, { recursive: true, force: true });
        return {
          ok: false,
          needFullExe: true,
          message:
            'Для этой версии обновилась оболочка приложения — требуется установка полного пакета с GitHub Releases.',
        };
      }

      fs.writeFileSync(
        path.join(hotRoot, 'active.json'),
        JSON.stringify(
          {
            version: resolvedVer,
            shellVersion: SHELL_VERSION,
            dir: extractDir,
            allowDowngrade: Boolean(allowDowngrade),
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );

      // Clean up older cached versions
      for (const entry of fs.readdirSync(hotRoot, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name !== verFolder) {
          fs.rmSync(path.join(hotRoot, entry.name), { recursive: true, force: true });
        }
      }

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(`RackForge 3D v${resolvedVer}`);
        await mainWindow.loadFile(newIndex);
      }

      return { ok: true, hotApplied: true, message: `Обновлено до v${resolvedVer}!` };
    }

    // === FULL BINARY FALLBACK ===
    if (process.platform !== 'win32') {
      if (safeName.toLowerCase().endsWith('.appimage')) {
        try {
          fs.chmodSync(targetFile, 0o755);
        } catch {
          // ignore
        }
      }
      shell.showItemInFolder(targetFile);
      return {
        ok: true,
        message: `Файл обновления скачан: ${targetFile}. Откройте его для завершения обновления.`,
      };
    }

    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
    const isDownloadedPortable = safeName.toLowerCase().includes('portable');

    if (portableExe && isDownloadedPortable && fs.existsSync(portableExe)) {
      const batPath = path.join(updateDir, 'apply-update.bat');
      const batContent = [
        '@echo off',
        'chcp 65001 >nul',
        'timeout /t 2 /nobreak >nul',
        `copy /y "${targetFile}" "${portableExe}" >nul`,
        'if errorlevel 1 (',
        `  start "" "${targetFile}"`,
        ') else (',
        `  start "" "${portableExe}"`,
        `  del /q "${targetFile}" >nul 2>&1`,
        ')',
        'del /q "%~f0" >nul 2>&1',
      ].join('\r\n');
      fs.writeFileSync(batPath, batContent, 'utf8');

      spawn('cmd.exe', ['/c', batPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } else {
      // Launch Setup silently (/S) without wizard windows
      spawn(targetFile, ['/S'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    }

    setTimeout(() => {
      app.quit();
    }, 350);

    return { ok: true, message: 'Обновление загружено. Выполняется тихая установка...' };
  } catch (err) {
    return {
      ok: false,
      message: `Ошибка загрузки обновления: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
});

ipcMain.handle('updater:reset-to-bundled', async () => {
  try {
    const activeFile = path.join(getHotUpdatesRoot(), 'active.json');
    if (fs.existsSync(activeFile)) {
      fs.unlinkSync(activeFile);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const bundledVer = app.getVersion();
      mainWindow.setTitle(`RackForge 3D v${bundledVer}`);
      await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    }
    return { ok: true, message: `Возвращена встроенная версия v${app.getVersion()}` };
  } catch (err) {
    return {
      ok: false,
      message: `Не удалось вернуть встроенную версию: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
});

ipcMain.handle('updater:open-releases', async (_event, url) => {
  await shell.openExternal(url || RELEASES_PAGE_URL);
});

ipcMain.handle('export:get-viewer-template', async () => {
  const hot = getActiveHotUpdate();
  const candidates = [
    hot ? path.join(hot.dir, 'viewer-template.html') : null,
    path.join(__dirname, '..', 'dist', 'viewer-template.html'),
    path.join(__dirname, '..', 'public', 'viewer-template.html'),
  ].filter(Boolean);

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  }
  return null;
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
