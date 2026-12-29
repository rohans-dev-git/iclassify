import React, { useState } from 'react';
import { IonBadge, IonIcon, IonProgressBar } from '@ionic/react';
import { addOutline, albumsOutline, pricetagOutline, serverOutline } from 'ionicons/icons';
import type { DriveInfo, QuickAccessItem, TagItem } from '../shared/types';
import { formatBytes, getQuickAccessIcon } from '../utils/formatters';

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
    <aside className="ic-sidebar ic-scroll" style={{ width }}>
      {/* Quick Access */}
      <section className="ic-sidebar-section">
        <div className="ic-sidebar-title">Quick Access</div>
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
              <IonIcon icon={getQuickAccessIcon(item.icon)} />
              <span className="ic-sidebar-item-label">{item.name}</span>
            </button>
          );
        })}
      </section>

      {/* This PC Drives */}
      <section className="ic-sidebar-section">
        <div className="ic-sidebar-title">This PC</div>
        {drives.map((drive) => {
          const isActive = !isSearchActive && currentKey === normKey(drive.path);
          const usedBytes = Math.max(0, drive.totalBytes - drive.freeBytes);
          const ratio = drive.totalBytes > 0 ? Math.min(1, usedBytes / drive.totalBytes) : 0;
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
                <IonIcon icon={serverOutline} />
                <span className="ic-sidebar-item-label">{drive.label}</span>
              </div>
              <IonProgressBar
                value={ratio}
                color={ratio > 0.9 ? 'danger' : 'primary'}
                style={{ height: 4, borderRadius: 2 }}
              />
              <div className="ic-drive-meta">
                {formatBytes(drive.freeBytes)} free of {formatBytes(drive.totalBytes)}
              </div>
            </button>
          );
        })}
      </section>

      {/* Labels & Tags */}
      <section className="ic-sidebar-section">
        <div className="ic-sidebar-title">
          <span>Labels &amp; Tags</span>
          <button
            type="button"
            onClick={onOpenManageLabels}
            title="Manage labels"
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--ic-text-muted)',
              cursor: 'pointer',
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <IonIcon icon={addOutline} style={{ fontSize: 15 }} />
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
          <IonIcon icon={albumsOutline} />
          <span className="ic-sidebar-item-label">All Tagged Files</span>
        </button>

        {tags.length === 0 ? (
          <div style={{ padding: '6px 8px', fontSize: 11.5, color: 'var(--ic-text-muted)' }}>
            No labels yet.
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
                <span className="ic-tag-dot" style={{ backgroundColor: tag.color }} />
                <span className="ic-sidebar-item-label">{tag.name}</span>
                <IonBadge className="ic-sidebar-badge">{tag.fileCount ?? 0}</IonBadge>
              </button>
            );
          })
        )}

        <button
          type="button"
          className="ic-sidebar-item"
          onClick={onOpenManageLabels}
          style={{ marginTop: 2, color: 'var(--ic-text-muted)', fontSize: 11.5 }}
        >
          <IonIcon icon={pricetagOutline} style={{ fontSize: 14 }} />
          <span className="ic-sidebar-item-label">Manage Labels…</span>
        </button>
      </section>
    </aside>
  );
};
