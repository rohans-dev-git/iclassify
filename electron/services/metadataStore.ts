import fs from 'node:fs';
import path from 'node:path';
import type { FileMetadata, MetadataSyncSource, TagItem } from '../../src/shared/types';
import { getBaseName, getExtension, getParentDir, normalizeWindowsPath, toPathKey } from './pathUtils';

export interface StoredFileMetadataInput {
  path: string;
  name: string;
  parentDir: string;
  isDirectory: boolean;
  extension: string;
  note: string;
  customFields: Record<string, string>;
  tagIds: string[];
  adsSynced: boolean;
  syncSource?: MetadataSyncSource;
  updatedAt: string;
}

export interface StoredFileMetadataRecord extends FileMetadata {
  name: string;
  parentDir: string;
  isDirectory: boolean;
  extension: string;
}

export interface IMetadataStore {
  readonly backendName: 'sqlite' | 'json';
  isInitialized(): boolean;
  markInitialized(): void;
  listTags(): TagItem[];
  getTagById(id: string): TagItem | null;
  getTagByName(name: string): TagItem | null;
  createTag(tag: Omit<TagItem, 'fileCount'>): TagItem;
  updateTag(
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ): TagItem | null;
  deleteTag(id: string): string[];
  getFileMetadata(filePath: string): FileMetadata | null;
  getMetadataForPaths(filePaths: string[]): Map<string, FileMetadata>;
  getMetadataByParentDir(parentDir: string): Map<string, FileMetadata>;
  upsertFileMetadata(record: StoredFileMetadataInput): FileMetadata;
  deleteFileMetadata(filePath: string): void;
  getFilesByTagId(tagId: string): string[];
  renamePathPrefix(oldPath: string, newPath: string, isDirectory: boolean): void;
  deletePathPrefix(targetPath: string, isDirectory: boolean): void;
  queryAllFileMetadata(): StoredFileMetadataRecord[];
  close(): void;
}

interface SqliteStatement {
  run(...params: unknown[]): { changes?: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (filePath: string) => SqliteDatabase;
}

function loadNodeSqlite(): NodeSqliteModule | null {
  try {
    const proc = process as unknown as {
      getBuiltinModule?: (id: string) => unknown;
    };
    if (typeof proc.getBuiltinModule === 'function') {
      const mod = proc.getBuiltinModule('node:sqlite') as NodeSqliteModule | undefined;
      if (mod && typeof mod.DatabaseSync === 'function') return mod;
    }
  } catch {
    // fall through
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const maybeRequire = typeof require === 'function' ? require : null;
    if (maybeRequire) {
      const mod = maybeRequire('node:sqlite') as NodeSqliteModule;
      if (mod && typeof mod.DatabaseSync === 'function') return mod;
    }
  } catch {
    // fall through
  }

  return null;
}

function parseCustomFields(json: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && k) out[k] = v;
      }
      return out;
    }
  } catch {
    // ignore malformed json
  }
  return {};
}

export class SqliteMetadataStore implements IMetadataStore {
  readonly backendName = 'sqlite' as const;
  private db: SqliteDatabase;

