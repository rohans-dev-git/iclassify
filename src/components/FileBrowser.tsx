import React, { useState } from 'react';
import { IonButton, IonIcon, IonSpinner } from '@ionic/react';
import {
  arrowDownOutline,
  arrowUpOutline,
  closeOutline,
  documentTextOutline,
  folderOpenOutline,
  searchOutline,
  warningOutline,
} from 'ionicons/icons';
import type { ClipboardState, SortDirection, SortField, ViewMode } from '../hooks/useExplorerState';
import type { FileEntry, MetadataSearchQuery, MetadataSearchResult, TagItem } from '../shared/types';
import {
  buildPreviewUrl,
  formatBytes,
  formatDate,
  getCategoryColor,
  getCategoryIcon,
  getContrastTextColor,
  getFileTypeLabel,
} from '../utils/formatters';

interface FileBrowserProps {
  entries: FileEntry[];
  loading: boolean;
  searching: boolean;
  dirError: string | null;
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  selectedPaths: Set<string>;
  clipboard: ClipboardState | null;
  isSearchActive: boolean;
  searchQuery: MetadataSearchQuery;
  searchResult: MetadataSearchResult | null;
  tags: TagItem[];
  backendName?: 'sqlite' | 'json';
  adsStreamName?: string;
  onToggleSort: (field: SortField) => void;
  onSelectItem: (filePath: string, mods: { ctrlKey?: boolean; shiftKey?: boolean }) => void;
  onClearSelection: () => void;
  onOpenEntry: (entry: FileEntry) => void;
  onContextMenu: (e: React.MouseEvent, target: FileEntry | null) => void;
  onDropFilesOnFolder: (paths: string[], targetDir: string) => void;
  onUpdateSearchQuery: (patch: Partial<MetadataSearchQuery>) => void;
  onClearSearch: () => void;
  onFilterByTag: (tagId: string) => void;
  onPruneMissing: () => void;
}

