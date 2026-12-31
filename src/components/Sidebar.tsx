import React, { useState } from 'react';
import { addOutline, albumsOutline, pricetagOutline, serverOutline } from 'ionicons/icons';
import type { DriveInfo, QuickAccessItem, TagItem } from '../shared/types';
import { formatBytes, getQuickAccessIcon } from '../utils/formatters';
import { Icon } from './Icon';

interface SidebarProps {
  width: number;
  quickAccess: QuickAccessItem[];
  drives: DriveInfo[];
  tags: TagItem[];
  currentDir: string;
  isSearchActive: boolean;
  activeTagIds: string[];
  onNavigate: (dirPath: string) => void;
  onFilterByTag: (tagId: string) => void;
  onShowAllTagged: () => void;
  onOpenManageLabels: () => void;
  onDropFilesOnFolder: (paths: string[], targetDir: string) => void;
  onDropFilesOnTag: (paths: string[], tagId: string) => void;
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

function hasDraggedPaths(e: React.DragEvent): boolean {
  return e.dataTransfer.types.includes('application/x-iclassify-paths');
}

function normKey(p: string): string {
  return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

export const Sidebar: React.FC<SidebarProps> = ({
  width,
  quickAccess,
  drives,
  tags,
  currentDir,
  isSearchActive,
  activeTagIds,
  onNavigate,
  onFilterByTag,
  onShowAllTagged,
  onOpenManageLabels,
  onDropFilesOnFolder,
  onDropFilesOnTag,
}) => {
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const currentKey = normKey(currentDir);

  return (
    <aside className="ic-sidebar ic-tile" style={{ width }}>
      <div className="ic-tile-header">
        <span>01 // SYSTEM</span>
        <span className="ic-tile-header-meta">{drives.length} MNT</span>
      </div>

      <div className="ic-sidebar-body ic-scroll">
        {/* Places */}
        <section className="ic-sidebar-section">
          <div className="ic-sidebar-title">Places</div>
          {quickAccess.map((item) => {
            const isActive = !isSearchActive && currentKey === normKey(item.path);
            const dKey = `qa:${item.id}`;
            return (
              <button
                key={item.id}
                type="button"
                className={`ic-sidebar-item ${isActive ? 'is-active' : ''} ${
                  dropTargetKey === dKey ? 'is-drop-target' : ''
                }`}
                onClick={() => onNavigate(item.path)}
                onDragOver={(e) => {
                  if (!hasDraggedPaths(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropTargetKey(dKey);
                }}
                onDragLeave={() => {
                  if (dropTargetKey === dKey) setDropTargetKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetKey(null);
                  const paths = readDraggedPaths(e);
                  if (paths.length > 0) onDropFilesOnFolder(paths, item.path);
                }}
                title={item.path}
              >
                <Icon icon={getQuickAccessIcon(item.icon)} style={{ fontSize: 14 }} />
                <span className="ic-sidebar-item-label">{item.name}</span>
              </button>
            );
          })}
        </section>

        {/* Devices (df-style meters) */}
        <section className="ic-sidebar-section">
          <div className="ic-sidebar-title">Devices</div>
          {drives.map((drive) => {
            const isActive = !isSearchActive && currentKey === normKey(drive.path);
            const usedBytes = Math.max(0, drive.totalBytes - drive.freeBytes);
            const pct = drive.totalBytes > 0 ? Math.min(100, Math.round((usedBytes / drive.totalBytes) * 100)) : 0;
            const dKey = `drv:${drive.path}`;
            return (
              <button
                key={drive.path}
                type="button"
                className={`ic-drive-card ${isActive ? 'is-active' : ''} ${
                  dropTargetKey === dKey ? 'is-drop-target' : ''
                }`}
                onClick={() => onNavigate(drive.path)}
                onDragOver={(e) => {
                  if (!hasDraggedPaths(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropTargetKey(dKey);
                }}
                onDragLeave={() => {
                  if (dropTargetKey === dKey) setDropTargetKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetKey(null);
                  const paths = readDraggedPaths(e);
                  if (paths.length > 0) onDropFilesOnFolder(paths, drive.path);
                }}
                title={`${drive.label} — ${formatBytes(drive.freeBytes)} free of ${formatBytes(drive.totalBytes)}`}
              >
                <div className="ic-drive-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Icon icon={serverOutline} style={{ fontSize: 13, color: 'var(--ic-accent)' }} />
                    <span className="ic-sidebar-item-label">{drive.path}</span>
                  </span>
                  <span style={{ color: pct >= 90 ? 'var(--ic-danger)' : 'var(--ic-text-muted)', fontSize: 10 }}>
                    {pct}%
                  </span>
                </div>
                <div className="ic-meter">
                  <div
                    className={`ic-meter-fill ${pct >= 90 ? 'is-high' : ''}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="ic-drive-meta">
                  {formatBytes(drive.freeBytes)} free / {formatBytes(drive.totalBytes)}
                </div>
              </button>
            );
          })}
        </section>

        {/* Labels */}
        <section className="ic-sidebar-section">
          <div className="ic-sidebar-title">
            <span>Labels</span>
            <button
              type="button"
              className="ic-icon-btn"
              style={{ width: 18, height: 18, fontSize: 13 }}
              onClick={onOpenManageLabels}
              title="Manage labels"
            >
              <Icon icon={addOutline} />
            </button>
          </div>

          <button
            type="button"
            className={`ic-sidebar-item ${
              isSearchActive && activeTagIds.length === 0 ? 'is-active' : ''
            }`}
            onClick={onShowAllTagged}
            title="View every indexed tagged file"
          >
            <Icon icon={albumsOutline} style={{ fontSize: 13 }} />
            <span className="ic-sidebar-item-label" style={{ fontFamily: 'var(--ic-font-mono)', fontSize: 11 }}>
              * all_indexed
            </span>
          </button>

          {tags.length === 0 ? (
            <div style={{ padding: '4px 7px', fontSize: 11, color: 'var(--ic-text-muted)', fontFamily: 'var(--ic-font-mono)' }}>
              no labels
            </div>
          ) : (
            tags.map((tag) => {
              const isActive = isSearchActive && activeTagIds.includes(tag.id);
              const dKey = `tag:${tag.id}`;
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`ic-sidebar-item ${isActive ? 'is-active' : ''} ${
                    dropTargetKey === dKey ? 'is-drop-target' : ''
                  }`}
                  onClick={() => onFilterByTag(tag.id)}
                  onDragOver={(e) => {
                    if (!hasDraggedPaths(e)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    setDropTargetKey(dKey);
                  }}
                  onDragLeave={() => {
                    if (dropTargetKey === dKey) setDropTargetKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropTargetKey(null);
                    const paths = readDraggedPaths(e);
                    if (paths.length > 0) onDropFilesOnTag(paths, tag.id);
                  }}
                  title={
                    tag.description
                      ? `${tag.name} — ${tag.description} (drop files here to tag)`
                      : `${tag.name} (drop files here to tag)`
                  }
                >
                  <span className="ic-tag-bar-dot" style={{ backgroundColor: tag.color }} />
                  <span className="ic-sidebar-item-label" style={{ fontFamily: 'var(--ic-font-mono)', fontSize: 11 }}>
                    {tag.name}
                  </span>
                  <span className="ic-count-badge">{tag.fileCount ?? 0}</span>
                </button>
              );
            })
          )}

          <button
            type="button"
            className="ic-sidebar-item"
            onClick={onOpenManageLabels}
            style={{ marginTop: 2, color: 'var(--ic-text-muted)', fontSize: 11, fontFamily: 'var(--ic-font-mono)' }}
          >
            <Icon icon={pricetagOutline} style={{ fontSize: 12 }} />
            <span className="ic-sidebar-item-label">manage_labels</span>
          </button>
        </section>
      </div>
    </aside>
  );
};
