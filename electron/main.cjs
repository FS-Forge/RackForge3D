const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const https = require('node:https');
const { spawn } = require('node:child_process');

const GITHUB_OWNER = 'FS-Forge';
const GITHUB_REPO = 'RackForge3D';
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

let mainWindow = null;

function parseSemver(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a, b) {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

function fetchJson(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `RackForge3D/${app.getVersion()}`,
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
          'User-Agent': `RackForge3D/${app.getVersion()}`,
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

function pickBestExeAsset(assets, isPortable) {
  if (!Array.isArray(assets)) return null;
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

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');

  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: `RackForge 3D v${app.getVersion()}`,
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

  Menu.setApplicationMenu(null);

  // Allow blank print windows for GOST PDF export; route external links to default OS browser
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

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// === IPC: App info & GitHub Releases updater ===
ipcMain.handle('app:get-info', () => ({
  version: app.getVersion(),
  isDesktop: true,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  repoUrl: RELEASES_PAGE_URL,
}));

ipcMain.handle('updater:check', async () => {
  const currentVersion = app.getVersion();
  const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);

  try {
    const { statusCode, body } = await fetchJson(RELEASES_API_URL);

    if (statusCode === 404) {
      return {
        status: 'no-releases',
        currentVersion,
        releaseUrl: RELEASES_PAGE_URL,
        message: `Текущая версия v${currentVersion}. На GitHub пока нет опубликованных релизов.`,
      };
    }

    if (statusCode !== 200) {
      return {
        status: 'error',
        currentVersion,
        releaseUrl: RELEASES_PAGE_URL,
        message: `Не удалось проверить обновления (GitHub HTTP ${statusCode}).`,
      };
    }

    const release = JSON.parse(body);
    const latestTag = String(release.tag_name || '').trim();
    const latestVersion = latestTag.replace(/^v/i, '') || currentVersion;
    const asset = pickBestExeAsset(release.assets, isPortable);

    if (compareSemver(latestVersion, currentVersion) > 0) {
      return {
        status: 'available',
        currentVersion,
        latestVersion,
        releaseName: release.name || `RackForge 3D v${latestVersion}`,
        releaseNotes: String(release.body || '').trim(),
        releaseUrl: release.html_url || RELEASES_PAGE_URL,
        assetName: asset?.name || null,
        assetUrl: asset?.browser_download_url || null,
        assetSize: asset?.size || 0,
        message: `Доступна новая версия v${latestVersion} (установлена v${currentVersion}).`,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion,
      releaseUrl: release.html_url || RELEASES_PAGE_URL,
      message: `Установлена актуальная версия v${currentVersion}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      releaseUrl: RELEASES_PAGE_URL,
      message: `Ошибка сети при проверке обновлений: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
});

ipcMain.handle('updater:download-and-install', async (_event, payload) => {
  const { assetUrl, assetName } = payload || {};
  if (!assetUrl || !assetName) {
    return { ok: false, message: 'В релизе не найден файл .exe для скачивания.' };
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

    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
    const isDownloadedPortable = safeName.toLowerCase().includes('portable');

    if (portableExe && isDownloadedPortable && fs.existsSync(portableExe)) {
      // Self-replace portable EXE cleanly after current process exits and relaunch updated version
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
      // Launch downloaded installer or new EXE directly
      spawn(targetFile, [], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    }

    setTimeout(() => {
      app.quit();
    }, 350);

    return { ok: true, message: 'Обновление загружено. Запускается установка...' };
  } catch (err) {
    return {
      ok: false,
      message: `Ошибка загрузки обновления: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
});

ipcMain.handle('updater:open-releases', async (_event, url) => {
  await shell.openExternal(url || RELEASES_PAGE_URL);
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