function readDraggedPaths(e: React.DragEvent): string[] {
  const raw = e.dataTransfer.getData('application/x-iclassify-paths');
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

export const FileBrowser: React.FC<FileBrowserProps> = ({
  entries,
  loading,
  searching,
  dirError,
  viewMode,
  sortField,
  sortDirection,
  selectedPaths,
  clipboard,
  isSearchActive,
  searchQuery,
  searchResult,
  tags,
  backendName,
  adsStreamName,
  onToggleSort,
  onSelectItem,
  onClearSelection,
  onOpenEntry,
  onContextMenu,
  onDropFilesOnFolder,
  onUpdateSearchQuery,
  onClearSearch,
  onFilterByTag,
  onPruneMissing,
}) => {
  const [dropFolderPath, setDropFolderPath] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());

  const cutSet = new Set(clipboard?.mode === 'cut' ? clipboard.paths : []);
  const showLocationCol =
    isSearchActive && (searchQuery.scope === 'global' || searchQuery.scope === 'recursive');

  const totalSelectedBytes = entries.reduce(
    (sum, e) => (selectedPaths.has(e.path) && !e.isDirectory ? sum + e.size : sum),
    0
  );

  const handleDragStart = (e: React.DragEvent, entry: FileEntry) => {
    const dragPaths = selectedPaths.has(entry.path)
      ? Array.from(selectedPaths)
      : [entry.path];
    e.dataTransfer.setData('application/x-iclassify-paths', JSON.stringify(dragPaths));
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return (
      <IonIcon
        icon={sortDirection === 'asc' ? arrowUpOutline : arrowDownOutline}
        style={{ fontSize: 12 }}
      />
    );
  };

  const tagById = new Map(tags.map((t) => [t.id, t]));

  return (
    <main className="ic-main-pane">
      {/* Active Metadata Search Bar */}
      {isSearchActive && (
        <div className="ic-search-banner">
          <span className="ic-search-banner-title">
            <IonIcon icon={searchOutline} />
            Search Results ({searchResult?.total ?? entries.length})
          </span>

          <button
            type="button"
            className="ic-banner-pill is-clickable"
            onClick={() => {
              const nextScope =
                searchQuery.scope === 'global'
                  ? 'folder'
                  : searchQuery.scope === 'folder'
                    ? 'recursive'
                    : 'global';
              onUpdateSearchQuery({ scope: nextScope });
            }}
            title="Click to cycle search scope"
          >
            Scope:{' '}
            {searchQuery.scope === 'global'
              ? 'All Indexed'
              : searchQuery.scope === 'folder'
                ? 'This Folder'
                : 'Subfolders'}
          </button>

          {(searchQuery.tagIds?.length ?? 0) > 1 && (
            <button
              type="button"
              className="ic-banner-pill is-clickable"
              onClick={() =>
                onUpdateSearchQuery({
                  matchMode: searchQuery.matchMode === 'AND' ? 'OR' : 'AND',
                })
              }
              title="Toggle tag matching mode"
            >
              Match: {searchQuery.matchMode ?? 'AND'}
            </button>
          )}

          {(searchQuery.tagIds ?? []).map((id) => {
            const tag = tagById.get(id);
            if (!tag) return null;
            return (
              <span
                key={id}
                className="ic-tag-pill"
                style={{
                  backgroundColor: tag.color,
                  color: getContrastTextColor(tag.color),
                }}
              >
                {tag.name}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSearchQuery({
                      tagIds: (searchQuery.tagIds ?? []).filter((tid) => tid !== id),
                    })
                  }
                  title={`Remove "${tag.name}" filter`}
                >
                  <IonIcon icon={closeOutline} style={{ fontSize: 12 }} />
                </button>
              </span>
            );
          })}

          {searchQuery.text && (
            <span className="ic-banner-pill">
              Text: &ldquo;{searchQuery.text}&rdquo;
              <button type="button" onClick={() => onUpdateSearchQuery({ text: '' })}>
                <IonIcon icon={closeOutline} style={{ fontSize: 12 }} />
              </button>
            </span>
          )}

          {(searchQuery.customFieldKey || searchQuery.customFieldValue) && (
            <span className="ic-banner-pill">
              Field: {searchQuery.customFieldKey || '*'} = {searchQuery.customFieldValue || '*'}
              <button
                type="button"
                onClick={() =>
                  onUpdateSearchQuery({ customFieldKey: '', customFieldValue: '' })
                }
              >
                <IonIcon icon={closeOutline} style={{ fontSize: 12 }} />
              </button>
            </span>
          )}

          {searchQuery.category && searchQuery.category !== 'all' && (
            <span className="ic-banner-pill">
              Type: {searchQuery.category}
              <button type="button" onClick={() => onUpdateSearchQuery({ category: 'all' })}>
                <IonIcon icon={closeOutline} style={{ fontSize: 12 }} />
              </button>
            </span>
          )}

          {(searchResult?.missingCount ?? 0) > 0 && (
            <button
              type="button"
              className="ic-banner-pill is-clickable"
              onClick={onPruneMissing}
              style={{ color: '#d97706' }}
              title="Some indexed files were moved or deleted externally. Click to prune."
            >
              <IonIcon icon={warningOutline} />
              {searchResult?.missingCount} missing — Prune
            </button>
          )}

          {searchResult?.truncated && (
            <span className="ic-banner-pill" style={{ color: '#d97706' }}>
              Scan capped at 5,000 items
            </span>
          )}

          <IonButton
            fill="clear"
            size="small"
            onClick={onClearSearch}
            style={{
              marginLeft: 'auto',
              height: 24,
              minHeight: 24,
              fontSize: 11.5,
              textTransform: 'none',
            }}
          >
            <IonIcon icon={closeOutline} slot="start" />
            Clear
          </IonButton>
        </div>
      )}

      {/* Body */}
      <div
        className="ic-browser-body"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClearSelection();
        }}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            onContextMenu(e, null);
          }
        }}
      >
        {loading || searching ? (
          <div className="ic-empty-state">
            <IonSpinner name="crescent" color="primary" />
            <p>{searching ? 'Searching metadata index…' : 'Loading folder…'}</p>
          </div>
        ) : dirError ? (
          <div className="ic-empty-state">
            <IonIcon icon={warningOutline} style={{ color: '#dc2626', opacity: 0.7 }} />
            <h3>Cannot open location</h3>
            <p>{dirError}</p>
          </div>
        ) : entries.length === 0 ? (
          <div
            className="ic-empty-state"
            onContextMenu={(e) => {
              e.preventDefault();
              onContextMenu(e, null);
            }}
          >
            <IonIcon icon={isSearchActive ? searchOutline : folderOpenOutline} />
            <h3>{isSearchActive ? 'No matching files found' : 'This folder is empty'}</h3>
            <p>
              {isSearchActive
                ? 'Try relaxing your tag, text, or metadata filters, or switch search scope.'
                : 'Right-click to create a new folder or file, or drop files here.'}
            </p>
            {isSearchActive && (
              <IonButton size="small" fill="outline" onClick={onClearSearch}>
                Clear Search
              </IonButton>
            )}
          </div>
        ) : viewMode === 'details' ? (
          <table className="ic-table">
            <thead>
              <tr>
                <th style={{ width: showLocationCol ? '28%' : '34%' }} onClick={() => onToggleSort('name')}>
                  <span className="ic-th-inner">Name {renderSortIcon('name')}</span>
                </th>
                <th style={{ width: showLocationCol ? '22%' : '26%' }} onClick={() => onToggleSort('tags')}>
                  <span className="ic-th-inner">Tags / Labels {renderSortIcon('tags')}</span>
                </th>
                {showLocationCol && (
                  <th style={{ width: '18%' }}>
                    <span className="ic-th-inner">Location</span>
                  </th>
                )}
                <th style={{ width: showLocationCol ? '14%' : '18%' }} onClick={() => onToggleSort('modifiedAt')}>
                  <span className="ic-th-inner">Date Modified {renderSortIcon('modifiedAt')}</span>
                </th>
                <th style={{ width: '10%' }} onClick={() => onToggleSort('type')}>
                  <span className="ic-th-inner">Type {renderSortIcon('type')}</span>
                </th>
                <th style={{ width: '8%', textAlign: 'right' }} onClick={() => onToggleSort('size')}>
                  <span className="ic-th-inner" style={{ justifyContent: 'flex-end' }}>
                    Size {renderSortIcon('size')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const isSelected = selectedPaths.has(entry.path);
                const isCut = cutSet.has(entry.path);
                const isDropTarget = dropFolderPath === entry.path;
                const entryTags = entry.metadata?.tags ?? [];
                const hasNote = Boolean(entry.metadata?.note?.trim());

                return (
                  <tr
                    key={entry.path}
                    className={`ic-file-row ${isSelected ? 'is-selected' : ''} ${isCut ? 'is-cut' : ''
                      } ${isDropTarget ? 'is-drop-target' : ''}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, entry)}
                    onDragOver={(e) => {
                      if (!entry.isDirectory) return;
                      if (!e.dataTransfer.types.includes('application/x-iclassify-paths')) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDropFolderPath(entry.path);
                    }}
                    onDragLeave={() => {
                      if (dropFolderPath === entry.path) setDropFolderPath(null);
                    }}
                    onDrop={(e) => {
                      if (!entry.isDirectory) return;
                      e.preventDefault();
                      setDropFolderPath(null);
                      const dragged = readDraggedPaths(e);
                      if (dragged.length > 0 && !dragged.includes(entry.path)) {
                        onDropFilesOnFolder(dragged, entry.path);
                      }
                    }}
                    onClick={(e) =>
                      onSelectItem(entry.path, { ctrlKey: e.ctrlKey || e.metaKey, shiftKey: e.shiftKey })
                    }
                    onDoubleClick={() => onOpenEntry(entry)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!selectedPaths.has(entry.path)) {
                        onSelectItem(entry.path, {});
                      }
                      onContextMenu(e, entry);
                    }}
                  >
                    <td>
                      <div className="ic-name-cell" title={entry.path}>
                        <IonIcon
                          icon={getCategoryIcon(entry.category)}
                          style={{ color: getCategoryColor(entry.category) }}
                        />
                        <span className="ic-name-text">{entry.name}</span>
                        {hasNote && (
                          <IonIcon
                            icon={documentTextOutline}
                            className="ic-note-indicator"
                            title={`Note: ${entry.metadata?.note}`}
                          />
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="ic-tags-inline">
                        {entryTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.id}
                            className="ic-tag-pill"
                            style={{
                              backgroundColor: tag.color,
                              color: getContrastTextColor(tag.color),
                              cursor: 'pointer',
                            }}
                            title={`Filter by "${tag.name}"`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onFilterByTag(tag.id);
                            }}
                          >
                            {tag.name}
                          </span>
                        ))}
                        {entryTags.length > 3 && (
                          <span className="ic-banner-pill" style={{ padding: '1px 5px', fontSize: 10 }}>
                            +{entryTags.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    {showLocationCol && (
                      <td title={entry.parentDir} style={{ color: 'var(--ic-text-muted)', fontSize: 11.5 }}>
                        {entry.parentDir}
                      </td>
                    )}
                    <td style={{ color: 'var(--ic-text-muted)', fontSize: 12 }}>
                      {formatDate(entry.modifiedAt)}
                    </td>
                    <td style={{ color: 'var(--ic-text-muted)', fontSize: 12 }}>
                      {getFileTypeLabel(entry)}
                    </td>
                    <td style={{ textAlign: 'right', color: 'var(--ic-text-muted)', fontSize: 12 }}>
                      {entry.isDirectory ? '—' : formatBytes(entry.size)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div
            className="ic-grid"
            onClick={(e) => {
              if (e.target === e.currentTarget) onClearSelection();
            }}
            onContextMenu={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                onContextMenu(e, null);
              }
            }}
          >
            {entries.map((entry) => {
              const isSelected = selectedPaths.has(entry.path);
              const isCut = cutSet.has(entry.path);
              const isDropTarget = dropFolderPath === entry.path;
              const entryTags = entry.metadata?.tags ?? [];
              const showImg =
                entry.category === 'image' && !brokenImages.has(entry.path);

              return (
                <div
                  key={entry.path}
                  className={`ic-grid-card ${isSelected ? 'is-selected' : ''} ${isCut ? 'is-cut' : ''
                    } ${isDropTarget ? 'is-drop-target' : ''}`}
                  draggable
                  onDragStart={(e) => handleDragStart(e, entry)}
                  onDragOver={(e) => {
                    if (!entry.isDirectory) return;
                    if (!e.dataTransfer.types.includes('application/x-iclassify-paths')) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setDropFolderPath(entry.path);
                  }}
                  onDragLeave={() => {
                    if (dropFolderPath === entry.path) setDropFolderPath(null);
                  }}
                  onDrop={(e) => {
                    if (!entry.isDirectory) return;
                    e.preventDefault();
                    setDropFolderPath(null);
                    const dragged = readDraggedPaths(e);
                    if (dragged.length > 0 && !dragged.includes(entry.path)) {
                      onDropFilesOnFolder(dragged, entry.path);
                    }
                  }}
                  onClick={(e) =>
                    onSelectItem(entry.path, { ctrlKey: e.ctrlKey || e.metaKey, shiftKey: e.shiftKey })
                  }
                  onDoubleClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selectedPaths.has(entry.path)) {
                      onSelectItem(entry.path, {});
                    }
                    onContextMenu(e, entry);
                  }}
                  title={entry.path}
                >
                  <div className="ic-grid-thumb">
                    {showImg ? (
                      <img
                        src={buildPreviewUrl(entry.path)}
                        alt={entry.name}
                        loading="lazy"
                        onError={() =>
                          setBrokenImages((prev) => new Set(prev).add(entry.path))
                        }
                      />
                    ) : (
                      <IonIcon
                        icon={getCategoryIcon(entry.category)}
                        style={{ color: getCategoryColor(entry.category) }}
                      />
                    )}
                  </div>
                  <div className="ic-grid-name">{entry.name}</div>
                  <div className="ic-grid-tags">
                    {entryTags.slice(0, 2).map((tag) => (
                      <span
                        key={tag.id}
                        className="ic-tag-pill"
                        style={{
                          backgroundColor: tag.color,
                          color: getContrastTextColor(tag.color),
                          fontSize: 10,
                          padding: '1px 5px',
                        }}
                      >
                        {tag.name}
                      </span>
                    ))}
                    {entryTags.length > 2 && (
                      <span className="ic-banner-pill" style={{ padding: '0 4px', fontSize: 10 }}>
                        +{entryTags.length - 2}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="ic-statusbar">
        <div className="ic-status-group">
          <span>
            {entries.length} {entries.length === 1 ? 'item' : 'items'}
          </span>
          {selectedPaths.size > 0 && (
            <span>
              {selectedPaths.size} selected
              {totalSelectedBytes > 0 ? ` (${formatBytes(totalSelectedBytes)})` : ''}
            </span>
          )}
          {clipboard && (
            <span style={{ color: 'var(--ic-accent)', fontWeight: 600 }}>
              Clipboard: {clipboard.paths.length} {clipboard.mode === 'cut' ? 'cut' : 'copied'}
            </span>
          )}
        </div>
        <div className="ic-status-group">
          <span title={`Metadata stored in NTFS stream :${adsStreamName ?? 'iclassify.meta'}, folder sidecar .iclassify.meta.json (for FAT32/exFAT), and local ${backendName ?? 'index'} database`}>
            NTFS ADS / Sidecar + {backendName === 'sqlite' ? 'SQLite' : backendName === 'json' ? 'JSON' : 'Index'}
          </span>
        </div>
      </footer>
    </main>
  );
};
