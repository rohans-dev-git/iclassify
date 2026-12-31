import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  getFileTypeLabel,
} from '../utils/formatters';
import { Icon } from './Icon';

const DETAILS_ROW_HEIGHT = 28;
const DETAILS_OVERSCAN = 12;
const GRID_CARD_MIN_WIDTH = 140;
const GRID_GAP = 6;
const GRID_CARD_HEIGHT = 130;
const GRID_ROW_HEIGHT = GRID_CARD_HEIGHT + GRID_GAP;
const GRID_OVERSCAN_ROWS = 3;

interface FileBrowserProps {
  currentDir: string;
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
  currentDir,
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
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState({ width: 800, height: 500 });

  // Reset broken image cache and scroll position when entry list swaps directory/search
  useEffect(() => {
    setBrokenImages(new Set());
  }, [currentDir, isSearchActive]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewport({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Scroll single selected item into view (keeps ArrowUp/ArrowDown navigation seamless when virtualized)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || selectedPaths.size !== 1 || entries.length === 0) return;
    const targetPath = Array.from(selectedPaths)[0];
    const idx = entries.findIndex((e) => e.path === targetPath);
    if (idx === -1) return;

    if (viewMode === 'details') {
      const headerHeight = 26;
      const itemTop = idx * DETAILS_ROW_HEIGHT;
      const itemBottom = itemTop + DETAILS_ROW_HEIGHT;
      const visibleTop = el.scrollTop;
      const visibleBottom = el.scrollTop + Math.max(0, el.clientHeight - headerHeight);
      if (itemTop < visibleTop) {
        el.scrollTop = itemTop;
      } else if (itemBottom > visibleBottom) {
        el.scrollTop = itemBottom - Math.max(0, el.clientHeight - headerHeight);
      }
    } else {
      const innerWidth = Math.max(100, viewport.width - 20);
      const cols = Math.max(1, Math.floor((innerWidth + GRID_GAP) / (GRID_CARD_MIN_WIDTH + GRID_GAP)));
      const row = Math.floor(idx / cols);
      const itemTop = row * GRID_ROW_HEIGHT + 10;
      const itemBottom = itemTop + GRID_CARD_HEIGHT;
      if (itemTop < el.scrollTop) {
        el.scrollTop = itemTop - 10;
      } else if (itemBottom > el.scrollTop + el.clientHeight) {
        el.scrollTop = itemBottom - el.clientHeight + 10;
      }
    }
  }, [selectedPaths, entries, viewMode, viewport.width]);

  const cutSet = useMemo(
    () => new Set(clipboard?.mode === 'cut' ? clipboard.paths : []),
    [clipboard]
  );
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const showLocationCol =
    isSearchActive && (searchQuery.scope === 'global' || searchQuery.scope === 'recursive');
  const colCount = showLocationCol ? 6 : 5;

  // Virtualized range for Details View
  const detailsVirtual = useMemo(() => {
    const total = entries.length;
    const startIndex = Math.max(0, Math.floor(scrollTop / DETAILS_ROW_HEIGHT) - DETAILS_OVERSCAN);
    const visibleCount = Math.ceil(viewport.height / DETAILS_ROW_HEIGHT) + DETAILS_OVERSCAN * 2;
    const endIndex = Math.min(total, startIndex + visibleCount);
    return {
      startIndex,
      endIndex,
      topPad: startIndex * DETAILS_ROW_HEIGHT,
      bottomPad: Math.max(0, (total - endIndex) * DETAILS_ROW_HEIGHT),
      slice: entries.slice(startIndex, endIndex),
    };
  }, [entries, scrollTop, viewport.height]);

