import React, { useEffect, useRef, useState } from 'react';
import {
  addOutline,
  arrowBackOutline,
  arrowForwardOutline,
  arrowUpOutline,
  clipboardOutline,
  closeOutline,
  copyOutline,
  createOutline,
  cutOutline,
  documentOutline,
  folderOpenOutline,
  gridOutline,
  listOutline,
  moonOutline,
  openOutline,
  pricetagsOutline,
  refreshOutline,
  searchOutline,
  sunnyOutline,
  syncOutline,
  trashOutline,
} from 'ionicons/icons';
import type { SortDirection, SortField, ViewMode } from '../hooks/useExplorerState';
import { getBreadcrumbs } from '../utils/formatters';
import { Icon } from './Icon';

interface TopBarProps {
  currentDir: string;
  canGoBack: boolean;
  canGoForward: boolean;
  selectedCount: number;
  hasClipboard: boolean;
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  showHidden: boolean;
  darkMode: boolean;
  showRightPanel: boolean;
  searchText: string;
  quickSearchScope: 'global' | 'folder';
  addressInputRef: React.RefObject<HTMLInputElement | null>;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  isEditingAddress: boolean;
  setIsEditingAddress: (val: boolean) => void;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onNavigate: (dirPath: string) => void;
  onSearchTextChange: (text: string) => void;
  onSearchSubmit: (text: string) => void;
  onClearSearch: () => void;
  onToggleQuickScope: () => void;
  onToggleTheme: () => void;
  onToggleRightPanel: () => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onRename: () => void;
  onDelete: () => void;
  onOpenSelected: () => void;
  onRevealSelected: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onSortChange: (field: SortField, direction: SortDirection) => void;
  onShowHiddenChange: (show: boolean) => void;
  onSyncAds: () => void;
}

