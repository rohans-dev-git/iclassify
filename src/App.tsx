import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IonApp } from '@ionic/react';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import {
  ConfirmDialog,
  DeleteConfirmModal,
  NamePromptModal,
  PropertiesModal,
  TagEditModal,
  type NamePromptState,
} from './components/Dialogs';
import { FileBrowser } from './components/FileBrowser';
import { Sidebar } from './components/Sidebar';
import { TagPanel } from './components/TagPanel';
import { TopBar } from './components/TopBar';
import { useExplorerState } from './hooks/useExplorerState';
import type { FileEntry, MemoryStats, MetadataSearchQuery, TagItem } from './shared/types';
import { formatBytes, isEditableElement } from './utils/formatters';

const THEME_STORAGE_KEY = 'iclassify.theme';

export const App: React.FC = () => {
  const explorer = useExplorerState();

  // Dark-first futuristic Linux workstation aesthetic (persisted once toggled)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === null ? true : saved === 'dark';
    } catch {
      return true;
    }
  });
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(216);
  const [rightPanelWidth, setRightPanelWidth] = useState(312);
  const [draggingSplitter, setDraggingSplitter] = useState<'left' | 'right' | null>(null);

  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [quickSearchText, setQuickSearchText] = useState('');
  const quickSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [namePrompt, setNamePrompt] = useState<NamePromptState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ paths: string[]; permanent: boolean } | null>(
    null
  );
  const [editingTag, setEditingTag] = useState<TagItem | null>(null);
  const [deletingTag, setDeletingTag] = useState<TagItem | null>(null);
  const [propertiesPath, setPropertiesPath] = useState<string | null>(null);
  const [memStats, setMemStats] = useState<MemoryStats | null>(null);

  // Sync theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('ion-palette-dark', darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  // Clear quick search text when search is cleared
  useEffect(() => {
    if (!explorer.isSearchActive && quickSearchText) {
      setQuickSearchText('');
    }
  }, [explorer.isSearchActive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-dismiss lightweight HUD toast
  useEffect(() => {
    if (!explorer.toast) return;
    const timer = setTimeout(() => explorer.setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [explorer.toast, explorer.setToast]);

  // Low-overhead RAM telemetry poll (every 15s, paused when hidden)
  useEffect(() => {
    if (!window.iclassify?.getMemoryStats) return;
    let active = true;
    const fetchMem = () => {
      if (document.hidden) return;
      void window.iclassify
        .getMemoryStats()
        .then((stats) => {
          if (active) setMemStats(stats);
        })
        .catch(() => {
          // ignore
        });
    };
    fetchMem();
    const interval = setInterval(fetchMem, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Splitter drag handling
  useEffect(() => {
    if (!draggingSplitter) return;
    const onMove = (e: MouseEvent) => {
      if (draggingSplitter === 'left') {
        const next = Math.max(165, Math.min(360, e.clientX));
        setSidebarWidth(next);
      } else {
        const next = Math.max(255, Math.min(520, window.innerWidth - e.clientX));
        setRightPanelWidth(next);
      }
    };
    const onUp = () => setDraggingSplitter(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplitter]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (namePrompt || deleteTarget || editingTag || deletingTag || propertiesPath) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setIsEditingAddress(true);
        return;
      }
      if (mod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        void explorer.refresh();
        return;
      }
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        explorer.goBack();
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        explorer.goForward();
        return;
      }

      if (isEditableElement(e.target)) return;

      if (mod && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setNamePrompt({ kind: 'new-folder', initialValue: 'New Folder' });
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        explorer.selectAll();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        if (explorer.selectedPaths.size > 0) {
          e.preventDefault();
          explorer.setClipboard({ mode: 'copy', paths: Array.from(explorer.selectedPaths) });
          explorer.showToast(`Copied ${explorer.selectedPaths.size} item(s).`, 'primary');
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'x') {
        if (explorer.selectedPaths.size > 0) {
          e.preventDefault();
          explorer.setClipboard({ mode: 'cut', paths: Array.from(explorer.selectedPaths) });
          explorer.showToast(`Cut ${explorer.selectedPaths.size} item(s).`, 'primary');
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        if (explorer.clipboard) {
          e.preventDefault();
          void explorer.pasteClipboard();
        }
        return;
      }
      if (e.key === 'Delete') {
        if (explorer.selectedPaths.size > 0) {
          e.preventDefault();
          setDeleteTarget({
            paths: Array.from(explorer.selectedPaths),
            permanent: e.shiftKey,
          });
        }
        return;
      }
      if (e.key === 'F2') {
        if (explorer.selectedEntries.length === 1) {
          e.preventDefault();
          const entry = explorer.selectedEntries[0];
          setNamePrompt({
            kind: 'rename',
            initialValue: entry.name,
            targetPath: entry.path,
          });
        }
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        explorer.goUp();
        return;
      }
      if (e.key === 'Enter') {
        if (explorer.selectedEntries.length === 1) {
          e.preventDefault();
          void explorer.openEntry(explorer.selectedEntries[0]);
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        explorer.moveSelection(1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        explorer.moveSelection(-1);
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (explorer.selectedPaths.size > 0) {
          explorer.clearSelection();
        } else if (explorer.isSearchActive) {
          explorer.clearSearch();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [explorer, namePrompt, deleteTarget, editingTag, deletingTag, propertiesPath, contextMenu]);

  const handleQuickSearchChange = (text: string) => {
    setQuickSearchText(text);
    if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);

    quickSearchTimerRef.current = setTimeout(() => {
      const trimmed = text.trim();
      if (!trimmed) {
        if (
          explorer.isSearchActive &&
          (explorer.searchQuery.tagIds?.length ?? 0) === 0 &&
          !explorer.searchQuery.customFieldKey &&
          !explorer.searchQuery.customFieldValue
        ) {
          explorer.clearSearch();
        }
        return;
      }

      void explorer.runSearch({
        ...explorer.searchQuery,
        text: trimmed,
        scope: explorer.quickSearchScope,
        folderPath: explorer.currentDir,
      });
    }, 200);
  };

  const handleUpdateSearchQuery = (patch: Partial<MetadataSearchQuery>) => {
    const next: MetadataSearchQuery = { ...explorer.searchQuery, ...patch };
    const noFilters =
      !next.text?.trim() &&
      (next.tagIds?.length ?? 0) === 0 &&
      !next.customFieldKey?.trim() &&
      !next.customFieldValue?.trim() &&
      (!next.category || next.category === 'all');
    if (noFilters && patch.scope === undefined) {
      explorer.clearSearch();
    } else {
      void explorer.runSearch(next);
    }
  };

  const handleNamePromptConfirm = async (value: string) => {
    const activePrompt = namePrompt;
    setNamePrompt(null);
    if (!activePrompt || !window.iclassify) return;

    if (activePrompt.kind === 'new-folder') {
      const res = await window.iclassify.createFolder(explorer.currentDir, value);
      if (res.ok) {
        explorer.showToast(`Created directory "${value}".`, 'success');
        await explorer.refresh();
      } else {
        explorer.showToast(res.error || 'Could not create directory.', 'danger');
      }
    } else if (activePrompt.kind === 'new-file') {
      const res = await window.iclassify.createFile(explorer.currentDir, value);
      if (res.ok) {
        explorer.showToast(`Created file "${value}".`, 'success');
        await explorer.refresh();
      } else {
        explorer.showToast(res.error || 'Could not create file.', 'danger');
      }
    } else if (activePrompt.kind === 'rename' && activePrompt.targetPath) {
      const res = await window.iclassify.renameItem(activePrompt.targetPath, value);
      if (res.ok) {
        explorer.showToast(`Renamed to "${value}".`, 'success');
        explorer.clearSelection();
        await explorer.refresh();
      } else {
        explorer.showToast(res.error || 'Could not rename item.', 'danger');
      }
    }
  };

  const handleDeleteConfirm = async (permanent: boolean) => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target || !window.iclassify) return;

    const res = await window.iclassify.deleteItems(target.paths, permanent);
    if (res.ok) {
      explorer.showToast(
        permanent
          ? `Permanently deleted ${res.affectedPaths?.length ?? target.paths.length} item(s).`
          : `Moved ${res.affectedPaths?.length ?? target.paths.length} item(s) to Recycle Bin.`,
        'success'
      );
      explorer.clearSelection();
      await explorer.refresh();
    } else {
      explorer.showToast(res.error || 'Delete failed.', 'danger');
      await explorer.refresh();
    }
  };

  const handleCutSelected = () => {
    if (explorer.selectedPaths.size === 0) return;
    explorer.setClipboard({ mode: 'cut', paths: Array.from(explorer.selectedPaths) });
    explorer.showToast(`Cut ${explorer.selectedPaths.size} item(s).`, 'primary');
  };

  const handleCopySelected = () => {
    if (explorer.selectedPaths.size === 0) return;
    explorer.setClipboard({ mode: 'copy', paths: Array.from(explorer.selectedPaths) });
    explorer.showToast(`Copied ${explorer.selectedPaths.size} item(s).`, 'primary');
  };

  const handleReveal = (filePath: string) => {
    if (!window.iclassify || !filePath) return;
    void window.iclassify.revealInExplorer(filePath);
  };

  const handleOpenTerminal = async (dirPath: string) => {
    if (!window.iclassify || !dirPath) return;
    const res = await window.iclassify.openTerminal(dirPath);
    if (!res.ok) {
      explorer.showToast(res.error || 'Could not open terminal.', 'danger');
    }
  };

  const handleContextMenuOpen = (e: React.MouseEvent, target: FileEntry | null) => {
    setContextMenu({ x: e.clientX, y: e.clientY, target });
  };

  const totalSelectedBytes = useMemo(
    () =>
      explorer.selectedEntries.reduce(
        (sum, e) => (e.isDirectory ? sum : sum + e.size),
        0
      ),
    [explorer.selectedEntries]
  );

  const memLabel = memStats ? `${Math.round(memStats.mainRssBytes / 1048576)} MB` : null;

  return (
    <IonApp>
      <div className="ic-app-shell">
        <TopBar
          currentDir={explorer.currentDir}
          canGoBack={explorer.canGoBack}
          canGoForward={explorer.canGoForward}
          selectedCount={explorer.selectedPaths.size}
          hasClipboard={Boolean(explorer.clipboard)}
          viewMode={explorer.viewMode}
          sortField={explorer.sortField}
          sortDirection={explorer.sortDirection}
          showHidden={explorer.showHidden}
          darkMode={darkMode}
          showRightPanel={showRightPanel}
          searchText={quickSearchText}
          quickSearchScope={explorer.quickSearchScope}
          addressInputRef={addressInputRef}
          searchInputRef={searchInputRef}
          isEditingAddress={isEditingAddress}
          setIsEditingAddress={setIsEditingAddress}
          onBack={explorer.goBack}
          onForward={explorer.goForward}
          onUp={explorer.goUp}
          onRefresh={() => void explorer.refresh()}
          onNavigate={explorer.navigateTo}
          onSearchTextChange={handleQuickSearchChange}
          onSearchSubmit={(text) => {
            if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);
            if (text.trim()) {
              void explorer.runSearch({
                ...explorer.searchQuery,
                text: text.trim(),
                scope: explorer.quickSearchScope,
                folderPath: explorer.currentDir,
              });
            }
          }}
          onClearSearch={() => {
            if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);
            setQuickSearchText('');
            explorer.clearSearch();
          }}
          onToggleQuickScope={() => {
            const next = explorer.quickSearchScope === 'global' ? 'folder' : 'global';
            explorer.setQuickSearchScope(next);
            if (quickSearchText.trim()) {
              void explorer.runSearch({
                ...explorer.searchQuery,
                text: quickSearchText.trim(),
                scope: next,
                folderPath: explorer.currentDir,
              });
            }
          }}
          onToggleTheme={() => setDarkMode((prev) => !prev)}
          onToggleRightPanel={() => setShowRightPanel((prev) => !prev)}
          onNewFolder={() => setNamePrompt({ kind: 'new-folder', initialValue: 'New Folder' })}
          onNewFile={() => setNamePrompt({ kind: 'new-file', initialValue: 'New File.txt' })}
          onCut={handleCutSelected}
          onCopy={handleCopySelected}
          onPaste={() => void explorer.pasteClipboard()}
          onRename={() => {
            if (explorer.selectedEntries.length === 1) {
              const entry = explorer.selectedEntries[0];
              setNamePrompt({ kind: 'rename', initialValue: entry.name, targetPath: entry.path });
            }
          }}
          onDelete={() => {
            if (explorer.selectedPaths.size > 0) {
              setDeleteTarget({
                paths: Array.from(explorer.selectedPaths),
                permanent: false,
              });
            }
          }}
          onOpenSelected={() => {
            if (explorer.selectedEntries.length === 1) {
              void explorer.openEntry(explorer.selectedEntries[0]);
            }
          }}
          onRevealSelected={() => {
            const pathToShow =
              explorer.selectedEntries[0]?.path ?? explorer.currentDir;
            handleReveal(pathToShow);
          }}
          onViewModeChange={explorer.setViewMode}
          onSortChange={(field, dir) => {
            explorer.setSortField(field);
            explorer.setSortDirection(dir);
          }}
          onShowHiddenChange={explorer.setShowHidden}
          onSyncAds={() => void explorer.syncCurrentFolderAds()}
        />

        <div className="ic-workspace">
          <Sidebar
            width={sidebarWidth}
            quickAccess={explorer.quickAccess}
            drives={explorer.drives}
            tags={explorer.tags}
            currentDir={explorer.currentDir}
            isSearchActive={explorer.isSearchActive}
            activeTagIds={explorer.searchQuery.tagIds ?? []}
            onNavigate={explorer.navigateTo}
            onFilterByTag={(tagId) => explorer.filterByTag(tagId)}
            onShowAllTagged={explorer.showAllTagged}
            onOpenManageLabels={() => {
              setShowRightPanel(true);
              explorer.setPanelTab('labels');
            }}
            onDropFilesOnFolder={(paths, targetDir) =>
              void explorer.moveItemsToFolder(paths, targetDir)
            }
            onDropFilesOnTag={(paths, tagId) =>
              void explorer.applyBulkTags(paths, { addTagIds: [tagId] })
            }
          />

          <div
            className={`ic-splitter ${draggingSplitter === 'left' ? 'is-dragging' : ''}`}
            onMouseDown={() => setDraggingSplitter('left')}
          />

          <FileBrowser
            currentDir={explorer.currentDir}
            entries={explorer.displayedEntries}
            loading={explorer.loading}
            searching={explorer.searching}
            dirError={explorer.dirError}
            viewMode={explorer.viewMode}
            sortField={explorer.sortField}
            sortDirection={explorer.sortDirection}
            selectedPaths={explorer.selectedPaths}
            clipboard={explorer.clipboard}
            isSearchActive={explorer.isSearchActive}
            searchQuery={explorer.searchQuery}
            searchResult={explorer.searchResult}
            tags={explorer.tags}
            onToggleSort={explorer.toggleSort}
            onSelectItem={explorer.selectItem}
            onClearSelection={explorer.clearSelection}
            onOpenEntry={(entry) => void explorer.openEntry(entry)}
            onContextMenu={handleContextMenuOpen}
            onDropFilesOnFolder={(paths, targetDir) =>
              void explorer.moveItemsToFolder(paths, targetDir)
            }
            onUpdateSearchQuery={handleUpdateSearchQuery}
            onClearSearch={() => {
              if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);
              setQuickSearchText('');
              explorer.clearSearch();
            }}
            onFilterByTag={(tagId) => explorer.filterByTag(tagId)}
            onPruneMissing={() => void explorer.pruneMissing()}
          />

          {showRightPanel && (
            <>
              <div
                className={`ic-splitter ${draggingSplitter === 'right' ? 'is-dragging' : ''}`}
                onMouseDown={() => setDraggingSplitter('right')}
              />
              <TagPanel
                width={rightPanelWidth}
                tab={explorer.panelTab}
                onTabChange={explorer.setPanelTab}
                currentDir={explorer.currentDir}
                selectedEntries={explorer.selectedEntries}
                tags={explorer.tags}
                searchQuery={explorer.searchQuery}
                onSaveFileMetadata={explorer.saveFileMetadata}
                onApplyBulkTags={explorer.applyBulkTags}
                onCreateTag={explorer.createTag}
                onEditTagModal={(tag) => setEditingTag(tag)}
                onDeleteTagConfirm={(tag) => setDeletingTag(tag)}
                onFilterByTag={(tagId) => explorer.filterByTag(tagId)}
                onRunSearch={(q) => void explorer.runSearch(q)}
                onResetSearch={() => {
                  if (quickSearchTimerRef.current) clearTimeout(quickSearchTimerRef.current);
                  setQuickSearchText('');
                  explorer.clearSearch();
                }}
                onSyncAds={() => void explorer.syncCurrentFolderAds()}
                onPruneMissing={() => void explorer.pruneMissing()}
                onOpenEntry={(entry) => void explorer.openEntry(entry)}
                onRevealPath={handleReveal}
                onOpenProperties={(p) => setPropertiesPath(p)}
              />
            </>
          )}
        </div>

        {/* Waybar / Powerline Statusline */}
        <footer className="ic-statusbar">
          <div className="ic-status-group">
            <span className={`ic-status-mode ${explorer.isSearchActive ? 'is-query' : ''}`}>
              {explorer.isSearchActive ? 'QUERY' : 'NORMAL'}
            </span>
            <span>
              {explorer.displayedEntries.length}{' '}
              {explorer.displayedEntries.length === 1 ? 'ITEM' : 'ITEMS'}
            </span>
            {explorer.selectedPaths.size > 0 && (
              <span style={{ color: 'var(--ic-text)' }}>
                SEL {explorer.selectedPaths.size}
                {totalSelectedBytes > 0 ? ` (${formatBytes(totalSelectedBytes)})` : ''}
              </span>
            )}
            {explorer.clipboard && (
              <span style={{ color: 'var(--ic-accent)', fontWeight: 600 }}>
                CLIP {explorer.clipboard.paths.length} [{explorer.clipboard.mode.toUpperCase()}]
              </span>
            )}
          </div>
          <div className="ic-status-group ic-status-segment">
            {memLabel && (
              <span title="Electron main process RSS memory usage">MEM {memLabel}</span>
            )}
            <span
              title={`Metadata stored in NTFS stream :${
                explorer.appInfo?.adsStreamName ?? 'iclassify.meta'
              }, folder sidecar .iclassify.meta.json (for FAT32/exFAT), and local ${
                explorer.appInfo?.backendName ?? 'index'
              } database`}
            >
              ADS/SIDECAR //{' '}
              {explorer.appInfo?.backendName === 'sqlite'
                ? 'SQLITE'
                : explorer.appInfo?.backendName === 'json'
                  ? 'JSON'
                  : 'INDEX'}
            </span>
          </div>
        </footer>

        {/* Context Menu */}
        {contextMenu && (
          <ContextMenu
            menu={contextMenu}
            selectedEntries={explorer.selectedEntries}
            tags={explorer.tags}
            hasClipboard={Boolean(explorer.clipboard)}
            currentDir={explorer.currentDir}
            onClose={() => setContextMenu(null)}
            onOpen={(entry) => void explorer.openEntry(entry)}
            onReveal={handleReveal}
            onOpenTerminal={(dir) => void handleOpenTerminal(dir)}
            onToggleTag={(paths, tagId, shouldAdd) =>
              void explorer.applyBulkTags(
                paths,
                shouldAdd ? { addTagIds: [tagId] } : { removeTagIds: [tagId] }
              )
            }
            onCut={handleCutSelected}
            onCopy={handleCopySelected}
            onPaste={() => void explorer.pasteClipboard()}
            onRename={() => {
              const target = contextMenu.target ?? explorer.selectedEntries[0];
              if (target) {
                setNamePrompt({
                  kind: 'rename',
                  initialValue: target.name,
                  targetPath: target.path,
                });
              }
            }}
            onDelete={() => {
              const paths =
                explorer.selectedPaths.size > 0
                  ? Array.from(explorer.selectedPaths)
                  : contextMenu.target
                    ? [contextMenu.target.path]
                    : [];
              if (paths.length > 0) setDeleteTarget({ paths, permanent: false });
            }}
            onCopyPath={(text) => {
              if (window.iclassify) {
                void window.iclassify.copyTextToClipboard(text);
                explorer.showToast('Path copied to clipboard.', 'success');
              }
            }}
            onProperties={(p) => setPropertiesPath(p)}
          />
        )}

        {/* Lightweight Native Dialogs */}
        <NamePromptModal
          prompt={namePrompt}
          onCancel={() => setNamePrompt(null)}
          onConfirm={(val) => void handleNamePromptConfirm(val)}
        />

        <DeleteConfirmModal
          paths={deleteTarget?.paths ?? null}
          defaultPermanent={deleteTarget?.permanent}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={(perm) => void handleDeleteConfirm(perm)}
        />

        <TagEditModal
          tag={editingTag}
          onCancel={() => setEditingTag(null)}
          onSave={(patch) => {
            if (!editingTag) return;
            const id = editingTag.id;
            setEditingTag(null);
            void explorer.updateTag(id, patch);
          }}
        />

        <PropertiesModal
          filePath={propertiesPath}
          onClose={() => setPropertiesPath(null)}
        />

        <ConfirmDialog
          isOpen={Boolean(deletingTag)}
          title="Delete Label"
          message={
            deletingTag
              ? `Remove "${deletingTag.name}" from all ${
                  deletingTag.fileCount ?? 0
                } tagged item(s) and update portable metadata?`
              : ''
          }
          confirmLabel="DELETE"
          destructive
          onCancel={() => setDeletingTag(null)}
          onConfirm={() => {
            if (deletingTag) {
              const id = deletingTag.id;
              setDeletingTag(null);
              void explorer.deleteTag(id);
            }
          }}
        />

        {/* Lightweight HUD Toast */}
        {explorer.toast && (
          <div
            className={`ic-hud-toast is-${explorer.toast.color}`}
            onClick={() => explorer.setToast(null)}
          >
            {explorer.toast.text}
          </div>
        )}
      </div>
    </IonApp>
  );
};
