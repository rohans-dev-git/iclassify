import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  clipboardOutline,
  copyOutline,
  createOutline,
  cutOutline,
  folderOpenOutline,
  informationCircleOutline,
  linkOutline,
  openOutline,
  terminalOutline,
  trashOutline,
} from 'ionicons/icons';
import type { FileEntry, TagItem } from '../shared/types';
import { Icon } from './Icon';

export interface ContextMenuState {
  x: number;
  y: number;
  target: FileEntry | null;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  selectedEntries: FileEntry[];
  tags: TagItem[];
  hasClipboard: boolean;
  currentDir: string;
  onClose: () => void;
  onOpen: (entry: FileEntry) => void;
  onReveal: (filePath: string) => void;
  onOpenTerminal: (dirPath: string) => void;
  onToggleTag: (filePaths: string[], tagId: string, shouldAdd: boolean) => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onRename: () => void;
  onDelete: () => void;
  onCopyPath: (text: string) => void;
  onProperties: (filePath: string) => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  menu,
  selectedEntries,
  tags,
  hasClipboard,
  currentDir,
  onClose,
  onOpen,
  onReveal,
  onOpenTerminal,
  onToggleTag,
  onCut,
  onCopy,
  onPaste,
  onRename,
  onDelete,
  onCopyPath,
  onProperties,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.min(menu.x, maxLeft),
      top: Math.min(menu.y, maxTop),
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const target = menu.target;
  const effectiveEntries =
    target && selectedEntries.some((e) => e.path === target.path)
      ? selectedEntries
      : target
        ? [target]
        : [];
  const targetPaths = effectiveEntries.map((e) => e.path);
  const isSingle = effectiveEntries.length === 1;
  const singleEntry = isSingle ? effectiveEntries[0] : null;
  const terminalDir = singleEntry?.isDirectory ? singleEntry.path : currentDir;
  const propsPath = singleEntry?.path ?? currentDir;

  return (
    <div
      ref={menuRef}
      className="ic-context-menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {singleEntry && (
        <button
          type="button"
          className="ic-menu-item"
          onClick={() => {
            onOpen(singleEntry);
            onClose();
          }}
        >
          <Icon icon={openOutline} />
          <span>Open</span>
          <span className="ic-menu-shortcut">ENTER</span>
        </button>
      )}

      <button
        type="button"
        className="ic-menu-item"
        onClick={() => {
          onReveal(singleEntry?.path ?? currentDir);
          onClose();
        }}
      >
        <Icon icon={folderOpenOutline} />
        <span>Reveal in Explorer</span>
      </button>

      {terminalDir && (
        <button
          type="button"
          className="ic-menu-item"
          onClick={() => {
            onOpenTerminal(terminalDir);
            onClose();
          }}
        >
          <Icon icon={terminalOutline} />
          <span>Open Terminal Here</span>
        </button>
      )}

      {effectiveEntries.length > 0 && tags.length > 0 && (
        <>
          <div className="ic-menu-sep" />
          <div className="ic-menu-sublabel">Quick Toggle Labels</div>
          <div className="ic-menu-tag-row">
            {tags.slice(0, 10).map((tag) => {
              const allHave = effectiveEntries.every((e) =>
                e.metadata?.tags.some((t) => t.id === tag.id)
              );
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`ic-toggle-tag-btn ${allHave ? 'is-active' : ''}`}
                  style={{ borderLeftColor: tag.color }}
                  onClick={() => {
                    onToggleTag(targetPaths, tag.id, !allHave);
                    onClose();
                  }}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="ic-menu-sep" />

      <button
        type="button"
        className="ic-menu-item"
        disabled={effectiveEntries.length === 0}
        onClick={() => {
          onCut();
          onClose();
        }}
      >
        <Icon icon={cutOutline} />
        <span>Cut</span>
        <span className="ic-menu-shortcut">^X</span>
      </button>

      <button
        type="button"
        className="ic-menu-item"
        disabled={effectiveEntries.length === 0}
        onClick={() => {
          onCopy();
          onClose();
        }}
      >
        <Icon icon={copyOutline} />
        <span>Copy</span>
        <span className="ic-menu-shortcut">^C</span>
      </button>

      <button
        type="button"
        className="ic-menu-item"
        disabled={!hasClipboard}
        onClick={() => {
          onPaste();
          onClose();
        }}
      >
        <Icon icon={clipboardOutline} />
        <span>Paste</span>
        <span className="ic-menu-shortcut">^V</span>
      </button>

      {isSingle && (
        <button
          type="button"
          className="ic-menu-item"
          onClick={() => {
            onRename();
            onClose();
          }}
        >
          <Icon icon={createOutline} />
          <span>Rename</span>
          <span className="ic-menu-shortcut">F2</span>
        </button>
      )}

      <button
        type="button"
        className="ic-menu-item is-danger"
        disabled={effectiveEntries.length === 0}
        onClick={() => {
          onDelete();
          onClose();
        }}
      >
        <Icon icon={trashOutline} />
        <span>Delete</span>
        <span className="ic-menu-shortcut">DEL</span>
      </button>

      <div className="ic-menu-sep" />

      <button
        type="button"
        className="ic-menu-item"
        onClick={() => {
          onCopyPath(singleEntry?.path ?? currentDir);
          onClose();
        }}
      >
        <Icon icon={linkOutline} />
        <span>Copy Path</span>
      </button>

      {propsPath && (
        <button
          type="button"
          className="ic-menu-item"
          onClick={() => {
            onProperties(propsPath);
            onClose();
          }}
        >
          <Icon icon={informationCircleOutline} />
          <span>Properties</span>
        </button>
      )}
    </div>
  );
};