export const TopBar: React.FC<TopBarProps> = (props) => {
  const [addressDraft, setAddressDraft] = useState(props.currentDir);
  const localAddressRef = useRef<HTMLInputElement | null>(null);
  const breadcrumbs = getBreadcrumbs(props.currentDir);

  useEffect(() => {
    if (!props.isEditingAddress) {
      setAddressDraft(props.currentDir);
    }
  }, [props.currentDir, props.isEditingAddress]);

  useEffect(() => {
    if (props.isEditingAddress) {
      setAddressDraft(props.currentDir);
      requestAnimationFrame(() => {
        const el = props.addressInputRef.current ?? localAddressRef.current;
        el?.focus();
        el?.select();
      });
    }
  }, [props.isEditingAddress, props.currentDir, props.addressInputRef]);

  const handleAddressKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const next = addressDraft.trim();
      props.setIsEditingAddress(false);
      if (next) props.onNavigate(next);
    } else if (e.key === 'Escape') {
      props.setIsEditingAddress(false);
      setAddressDraft(props.currentDir);
    }
  };

  return (
    <header className="ic-topbar">
      {/* Row 1: Brand, Nav, Terminal Path Prompt, Search, Theme & Tags Tile Toggle */}
      <div className="ic-topbar-row1">
        <span className="ic-brand-badge" title="iClassify Desktop File Manager">
          iC
        </span>

        <div className="ic-nav-buttons">
          <button
            type="button"
            className="ic-icon-btn"
            disabled={!props.canGoBack}
            onClick={props.onBack}
            title="Back (Alt+Left)"
          >
            <Icon icon={arrowBackOutline} />
          </button>
          <button
            type="button"
            className="ic-icon-btn"
            disabled={!props.canGoForward}
            onClick={props.onForward}
            title="Forward (Alt+Right)"
          >
            <Icon icon={arrowForwardOutline} />
          </button>
          <button
            type="button"
            className="ic-icon-btn"
            disabled={!props.currentDir}
            onClick={props.onUp}
            title="Up one level (Backspace)"
          >
            <Icon icon={arrowUpOutline} />
          </button>
          <button
            type="button"
            className="ic-icon-btn"
            onClick={props.onRefresh}
            title="Refresh (F5)"
          >
            <Icon icon={refreshOutline} />
          </button>
        </div>

        <div
          className="ic-address-bar"
          onClick={() => {
            if (!props.isEditingAddress) props.setIsEditingAddress(true);
          }}
          title="Click or press Ctrl+L to edit path"
        >
          <span className="ic-prompt-glyph">&gt;</span>
          {props.isEditingAddress ? (
            <input
              ref={(el) => {
                localAddressRef.current = el;
                if (props.addressInputRef && 'current' in props.addressInputRef) {
                  props.addressInputRef.current = el;
                }
              }}
              className="ic-address-input"
              value={addressDraft}
              onChange={(e) => setAddressDraft(e.target.value)}
              onKeyDown={handleAddressKeyDown}
              onBlur={() => props.setIsEditingAddress(false)}
            />
          ) : (
            <>
              <div className="ic-breadcrumbs">
                {breadcrumbs.map((seg, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={seg.path}>
                      <button
                        type="button"
                        className={`ic-crumb-btn ${isLast ? 'is-last' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onNavigate(seg.path);
                        }}
                      >
                        {seg.label}
                      </button>
                      {!isLast && <span className="ic-crumb-sep">/</span>}
                    </React.Fragment>
                  );
                })}
              </div>
              <span className="ic-kbd-hint">CTRL+L</span>
            </>
          )}
        </div>

        <div className="ic-topbar-search">
          <div className="ic-search-box">
            <Icon icon={searchOutline} style={{ color: 'var(--ic-text-muted)', fontSize: 13 }} />
            <input
              ref={props.searchInputRef}
              type="text"
              className="ic-search-input"
              value={props.searchText}
              placeholder="/ filter or query metadata... [ctrl+f]"
              onChange={(e) => props.onSearchTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  props.onSearchSubmit(props.searchText);
                } else if (e.key === 'Escape' && props.searchText) {
                  props.onClearSearch();
                }
              }}
            />
            {props.searchText && (
              <button
                type="button"
                className="ic-icon-btn"
                style={{ width: 18, height: 18, fontSize: 12 }}
                onClick={props.onClearSearch}
                title="Clear search"
              >
                <Icon icon={closeOutline} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="ic-scope-btn"
            onClick={props.onToggleQuickScope}
            title="Switch quick search scope between All Indexed Files and Current Folder"
          >
            {props.quickSearchScope === 'global' ? 'ALL' : 'DIR'}
          </button>
        </div>

        <button
          type="button"
          className="ic-icon-btn"
          onClick={props.onToggleTheme}
          title={props.darkMode ? 'Switch to industrial light theme' : 'Switch to obsidian dark theme'}
        >
          <Icon icon={props.darkMode ? sunnyOutline : moonOutline} />
        </button>

        <button
          type="button"
          className={`ic-btn ${props.showRightPanel ? 'is-active' : 'ic-btn-outline'}`}
          onClick={props.onToggleRightPanel}
          title="Toggle Metadata / Tags panel"
        >
          <Icon icon={pricetagsOutline} style={{ fontSize: 13 }} />
          TAGS
        </button>
      </div>

      {/* Row 2: Compact Command Bar */}
      <div className="ic-topbar-row2">
        <div className="ic-cmd-group">
          <button type="button" className="ic-btn" onClick={props.onNewFolder} title="New Folder (Ctrl+Shift+N)">
            <Icon icon={addOutline} style={{ fontSize: 13 }} />
            +DIR
          </button>
          <button type="button" className="ic-btn" onClick={props.onNewFile} title="New File">
            <Icon icon={documentOutline} style={{ fontSize: 12 }} />
            +FILE
          </button>

          <div className="ic-cmd-divider" />

          <button
            type="button"
            className="ic-btn"
            disabled={props.selectedCount === 0}
            onClick={props.onCut}
            title="Cut (Ctrl+X)"
          >
            <Icon icon={cutOutline} style={{ fontSize: 12 }} />
            CUT
          </button>
          <button
            type="button"
            className="ic-btn"
            disabled={props.selectedCount === 0}
            onClick={props.onCopy}
            title="Copy (Ctrl+C)"
          >
            <Icon icon={copyOutline} style={{ fontSize: 12 }} />
            CPY
          </button>
          <button
            type="button"
            className="ic-btn"
            disabled={!props.hasClipboard}
            onClick={props.onPaste}
            title="Paste (Ctrl+V)"
          >
            <Icon icon={clipboardOutline} style={{ fontSize: 12 }} />
            PST
          </button>
          <button
            type="button"
            className="ic-btn"
            disabled={props.selectedCount !== 1}
            onClick={props.onRename}
            title="Rename (F2)"
          >
            <Icon icon={createOutline} style={{ fontSize: 12 }} />
            REN
          </button>
          <button
            type="button"
            className="ic-btn ic-btn-danger"
            disabled={props.selectedCount === 0}
            onClick={props.onDelete}
            title="Delete (Del)"
          >
            <Icon icon={trashOutline} style={{ fontSize: 12 }} />
            DEL
          </button>

          <div className="ic-cmd-divider" />

          <button
            type="button"
            className="ic-btn"
            disabled={props.selectedCount !== 1}
            onClick={props.onOpenSelected}
          >
            <Icon icon={openOutline} style={{ fontSize: 12 }} />
            OPEN
          </button>
          <button
            type="button"
            className="ic-btn"
            onClick={props.onRevealSelected}
            title="Show in Windows Explorer"
          >
            <Icon icon={folderOpenOutline} style={{ fontSize: 12 }} />
            EXPLORER
          </button>
        </div>

        <div className="ic-cmd-group">
          <button
            type="button"
            className="ic-btn"
            onClick={props.onSyncAds}
            title="Scan this folder for NTFS ADS or USB sidecar metadata tags"
          >
            <Icon icon={syncOutline} style={{ fontSize: 12 }} />
            SYNC
          </button>

          <div className="ic-cmd-divider" />

          <select
            className="ic-sort-select"
            value={`${props.sortField}:${props.sortDirection}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':') as [SortField, SortDirection];
              props.onSortChange(field, dir);
            }}
            title="Sort items"
          >
            <option value="name:asc">SORT: NAME ▲</option>
            <option value="name:desc">SORT: NAME ▼</option>
            <option value="tags:asc">SORT: TAGS ▲</option>
            <option value="modifiedAt:desc">SORT: DATE ▼</option>
            <option value="modifiedAt:asc">SORT: DATE ▲</option>
            <option value="type:asc">SORT: TYPE ▲</option>
            <option value="size:desc">SORT: SIZE ▼</option>
            <option value="size:asc">SORT: SIZE ▲</option>
          </select>

          <button
            type="button"
            className={`ic-btn ${props.showHidden ? 'is-active' : 'ic-btn-outline'}`}
            style={{ height: 22 }}
            onClick={() => props.onShowHiddenChange(!props.showHidden)}
            title="Toggle dotfiles and hidden system entries"
          >
            .DOTFILES
          </button>

          <div className="ic-seg">
            <button
              type="button"
              className={`ic-seg-btn ${props.viewMode === 'details' ? 'is-active' : ''}`}
              onClick={() => props.onViewModeChange('details')}
              title="Details list view"
            >
              <Icon icon={listOutline} style={{ fontSize: 12 }} />
              LIST
            </button>
            <button
              type="button"
              className={`ic-seg-btn ${props.viewMode === 'grid' ? 'is-active' : ''}`}
              onClick={() => props.onViewModeChange('grid')}
              title="Grid view"
            >
              <Icon icon={gridOutline} style={{ fontSize: 12 }} />
              GRID
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