  // Virtualized range for Grid View
  const gridVirtual = useMemo(() => {
    const innerWidth = Math.max(100, viewport.width - 20);
    const cols = Math.max(
      1,
      Math.floor((innerWidth + GRID_GAP) / (GRID_CARD_MIN_WIDTH + GRID_GAP))
    );
    const totalRows = Math.ceil(entries.length / cols);
    const startRow = Math.max(0, Math.floor(scrollTop / GRID_ROW_HEIGHT) - GRID_OVERSCAN_ROWS);
    const visibleRows = Math.ceil(viewport.height / GRID_ROW_HEIGHT) + GRID_OVERSCAN_ROWS * 2;
    const endRow = Math.min(totalRows, startRow + visibleRows);
    const startIndex = startRow * cols;
    const endIndex = Math.min(entries.length, endRow * cols);
    return {
      cols,
      topPad: startRow * GRID_ROW_HEIGHT,
      bottomPad: Math.max(0, (totalRows - endRow) * GRID_ROW_HEIGHT),
      slice: entries.slice(startIndex, endIndex),
    };
  }, [entries, scrollTop, viewport.width, viewport.height]);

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
      <Icon
        icon={sortDirection === 'asc' ? arrowUpOutline : arrowDownOutline}
        style={{ fontSize: 10, color: 'var(--ic-accent)' }}
      />
    );
  };

  return (
    <main className="ic-main-pane ic-tile">
      <div className="ic-tile-header">
        <span>02 // BUFFER</span>
        <span className="ic-tile-header-meta">
          {isSearchActive
            ? `QUERY: ${searchResult?.total ?? entries.length} MATCH(ES)`
            : `${entries.length} ENTRIES`}
        </span>
      </div>

      {/* Active Metadata Search Banner */}
      {isSearchActive && (
        <div className="ic-search-banner">
          <span className="ic-search-banner-title">
            <Icon icon={searchOutline} style={{ fontSize: 12 }} />
            QUERY [{searchResult?.total ?? entries.length}]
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
            SCOPE:{' '}
            {searchQuery.scope === 'global'
              ? 'GLOBAL'
              : searchQuery.scope === 'folder'
                ? 'DIR'
                : 'RECURSIVE'}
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
              MATCH: {searchQuery.matchMode ?? 'AND'}
            </button>
          )}

          {(searchQuery.tagIds ?? []).map((id) => {
            const tag = tagById.get(id);
            if (!tag) return null;
            return (
              <span
                key={id}
                className="ic-tag-pill"
                style={{ borderLeftColor: tag.color }}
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
                  <Icon icon={closeOutline} style={{ fontSize: 11 }} />
                </button>
              </span>
            );
          })}

          {searchQuery.text && (
            <span className="ic-banner-pill">
              TXT: &ldquo;{searchQuery.text}&rdquo;
              <button type="button" onClick={() => onUpdateSearchQuery({ text: '' })}>
                <Icon icon={closeOutline} style={{ fontSize: 11 }} />
              </button>
            </span>
          )}

          {(searchQuery.customFieldKey || searchQuery.customFieldValue) && (
            <span className="ic-banner-pill">
              KV: {searchQuery.customFieldKey || '*'}={searchQuery.customFieldValue || '*'}
              <button
                type="button"
                onClick={() =>
                  onUpdateSearchQuery({ customFieldKey: '', customFieldValue: '' })
                }
              >
                <Icon icon={closeOutline} style={{ fontSize: 11 }} />
              </button>
            </span>
          )}

          {searchQuery.category && searchQuery.category !== 'all' && (
            <span className="ic-banner-pill">
              TYPE: {searchQuery.category.toUpperCase()}
              <button type="button" onClick={() => onUpdateSearchQuery({ category: 'all' })}>
                <Icon icon={closeOutline} style={{ fontSize: 11 }} />
              </button>
            </span>
          )}

          {(searchResult?.missingCount ?? 0) > 0 && (
            <button
              type="button"
              className="ic-banner-pill is-clickable"
              onClick={onPruneMissing}
              style={{ color: 'var(--ic-warning)', borderColor: 'var(--ic-warning)' }}
              title="Some indexed files were moved or deleted externally. Click to prune."
            >
              <Icon icon={warningOutline} style={{ fontSize: 11 }} />
              {searchResult?.missingCount} MISSING — PRUNE
            </button>
          )}

          {searchResult?.truncated && (
            <span className="ic-banner-pill" style={{ color: 'var(--ic-warning)' }}>
              CAPPED AT 5000
            </span>
          )}

          <button
            type="button"
            className="ic-btn"
            onClick={onClearSearch}
            style={{ marginLeft: 'auto', height: 20, fontSize: 10 }}
          >
            <Icon icon={closeOutline} style={{ fontSize: 11 }} />
            CLEAR
          </button>
        </div>
      )}

      {/* Scrollable Body */}
      <div
        ref={scrollRef}
        className="ic-browser-body"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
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
            <div className="ic-spinner" />
            <p style={{ fontFamily: 'var(--ic-font-mono)', fontSize: 11 }}>
              {searching ? 'QUERYING METADATA INDEX...' : 'READING DIRECTORY...'}
            </p>
          </div>
        ) : dirError ? (
          <div className="ic-empty-state">
            <Icon icon={warningOutline} style={{ color: 'var(--ic-danger)', opacity: 0.85 }} />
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
            <Icon icon={isSearchActive ? searchOutline : folderOpenOutline} />
            <h3>{isSearchActive ? 'Zero matches' : 'Empty directory'}</h3>
            <p>
              {isSearchActive
                ? 'Relax your tag, text, or metadata filters, or switch scope.'
                : 'Right-click to create a folder/file, or drop items here.'}
            </p>
            {isSearchActive && (
              <button type="button" className="ic-btn ic-btn-outline" onClick={onClearSearch}>
                CLEAR QUERY
              </button>
            )}
          </div>
        ) : viewMode === 'details' ? (
          <table className="ic-table">
            <thead>
              <tr>
                <th
                  style={{ width: showLocationCol ? '29%' : '36%' }}
                  onClick={() => onToggleSort('name')}
                >
                  <span className="ic-th-inner">Name {renderSortIcon('name')}</span>
                </th>
                <th
                  style={{ width: showLocationCol ? '21%' : '26%' }}
                  onClick={() => onToggleSort('tags')}
                >
                  <span className="ic-th-inner">Labels {renderSortIcon('tags')}</span>
                </th>
                {showLocationCol && (
                  <th style={{ width: '18%' }}>
                    <span className="ic-th-inner">Location</span>
                  </th>
                )}
                <th
                  style={{ width: showLocationCol ? '14%' : '18%' }}
                  onClick={() => onToggleSort('modifiedAt')}
                >
                  <span className="ic-th-inner">Modified {renderSortIcon('modifiedAt')}</span>
                </th>
                <th style={{ width: '10%' }} onClick={() => onToggleSort('type')}>
                  <span className="ic-th-inner">Type {renderSortIcon('type')}</span>
                </th>
                <th
                  style={{ width: '10%', textAlign: 'right' }}
                  onClick={() => onToggleSort('size')}
                >
                  <span className="ic-th-inner" style={{ justifyContent: 'flex-end' }}>
                    Size {renderSortIcon('size')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {detailsVirtual.topPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: detailsVirtual.topPad, padding: 0, border: 'none' }} />
                </tr>
              )}
              {detailsVirtual.slice.map((entry) => {
                const isSelected = selectedPaths.has(entry.path);
                const isCut = cutSet.has(entry.path);
                const isDropTarget = dropFolderPath === entry.path;
                const entryTags = entry.metadata?.tags ?? [];
                const hasNote = Boolean(entry.metadata?.note?.trim());

                return (
                  <tr
                    key={entry.path}
                    className={`ic-file-row ${isSelected ? 'is-selected' : ''} ${
                      isCut ? 'is-cut' : ''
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
                      onSelectItem(entry.path, {
                        ctrlKey: e.ctrlKey || e.metaKey,
                        shiftKey: e.shiftKey,
                      })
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
                        <Icon
                          icon={getCategoryIcon(entry.category)}
                          style={{ color: getCategoryColor(entry.category) }}
                        />
                        <span className={`ic-name-text ${entry.isDirectory ? 'is-dir' : ''}`}>
                          {entry.name}
                        </span>
                        {hasNote && (
                          <Icon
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
                            style={{ borderLeftColor: tag.color, cursor: 'pointer' }}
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
                          <span className="ic-count-badge">+{entryTags.length - 3}</span>
                        )}
                      </div>
                    </td>
                    {showLocationCol && (
                      <td className="ic-mono-cell" title={entry.parentDir}>
                        {entry.parentDir}
                      </td>
                    )}
                    <td className="ic-mono-cell">{formatDate(entry.modifiedAt)}</td>
                    <td className="ic-mono-cell">{getFileTypeLabel(entry)}</td>
                    <td className="ic-mono-cell" style={{ textAlign: 'right' }}>
                      {entry.isDirectory ? 'DIR' : formatBytes(entry.size)}
                    </td>
                  </tr>
                );
              })}
              {detailsVirtual.bottomPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: detailsVirtual.bottomPad, padding: 0, border: 'none' }} />
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <div
            className="ic-grid-viewport"
            style={{
              paddingTop: 10 + gridVirtual.topPad,
              paddingBottom: 10 + gridVirtual.bottomPad,
            }}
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
            <div
              className="ic-grid"
              style={{
                gridTemplateColumns: `repeat(${gridVirtual.cols}, minmax(0, 1fr))`,
              }}
            >
              {gridVirtual.slice.map((entry) => {
                const isSelected = selectedPaths.has(entry.path);
                const isCut = cutSet.has(entry.path);
                const isDropTarget = dropFolderPath === entry.path;
                const entryTags = entry.metadata?.tags ?? [];
                const showImg =
                  entry.category === 'image' && !brokenImages.has(entry.path);

                return (
                  <div
                    key={entry.path}
                    className={`ic-grid-card ${isSelected ? 'is-selected' : ''} ${
                      isCut ? 'is-cut' : ''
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
                      onSelectItem(entry.path, {
                        ctrlKey: e.ctrlKey || e.metaKey,
                        shiftKey: e.shiftKey,
                      })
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
                          decoding="async"
                          onError={() =>
                            setBrokenImages((prev) => new Set(prev).add(entry.path))
                          }
                        />
                      ) : (
                        <Icon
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
                            borderLeftColor: tag.color,
                            height: 15,
                            fontSize: 9,
                            padding: '0 4px',
                          }}
                        >
                          {tag.name}
                        </span>
                      ))}
                      {entryTags.length > 2 && (
                        <span className="ic-count-badge" style={{ fontSize: 9, lineHeight: '13px' }}>
                          +{entryTags.length - 2}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
