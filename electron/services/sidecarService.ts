import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AdsPayload } from '../../src/shared/types';
import { validateAdsPayload } from './adsService';
import { getBaseName, getParentDir, isDriveRoot, normalizeWindowsPath, toPathKey } from './pathUtils';

export const SIDECAR_FILE_NAME = '.iclassify.meta.json';
const SIDECAR_TEMP_PREFIX = '.iclassify.meta.';

interface SidecarFile {
  version: 1;
  items: Record<string, AdsPayload>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSidecarFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === SIDECAR_FILE_NAME ||
    (lower.startsWith(SIDECAR_TEMP_PREFIX) && lower.endsWith('.tmp'))
  );
}

function markHiddenOnWindows(filePath: string): void {
  if (process.platform !== 'win32') return;
  try {
    const child = spawn('attrib.exe', ['+h', filePath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on('error', () => {
      // Best-effort only
    });
    child.unref();
  } catch {
    // Best-effort only
  }
}

export class SidecarService {
  readonly fileName = SIDECAR_FILE_NAME;
  private readonly dirQueues = new Map<string, Promise<unknown>>();

  private runExclusive<T>(dirPath: string, task: () => Promise<T>): Promise<T> {
    const key = toPathKey(dirPath);
    const previous = this.dirQueues.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.dirQueues.set(
      key,
      next.finally(() => {
        if (this.dirQueues.get(key) === next) {
          this.dirQueues.delete(key);
        }
      })
    );
    return next;
  }

  getSidecarPath(dirPath: string): string {
    const norm = normalizeWindowsPath(dirPath);
    return path.win32.join(norm, this.fileName);
  }

  private async readSidecarRaw(dirPath: string): Promise<{ data: SidecarFile; exists: boolean }> {
    const sidecarPath = this.getSidecarPath(dirPath);
    try {
      const raw = await fs.promises.readFile(sidecarPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && parsed.version === 1 && isRecord(parsed.items)) {
        const items: Record<string, AdsPayload> = {};
        for (const [k, v] of Object.entries(parsed.items)) {
          const valid = validateAdsPayload(v);
          const itemKey = k.trim().toLowerCase();
          if (valid && itemKey) {
            items[itemKey] = valid;
          }
        }
        return { data: { version: 1, items }, exists: true };
      }
      return { data: { version: 1, items: {} }, exists: true };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return { data: { version: 1, items: {} }, exists: false };
      }
      // Corrupted or unreadable sidecar; start clean map without assuming non-existent
      return { data: { version: 1, items: {} }, exists: true };
    }
  }

  private async persistSidecar(
    dirPath: string,
    data: SidecarFile,
    existedBefore: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    const sidecarPath = this.getSidecarPath(dirPath);
    const keys = Object.keys(data.items);

    if (keys.length === 0) {
      try {
        await fs.promises.unlink(sidecarPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'ENOENT') {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to remove empty sidecar file.',
          };
        }
      }
      return { ok: true };
    }

    const tmpPath = path.win32.join(
      normalizeWindowsPath(dirPath),
      `${SIDECAR_TEMP_PREFIX}${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`
    );

    try {
      await fs.promises.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      await fs.promises.rename(tmpPath, sidecarPath);
      if (!existedBefore) {
        markHiddenOnWindows(sidecarPath);
      }
      return { ok: true };
    } catch (err) {
      try {
        await fs.promises.unlink(tmpPath);
      } catch {
        // ignore temp cleanup errors
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write sidecar metadata file.',
      };
    }
  }

  async readDirectory(dirPath: string): Promise<Map<string, AdsPayload>> {
    const { data } = await this.readSidecarRaw(dirPath);
    const map = new Map<string, AdsPayload>();
    for (const [k, v] of Object.entries(data.items)) {
      map.set(k, v);
    }
    return map;
  }

  async readEntry(filePath: string): Promise<AdsPayload | null> {
    const norm = normalizeWindowsPath(filePath);
    if (!norm || isDriveRoot(norm)) return null;
    const parentDir = getParentDir(norm);
    const nameKey = getBaseName(norm).toLowerCase();
    const { data } = await this.readSidecarRaw(parentDir);
    return data.items[nameKey] ?? null;
  }

  async writeEntry(
    filePath: string,
    payload: AdsPayload
  ): Promise<{ ok: boolean; error?: string }> {
    const norm = normalizeWindowsPath(filePath);
    if (!norm || isDriveRoot(norm)) {
      return { ok: false, error: 'Sidecar metadata is not supported on drive roots.' };
    }
    const parentDir = getParentDir(norm);
    const nameKey = getBaseName(norm).toLowerCase();
    if (!nameKey || isSidecarFileName(nameKey)) {
      return { ok: false, error: 'Cannot store metadata on internal sidecar file.' };
    }

    return this.runExclusive(parentDir, async () => {
      const { data, exists } = await this.readSidecarRaw(parentDir);
      data.items[nameKey] = payload;
      return this.persistSidecar(parentDir, data, exists);
    });
  }

  async deleteEntry(filePath: string): Promise<{ ok: boolean; error?: string }> {
    const norm = normalizeWindowsPath(filePath);
    if (!norm || isDriveRoot(norm)) {
      return { ok: true };
    }
    const parentDir = getParentDir(norm);
    const nameKey = getBaseName(norm).toLowerCase();
    if (!nameKey) return { ok: true };

    return this.runExclusive(parentDir, async () => {
      const { data, exists } = await this.readSidecarRaw(parentDir);
      if (!exists || !(nameKey in data.items)) {
        return { ok: true };
      }
      delete data.items[nameKey];
      return this.persistSidecar(parentDir, data, exists);
    });
  }

  async renameEntry(
    oldPath: string,
    newPath: string
  ): Promise<{ ok: boolean; error?: string }> {
    const normOld = normalizeWindowsPath(oldPath);
    const normNew = normalizeWindowsPath(newPath);
    if (!normOld || !normNew || isDriveRoot(normOld) || isDriveRoot(normNew)) {
      return { ok: true };
    }

    const oldParent = getParentDir(normOld);
    const newParent = getParentDir(normNew);
    const oldKey = getBaseName(normOld).toLowerCase();
    const newKey = getBaseName(normNew).toLowerCase();

    if (toPathKey(oldParent) === toPathKey(newParent)) {
      if (oldKey === newKey) return { ok: true };
      return this.runExclusive(oldParent, async () => {
        const { data, exists } = await this.readSidecarRaw(oldParent);
        if (!exists || !(oldKey in data.items)) return { ok: true };
        data.items[newKey] = data.items[oldKey];
        delete data.items[oldKey];
        return this.persistSidecar(oldParent, data, exists);
      });
    }

    const payload = await this.readEntry(normOld);
    if (!payload) return { ok: true };
    const writeRes = await this.writeEntry(normNew, payload);
    if (!writeRes.ok) return writeRes;
    return this.deleteEntry(normOld);
  }
}
