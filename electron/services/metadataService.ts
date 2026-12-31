import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdsPayload,
  BulkTagResult,
  DirectorySyncResult,
  FileEntry,
  FileMetadata,
  MetadataSearchQuery,
  MetadataSearchResult,
  MetadataSyncSource,
  TagItem,
} from '../../src/shared/types';
import { AdsService } from './adsService';
import type { IMetadataStore } from './metadataStore';
import { SidecarService, isSidecarFileName } from './sidecarService';
import {
  classifyExtension,
  getBaseName,
  getExtension,
  getParentDir,
  normalizeWindowsPath,
  toPathKey,
} from './pathUtils';

const STARTER_TAGS: ReadonlyArray<{ name: string; color: string; description: string }> = [
  { name: 'Work', color: '#3b82f6', description: 'Work projects and deliverables' },
  { name: 'Personal', color: '#22c55e', description: 'Personal documents and media' },
  { name: 'Important', color: '#ef4444', description: 'High-priority files to keep handy' },
  { name: 'Finance', color: '#eab308', description: 'Invoices, receipts, and budgets' },
  { name: 'Archive', color: '#64748b', description: 'Completed or reference backups' },
  { name: 'Reference', color: '#a855f7', description: 'Guides, manuals, and notes' },
];

const RECURSIVE_SKIP_DIRS = new Set(['$recycle.bin', 'system volume information']);
const MAX_RECURSIVE_SCAN = 5000;
const ADS_SYNC_CONCURRENCY = 16;

function normalizeCustomFields(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key) continue;
    out[key] = typeof v === 'string' ? v.trim() : String(v);
  }
  return out;
}

function isHiddenByName(name: string): boolean {
  const lower = name.toLowerCase();
  if (name.startsWith('.')) return true;
  return (
    lower === '$recycle.bin' ||
    lower === 'system volume information' ||
    lower === 'pagefile.sys' ||
    lower === 'hiberfil.sys' ||
    lower === 'swapfile.sys' ||
    lower === 'dumpstack.log.tmp' ||
    lower === 'ntuser.dat' ||
    lower === 'thumbs.db' ||
    lower === 'desktop.ini'
  );
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function runOne(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runOne());
  await Promise.all(workers);
  return results;
}

export class MetadataService {
  private readonly sidecarService: SidecarService;

  constructor(
    private readonly store: IMetadataStore,
    private readonly adsService: AdsService,
    sidecarService?: SidecarService
  ) {
    this.sidecarService = sidecarService ?? new SidecarService();
    this.seedStarterTagsIfNeeded();
  }

  private async writePortablePayload(
    filePath: string,
    payload: AdsPayload
  ): Promise<{ adsSynced: boolean; syncSource: MetadataSyncSource; warning?: string }> {
    const adsRes = await this.adsService.writeAds(filePath, payload);
    if (adsRes.ok) {
      // Remove any stale sidecar entry so NTFS ADS remains the single source of truth
      await this.sidecarService.deleteEntry(filePath);
      return { adsSynced: true, syncSource: 'ads' };
    }

    // Fallback to portable folder sidecar (.iclassify.meta.json) for FAT32 / exFAT USB drives
    const sidecarRes = await this.sidecarService.writeEntry(filePath, payload);
    if (sidecarRes.ok) {
      return { adsSynced: false, syncSource: 'sidecar' };
    }

    return {
      adsSynced: false,
      syncSource: 'local',
      warning: adsRes.error ?? sidecarRes.error,
    };
  }

  private async deletePortablePayload(filePath: string): Promise<string | undefined> {
    const [adsRes, sidecarRes] = await Promise.all([
      this.adsService.deleteAds(filePath),
      this.sidecarService.deleteEntry(filePath),
    ]);
    if (!adsRes.ok && !sidecarRes.ok) {
      return adsRes.error ?? sidecarRes.error;
    }
    return undefined;
  }

  get backendName(): 'sqlite' | 'json' {
    return this.store.backendName;
  }

  get adsStreamName(): string {
    return this.adsService.streamName;
  }

  private seedStarterTagsIfNeeded(): void {
    if (this.store.isInitialized()) return;
    if (this.store.listTags().length === 0) {
      const now = new Date().toISOString();
      for (const seed of STARTER_TAGS) {
        this.store.createTag({
          id: crypto.randomUUID(),
          name: seed.name,
          color: seed.color,
          description: seed.description,
          createdAt: now,
        });
      }
    }
    this.store.markInitialized();
  }

  listTags(): TagItem[] {
    return this.store.listTags();
  }

