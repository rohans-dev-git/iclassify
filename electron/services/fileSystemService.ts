import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DriveInfo,
  FileEntry,
  FileProperties,
  OperationResult,
  QuickAccessItem,
  TextPreviewResult,
} from '../../src/shared/types';
import { AdsService } from './adsService';
import { MetadataService } from './metadataService';
import { SidecarService } from './sidecarService';
import {
  classifyExtension,
  getBaseName,
  getCollisionSafeName,
  getExtension,
  getParentDir,
  isDriveRoot,
  isSameOrDescendantPath,
  isValidWindowsName,
  normalizeWindowsPath,
  toPathKey,
} from './pathUtils';

export interface ShellAdapter {
  trashItem(targetPath: string): Promise<void>;
  openPath(targetPath: string): Promise<string>;
  showItemInFolder(targetPath: string): void;
}

const SYSTEM_HIDDEN_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp',
  'ntuser.dat',
  'thumbs.db',
  'desktop.ini',
]);

function isHiddenEntry(name: string): boolean {
  if (name.startsWith('.')) return true;
  return SYSTEM_HIDDEN_NAMES.has(name.toLowerCase());
}

const defaultShellAdapter: ShellAdapter = {
  async trashItem(targetPath: string): Promise<void> {
    await fs.promises.rm(targetPath, { recursive: true, force: true });
  },
  async openPath(): Promise<string> {
    return 'Shell adapter not configured.';
  },
  showItemInFolder(): void {
    // no-op
  },
};

export class FileSystemService {
  private readonly shellAdapter: ShellAdapter;
  private readonly sidecarService: SidecarService;

  constructor(
    private readonly metadataService: MetadataService,
    private readonly adsService: AdsService,
    shellAdapter?: ShellAdapter,
    sidecarService?: SidecarService
  ) {
    this.shellAdapter = shellAdapter ?? defaultShellAdapter;
    this.sidecarService = sidecarService ?? new SidecarService();
  }

  async getQuickAccess(): Promise<QuickAccessItem[]> {
    const home = os.homedir();
    const candidates: Array<{ id: string; name: string; path: string; icon: string }> = [
      { id: 'desktop', name: 'Desktop', path: path.win32.join(home, 'Desktop'), icon: 'desktop' },
      { id: 'documents', name: 'Documents', path: path.win32.join(home, 'Documents'), icon: 'documents' },
      { id: 'downloads', name: 'Downloads', path: path.win32.join(home, 'Downloads'), icon: 'download' },
      { id: 'pictures', name: 'Pictures', path: path.win32.join(home, 'Pictures'), icon: 'images' },
      { id: 'music', name: 'Music', path: path.win32.join(home, 'Music'), icon: 'musical-notes' },
      { id: 'videos', name: 'Videos', path: path.win32.join(home, 'Videos'), icon: 'videocam' },
      { id: 'home', name: 'Home', path: home, icon: 'home' },
    ];

    const checks = await Promise.all(
      candidates.map(async (item) => {
        try {
          const stat = await fs.promises.stat(item.path);
          return stat.isDirectory() ? { ...item, path: normalizeWindowsPath(item.path) } : null;
        } catch {
          return null;
        }
      })
    );

    return checks.filter((item): item is QuickAccessItem => item !== null);
  }

  async getDrives(): Promise<DriveInfo[]> {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const results = await Promise.all(
      letters.map(async (letter): Promise<DriveInfo | null> => {
        const drivePath = `${letter}:\\`;
        try {
          const stats = await fs.promises.statfs(drivePath);
          const totalBytes = Number(stats.blocks) * Number(stats.bsize);
          const freeBytes = Number(stats.bavail) * Number(stats.bsize);
          return {
            path: drivePath,
            label: `Local Disk (${letter}:)`,
            totalBytes: Number.isFinite(totalBytes) ? totalBytes : 0,
            freeBytes: Number.isFinite(freeBytes) ? freeBytes : 0,
          };
        } catch {
          return null;
        }
      })
    );
    return results.filter((d): d is DriveInfo => d !== null);
  }