  constructor(dataDir: string, sqliteMod?: NodeSqliteModule) {
    const mod = sqliteMod ?? loadNodeSqlite();
    if (!mod) {
      throw new Error('node:sqlite is not available in this runtime.');
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'iclassify-metadata.db');
    this.db = new mod.DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = NORMAL;
      PRAGMA cache_size = -2000;
      PRAGMA temp_store = MEMORY;

      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS file_metadata (
        path_lower TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        name TEXT NOT NULL,
        parent_dir_lower TEXT NOT NULL,
        parent_dir TEXT NOT NULL,
        is_directory INTEGER NOT NULL,
        extension TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        custom_fields_json TEXT NOT NULL DEFAULT '{}',
        ads_synced INTEGER NOT NULL DEFAULT 0,
        sync_source TEXT NOT NULL DEFAULT 'local',
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_file_metadata_parent
        ON file_metadata(parent_dir_lower);

      CREATE TABLE IF NOT EXISTS file_tags (
        file_path_lower TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (file_path_lower, tag_id),
        FOREIGN KEY (file_path_lower)
          REFERENCES file_metadata(path_lower)
          ON DELETE CASCADE
          ON UPDATE CASCADE,
        FOREIGN KEY (tag_id)
          REFERENCES tags(id)
          ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_file_tags_tag
        ON file_tags(tag_id);
    `);

    const metaCols = this.db.prepare('PRAGMA table_info(file_metadata)').all();
    const metaColNames = new Set(metaCols.map((c) => String(c.name)));
    if (!metaColNames.has('sync_source')) {
      this.db.exec(`ALTER TABLE file_metadata ADD COLUMN sync_source TEXT NOT NULL DEFAULT 'local'`);
      this.db.exec(`UPDATE file_metadata SET sync_source = 'ads' WHERE ads_synced = 1`);
    }
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  private mapTagRow(row: Record<string, unknown>): TagItem {
    const tag: TagItem = {
      id: String(row.id),
      name: String(row.name),
      color: String(row.color),
      description: String(row.description ?? ''),
      createdAt: String(row.created_at),
    };
    if (row.file_count !== undefined) {
      tag.fileCount = Number(row.file_count);
    }
    return tag;
  }

  private getTagsForPathKey(pathKey: string): TagItem[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, t.description, t.created_at
         FROM tags t
         INNER JOIN file_tags ft ON ft.tag_id = t.id
         WHERE ft.file_path_lower = ?
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all(pathKey);
    return rows.map((r) => this.mapTagRow(r));
  }

  private loadTagsByPathKeys(pathKeys: string[]): Map<string, TagItem[]> {
    const result = new Map<string, TagItem[]>();
    if (pathKeys.length === 0) return result;

    // Chunk queries to stay comfortably within SQLite variable limits
    const CHUNK_SIZE = 500;
    for (let i = 0; i < pathKeys.length; i += CHUNK_SIZE) {
      const chunk = pathKeys.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = this.db
        .prepare(
          `SELECT ft.file_path_lower, t.id, t.name, t.color, t.description, t.created_at
           FROM file_tags ft
           INNER JOIN tags t ON t.id = ft.tag_id
           WHERE ft.file_path_lower IN (${placeholders})
           ORDER BY t.name COLLATE NOCASE ASC`
        )
        .all(...chunk);
      for (const row of rows) {
        const key = String(row.file_path_lower);
        const list = result.get(key) ?? [];
        list.push(this.mapTagRow(row));
        result.set(key, list);
      }
    }
    return result;
  }

  private mapMetadataRow(row: Record<string, unknown>, tags: TagItem[]): StoredFileMetadataRecord {
    const adsSynced = Number(row.ads_synced) === 1;
    const rawSource = row.sync_source;
    const syncSource: MetadataSyncSource =
      rawSource === 'ads' || rawSource === 'sidecar' || rawSource === 'local'
        ? rawSource
        : adsSynced
          ? 'ads'
          : 'local';
    return {
      path: String(row.path),
      name: String(row.name),
      parentDir: String(row.parent_dir),
      isDirectory: Number(row.is_directory) === 1,
      extension: String(row.extension),
      tags,
      note: String(row.note ?? ''),
      customFields: parseCustomFields(String(row.custom_fields_json ?? '{}')),
      adsSynced,
      syncSource,
      updatedAt: String(row.updated_at),
    };
  }

  isInitialized(): boolean {
    const row = this.db
      .prepare('SELECT value FROM app_state WHERE key = ?')
      .get('initialized');
    return row?.value === '1';
  }

  markInitialized(): void {
    this.db
      .prepare(
        `INSERT INTO app_state (key, value) VALUES ('initialized', '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'`
      )
      .run();
  }

  listTags(): TagItem[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, t.description, t.created_at,
                COUNT(ft.file_path_lower) AS file_count
         FROM tags t
         LEFT JOIN file_tags ft ON ft.tag_id = t.id
         GROUP BY t.id
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all();
    return rows.map((r) => this.mapTagRow(r));
  }

  getTagById(id: string): TagItem | null {
    const row = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, t.description, t.created_at,
                COUNT(ft.file_path_lower) AS file_count
         FROM tags t
         LEFT JOIN file_tags ft ON ft.tag_id = t.id
         WHERE t.id = ?
         GROUP BY t.id`
      )
      .get(id);
    return row ? this.mapTagRow(row) : null;
  }

  getTagByName(name: string): TagItem | null {
    const row = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, t.description, t.created_at,
                COUNT(ft.file_path_lower) AS file_count
         FROM tags t
         LEFT JOIN file_tags ft ON ft.tag_id = t.id
         WHERE t.name = ? COLLATE NOCASE
         GROUP BY t.id`
      )
      .get(name.trim());
    return row ? this.mapTagRow(row) : null;
  }

  createTag(tag: Omit<TagItem, 'fileCount'>): TagItem {
    this.db
      .prepare(
        `INSERT INTO tags (id, name, color, description, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(tag.id, tag.name.trim(), tag.color, tag.description ?? '', tag.createdAt);
    return { ...tag, name: tag.name.trim(), fileCount: 0 };
  }

  updateTag(
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ): TagItem | null {
    const existing = this.getTagById(id);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextColor = patch.color !== undefined ? patch.color : existing.color;
    const nextDesc = patch.description !== undefined ? patch.description : existing.description;

    this.db
      .prepare('UPDATE tags SET name = ?, color = ?, description = ? WHERE id = ?')
      .run(nextName, nextColor, nextDesc, id);

    return this.getTagById(id);
  }

  deleteTag(id: string): string[] {
    const affected = this.getFilesByTagId(id);
    this.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
    return affected;
  }

  getFileMetadata(filePath: string): FileMetadata | null {
    const key = toPathKey(filePath);
    const row = this.db
      .prepare('SELECT * FROM file_metadata WHERE path_lower = ?')
      .get(key);
    if (!row) return null;
    const tags = this.getTagsForPathKey(key);
    const rec = this.mapMetadataRow(row, tags);
    return {
      path: rec.path,
      tags: rec.tags,
      note: rec.note,
      customFields: rec.customFields,
      adsSynced: rec.adsSynced,
      syncSource: rec.syncSource,
      updatedAt: rec.updatedAt,
    };
  }

  getMetadataForPaths(filePaths: string[]): Map<string, FileMetadata> {
    const map = new Map<string, FileMetadata>();
    if (filePaths.length === 0) return map;

    const keys = Array.from(new Set(filePaths.map((p) => toPathKey(p))));
    const tagsMap = this.loadTagsByPathKeys(keys);

    const CHUNK_SIZE = 500;
    for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
      const chunk = keys.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = this.db
        .prepare(`SELECT * FROM file_metadata WHERE path_lower IN (${placeholders})`)
        .all(...chunk);
      for (const row of rows) {
        const key = String(row.path_lower);
        const rec = this.mapMetadataRow(row, tagsMap.get(key) ?? []);
        map.set(key, {
          path: rec.path,
          tags: rec.tags,
          note: rec.note,
          customFields: rec.customFields,
          adsSynced: rec.adsSynced,
          syncSource: rec.syncSource,
          updatedAt: rec.updatedAt,
        });
      }
    }
    return map;
  }

  getMetadataByParentDir(parentDir: string): Map<string, FileMetadata> {
    const parentKey = toPathKey(parentDir);
    const rows = this.db
      .prepare('SELECT * FROM file_metadata WHERE parent_dir_lower = ?')
      .all(parentKey);
    const keys = rows.map((r) => String(r.path_lower));
    const tagsMap = this.loadTagsByPathKeys(keys);
    const map = new Map<string, FileMetadata>();
    for (const row of rows) {
      const key = String(row.path_lower);
      const rec = this.mapMetadataRow(row, tagsMap.get(key) ?? []);
      map.set(key, {
        path: rec.path,
        tags: rec.tags,
        note: rec.note,
        customFields: rec.customFields,
        adsSynced: rec.adsSynced,
        syncSource: rec.syncSource,
        updatedAt: rec.updatedAt,
      });
    }
    return map;
  }

  upsertFileMetadata(record: StoredFileMetadataInput): FileMetadata {
    const normPath = normalizeWindowsPath(record.path);
    const pathKey = toPathKey(normPath);
    const normParent = normalizeWindowsPath(record.parentDir);
    const parentKey = toPathKey(normParent);
    const customJson = JSON.stringify(record.customFields);
    const syncSource: MetadataSyncSource =
      record.syncSource ?? (record.adsSynced ? 'ads' : 'local');

    this.withTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO file_metadata (
             path_lower, path, name, parent_dir_lower, parent_dir,
             is_directory, extension, note, custom_fields_json, ads_synced, sync_source, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(path_lower) DO UPDATE SET
             path = excluded.path,
             name = excluded.name,
             parent_dir_lower = excluded.parent_dir_lower,
             parent_dir = excluded.parent_dir,
             is_directory = excluded.is_directory,
             extension = excluded.extension,
             note = excluded.note,
             custom_fields_json = excluded.custom_fields_json,
             ads_synced = excluded.ads_synced,
             sync_source = excluded.sync_source,
             updated_at = excluded.updated_at`
        )
        .run(
          pathKey,
          normPath,
          record.name,
          parentKey,
          normParent,
          record.isDirectory ? 1 : 0,
          record.extension.toLowerCase(),
          record.note,
          customJson,
          record.adsSynced ? 1 : 0,
          syncSource,
          record.updatedAt
        );

      this.db.prepare('DELETE FROM file_tags WHERE file_path_lower = ?').run(pathKey);
      const insertTag = this.db.prepare(
        'INSERT OR IGNORE INTO file_tags (file_path_lower, tag_id) VALUES (?, ?)'
      );
      for (const tagId of record.tagIds) {
        insertTag.run(pathKey, tagId);
      }
    });

    return this.getFileMetadata(normPath)!;
  }

  deleteFileMetadata(filePath: string): void {
    this.db
      .prepare('DELETE FROM file_metadata WHERE path_lower = ?')
      .run(toPathKey(filePath));
  }

  getFilesByTagId(tagId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT fm.path
         FROM file_metadata fm
         INNER JOIN file_tags ft ON ft.file_path_lower = fm.path_lower
         WHERE ft.tag_id = ?`
      )
      .all(tagId);
    return rows.map((r) => String(r.path));
  }

  renamePathPrefix(oldPath: string, newPath: string, isDirectory: boolean): void {
    const oldNorm = normalizeWindowsPath(oldPath);
    const newNorm = normalizeWindowsPath(newPath);
    const oldKey = toPathKey(oldNorm);
    const newKey = toPathKey(newNorm);
    if (oldKey === newKey) return;

    this.withTransaction(() => {
      // Clear any stale entries occupying the destination path(s)
      if (isDirectory) {
        const newPrefix = newKey.endsWith('\\') ? newKey : `${newKey}\\`;
        this.db
          .prepare('DELETE FROM file_metadata WHERE path_lower = ? OR substr(path_lower, 1, ?) = ?')
          .run(newKey, newPrefix.length, newPrefix);
      } else {
        this.db.prepare('DELETE FROM file_metadata WHERE path_lower = ?').run(newKey);
      }

      // Rename the exact entry if present
      const exactRow = this.db
        .prepare('SELECT is_directory FROM file_metadata WHERE path_lower = ?')
        .get(oldKey);
      if (exactRow) {
        const entryIsDir = Number(exactRow.is_directory) === 1;
        const newName = getBaseName(newNorm);
        const newParent = getParentDir(newNorm);
        const newExt = getExtension(newName, entryIsDir);
        this.db
          .prepare(
            `UPDATE file_metadata
             SET path_lower = ?, path = ?, name = ?, parent_dir_lower = ?, parent_dir = ?, extension = ?
             WHERE path_lower = ?`
          )
          .run(newKey, newNorm, newName, toPathKey(newParent), newParent, newExt, oldKey);
      }

      // Rename descendant entries when renaming/moving a directory
      if (isDirectory) {
        const oldPrefix = oldKey.endsWith('\\') ? oldKey : `${oldKey}\\`;
        const rows = this.db
          .prepare('SELECT path_lower, path, is_directory FROM file_metadata WHERE substr(path_lower, 1, ?) = ?')
          .all(oldPrefix.length, oldPrefix);
        const updateStmt = this.db.prepare(
          `UPDATE file_metadata
           SET path_lower = ?, path = ?, name = ?, parent_dir_lower = ?, parent_dir = ?, extension = ?
           WHERE path_lower = ?`
        );
        for (const row of rows) {
          const rowKey = String(row.path_lower);
          const rowPath = String(row.path);
          const rowIsDir = Number(row.is_directory) === 1;
          const relative = rowPath.slice(oldNorm.length);
          const childNewPath = normalizeWindowsPath(newNorm + relative);
          const childNewKey = toPathKey(childNewPath);
          const childName = getBaseName(childNewPath);
          const childParent = getParentDir(childNewPath);
          const childExt = getExtension(childName, rowIsDir);
          updateStmt.run(
            childNewKey,
            childNewPath,
            childName,
            toPathKey(childParent),
            childParent,
            childExt,
            rowKey
          );
        }
      }
    });
  }

  deletePathPrefix(targetPath: string, isDirectory: boolean): void {
    const key = toPathKey(targetPath);
    if (isDirectory) {
      const prefix = key.endsWith('\\') ? key : `${key}\\`;
      this.db
        .prepare('DELETE FROM file_metadata WHERE path_lower = ? OR substr(path_lower, 1, ?) = ?')
        .run(key, prefix.length, prefix);
    } else {
      this.db.prepare('DELETE FROM file_metadata WHERE path_lower = ?').run(key);
    }
  }

  queryAllFileMetadata(): StoredFileMetadataRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM file_metadata ORDER BY name COLLATE NOCASE ASC')
      .all();
    const keys = rows.map((r) => String(r.path_lower));
    const tagsMap = this.loadTagsByPathKeys(keys);
    return rows.map((row) =>
      this.mapMetadataRow(row, tagsMap.get(String(row.path_lower)) ?? [])
    );
  }

  close(): void {
    this.db.close();
  }
}

interface JsonFileRecord {
  path: string;
  name: string;
  parentDir: string;
  parentDirLower: string;
  isDirectory: boolean;
  extension: string;
  note: string;
  customFields: Record<string, string>;
  tagIds: string[];
  adsSynced: boolean;
  syncSource?: MetadataSyncSource;
  updatedAt: string;
}

interface JsonStoreState {
  version: 1;
  initialized: boolean;
  tags: Record<string, Omit<TagItem, 'fileCount'>>;
  files: Record<string, JsonFileRecord>;
}

export class JsonMetadataStore implements IMetadataStore {
  readonly backendName = 'json' as const;
  private readonly filePath: string;
  private state: JsonStoreState;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'iclassify-metadata.json');
    this.state = this.loadState();
  }

  private loadState(): JsonStoreState {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<JsonStoreState>;
      if (parsed && parsed.version === 1 && parsed.tags && parsed.files) {
        return {
          version: 1,
          initialized: Boolean(parsed.initialized),
          tags: parsed.tags,
          files: parsed.files,
        };
      }
    } catch {
      // create fresh state
    }
    return { version: 1, initialized: false, tags: {}, files: {} };
  }

  private persist(): void {
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  private countFilesByTag(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const file of Object.values(this.state.files)) {
      for (const tagId of file.tagIds) {
        counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
      }
    }
    return counts;
  }

  private resolveTags(tagIds: string[]): TagItem[] {
    const tags: TagItem[] = [];
    for (const id of tagIds) {
      const t = this.state.tags[id];
      if (t) tags.push({ ...t });
    }
    tags.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return tags;
  }

  private toMetadata(rec: JsonFileRecord): FileMetadata {
    const syncSource: MetadataSyncSource =
      rec.syncSource ?? (rec.adsSynced ? 'ads' : 'local');
    return {
      path: rec.path,
      tags: this.resolveTags(rec.tagIds),
      note: rec.note,
      customFields: { ...rec.customFields },
      adsSynced: rec.adsSynced,
      syncSource,
      updatedAt: rec.updatedAt,
    };
  }

  isInitialized(): boolean {
    return this.state.initialized;
  }

  markInitialized(): void {
    this.state.initialized = true;
    this.persist();
  }

  listTags(): TagItem[] {
    const counts = this.countFilesByTag();
    return Object.values(this.state.tags)
      .map((t) => ({ ...t, fileCount: counts.get(t.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  getTagById(id: string): TagItem | null {
    const t = this.state.tags[id];
    if (!t) return null;
    const counts = this.countFilesByTag();
    return { ...t, fileCount: counts.get(id) ?? 0 };
  }

  getTagByName(name: string): TagItem | null {
    const target = name.trim().toLowerCase();
    const match = Object.values(this.state.tags).find(
      (t) => t.name.toLowerCase() === target
    );
    if (!match) return null;
    return this.getTagById(match.id);
  }

  createTag(tag: Omit<TagItem, 'fileCount'>): TagItem {
    const trimmed = tag.name.trim();
    const existing = this.getTagByName(trimmed);
    if (existing) {
      throw new Error(`Tag "${trimmed}" already exists.`);
    }
    this.state.tags[tag.id] = {
      id: tag.id,
      name: trimmed,
      color: tag.color,
      description: tag.description ?? '',
      createdAt: tag.createdAt,
    };
    this.persist();
    return { ...this.state.tags[tag.id], fileCount: 0 };
  }

  updateTag(
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ): TagItem | null {
    const existing = this.state.tags[id];
    if (!existing) return null;

    if (patch.name !== undefined) {
      const nextName = patch.name.trim();
      const collision = Object.values(this.state.tags).find(
        (t) => t.id !== id && t.name.toLowerCase() === nextName.toLowerCase()
      );
      if (collision) {
        throw new Error(`Tag "${nextName}" already exists.`);
      }
      existing.name = nextName;
    }
    if (patch.color !== undefined) existing.color = patch.color;
    if (patch.description !== undefined) existing.description = patch.description;
    this.persist();
    return this.getTagById(id);
  }

  deleteTag(id: string): string[] {
    const affected: string[] = [];
    for (const file of Object.values(this.state.files)) {
      if (file.tagIds.includes(id)) {
        affected.push(file.path);
        file.tagIds = file.tagIds.filter((tid) => tid !== id);
      }
    }
    delete this.state.tags[id];
    this.persist();
    return affected;
  }

  getFileMetadata(filePath: string): FileMetadata | null {
    const rec = this.state.files[toPathKey(filePath)];
    return rec ? this.toMetadata(rec) : null;
  }

  getMetadataForPaths(filePaths: string[]): Map<string, FileMetadata> {
    const map = new Map<string, FileMetadata>();
    for (const p of filePaths) {
      const key = toPathKey(p);
      const rec = this.state.files[key];
      if (rec) map.set(key, this.toMetadata(rec));
    }
    return map;
  }

  getMetadataByParentDir(parentDir: string): Map<string, FileMetadata> {
    const parentKey = toPathKey(parentDir);
    const map = new Map<string, FileMetadata>();
    for (const [key, rec] of Object.entries(this.state.files)) {
      if (rec.parentDirLower === parentKey) {
        map.set(key, this.toMetadata(rec));
      }
    }
    return map;
  }

  upsertFileMetadata(record: StoredFileMetadataInput): FileMetadata {
    const normPath = normalizeWindowsPath(record.path);
    const pathKey = toPathKey(normPath);
    const normParent = normalizeWindowsPath(record.parentDir);
    const validTagIds = Array.from(
      new Set(record.tagIds.filter((id) => Boolean(this.state.tags[id])))
    );

    const syncSource: MetadataSyncSource =
      record.syncSource ?? (record.adsSynced ? 'ads' : 'local');
    const saved: JsonFileRecord = {
      path: normPath,
      name: record.name,
      parentDir: normParent,
      parentDirLower: toPathKey(normParent),
      isDirectory: record.isDirectory,
      extension: record.extension.toLowerCase(),
      note: record.note,
      customFields: { ...record.customFields },
      tagIds: validTagIds,
      adsSynced: record.adsSynced,
      syncSource,
      updatedAt: record.updatedAt,
    };

    this.state.files[pathKey] = saved;
    this.persist();
    return this.toMetadata(saved);
  }

  deleteFileMetadata(filePath: string): void {
    const key = toPathKey(filePath);
    if (key in this.state.files) {
      delete this.state.files[key];
      this.persist();
    }
  }

  getFilesByTagId(tagId: string): string[] {
    return Object.values(this.state.files)
      .filter((f) => f.tagIds.includes(tagId))
      .map((f) => f.path);
  }

  renamePathPrefix(oldPath: string, newPath: string, isDirectory: boolean): void {
    const oldNorm = normalizeWindowsPath(oldPath);
    const newNorm = normalizeWindowsPath(newPath);
    const oldKey = toPathKey(oldNorm);
    const newKey = toPathKey(newNorm);
    if (oldKey === newKey) return;

    const oldPrefix = oldKey.endsWith('\\') ? oldKey : `${oldKey}\\`;
    const newPrefix = newKey.endsWith('\\') ? newKey : `${newKey}\\`;

    // Clear target collisions first
    for (const key of Object.keys(this.state.files)) {
      if (key === newKey || (isDirectory && key.startsWith(newPrefix))) {
        delete this.state.files[key];
      }
    }

    const toAdd: Array<[string, JsonFileRecord]> = [];
    for (const [key, rec] of Object.entries(this.state.files)) {
      if (key === oldKey) {
        const newName = getBaseName(newNorm);
        const newParent = getParentDir(newNorm);
        delete this.state.files[key];
        toAdd.push([
          newKey,
          {
            ...rec,
            path: newNorm,
            name: newName,
            parentDir: newParent,
            parentDirLower: toPathKey(newParent),
            extension: getExtension(newName, rec.isDirectory),
          },
        ]);
      } else if (isDirectory && key.startsWith(oldPrefix)) {
        const relative = rec.path.slice(oldNorm.length);
        const childPath = normalizeWindowsPath(newNorm + relative);
        const childKey = toPathKey(childPath);
        const childName = getBaseName(childPath);
        const childParent = getParentDir(childPath);
        delete this.state.files[key];
        toAdd.push([
          childKey,
          {
            ...rec,
            path: childPath,
            name: childName,
            parentDir: childParent,
            parentDirLower: toPathKey(childParent),
            extension: getExtension(childName, rec.isDirectory),
          },
        ]);
      }
    }

    for (const [k, v] of toAdd) {
      this.state.files[k] = v;
    }
    if (toAdd.length > 0) this.persist();
  }

  deletePathPrefix(targetPath: string, isDirectory: boolean): void {
    const key = toPathKey(targetPath);
    const prefix = key.endsWith('\\') ? key : `${key}\\`;
    let changed = false;
    for (const k of Object.keys(this.state.files)) {
      if (k === key || (isDirectory && k.startsWith(prefix))) {
        delete this.state.files[k];
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  queryAllFileMetadata(): StoredFileMetadataRecord[] {
    return Object.values(this.state.files)
      .map((rec) => ({
        ...this.toMetadata(rec),
        name: rec.name,
        parentDir: rec.parentDir,
        isDirectory: rec.isDirectory,
        extension: rec.extension,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  close(): void {
    // No open handles to close.
  }
}

export function createMetadataStore(
  dataDir: string,
  preferred?: 'sqlite' | 'json'
): IMetadataStore {
  if (preferred === 'json') {
    return new JsonMetadataStore(dataDir);
  }
  try {
    return new SqliteMetadataStore(dataDir);
  } catch (err) {
    if (preferred === 'sqlite') throw err;
    return new JsonMetadataStore(dataDir);
  }
}