  createTag(input: { name: string; color: string; description?: string }): TagItem {
    const name = input.name.trim();
    if (!name) throw new Error('Tag name cannot be empty.');
    const existing = this.store.getTagByName(name);
    if (existing) throw new Error(`Tag "${name}" already exists.`);

    return this.store.createTag({
      id: crypto.randomUUID(),
      name,
      color: input.color?.trim() || '#3b82f6',
      description: (input.description ?? '').trim(),
      createdAt: new Date().toISOString(),
    });
  }

  async updateTag(
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ): Promise<{ tag: TagItem | null; adsWarnings: string[] }> {
    const existing = this.store.getTagById(id);
    if (!existing) return { tag: null, adsWarnings: [] };

    if (patch.name !== undefined) {
      const nextName = patch.name.trim();
      if (!nextName) throw new Error('Tag name cannot be empty.');
      const collision = this.store.getTagByName(nextName);
      if (collision && collision.id !== id) {
        throw new Error(`Tag "${nextName}" already exists.`);
      }
    }

    const updated = this.store.updateTag(id, {
      name: patch.name !== undefined ? patch.name.trim() : undefined,
      color: patch.color !== undefined ? patch.color.trim() : undefined,
      description: patch.description !== undefined ? patch.description.trim() : undefined,
    });

    const adsWarnings: string[] = [];
    if (updated) {
      const affectedPaths = this.store.getFilesByTagId(id);
      await runWithConcurrency(affectedPaths, ADS_SYNC_CONCURRENCY, async (filePath) => {
        const meta = this.store.getFileMetadata(filePath);
        if (!meta) return;
        const payload = this.buildAdsPayload(meta.tags, meta.note, meta.customFields, meta.updatedAt);
        const res = await this.writePortablePayload(filePath, payload);
        if (res.warning) {
          adsWarnings.push(`${getBaseName(filePath)}: ${res.warning}`);
        }
      });
    }

    return { tag: updated, adsWarnings };
  }

  async deleteTag(
    id: string
  ): Promise<{ ok: boolean; affectedCount: number; adsWarnings: string[] }> {
    const existing = this.store.getTagById(id);
    if (!existing) return { ok: false, affectedCount: 0, adsWarnings: [] };

    const affectedPaths = this.store.deleteTag(id);
    const adsWarnings: string[] = [];

    await runWithConcurrency(affectedPaths, ADS_SYNC_CONCURRENCY, async (filePath) => {
      const meta = this.store.getFileMetadata(filePath);
      if (!meta) return;
      const isEmpty =
        meta.tags.length === 0 &&
        meta.note.trim().length === 0 &&
        Object.keys(meta.customFields).length === 0;
      if (isEmpty) {
        const warning = await this.deletePortablePayload(filePath);
        if (warning) {
          adsWarnings.push(`${getBaseName(filePath)}: ${warning}`);
        }
        this.store.deleteFileMetadata(filePath);
      } else {
        const payload = this.buildAdsPayload(meta.tags, meta.note, meta.customFields, meta.updatedAt);
        const res = await this.writePortablePayload(filePath, payload);
        if (res.warning) {
          adsWarnings.push(`${getBaseName(filePath)}: ${res.warning}`);
        }
      }
    });

    return { ok: true, affectedCount: affectedPaths.length, adsWarnings };
  }

  getFileMetadata(filePath: string): FileMetadata | null {
    return this.store.getFileMetadata(filePath);
  }

  getMetadataByParentDir(parentDir: string): Map<string, FileMetadata> {
    return this.store.getMetadataByParentDir(parentDir);
  }

  private buildAdsPayload(
    tags: TagItem[],
    note: string,
    customFields: Record<string, string>,
    updatedAt: string
  ): AdsPayload {
    return {
      version: 1,
      tags: tags.map((t) => ({ name: t.name, color: t.color })),
      note,
      customFields,
      updatedAt,
    };
  }