  async listDirectory(
    dirPath: string,
    options?: { showHidden?: boolean }
  ): Promise<FileEntry[]> {
    const normDir = normalizeWindowsPath(dirPath);
    const showHidden = Boolean(options?.showHidden);
    const dirents = await fs.promises.readdir(normDir, { withFileTypes: true });
    const metaMap = this.metadataService.getMetadataByParentDir(normDir);
    const visibleDirents = showHidden
      ? dirents
      : dirents.filter((dirent) => !isHiddenEntry(dirent.name));

    const valid: FileEntry[] = [];
    const CONCURRENCY = 32;
    let cursor = 0;

    async function worker(): Promise<void> {
      while (cursor < visibleDirents.length) {
        const dirent = visibleDirents[cursor++];
        const hidden = isHiddenEntry(dirent.name);
        const fullPath = normalizeWindowsPath(path.win32.join(normDir, dirent.name));
        try {
          const stat = await fs.promises.lstat(fullPath);
          const isDirectory = stat.isDirectory();
          const ext = getExtension(dirent.name, isDirectory);
          valid.push({
            path: fullPath,
            name: dirent.name,
            parentDir: normDir,
            isDirectory,
            isHidden: hidden,
            size: isDirectory ? 0 : stat.size,
            createdAt: stat.birthtime.toISOString(),
            modifiedAt: stat.mtime.toISOString(),
            extension: ext,
            category: classifyExtension(ext, isDirectory),
            metadata: metaMap.get(toPathKey(fullPath)) ?? null,
          });
        } catch {
          // Locked or inaccessible system file; skip gracefully
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(CONCURRENCY, visibleDirents.length) },
      () => worker()
    );
    await Promise.all(workers);
    valid.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return valid;
  }

  async createFolder(parentDir: string, name: string): Promise<OperationResult> {
    const trimmed = name.trim();
    if (!isValidWindowsName(trimmed)) {
      return { ok: false, error: `"${name}" is not a valid Windows folder name.` };
    }
    const targetPath = normalizeWindowsPath(path.win32.join(normalizeWindowsPath(parentDir), trimmed));
    try {
      await fs.promises.mkdir(targetPath, { recursive: false });
      return { ok: true, affectedPaths: [targetPath] };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to create folder.' };
    }
  }

  async createFile(parentDir: string, name: string): Promise<OperationResult> {
    const trimmed = name.trim();
    if (!isValidWindowsName(trimmed)) {
      return { ok: false, error: `"${name}" is not a valid Windows file name.` };
    }
    const targetPath = normalizeWindowsPath(path.win32.join(normalizeWindowsPath(parentDir), trimmed));
    try {
      const handle = await fs.promises.open(targetPath, 'wx');
      await handle.close();
      return { ok: true, affectedPaths: [targetPath] };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to create file.' };
    }
  }

  async renameItem(oldPath: string, newName: string): Promise<OperationResult> {
    const normOld = normalizeWindowsPath(oldPath);
    if (isDriveRoot(normOld)) {
      return { ok: false, error: 'Drive roots cannot be renamed.' };
    }
    const trimmed = newName.trim();
    if (!isValidWindowsName(trimmed)) {
      return { ok: false, error: `"${newName}" is not a valid Windows name.` };
    }

    const parentDir = getParentDir(normOld);
    const normNew = normalizeWindowsPath(path.win32.join(parentDir, trimmed));
    if (normOld === normNew) {
      return { ok: true, affectedPaths: [normNew] };
    }

    try {
      const stat = await fs.promises.lstat(normOld);
      const isCaseOnlyRename = toPathKey(normOld) === toPathKey(normNew);
      if (!isCaseOnlyRename) {
        try {
          await fs.promises.lstat(normNew);
          return { ok: false, error: `"${trimmed}" already exists in this folder.` };
        } catch {
          // Good — target does not exist
        }
      }

      await fs.promises.rename(normOld, normNew);
      await this.metadataService.handlePathMoved(normOld, normNew, stat.isDirectory());
      return { ok: true, affectedPaths: [normNew] };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to rename item.' };
    }
  }

  async deleteItems(paths: string[], permanent = false): Promise<OperationResult> {
    const affectedPaths: string[] = [];
    const errors: string[] = [];

    for (const rawPath of paths) {
      const norm = normalizeWindowsPath(rawPath);
      if (isDriveRoot(norm)) {
        errors.push(`Cannot delete drive root ${norm}.`);
        continue;
      }

      try {
        const stat = await fs.promises.lstat(norm);
        const isDir = stat.isDirectory();
        if (permanent) {
          await fs.promises.rm(norm, { recursive: true, force: true });
        } else {
          await this.shellAdapter.trashItem(norm);
        }
        await this.metadataService.handlePathDeleted(norm, isDir);
        affectedPaths.push(norm);
      } catch (err) {
        errors.push(`${getBaseName(norm)}: ${err instanceof Error ? err.message : 'Delete failed'}`);
      }
    }

    if (errors.length > 0) {
      return { ok: false, error: errors.join('; '), affectedPaths };
    }
    return { ok: true, affectedPaths };
  }

  private async resolveAvailableDest(
    targetDir: string,
    baseName: string,
    isDirectory: boolean
  ): Promise<string> {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidateName = getCollisionSafeName(baseName, isDirectory, attempt);
      const candidatePath = normalizeWindowsPath(path.win32.join(targetDir, candidateName));
      try {
        await fs.promises.lstat(candidatePath);
      } catch {
        return candidatePath;
      }
    }
    throw new Error(`Could not find an available name for "${baseName}".`);
  }

