import React, { useEffect, useRef, useState } from 'react';
import {
  IonButton,
  IonChip,
  IonIcon,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonToggle,
} from '@ionic/react';
import {
  addOutline,
  arrowBackOutline,
  arrowForwardOutline,
  arrowUpOutline,
  chevronForwardOutline,
  clipboardOutline,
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
  sunnyOutline,
  syncOutline,
  trashOutline,
} from 'ionicons/icons';
import type { SortDirection, SortField, ViewMode } from '../hooks/useExplorerState';
import { getBreadcrumbs } from '../utils/formatters';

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
  searchbarRef: React.RefObject<HTMLIonSearchbarElement | null>;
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
      {/* Row 1: Navigation, Address/Breadcrumbs, Search, Theme & Panel Toggle */}
      <div className="ic-topbar-row1">
        <div className="ic-nav-buttons">
          <IonButton
            fill="clear"
            size="small"
            className="ic-icon-btn"
            disabled={!props.canGoBack}
            onClick={props.onBack}
            title="Back (Alt+Left)"
          >
            <IonIcon icon={arrowBackOutline} slot="icon-only" />
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-icon-btn"
            disabled={!props.canGoForward}
            onClick={props.onForward}
            title="Forward (Alt+Right)"
          >
            <IonIcon icon={arrowForwardOutline} slot="icon-only" />
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-icon-btn"
            disabled={!props.currentDir}
            onClick={props.onUp}
            title="Up one level (Backspace)"
          >
            <IonIcon icon={arrowUpOutline} slot="icon-only" />
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-icon-btn"
            onClick={props.onRefresh}
            title="Refresh (F5)"
          >
            <IonIcon icon={refreshOutline} slot="icon-only" />
          </IonButton>
        </div>

        <div
          className="ic-address-bar"
          onClick={() => {
            if (!props.isEditingAddress) props.setIsEditingAddress(true);
          }}
          title="Click or press Ctrl+L to edit path"
        >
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
                    {!isLast && (
                      <IonIcon icon={chevronForwardOutline} className="ic-crumb-sep" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        <div className="ic-topbar-search">
          <IonSearchbar
            ref={props.searchbarRef}
            className="ic-searchbar"
            value={props.searchText}
            placeholder="Search files, tags, notes, metadata..."
            debounce={250}
            onIonInput={(e) => {
              const val = e.detail.value ?? '';
              props.onSearchTextChange(val);
            }}
            onIonClear={props.onClearSearch}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                props.onSearchSubmit(props.searchText);
              }
            }}
          />
          <IonChip
            className="ic-scope-chip"
            onClick={props.onToggleQuickScope}
            title="Switch quick search scope between All Indexed Tagged Files and Current Folder"
          >
            {props.quickSearchScope === 'global' ? 'All' : 'Folder'}
          </IonChip>
        </div>

        <IonButton
          fill="clear"
          size="small"
          className="ic-icon-btn"
          onClick={props.onToggleTheme}
          title={props.darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          <IonIcon icon={props.darkMode ? sunnyOutline : moonOutline} slot="icon-only" />
        </IonButton>

        <IonButton
          fill={props.showRightPanel ? 'solid' : 'clear'}
          size="small"
          color={props.showRightPanel ? 'primary' : undefined}
          className="ic-cmd-btn"
          onClick={props.onToggleRightPanel}
          title="Toggle Tags & Labels panel"
        >
          <IonIcon icon={pricetagsOutline} slot="start" />
          Tags
        </IonButton>
      </div>

      {/* Row 2: Explorer Command Bar */}
      <div className="ic-topbar-row2">
        <div className="ic-cmd-group">
          <IonButton fill="clear" size="small" className="ic-cmd-btn" onClick={props.onNewFolder}>
            <IonIcon icon={addOutline} slot="start" />
            New Folder
          </IonButton>
          <IonButton fill="clear" size="small" className="ic-cmd-btn" onClick={props.onNewFile}>
            <IonIcon icon={documentOutline} slot="start" />
            New File
          </IonButton>

          <div className="ic-cmd-divider" />

          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            disabled={props.selectedCount === 0}
            onClick={props.onCut}
            title="Cut (Ctrl+X)"
          >
            <IonIcon icon={cutOutline} slot="start" />
            Cut
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            disabled={props.selectedCount === 0}
            onClick={props.onCopy}
            title="Copy (Ctrl+C)"
          >
            <IonIcon icon={copyOutline} slot="start" />
            Copy
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            disabled={!props.hasClipboard}
            onClick={props.onPaste}
            title="Paste (Ctrl+V)"
          >
            <IonIcon icon={clipboardOutline} slot="start" />
            Paste
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            disabled={props.selectedCount !== 1}
            onClick={props.onRename}
            title="Rename (F2)"
          >
            <IonIcon icon={createOutline} slot="start" />
            Rename
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            color="danger"
            className="ic-cmd-btn"
            disabled={props.selectedCount === 0}
            onClick={props.onDelete}
            title="Delete (Del)"
          >
            <IonIcon icon={trashOutline} slot="start" />
            Delete
          </IonButton>

          <div className="ic-cmd-divider" />

          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            disabled={props.selectedCount !== 1}
            onClick={props.onOpenSelected}
          >
            <IonIcon icon={openOutline} slot="start" />
            Open
          </IonButton>
          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            onClick={props.onRevealSelected}
            title="Show in Windows Explorer"
          >
            <IonIcon icon={folderOpenOutline} slot="start" />
            Explorer
          </IonButton>
        </div>

        <div className="ic-cmd-group">
          <IonButton
            fill="clear"
            size="small"
            className="ic-cmd-btn"
            onClick={props.onSyncAds}
            title="Scan this folder for NTFS Alternate Data Stream metadata tags"
          >
            <IonIcon icon={syncOutline} slot="start" />
            Sync NTFS
          </IonButton>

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
            <option value="name:asc">Name (A–Z)</option>
            <option value="name:desc">Name (Z–A)</option>
            <option value="tags:asc">Tags (A–Z)</option>
            <option value="modifiedAt:desc">Date (Newest)</option>
            <option value="modifiedAt:asc">Date (Oldest)</option>
            <option value="type:asc">Type (A–Z)</option>
            <option value="size:desc">Size (Largest)</option>
            <option value="size:asc">Size (Smallest)</option>
          </select>

          <label className="ic-hidden-toggle" title="Show or hide dotfiles and Windows system files">
            <IonToggle
              checked={props.showHidden}
              onIonChange={(e) => props.onShowHiddenChange(Boolean(e.detail.checked))}
            />
            Hidden
          </label>

          <IonSegment
            className="ic-view-segment"
            value={props.viewMode}
            onIonChange={(e) => {
              const val = e.detail.value as ViewMode | undefined;
              if (val) props.onViewModeChange(val);
            }}
          >
            <IonSegmentButton value="details" title="Details view">
              <IonIcon icon={listOutline} />
            </IonSegmentButton>
            <IonSegmentButton value="grid" title="Grid view">
              <IonIcon icon={gridOutline} />
            </IonSegmentButton>
          </IonSegment>
        </div>
      </div>
    </header>
  );
};
