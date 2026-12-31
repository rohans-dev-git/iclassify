import { app, BrowserWindow, clipboard, ipcMain, Menu, net, protocol, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { MetadataSearchQuery } from '../src/shared/types';
import { AdsService } from './services/adsService';
import { FileSystemService } from './services/fileSystemService';
import { MetadataService } from './services/metadataService';
import { createMetadataStore, type IMetadataStore } from './services/metadataStore';
import { SidecarService } from './services/sidecarService';
import { normalizeWindowsPath, resolveLaunchDirectoryArg } from './services/pathUtils';

// Low-RAM Chromium / V8 runtime switches
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256 --optimize-for-size');
app.commandLine.appendSwitch('renderer-process-limit', '1');
app.commandLine.appendSwitch(
  'disable-features',
  'SpareRendererForSitePerProcess,Translate,BackForwardCache,MediaRouter,AudioServiceOutOfProcess'
);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'iclassify-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let metadataStore: IMetadataStore | null = null;
let activeWatcher: fs.FSWatcher | null = null;
let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function stopActiveWatcher(): void {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
    watchDebounceTimer = null;
  }
  if (activeWatcher) {
    try {
      activeWatcher.close();
    } catch {
      // ignore close errors
    }
    activeWatcher = null;
  }
}

function startWatchingDirectory(dirPath: string): void {
  stopActiveWatcher();
  const normDir = normalizeWindowsPath(dirPath);
  if (!normDir) return;

  try {
    activeWatcher = fs.watch(normDir, { persistent: false }, () => {
      if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
      watchDebounceTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('fs:directory-changed', normDir);
        }
      }, 250);
    });
    activeWatcher.on('error', () => {
      stopActiveWatcher();
    });
  } catch {
    // Watching may fail on certain virtual/disconnected paths; fail silently.
  }
}

function registerCustomProtocol(): void {
  protocol.handle('iclassify-file', async (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = url.searchParams.get('path');
      if (!rawPath) {
        return new Response('Missing path parameter', { status: 400 });
      }
      const normPath = normalizeWindowsPath(rawPath);
      if (!normPath) {
        return new Response('Invalid path parameter', { status: 400 });
      }

      const stat = await fs.promises.stat(normPath);
      if (!stat.isFile()) {
        return new Response('Not a regular file', { status: 403 });
      }

      return net.fetch(pathToFileURL(normPath).toString());
    } catch {
      return new Response('File not found or inaccessible', { status: 404 });
    }
  });
}

function registerIpcHandlers(
  fsService: FileSystemService,
  metaService: MetadataService,
  userDataDir: string
): void {
  ipcMain.handle('app:get-info', () => ({
    backendName: metaService.backendName,
    adsStreamName: metaService.adsStreamName,
    platform: process.platform,
    userDataDir,
    launchDir,
  }));

  ipcMain.handle('app:get-memory', () => {
    const m = process.memoryUsage();
    return { mainRssBytes: m.rss, mainHeapBytes: m.heapUsed };
  });

  ipcMain.handle('fs:get-quick-access', () => fsService.getQuickAccess());
  ipcMain.handle('fs:get-drives', () => fsService.getDrives());
  ipcMain.handle('fs:list-directory', (_evt, dirPath: string, options?: { showHidden?: boolean }) =>
    fsService.listDirectory(dirPath, options)
  );
  ipcMain.handle('fs:watch-directory', (_evt, dirPath: string) => {
    startWatchingDirectory(dirPath);
  });
  ipcMain.handle('fs:create-folder', (_evt, parentDir: string, name: string) =>
    fsService.createFolder(parentDir, name)
  );
  ipcMain.handle('fs:create-file', (_evt, parentDir: string, name: string) =>
    fsService.createFile(parentDir, name)
  );
  ipcMain.handle('fs:rename-item', (_evt, oldPath: string, newName: string) =>
    fsService.renameItem(oldPath, newName)
  );
  ipcMain.handle('fs:delete-items', (_evt, paths: string[], permanent?: boolean) =>
    fsService.deleteItems(paths, Boolean(permanent))
  );
  ipcMain.handle(
    'fs:copy-or-move',
    (_evt, sourcePaths: string[], targetDir: string, mode: 'copy' | 'move') =>
      fsService.copyOrMoveItems(sourcePaths, targetDir, mode)
  );
  ipcMain.handle('fs:open-item', (_evt, filePath: string) => fsService.openItem(filePath));
  ipcMain.handle('fs:reveal-in-explorer', (_evt, filePath: string) => {
    fsService.revealInExplorer(filePath);
  });
  ipcMain.handle('fs:open-terminal', (_evt, dirPath: string) => fsService.openTerminal(dirPath));
  ipcMain.handle('fs:read-text-preview', (_evt, filePath: string, maxBytes?: number) =>
    fsService.readTextPreview(filePath, maxBytes)
  );
  ipcMain.handle('fs:get-properties', (_evt, filePath: string) =>
    fsService.getProperties(filePath)
  );
  ipcMain.handle('app:copy-text', (_evt, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });

  ipcMain.handle('meta:list-tags', () => metaService.listTags());
  ipcMain.handle(
    'meta:create-tag',
    (_evt, input: { name: string; color: string; description?: string }) =>
      metaService.createTag(input)
  );
  ipcMain.handle(
    'meta:update-tag',
    (_evt, id: string, patch: { name?: string; color?: string; description?: string }) =>
      metaService.updateTag(id, patch)
  );
  ipcMain.handle('meta:delete-tag', (_evt, id: string) => metaService.deleteTag(id));

  ipcMain.handle('meta:get-file-metadata', (_evt, filePath: string) =>
    metaService.getFileMetadata(filePath)
  );
  ipcMain.handle(
    'meta:set-file-metadata',
    (
      _evt,
      filePath: string,
      input: { tagIds: string[]; note: string; customFields: Record<string, string> }
    ) => metaService.setFileMetadata(filePath, input)
  );
  ipcMain.handle(
    'meta:apply-bulk-tags',
    (_evt, filePaths: string[], patch: { addTagIds?: string[]; removeTagIds?: string[] }) =>
      metaService.applyBulkTags(filePaths, patch)
  );
  ipcMain.handle('meta:sync-directory', (_evt, dirPath: string) =>
    metaService.syncDirectoryFromAds(dirPath)
  );
  ipcMain.handle('meta:search', (_evt, query: MetadataSearchQuery) =>
    metaService.searchByMetadata(query)
  );
  ipcMain.handle('meta:prune-missing', () => metaService.pruneMissingFiles());
}