  async copyOrMoveItems(
    sourcePaths: string[],
    targetDir: string,
    mode: 'copy' | 'move'
  ): Promise<OperationResult> {
    const normTargetDir = normalizeWindowsPath(targetDir);
    const affectedPaths: string[] = [];
    const errors: string[] = [];

    try {
      const targetStat = await fs.promises.stat(normTargetDir);
      if (!targetStat.isDirectory()) {
        return { ok: false, error: 'Destination is not a directory.' };
      }
    } catch {
      return { ok: false, error: 'Destination directory does not exist.' };
    }

    for (const rawSource of sourcePaths) {
      const normSrc = normalizeWindowsPath(rawSource);
      if (isDriveRoot(normSrc)) {
        errors.push(`Cannot ${mode} drive root ${normSrc}.`);
        continue;
      }

      try {
        const srcStat = await fs.promises.lstat(normSrc);
        const isDir = srcStat.isDirectory();
        const baseName = getBaseName(normSrc);

        if (isDir && isSameOrDescendantPath(normTargetDir, normSrc)) {
          errors.push(`Cannot ${mode} "${baseName}" into itself or a subfolder.`);
          continue;
        }

        if (mode === 'move' && toPathKey(getParentDir(normSrc)) === toPathKey(normTargetDir)) {
          affectedPaths.push(normSrc);
          continue;
        }

        const destPath = await this.resolveAvailableDest(normTargetDir, baseName, isDir);

        if (mode === 'copy') {
          await fs.promises.cp(normSrc, destPath, { recursive: true, force: false, errorOnExist: true });
          await this.metadataService.copyPathMetadata(normSrc, destPath, isDir);
          affectedPaths.push(destPath);
        } else {
          try {
            await fs.promises.rename(normSrc, destPath);
            await this.metadataService.handlePathMoved(normSrc, destPath, isDir);
          } catch (moveErr) {
            const code = (moveErr as NodeJS.ErrnoException)?.code;
            if (code === 'EXDEV') {
              await fs.promises.cp(normSrc, destPath, { recursive: true, force: false, errorOnExist: true });
              await this.metadataService.copyPathMetadata(normSrc, destPath, isDir);
              await fs.promises.rm(normSrc, { recursive: true, force: true });
              await this.metadataService.handlePathDeleted(normSrc, isDir);
            } else {
              throw moveErr;
            }
          }
          affectedPaths.push(destPath);
        }
      } catch (err) {
        errors.push(
          `${getBaseName(normSrc)}: ${err instanceof Error ? err.message : `${mode} failed`}`
        );
      }
    }

    if (errors.length > 0) {
      return { ok: false, error: errors.join('; '), affectedPaths };
    }
    return { ok: true, affectedPaths };
  }

