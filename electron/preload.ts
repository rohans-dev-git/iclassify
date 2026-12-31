import { contextBridge, ipcRenderer } from 'electron';
import type { IClassifyApi, MetadataSearchQuery } from '../src/shared/types';

const api: IClassifyApi = {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getMemoryStats: () => ipcRenderer.invoke('app:get-memory'),
  onOpenDirectory: (cb: (dirPath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, dirPath: string) => cb(dirPath);
    ipcRenderer.on('app:open-directory', listener);
    return () => {
      ipcRenderer.removeListener('app:open-directory', listener);
    };
  },
  getQuickAccess: () => ipcRenderer.invoke('fs:get-quick-access'),
  getDrives: () => ipcRenderer.invoke('fs:get-drives'),
  listDirectory: (dirPath: string, options?: { showHidden?: boolean }) =>
    ipcRenderer.invoke('fs:list-directory', dirPath, options),
  watchDirectory: (dirPath: string) => ipcRenderer.invoke('fs:watch-directory', dirPath),
  onDirectoryChanged: (cb: (dirPath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, dirPath: string) => cb(dirPath);
    ipcRenderer.on('fs:directory-changed', listener);
    return () => {
      ipcRenderer.removeListener('fs:directory-changed', listener);
    };
  },
  createFolder: (parentDir: string, name: string) =>
    ipcRenderer.invoke('fs:create-folder', parentDir, name),
  createFile: (parentDir: string, name: string) =>
    ipcRenderer.invoke('fs:create-file', parentDir, name),
  renameItem: (oldPath: string, newName: string) =>
    ipcRenderer.invoke('fs:rename-item', oldPath, newName),
  deleteItems: (paths: string[], permanent?: boolean) =>
    ipcRenderer.invoke('fs:delete-items', paths, permanent),
  copyOrMoveItems: (sourcePaths: string[], targetDir: string, mode: 'copy' | 'move') =>
    ipcRenderer.invoke('fs:copy-or-move', sourcePaths, targetDir, mode),
  openItem: (filePath: string) => ipcRenderer.invoke('fs:open-item', filePath),
  revealInExplorer: (filePath: string) => ipcRenderer.invoke('fs:reveal-in-explorer', filePath),
  openTerminal: (dirPath: string) => ipcRenderer.invoke('fs:open-terminal', dirPath),
  readTextPreview: (filePath: string, maxBytes?: number) =>
    ipcRenderer.invoke('fs:read-text-preview', filePath, maxBytes),
  getProperties: (filePath: string) => ipcRenderer.invoke('fs:get-properties', filePath),
  copyTextToClipboard: (text: string) => ipcRenderer.invoke('app:copy-text', text),

  listTags: () => ipcRenderer.invoke('meta:list-tags'),
  createTag: (input: { name: string; color: string; description?: string }) =>
    ipcRenderer.invoke('meta:create-tag', input),
  updateTag: (
    id: string,
    patch: { name?: string; color?: string; description?: string }
  ) => ipcRenderer.invoke('meta:update-tag', id, patch),
  deleteTag: (id: string) => ipcRenderer.invoke('meta:delete-tag', id),

  getFileMetadata: (filePath: string) => ipcRenderer.invoke('meta:get-file-metadata', filePath),
  setFileMetadata: (
    filePath: string,
    input: { tagIds: string[]; note: string; customFields: Record<string, string> }
  ) => ipcRenderer.invoke('meta:set-file-metadata', filePath, input),
  applyBulkTags: (
    filePaths: string[],
    patch: { addTagIds?: string[]; removeTagIds?: string[] }
  ) => ipcRenderer.invoke('meta:apply-bulk-tags', filePaths, patch),
  syncDirectoryFromAds: (dirPath: string) => ipcRenderer.invoke('meta:sync-directory', dirPath),
  searchByMetadata: (query: MetadataSearchQuery) => ipcRenderer.invoke('meta:search', query),
  pruneMissingFiles: () => ipcRenderer.invoke('meta:prune-missing'),
};

contextBridge.exposeInMainWorld('iclassify', api);