  async setFileMetadata(
    filePath: string,
    input: { tagIds: string[]; note: string; customFields: Record<string, string> }
  ): Promise<{ metadata: FileMetadata | null; adsWarning?: string }> {
    const normPath = normalizeWindowsPath(filePath);
    const stat = await fs.promises.lstat(normPath);
    const isDirectory = stat.isDirectory();
    const note = input.note ?? '';
    const customFields = normalizeCustomFields(input.customFields ?? {});

    // Deduplicate and verify tagIds exist
    const validTags: TagItem[] = [];
    const seenIds = new Set<string>();
    for (const id of input.tagIds ?? []) {
      if (seenIds.has(id)) continue;
      const tag = this.store.getTagById(id);
      if (tag) {
        seenIds.add(id);
        validTags.push(tag);
      }
    }

    const isEmpty =
      validTags.length === 0 &&
      note.trim().length === 0 &&
      Object.keys(customFields).length === 0;

    if (isEmpty) {
      const warning = await this.deletePortablePayload(normPath);
      this.store.deleteFileMetadata(normPath);
      return {
        metadata: null,
        adsWarning: warning,
      };
    }

    const updatedAt = new Date().toISOString();
    const payload = this.buildAdsPayload(validTags, note, customFields, updatedAt);
    const writeRes = await this.writePortablePayload(normPath, payload);

    const name = getBaseName(normPath);
    const saved = this.store.upsertFileMetadata({
      path: normPath,
      name,
      parentDir: getParentDir(normPath),
      isDirectory,
      extension: getExtension(name, isDirectory),
      note,
      customFields,
      tagIds: validTags.map((t) => t.id),
      adsSynced: writeRes.adsSynced,
      syncSource: writeRes.syncSource,
      updatedAt,
    });

    return {
      metadata: saved,
      adsWarning: writeRes.warning,
    };
  }

  async applyBulkTags(
    filePaths: string[],
    patch: { addTagIds?: string[]; removeTagIds?: string[] }
  ): Promise<BulkTagResult> {
    const addIds = patch.addTagIds ?? [];
    const removeSet = new Set(patch.removeTagIds ?? []);
    const updatedByPath: Record<string, FileMetadata | null> = {};
    const adsWarnings: string[] = [];

    await runWithConcurrency(filePaths, ADS_SYNC_CONCURRENCY, async (fp) => {
      const norm = normalizeWindowsPath(fp);
      const existing = this.store.getFileMetadata(norm);
      const nextIds = new Set(existing?.tags.map((t) => t.id) ?? []);
      for (const id of removeSet) nextIds.delete(id);
      for (const id of addIds) nextIds.add(id);

      try {
        const res = await this.setFileMetadata(norm, {
          tagIds: Array.from(nextIds),
          note: existing?.note ?? '',
          customFields: existing?.customFields ?? {},
        });
        updatedByPath[norm] = res.metadata;
        if (res.adsWarning) {
          adsWarnings.push(`${getBaseName(norm)}: ${res.adsWarning}`);
        }
      } catch (err) {
        adsWarnings.push(
          `${getBaseName(norm)}: ${err instanceof Error ? err.message : 'Failed to update metadata'}`
        );
      }
    });

    return { updatedByPath, adsWarnings };
  }

  async syncDirectoryFromAds(dirPath: string): Promise<DirectorySyncResult> {
    const normDir = normalizeWindowsPath(dirPath);
    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(normDir, { withFileTypes: true });
    } catch {
      return { syncedCount: 0, discoveredTags: 0, metadataByPath: {} };
    }

    let syncedCount = 0;
    let discoveredTags = 0;
    const metadataByPath: Record<string, FileMetadata> = {};
    const sidecarMap = await this.sidecarService.readDirectory(normDir);

    await runWithConcurrency(dirents, ADS_SYNC_CONCURRENCY, async (entry) => {
      if (isSidecarFileName(entry.name)) return;
      const fullPath = normalizeWindowsPath(path.win32.join(normDir, entry.name));
      const adsPayload = await this.adsService.readAds(fullPath);
      const fromAds = adsPayload !== null;
      const payload = adsPayload ?? sidecarMap.get(entry.name.toLowerCase()) ?? null;
      if (!payload) return;

      const isDirectory = entry.isDirectory();
      const tagIds: string[] = [];
      for (const ref of payload.tags) {
        let tag = this.store.getTagByName(ref.name);
        if (!tag) {
          try {
            tag = this.store.createTag({
              id: crypto.randomUUID(),
              name: ref.name,
              color: ref.color || '#3b82f6',
              description: fromAds
                ? 'Discovered from NTFS ADS metadata'
                : 'Discovered from USB sidecar metadata',
              createdAt: new Date().toISOString(),
            });
            discoveredTags += 1;
          } catch {
            tag = this.store.getTagByName(ref.name);
          }
        }
        if (tag && !tagIds.includes(tag.id)) {
          tagIds.push(tag.id);
        }
      }

      const customFields = normalizeCustomFields(payload.customFields);
      const saved = this.store.upsertFileMetadata({
        path: fullPath,
        name: entry.name,
        parentDir: normDir,
        isDirectory,
        extension: getExtension(entry.name, isDirectory),
        note: payload.note ?? '',
        customFields,
        tagIds,
        adsSynced: fromAds,
        syncSource: fromAds ? 'ads' : 'sidecar',
        updatedAt: payload.updatedAt || new Date().toISOString(),
      });

      metadataByPath[fullPath] = saved;
      syncedCount += 1;
    });