  async openItem(filePath: string): Promise<OperationResult> {
    const errMsg = await this.shellAdapter.openPath(normalizeWindowsPath(filePath));
    return errMsg ? { ok: false, error: errMsg } : { ok: true };
  }

  revealInExplorer(filePath: string): void {
    this.shellAdapter.showItemInFolder(normalizeWindowsPath(filePath));
  }

  async openTerminal(dirPath: string): Promise<OperationResult> {
    const norm = normalizeWindowsPath(dirPath);
    return new Promise((resolve) => {
      try {
        const wt = spawn('wt.exe', ['-d', norm], {
          detached: true,
          stdio: 'ignore',
        });
        wt.on('error', () => {
          try {
            const ps = spawn('powershell.exe', ['-NoExit', '-Command', `Set-Location -LiteralPath '${norm.replace(/'/g, "''")}'`], {
              detached: true,
              stdio: 'ignore',
              windowsHide: false,
            });
            ps.unref();
            resolve({ ok: true });
          } catch (fallbackErr) {
            resolve({
              ok: false,
              error: fallbackErr instanceof Error ? fallbackErr.message : 'Failed to open terminal.',
            });
          }
        });
        wt.on('spawn', () => {
          wt.unref();
          resolve({ ok: true });
        });
      } catch (err) {
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to open terminal.',
        });
      }
    });
  }

  async readTextPreview(filePath: string, maxBytes = 65536): Promise<TextPreviewResult> {
    const norm = normalizeWindowsPath(filePath);
    try {
      const stat = await fs.promises.stat(norm);
      if (stat.isDirectory()) {
        return { ok: false, error: 'Cannot preview a directory as text.' };
      }

      const toRead = Math.min(stat.size, maxBytes);
      const buffer = Buffer.alloc(toRead);
      const handle = await fs.promises.open(norm, 'r');
      try {
        if (toRead > 0) {
          await handle.read(buffer, 0, toRead, 0);
        }
      } finally {
        await handle.close();
      }

      if (buffer.includes(0)) {
        return { ok: false, isBinary: true, error: 'Binary file — no text preview available.' };
      }

      return {
        ok: true,
        content: buffer.toString('utf8'),
        truncated: stat.size > maxBytes,
        isBinary: false,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to read file preview.',
      };
    }
  }

  private async computeFolderSize(dirPath: string, limit = 5000): Promise<number> {
    let total = 0;
    let seen = 0;
    const queue = [dirPath];

    while (queue.length > 0 && seen < limit) {
      const current = queue.shift()!;
      let dirents: fs.Dirent[];
      try {
        dirents = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const d of dirents) {
        if (seen >= limit) break;
        seen += 1;
        const full = path.win32.join(current, d.name);
        try {
          const st = await fs.promises.lstat(full);
          if (st.isDirectory()) {
            queue.push(full);
          } else {
            total += st.size;
          }
        } catch {
          // ignore unreadable entries
        }
      }
    }

    return total;
  }

  async getProperties(filePath: string): Promise<FileProperties> {
    const norm = normalizeWindowsPath(filePath);
    const stat = await fs.promises.lstat(norm);
    const isDirectory = stat.isDirectory();
    const name = getBaseName(norm);
    const adsPayload = await this.adsService.readAds(norm);
    const sidecarPayload = adsPayload ? null : await this.sidecarService.readEntry(norm);
    const size = isDirectory ? await this.computeFolderSize(norm) : stat.size;

    return {
      path: norm,
      name,
      parentDir: getParentDir(norm),
      isDirectory,
      size,
      createdAt: stat.birthtime.toISOString(),
      modifiedAt: stat.mtime.toISOString(),
      accessedAt: stat.atime.toISOString(),
      isReadOnly: (stat.mode & 0o222) === 0,
      isHidden: isHiddenEntry(name),
      adsSupported: this.adsService.isSupportedForPath(norm),
      adsPresent: adsPayload !== null,
      sidecarPresent: sidecarPayload !== null,
      adsPayload: adsPayload ?? sidecarPayload,
    };
  }
}
