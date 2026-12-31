import fs from 'node:fs';
import type { AdsPayload, AdsTagRef } from '../../src/shared/types';
import { isDriveRoot, normalizeWindowsPath } from './pathUtils';

export const ADS_STREAM_NAME = 'iclassify.meta';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateAdsPayload(raw: unknown): AdsPayload | null {
  if (!isRecord(raw) || raw.version !== 1) return null;
  if (!Array.isArray(raw.tags)) return null;

  const tags: AdsTagRef[] = [];
  for (const item of raw.tags) {
    if (isRecord(item) && typeof item.name === 'string' && typeof item.color === 'string') {
      const name = item.name.trim();
      const color = item.color.trim();
      if (name) {
        tags.push({ name, color: color || '#3b82f6' });
      }
    }
  }

  const note = typeof raw.note === 'string' ? raw.note : '';
  const customFields: Record<string, string> = {};
  if (isRecord(raw.customFields)) {
    for (const [k, v] of Object.entries(raw.customFields)) {
      if (typeof v === 'string' && k.trim()) {
        customFields[k.trim()] = v;
      }
    }
  }

  const updatedAt =
    typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString();

  return {
    version: 1,
    tags,
    note,
    customFields,
    updatedAt,
  };
}

export class AdsService {
  readonly streamName = ADS_STREAM_NAME;

  getAdsPath(filePath: string): string | null {
    const norm = normalizeWindowsPath(filePath);
    if (!norm || isDriveRoot(norm)) return null;
    return `${norm}:${this.streamName}`;
  }

  isSupportedForPath(filePath: string): boolean {
    return process.platform === 'win32' && this.getAdsPath(filePath) !== null;
  }

  async readAds(filePath: string): Promise<AdsPayload | null> {
    const adsPath = this.getAdsPath(filePath);
    if (!adsPath) return null;

    try {
      const raw = await fs.promises.readFile(adsPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      return validateAdsPayload(parsed);
    } catch {
      // ENOENT, SyntaxError, EINVAL, EPERM, ENOTSUP, etc.
      return null;
    }
  }

  async writeAds(
    filePath: string,
    payload: AdsPayload
  ): Promise<{ ok: boolean; error?: string }> {
    const norm = normalizeWindowsPath(filePath);
    const adsPath = this.getAdsPath(norm);
    if (!adsPath) {
      return { ok: false, error: 'NTFS Alternate Data Streams are not supported on drive roots.' };
    }

    let originalTimes: { atime: Date; mtime: Date } | null = null;
    try {
      const stat = await fs.promises.stat(norm);
      originalTimes = { atime: stat.atime, mtime: stat.mtime };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Target path is inaccessible.',
      };
    }

    try {
      const serialized = JSON.stringify(payload);
      await fs.promises.writeFile(adsPath, serialized, 'utf8');
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write NTFS ADS metadata.',
      };
    }

    if (originalTimes) {
      try {
        await fs.promises.utimes(norm, originalTimes.atime, originalTimes.mtime);
      } catch {
        // Best-effort timestamp restoration; do not fail metadata write if blocked.
      }
    }

    return { ok: true };
  }

  async deleteAds(filePath: string): Promise<{ ok: boolean; error?: string }> {
    const norm = normalizeWindowsPath(filePath);
    const adsPath = this.getAdsPath(norm);
    if (!adsPath) {
      return { ok: false, error: 'NTFS Alternate Data Streams are not supported on drive roots.' };
    }

    let originalTimes: { atime: Date; mtime: Date } | null = null;
    try {
      const stat = await fs.promises.stat(norm);
      originalTimes = { atime: stat.atime, mtime: stat.mtime };
    } catch {
      // Path may already be gone; proceed with best-effort unlink.
    }

    try {
      await fs.promises.unlink(adsPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to remove NTFS ADS metadata.',
        };
      }
    }

    if (originalTimes) {
      try {
        await fs.promises.utimes(norm, originalTimes.atime, originalTimes.mtime);
      } catch {
        // Best-effort timestamp restoration.
      }
    }

    return { ok: true };
  }
}