    return { syncedCount, discoveredTags, metadataByPath };
  }

  renamePathPrefix(oldPath: string, newPath: string, isDirectory: boolean): void {
    this.store.renamePathPrefix(oldPath, newPath, isDirectory);
  }

  async handlePathMoved(oldPath: string, newPath: string, isDirectory: boolean): Promise<void> {
    this.store.renamePathPrefix(oldPath, newPath, isDirectory);
    await this.sidecarService.renameEntry(oldPath, newPath);
  }

  deletePathPrefix(targetPath: string, isDirectory: boolean): void {
    this.store.deletePathPrefix(targetPath, isDirectory);
  }

  async handlePathDeleted(targetPath: string, isDirectory: boolean): Promise<void> {
    this.store.deletePathPrefix(targetPath, isDirectory);
    await this.sidecarService.deleteEntry(targetPath);
  }

  async copyPathMetadata(sourcePath: string, destPath: string, isDirectory: boolean): Promise<void> {
    const srcNorm = normalizeWindowsPath(sourcePath);
    const dstNorm = normalizeWindowsPath(destPath);
    const srcKey = toPathKey(srcNorm);
    const srcPrefix = srcKey.endsWith('\\') ? srcKey : `${srcKey}\\`;

    const all = this.store.queryAllFileMetadata();
    const matches = all.filter((rec) => {
      const k = toPathKey(rec.path);
      return k === srcKey || (isDirectory && k.startsWith(srcPrefix));
    });

    for (const rec of matches) {
      const k = toPathKey(rec.path);
      const targetPath =
        k === srcKey ? dstNorm : normalizeWindowsPath(dstNorm + rec.path.slice(srcNorm.length));
      try {
        await this.setFileMetadata(targetPath, {
          tagIds: rec.tags.map((t) => t.id),
          note: rec.note,
          customFields: rec.customFields,
        });
      } catch {
        // Best effort when copying metadata
      }
    }
  }

  private matchesMetadataFilter(
    entry: FileEntry,
    query: MetadataSearchQuery,
    textLower: string,
    fieldKeyLower: string,
    fieldValLower: string
  ): boolean {
    const meta = entry.metadata;
    const tagIds = query.tagIds ?? [];
    const hasTagFilter = tagIds.length > 0;
    const hasFieldFilter = Boolean(fieldKeyLower || fieldValLower);

    if (query.onlyTagged) {
      if (!meta || meta.tags.length === 0) return false;
    }

    if (query.category && query.category !== 'all' && entry.category !== query.category) {
      return false;
    }

    if (hasTagFilter) {
      if (!meta || meta.tags.length === 0) return false;
      const entryTagSet = new Set(meta.tags.map((t) => t.id));
      const mode = query.matchMode ?? 'AND';
      if (mode === 'AND') {
        if (!tagIds.every((id) => entryTagSet.has(id))) return false;
      } else {
        if (!tagIds.some((id) => entryTagSet.has(id))) return false;
      }
    }

    if (hasFieldFilter) {
      if (!meta) return false;
      const pairs = Object.entries(meta.customFields);
      const matchedField = pairs.some(([k, v]) => {
        const kMatch = !fieldKeyLower || k.toLowerCase().includes(fieldKeyLower);
        const vMatch = !fieldValLower || v.toLowerCase().includes(fieldValLower);
        return kMatch && vMatch;
      });
      if (!matchedField) return false;
    }

    if (textLower) {
      const nameMatch = entry.name.toLowerCase().includes(textLower);
      const tagMatch = meta
        ? meta.tags.some((t) => t.name.toLowerCase().includes(textLower))
        : false;
      const noteMatch = meta ? meta.note.toLowerCase().includes(textLower) : false;
      const customMatch = meta
        ? Object.entries(meta.customFields).some(
          ([k, v]) =>
            k.toLowerCase().includes(textLower) || v.toLowerCase().includes(textLower)
        )
        : false;
      if (!nameMatch && !tagMatch && !noteMatch && !customMatch) return false;
    }

    return true;
  }

  private async statToEntry(
    filePath: string,
    metadata: FileMetadata | null
  ): Promise<FileEntry | null> {
    try {
      const stat = await fs.promises.lstat(filePath);
      const isDirectory = stat.isDirectory();
      const name = getBaseName(filePath);
      const ext = getExtension(name, isDirectory);
      return {
        path: filePath,
        name,
        parentDir: getParentDir(filePath),
        isDirectory,
        isHidden: isHiddenByName(name),
        size: isDirectory ? 0 : stat.size,
        createdAt: stat.birthtime.toISOString(),
        modifiedAt: stat.mtime.toISOString(),
        extension: ext,
        category: classifyExtension(ext, isDirectory),
        metadata,
      };
    } catch {
      return null;
    }
  }

  async searchByMetadata(query: MetadataSearchQuery): Promise<MetadataSearchResult> {
    const textLower = (query.text ?? '').trim().toLowerCase();
    const fieldKeyLower = (query.customFieldKey ?? '').trim().toLowerCase();
    const fieldValLower = (query.customFieldValue ?? '').trim().toLowerCase();

    if (query.scope === 'global') {
      const records = this.store.queryAllFileMetadata();
      let missingCount = 0;
      const candidates: FileEntry[] = [];

      const results = await runWithConcurrency(records, 32, async (rec) => {
        const meta: FileMetadata = {
          path: rec.path,
          tags: rec.tags,
          note: rec.note,
          customFields: rec.customFields,
          adsSynced: rec.adsSynced,
          syncSource: rec.syncSource,
          updatedAt: rec.updatedAt,
        };
        const entry = await this.statToEntry(rec.path, meta);
        return entry;
      });

      for (const entry of results) {
        if (!entry) {
          missingCount += 1;
          continue;
        }
        if (this.matchesMetadataFilter(entry, query, textLower, fieldKeyLower, fieldValLower)) {
          candidates.push(entry);
        }
      }

      candidates.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      return {
        entries: candidates,
        total: candidates.length,
        scope: 'global',
        missingCount,
      };
    }

    if (!query.folderPath) {
      return { entries: [], total: 0, scope: query.scope, missingCount: 0 };
    }

    const rootDir = normalizeWindowsPath(query.folderPath);

    if (query.scope === 'folder') {
      const metaMap = this.store.getMetadataByParentDir(rootDir);
      let dirents: fs.Dirent[];
      try {
        dirents = await fs.promises.readdir(rootDir, { withFileTypes: true });
      } catch {
        return { entries: [], total: 0, scope: 'folder', missingCount: 0 };
      }

      const rawEntries = await runWithConcurrency(dirents, 32, async (d) => {
        const fullPath = normalizeWindowsPath(path.win32.join(rootDir, d.name));
        return this.statToEntry(fullPath, metaMap.get(toPathKey(fullPath)) ?? null);
      });

      const filtered = rawEntries
        .filter((e): e is FileEntry => e !== null)
        .filter((e) =>
          this.matchesMetadataFilter(e, query, textLower, fieldKeyLower, fieldValLower)
        )
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

      return {
        entries: filtered,
        total: filtered.length,
        scope: 'folder',
        missingCount: 0,
      };
    }

    // Recursive walk with safe scan cap
    const queue: string[] = [rootDir];
    const discoveredPaths: string[] = [];
    let truncated = false;

    while (queue.length > 0 && discoveredPaths.length < MAX_RECURSIVE_SCAN) {
      const current = queue.shift()!;
      let dirents: fs.Dirent[];
      try {
        dirents = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const d of dirents) {
        if (discoveredPaths.length >= MAX_RECURSIVE_SCAN) {
          truncated = true;
          break;
        }
        const fullPath = normalizeWindowsPath(path.win32.join(current, d.name));
        discoveredPaths.push(fullPath);
        if (d.isDirectory() && !RECURSIVE_SKIP_DIRS.has(d.name.toLowerCase())) {
          queue.push(fullPath);
        }
      }
    }

    const metaMap = this.store.getMetadataForPaths(discoveredPaths);
    const entries = await runWithConcurrency(discoveredPaths, 32, async (fp) => {
      return this.statToEntry(fp, metaMap.get(toPathKey(fp)) ?? null);
    });

    const filtered = entries
      .filter((e): e is FileEntry => e !== null)
      .filter((e) =>
        this.matchesMetadataFilter(e, query, textLower, fieldKeyLower, fieldValLower)
      )
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    return {
      entries: filtered,
      total: filtered.length,
      scope: 'recursive',
      missingCount: 0,
      truncated,
    };
  }

  async pruneMissingFiles(): Promise<{ removedCount: number }> {
    const records = this.store.queryAllFileMetadata();
    let removedCount = 0;

    await runWithConcurrency(records, 32, async (rec) => {
      try {
        await fs.promises.lstat(rec.path);
      } catch {
        this.store.deleteFileMetadata(rec.path);
        removedCount += 1;
      }
    });

    return { removedCount };
  }
}
