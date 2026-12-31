import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppInfo,
  DriveInfo,
  FileEntry,
  FileMetadata,
  MetadataSearchQuery,
  MetadataSearchResult,
  QuickAccessItem,
  TagItem,
} from '../shared/types';
import { getFileTypeLabel, getParentPath } from '../utils/formatters';

export type SortField = 'name' | 'tags' | 'modifiedAt' | 'type' | 'size';
export type SortDirection = 'asc' | 'desc';
export type ViewMode = 'details' | 'grid';
export type TagPanelTab = 'inspector' | 'labels' | 'search';

export interface ClipboardState {
  mode: 'copy' | 'cut';
  paths: string[];
}

export interface ToastMessage {
  text: string;
  color: 'success' | 'warning' | 'danger' | 'primary';
}

const DEFAULT_SEARCH_QUERY: MetadataSearchQuery = {
  text: '',
  tagIds: [],
  matchMode: 'AND',
  customFieldKey: '',
  customFieldValue: '',
  scope: 'global',
  category: 'all',
  onlyTagged: false,
};

function normalizeKey(p: string): string {
  return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

export function useExplorerState() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [quickAccess, setQuickAccess] = useState<QuickAccessItem[]>([]);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);

  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const currentDir = historyIndex >= 0 ? history[historyIndex] : '';

  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [dirError, setDirError] = useState<string | null>(null);

  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [lastSelectedPath, setLastSelectedPath] = useState<string | null>(null);

  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('details');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [showHidden, setShowHidden] = useState(false);

  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState<MetadataSearchQuery>(DEFAULT_SEARCH_QUERY);
  const [searchResult, setSearchResult] = useState<MetadataSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [quickSearchScope, setQuickSearchScope] = useState<'global' | 'folder'>('global');

  const [panelTab, setPanelTab] = useState<TagPanelTab>('inspector');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const currentDirRef = useRef(currentDir);
  currentDirRef.current = currentDir;
  const showHiddenRef = useRef(showHidden);
  showHiddenRef.current = showHidden;
  const isSearchActiveRef = useRef(isSearchActive);
  isSearchActiveRef.current = isSearchActive;
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;

  const showToast = useCallback((text: string, color: ToastMessage['color'] = 'primary') => {
    setToast({ text, color });
  }, []);

  const refreshTags = useCallback(async () => {
    if (!window.iclassify) return;
    const list = await window.iclassify.listTags();
    setTags(list);
  }, []);

  const refreshDrives = useCallback(async () => {
    if (!window.iclassify) return;
    const driveList = await window.iclassify.getDrives();
    setDrives(driveList);
  }, []);

  const patchEntriesMetadata = useCallback((updates: Record<string, FileMetadata | null>) => {
    const map = new Map<string, FileMetadata | null>();
    for (const [k, v] of Object.entries(updates)) {
      map.set(normalizeKey(k), v);
    }
    const applyPatch = (list: FileEntry[]): FileEntry[] =>
      list.map((entry) => {
        const key = normalizeKey(entry.path);
        if (!map.has(key)) return entry;
        return { ...entry, metadata: map.get(key) ?? null };
      });
    setEntries((prev) => applyPatch(prev));
    setSearchResult((prev) =>
      prev ? { ...prev, entries: applyPatch(prev.entries) } : prev
    );
  }, []);

  const loadDirectory = useCallback(
    async (dirPath: string, options?: { silent?: boolean; runAdsSync?: boolean }) => {
      if (!window.iclassify || !dirPath) return;
      if (!options?.silent) setLoading(true);
      setDirError(null);

      try {
        const list = await window.iclassify.listDirectory(dirPath, {
          showHidden: showHiddenRef.current,
        });
        if (currentDirRef.current && normalizeKey(currentDirRef.current) !== normalizeKey(dirPath)) {
          return;
        }
        setEntries(list);
        void window.iclassify.watchDirectory(dirPath);

        if (options?.runAdsSync) {
          void window.iclassify
            .syncDirectoryFromAds(dirPath)
            .then((syncRes) => {
              if (
                currentDirRef.current &&
                normalizeKey(currentDirRef.current) !== normalizeKey(dirPath)
              ) {
                return;
              }
              if (syncRes.syncedCount > 0) {
                patchEntriesMetadata(syncRes.metadataByPath);
                if (syncRes.discoveredTags > 0) {
                  void refreshTags();
                } else {
                  void refreshTags();
                }
              }
            })
            .catch(() => {
              // ignore background sync failures
            });
        }
      } catch (err) {
        setEntries([]);
        setDirError(err instanceof Error ? err.message : 'Unable to open this folder.');
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [patchEntriesMetadata, refreshTags]
  );

  const navigateTo = useCallback(
    (dirPath: string) => {
      if (!dirPath) return;
      setIsSearchActive(false);
      setSearchResult(null);
      setSelectedPaths(new Set());
      setLastSelectedPath(null);

      const MAX_HISTORY = 50;
      const sliced = history.slice(0, historyIndex + 1);
      const last = sliced[sliced.length - 1];
      if (!last || normalizeKey(last) !== normalizeKey(dirPath)) {
        const nextHistory = [...sliced, dirPath];
        const trimmed =
          nextHistory.length > MAX_HISTORY
            ? nextHistory.slice(nextHistory.length - MAX_HISTORY)
            : nextHistory;
        setHistory(trimmed);
        setHistoryIndex(trimmed.length - 1);
      }
      currentDirRef.current = dirPath;
      void loadDirectory(dirPath, { runAdsSync: true });
    },
    [history, historyIndex, loadDirectory]
  );

  const goBack = useCallback(() => {
    if (isSearchActive) {
      setIsSearchActive(false);
      setSearchResult(null);
      return;
    }
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    const target = history[nextIdx];
    setHistoryIndex(nextIdx);
    setSelectedPaths(new Set());
    setLastSelectedPath(null);
    currentDirRef.current = target;
    void loadDirectory(target, { runAdsSync: true });
  }, [history, historyIndex, isSearchActive, loadDirectory]);

  const goForward = useCallback(() => {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    setIsSearchActive(false);
    setSearchResult(null);
    setHistoryIndex(nextIdx);
    setSelectedPaths(new Set());
    setLastSelectedPath(null);
    currentDirRef.current = target;
    void loadDirectory(target, { runAdsSync: true });
  }, [history, historyIndex, loadDirectory]);

  const goUp = useCallback(() => {
    if (!currentDir) return;
    const parent = getParentPath(currentDir);
    if (parent && normalizeKey(parent) !== normalizeKey(currentDir)) {
      navigateTo(parent);
    }
  }, [currentDir, navigateTo]);

  const runSearch = useCallback(
    async (queryInput: MetadataSearchQuery) => {
      if (!window.iclassify) return;
      const effectiveQuery: MetadataSearchQuery = {
        ...queryInput,
        folderPath: queryInput.folderPath || currentDirRef.current,
      };
      setSearchQuery(effectiveQuery);
      setIsSearchActive(true);
      setSearching(true);
      setSelectedPaths(new Set());
      setLastSelectedPath(null);
      try {
        const result = await window.iclassify.searchByMetadata(effectiveQuery);
        setSearchResult(result);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Search failed.', 'danger');
      } finally {
        setSearching(false);
      }
    },
    [showToast]
  );

  const clearSearch = useCallback(() => {
    setIsSearchActive(false);
    setSearchResult(null);
    setSearchQuery((prev) => ({
      ...DEFAULT_SEARCH_QUERY,
      scope: prev.scope,
    }));
    setSelectedPaths(new Set());
    setLastSelectedPath(null);
  }, []);

  const refresh = useCallback(async () => {
    if (isSearchActiveRef.current) {
      await runSearch(searchQueryRef.current);
    } else if (currentDirRef.current) {
      await loadDirectory(currentDirRef.current, { runAdsSync: true });
    }
    await Promise.all([refreshTags(), refreshDrives()]);
  }, [loadDirectory, refreshDrives, refreshTags, runSearch]);

  const syncCurrentFolderAds = useCallback(async () => {
    if (!window.iclassify || !currentDirRef.current) return;
    try {
      const res = await window.iclassify.syncDirectoryFromAds(currentDirRef.current);
      patchEntriesMetadata(res.metadataByPath);
      await refreshTags();
      showToast(
        res.syncedCount > 0
          ? `Synced ${res.syncedCount} tagged item(s)${res.discoveredTags > 0 ? `, discovered ${res.discoveredTags} new label(s)` : ''}.`
          : 'No NTFS ADS tags found in this folder.',
        res.syncedCount > 0 ? 'success' : 'primary'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed.', 'danger');
    }
  }, [patchEntriesMetadata, refreshTags, showToast]);

  const filterByTag = useCallback(
    (tagId: string) => {
      void runSearch({
        ...DEFAULT_SEARCH_QUERY,
        tagIds: [tagId],
        matchMode: 'OR',
        scope: 'global',
        folderPath: currentDirRef.current,
      });
    },
    [runSearch]
  );

  const showAllTagged = useCallback(() => {
    void runSearch({
      ...DEFAULT_SEARCH_QUERY,
      scope: 'global',
      folderPath: currentDirRef.current,
    });
  }, [runSearch]);

  const navigateToRef = useRef(navigateTo);
  navigateToRef.current = navigateTo;

  // Initial startup load
  useEffect(() => {
    let active = true;
    if (!window.iclassify) {
      setLoading(false);
      setDirError('iClassify desktop bridge is unavailable. Please run inside Electron.');
      return;
    }

    (async () => {
      try {
        const [info, qa, drv, tagList] = await Promise.all([
          window.iclassify.getAppInfo(),
          window.iclassify.getQuickAccess(),
          window.iclassify.getDrives(),
          window.iclassify.listTags(),
        ]);
        if (!active) return;
        setAppInfo(info);
        setQuickAccess(qa);
        setDrives(drv);
        setTags(tagList);

        const initial =
          info.launchDir ??
          qa.find((i) => i.id === 'documents')?.path ??
          qa.find((i) => i.id === 'home')?.path ??
          drv[0]?.path ??
          'C:\\';
        setHistory([initial]);
        setHistoryIndex(0);
        currentDirRef.current = initial;
        await loadDirectory(initial, { runAdsSync: true });
      } catch (err) {
        if (!active) return;
        setDirError(err instanceof Error ? err.message : 'Failed to initialize file manager.');
        setLoading(false);
      }
    })();

    const unsub = window.iclassify.onDirectoryChanged((changedDir) => {
      if (
        !isSearchActiveRef.current &&
        currentDirRef.current &&
        normalizeKey(changedDir) === normalizeKey(currentDirRef.current)
      ) {
        void loadDirectory(currentDirRef.current, { silent: true });
      }
    });

    const unsubOpenDir = window.iclassify.onOpenDirectory?.((targetDir) => {
      navigateToRef.current(targetDir);
    });

    return () => {
      active = false;
      unsub();
      unsubOpenDir?.();
    };
  }, [loadDirectory]);

  // Reload directory when showHidden toggles
  const initialHiddenRef = useRef(true);
  useEffect(() => {
    if (initialHiddenRef.current) {
      initialHiddenRef.current = false;
      return;
    }
    if (!isSearchActive && currentDir) {
      void loadDirectory(currentDir, { silent: true });
    }
  }, [showHidden, currentDir, isSearchActive, loadDirectory]);

  const displayedEntries = useMemo(() => {
    const source = isSearchActive ? (searchResult?.entries ?? []) : entries;
    const sorted = [...source].sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      let cmp = 0;
      switch (sortField) {
        case 'name':
          cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
          break;
        case 'tags': {
          const at = a.metadata?.tags.map((t) => t.name).join(', ') ?? '';
          const bt = b.metadata?.tags.map((t) => t.name).join(', ') ?? '';
          cmp = at.localeCompare(bt, undefined, { sensitivity: 'base' });
          break;
        }
        case 'modifiedAt':
          cmp = new Date(a.modifiedAt).getTime() - new Date(b.modifiedAt).getTime();
          break;
        case 'type':
          cmp = getFileTypeLabel(a).localeCompare(getFileTypeLabel(b), undefined, {
            sensitivity: 'base',
          });
          break;
        case 'size':
          cmp = a.size - b.size;
          break;
      }
      if (cmp === 0) {
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [entries, isSearchActive, searchResult, sortField, sortDirection]);

  const selectedEntries = useMemo(() => {
    if (selectedPaths.size === 0) return [];
    const entryMap = new Map<string, FileEntry>();
    for (const e of displayedEntries) {
      entryMap.set(e.path, e);
    }
    return Array.from(selectedPaths)
      .map((p) => entryMap.get(p))
      .filter((e): e is FileEntry => Boolean(e));
  }, [displayedEntries, selectedPaths]);

  const toggleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortField(field);
        setSortDirection(field === 'modifiedAt' || field === 'size' ? 'desc' : 'asc');
      }
    },
    [sortField]
  );

  const selectItem = useCallback(
    (filePath: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
      if (modifiers.shiftKey && lastSelectedPath) {
        const idxA = displayedEntries.findIndex((e) => e.path === lastSelectedPath);
        const idxB = displayedEntries.findIndex((e) => e.path === filePath);
        if (idxA !== -1 && idxB !== -1) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const range = displayedEntries.slice(start, end + 1).map((e) => e.path);
          setSelectedPaths((prev) => {
            const next = modifiers.ctrlKey ? new Set(prev) : new Set<string>();
            for (const p of range) next.add(p);
            return next;
          });
          return;
        }
      }

      if (modifiers.ctrlKey) {
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          if (next.has(filePath)) next.delete(filePath);
          else next.add(filePath);
          return next;
        });
        setLastSelectedPath(filePath);
        return;
      }

      setSelectedPaths(new Set([filePath]));
      setLastSelectedPath(filePath);
    },
    [displayedEntries, lastSelectedPath]
  );

  const selectAll = useCallback(() => {
    setSelectedPaths(new Set(displayedEntries.map((e) => e.path)));
    if (displayedEntries.length > 0) {
      setLastSelectedPath(displayedEntries[displayedEntries.length - 1].path);
    }
  }, [displayedEntries]);

  const clearSelection = useCallback(() => {
    setSelectedPaths(new Set());
    setLastSelectedPath(null);
  }, []);

  const moveSelection = useCallback(
    (delta: 1 | -1) => {
      if (displayedEntries.length === 0) return;
      const currentIdx = lastSelectedPath
        ? displayedEntries.findIndex((e) => e.path === lastSelectedPath)
        : -1;
      const nextIdx =
        currentIdx === -1
          ? delta > 0
            ? 0
            : displayedEntries.length - 1
          : Math.max(0, Math.min(displayedEntries.length - 1, currentIdx + delta));
      const nextEntry = displayedEntries[nextIdx];
      setSelectedPaths(new Set([nextEntry.path]));
      setLastSelectedPath(nextEntry.path);
    },
    [displayedEntries, lastSelectedPath]
  );

  const openEntry = useCallback(
    async (entry: FileEntry) => {
      if (entry.isDirectory) {
        navigateTo(entry.path);
        return;
      }
      if (!window.iclassify) return;
      const res = await window.iclassify.openItem(entry.path);
      if (!res.ok) {
        showToast(res.error || 'Could not open file.', 'danger');
      }
    },
    [navigateTo, showToast]
  );

  const saveFileMetadata = useCallback(
    async (
      filePath: string,
      input: { tagIds: string[]; note: string; customFields: Record<string, string> }
    ) => {
      if (!window.iclassify) return;
      try {
        const res = await window.iclassify.setFileMetadata(filePath, input);
        patchEntriesMetadata({ [filePath]: res.metadata });
        await refreshTags();
        if (res.adsWarning) {
          showToast(`Saved locally (NTFS ADS warning: ${res.adsWarning})`, 'warning');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save metadata.', 'danger');
      }
    },
    [patchEntriesMetadata, refreshTags, showToast]
  );

  const applyBulkTags = useCallback(
    async (
      filePaths: string[],
      patch: { addTagIds?: string[]; removeTagIds?: string[] }
    ) => {
      if (!window.iclassify || filePaths.length === 0) return;
      const res = await window.iclassify.applyBulkTags(filePaths, patch);
      patchEntriesMetadata(res.updatedByPath);
      await refreshTags();
      if (res.adsWarnings.length > 0) {
        showToast(`Tags saved with ${res.adsWarnings.length} NTFS warning(s).`, 'warning');
      } else {
        showToast(
          filePaths.length === 1
            ? 'Label updated.'
            : `Updated labels on ${filePaths.length} items.`,
          'success'
        );
      }
    },
    [patchEntriesMetadata, refreshTags, showToast]
  );

  const createTag = useCallback(
    async (input: { name: string; color: string; description?: string }) => {
      if (!window.iclassify) return null;
      try {
        const created = await window.iclassify.createTag(input);
        await refreshTags();
        showToast(`Created label "${created.name}".`, 'success');
        return created;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to create label.', 'danger');
        return null;
      }
    },
    [refreshTags, showToast]
  );

  const updateTag = useCallback(
    async (id: string, patch: { name?: string; color?: string; description?: string }) => {
      if (!window.iclassify) return null;
      try {
        const res = await window.iclassify.updateTag(id, patch);
        await refresh();
        if (res.adsWarnings.length > 0) {
          showToast(`Label updated (${res.adsWarnings.length} NTFS sync warning(s)).`, 'warning');
        } else {
          showToast('Label updated.', 'success');
        }
        return res.tag;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update label.', 'danger');
        return null;
      }
    },
    [refresh, showToast]
  );

  const deleteTag = useCallback(
    async (id: string) => {
      if (!window.iclassify) return;
      try {
        const res = await window.iclassify.deleteTag(id);
        setSearchQuery((prev) => ({
          ...prev,
          tagIds: (prev.tagIds ?? []).filter((tid) => tid !== id),
        }));
        await refresh();
        if (res.adsWarnings.length > 0) {
          showToast(
            `Label deleted (${res.adsWarnings.length} NTFS sync warning(s)).`,
            'warning'
          );
        } else {
          showToast(
            `Label deleted (removed from ${res.affectedCount} item(s)).`,
            'success'
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete label.', 'danger');
      }
    },
    [refresh, showToast]
  );

  const pruneMissing = useCallback(async () => {
    if (!window.iclassify) return;
    const res = await window.iclassify.pruneMissingFiles();
    await refresh();
    showToast(
      res.removedCount > 0
        ? `Removed ${res.removedCount} missing file(s) from index.`
        : 'All indexed files exist on disk.',
      'success'
    );
  }, [refresh, showToast]);

  const pasteClipboard = useCallback(async () => {
    if (!window.iclassify || !clipboard || !currentDir) return;
    const res = await window.iclassify.copyOrMoveItems(
      clipboard.paths,
      currentDir,
      clipboard.mode === 'cut' ? 'move' : 'copy'
    );
    if (res.ok) {
      if (clipboard.mode === 'cut') setClipboard(null);
      showToast(
        `${clipboard.mode === 'cut' ? 'Moved' : 'Copied'} ${res.affectedPaths?.length ?? clipboard.paths.length} item(s).`,
        'success'
      );
      await refresh();
    } else {
      showToast(res.error || 'Paste operation failed.', 'danger');
      await refresh();
    }
  }, [clipboard, currentDir, refresh, showToast]);

  const moveItemsToFolder = useCallback(
    async (sourcePaths: string[], targetDir: string) => {
      if (!window.iclassify || sourcePaths.length === 0) return;
      const res = await window.iclassify.copyOrMoveItems(sourcePaths, targetDir, 'move');
      if (res.ok) {
        showToast(`Moved ${res.affectedPaths?.length ?? sourcePaths.length} item(s).`, 'success');
        await refresh();
      } else {
        showToast(res.error || 'Move failed.', 'danger');
      }
    },
    [refresh, showToast]
  );

  return {
    appInfo,
    quickAccess,
    drives,
    tags,
    currentDir,
    canGoBack: isSearchActive || historyIndex > 0,
    canGoForward: historyIndex >= 0 && historyIndex < history.length - 1,
    entries,
    displayedEntries,
    loading,
    dirError,
    selectedPaths,
    selectedEntries,
    clipboard,
    setClipboard,
    viewMode,
    setViewMode,
    sortField,
    setSortField,
    sortDirection,
    setSortDirection,
    toggleSort,
    showHidden,
    setShowHidden,
    isSearchActive,
    searchQuery,
    setSearchQuery,
    searchResult,
    searching,
    quickSearchScope,
    setQuickSearchScope,
    panelTab,
    setPanelTab,
    toast,
    setToast,
    showToast,
    navigateTo,
    goBack,
    goForward,
    goUp,
    refresh,
    runSearch,
    clearSearch,
    filterByTag,
    showAllTagged,
    syncCurrentFolderAds,
    selectItem,
    selectAll,
    clearSelection,
    moveSelection,
    openEntry,
    saveFileMetadata,
    applyBulkTags,
    createTag,
    updateTag,
    deleteTag,
    pruneMissing,
    pasteClipboard,
    moveItemsToFolder,
    refreshTags,
  };
}
