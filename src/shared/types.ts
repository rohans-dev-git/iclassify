export type FileCategory =
  | 'folder'
  | 'image'
  | 'document'
  | 'pdf'
  | 'audio'
  | 'video'
  | 'code'
  | 'archive'
  | 'executable'
  | 'other';

export interface TagItem {
  id: string;
  name: string;
  color: string;
  description: string;
  createdAt: string;
  fileCount?: number;
}

export interface AdsTagRef {
  name: string;
  color: string;
}

export interface AdsPayload {
  version: 1;
  tags: AdsTagRef[];
  note: string;
  customFields: Record<string, string>;
  updatedAt: string;
}

export type MetadataSyncSource = 'ads' | 'sidecar' | 'local';

export interface FileMetadata {
  path: string;
  tags: TagItem[];
  note: string;
  customFields: Record<string, string>;
  adsSynced: boolean;
  syncSource?: MetadataSyncSource;
  updatedAt: string;
}

export interface FileEntry {
  path: string;
  name: string;
  parentDir: string;
  isDirectory: boolean;
  isHidden: boolean;
  size: number;
  createdAt: string;
  modifiedAt: string;
  extension: string;
  category: FileCategory;
  metadata: FileMetadata | null;
}

export interface DriveInfo {
  path: string;
  label: string;
  totalBytes: number;
  freeBytes: number;
}

export interface QuickAccessItem {
  id: string;
  name: string;
  path: string;
  icon: string;
}

export interface FileProperties {
  path: string;
  name: string;
  parentDir: string;
  isDirectory: boolean;
  size: number;
  createdAt: string;
  modifiedAt: string;
  accessedAt: string;
  isReadOnly: boolean;
  isHidden: boolean;
  adsSupported: boolean;
  adsPresent: boolean;
  sidecarPresent?: boolean;
  adsPayload: AdsPayload | null;
}

export interface MetadataSearchQuery {
  text?: string;
  tagIds?: string[];
  matchMode?: 'AND' | 'OR';
  customFieldKey?: string;
  customFieldValue?: string;
  scope: 'global' | 'folder' | 'recursive';
  folderPath?: string;
  category?: FileCategory | 'all';
  onlyTagged?: boolean;
}

export interface MetadataSearchResult {
  entries: FileEntry[];
  total: number;
  scope: MetadataSearchQuery['scope'];
  missingCount: number;
  truncated?: boolean;
}

export interface OperationResult {
  ok: boolean;
  error?: string;
  affectedPaths?: string[];
  adsWarnings?: string[];
}

export interface TextPreviewResult {
  ok: boolean;
  content?: string;
  truncated?: boolean;
  isBinary?: boolean;
  error?: string;
}

export interface DirectorySyncResult {
  syncedCount: number;
  discoveredTags: number;
  metadataByPath: Record<string, FileMetadata>;
}

export interface BulkTagResult {
  updatedByPath: Record<string, FileMetadata | null>;
  adsWarnings: string[];
}

export interface MemoryStats {
  mainRssBytes: number;
  mainHeapBytes: number;
}

export interface AppInfo {
  backendName: 'sqlite' | 'json';
  adsStreamName: string;
  platform: string;
  userDataDir: string;
  launchDir?: string | null;
}

export interface IClassifyApi {
  getAppInfo(): Promise<AppInfo>;
  getMemoryStats(): Promise<MemoryStats>;
  onOpenDirectory(cb: (dirPath: string) => void): () => void;
  getQuickAccess(): Promise<QuickAccessItem[]>;
  getDrives(): Promise<DriveInfo[]>;
  listDirectory(dirPath: string, options?: { showHidden?: boolean }): Promise<FileEntry[]>;
  watchDirectory(dirPath: string): Promise<void>;
  onDirectoryChanged(cb: (dirPath: string) => void): () => void;
  createFolder(parentDir: string, name: string): Promise<OperationResult>;
  createFile(parentDir: string, name: string): Promise<OperationResult>;
  renameItem(oldPath: string, newName: string): Promise<OperationResult>;
  deleteItems(paths: string[], permanent?: boolean): Promise<OperationResult>;
  copyOrMoveItems(
    sourcePaths: string[],
    targetDir: string,
    mode: 'copy' | 'move'
  ): Promise<OperationResult>;
  openItem(filePath: string): Promise<OperationResult>;
  revealInExplorer(filePath: string): Promise<void>;
  openTerminal(dirPath: string): Promise<OperationResult>;
  readTextPreview(filePath: string, maxBytes?: number): Promise<TextPreviewResult>;
  getProperties(filePath: string): Promise<FileProperties>;
  copyTextToClipboard(text: string): Promise<void>;

  listTags(): Promise<TagItem[]>;
  createTag(input: { name: string; color: string; description?: string }): Promise<TagItem>;
  updateTag(
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ): Promise<{ tag: TagItem | null; adsWarnings: string[] }>;
  deleteTag(id: string): Promise<{ ok: boolean; affectedCount: number; adsWarnings: string[] }>;

  getFileMetadata(filePath: string): Promise<FileMetadata | null>;
  setFileMetadata(
    filePath: string,
    input: { tagIds: string[]; note: string; customFields: Record<string, string> }
  ): Promise<{ metadata: FileMetadata | null; adsWarning?: string }>;
  applyBulkTags(
    filePaths: string[],
    patch: { addTagIds?: string[]; removeTagIds?: string[] }
  ): Promise<BulkTagResult>;
  syncDirectoryFromAds(dirPath: string): Promise<DirectorySyncResult>;
  searchByMetadata(query: MetadataSearchQuery): Promise<MetadataSearchResult>;
  pruneMissingFiles(): Promise<{ removedCount: number }>;
}

export const TAG_COLOR_PALETTE: readonly string[] = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // amber
  '#22c55e', // green
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#6366f1', // indigo
  '#a855f7', // purple
  '#ec4899', // pink
  '#64748b', // slate
  '#78716c', // stone
];