function createWindow(isSmokeTest: boolean): BrowserWindow {
  const iconPath = path.join(__dirname, '../build/icon.ico');
  const hasIcon = fs.existsSync(iconPath);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    show: !isSmokeTest,
    title: 'iClassify — File Manager',
    backgroundColor: '#06080b',
    icon: hasIcon ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      v8CacheOptions: 'code',
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && !isSmokeTest) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
    stopActiveWatcher();
  });

  return win;
}

const isSmokeTest = process.env.ICLASSIFY_SMOKE_TEST === '1';
let launchDir = resolveLaunchDirectoryArg(process.argv.slice(app.isPackaged ? 1 : 2));
app.setAppUserModelId('com.iclassify.filemanager');

const gotLock = isSmokeTest ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (!isSmokeTest) {
    app.on('second-instance', (_event, commandLine, workingDirectory) => {
      const nextDir = resolveLaunchDirectoryArg(
        commandLine.slice(app.isPackaged ? 1 : 2),
        workingDirectory
      );
      if (nextDir) {
        launchDir = nextDir;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        if (nextDir) {
          mainWindow.webContents.send('app:open-directory', nextDir);
        }
      }
    });
  }

  app
    .whenReady()
    .then(() => {
      Menu.setApplicationMenu(null);
      registerCustomProtocol();

      const userDataDir = app.getPath('userData');
      metadataStore = createMetadataStore(userDataDir);
      const adsService = new AdsService();
      const sidecarService = new SidecarService();
      const metadataService = new MetadataService(metadataStore, adsService, sidecarService);
      const fileSystemService = new FileSystemService(
        metadataService,
        adsService,
        {
          trashItem: (targetPath) => shell.trashItem(targetPath),
          openPath: (targetPath) => shell.openPath(targetPath),
          showItemInFolder: (targetPath) => shell.showItemInFolder(targetPath),
        },
        sidecarService
      );

      registerIpcHandlers(fileSystemService, metadataService, userDataDir);
      mainWindow = createWindow(isSmokeTest);

      if (isSmokeTest) {
        const consoleErrors: string[] = [];
        let failed = false;
        const failTimer = setTimeout(() => {
          console.error('SMOKE_TEST_TIMEOUT');
          app.exit(1);
        }, 15000);

        mainWindow.webContents.on('console-message', (event) => {
          // Electron 35+ passes an Event object with level; fallback gracefully
          const level = (event as unknown as { level?: string | number }).level;
          const message = (event as unknown as { message?: string }).message ?? '';
          if (level === 'error' || level === 3) {
            consoleErrors.push(message);
          }
        });

        mainWindow.webContents.on('render-process-gone', (_evt, details) => {
          failed = true;
          console.error('SMOKE_TEST_RENDER_GONE', details.reason);
          clearTimeout(failTimer);
          app.exit(1);
        });

        mainWindow.webContents.on('did-finish-load', () => {
          setTimeout(() => {
            clearTimeout(failTimer);
            console.log(
              JSON.stringify({
                smoke: 'ok',
                backend: metadataService.backendName,
                adsStreamName: metadataService.adsStreamName,
                launchDir,
                mainRssMB: Math.round(process.memoryUsage().rss / 1048576),
                consoleErrors,
              })
            );
            if (failed || consoleErrors.length > 0) {
              app.exit(1);
            } else {
              app.exit(0);
            }
          }, 1200);
        });
      }

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          mainWindow = createWindow(isSmokeTest);
        }
      });
    })
    .catch((err) => {
      console.error('Failed to start iClassify:', err);
      app.exit(1);
    });
}

app.on('window-all-closed', () => {
  stopActiveWatcher();
  if (metadataStore) {
    metadataStore.close();
    metadataStore = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  stopActiveWatcher();
  if (metadataStore) {
    metadataStore.close();
    metadataStore = null;
  }
});
