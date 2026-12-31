import React, { useEffect, useState } from 'react';
import { checkmarkCircleOutline, closeOutline, warningOutline } from 'ionicons/icons';
import { TAG_COLOR_PALETTE, type FileProperties, type TagItem } from '../shared/types';
import { formatBytes, formatDate } from '../utils/formatters';
import { Icon } from './Icon';

interface DialogFrameProps {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

const DialogFrame: React.FC<DialogFrameProps> = ({ title, wide, onClose, children }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="ic-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`ic-dialog ${wide ? 'is-wide' : ''}`} role="dialog" aria-modal="true">
        <div className="ic-dialog-header">
          <span>{title}</span>
          <button type="button" className="ic-icon-btn" style={{ width: 20, height: 20 }} onClick={onClose}>
            <Icon icon={closeOutline} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export type NamePromptKind = 'new-folder' | 'new-file' | 'rename';

export interface NamePromptState {
  kind: NamePromptKind;
  initialValue: string;
  targetPath?: string;
}

interface NamePromptModalProps {
  prompt: NamePromptState | null;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}

export const NamePromptModal: React.FC<NamePromptModalProps> = ({
  prompt,
  onCancel,
  onConfirm,
}) => {
  const [value, setValue] = useState('');

  useEffect(() => {
    setValue(prompt?.initialValue ?? '');
  }, [prompt]);

  if (!prompt) return null;

  const title =
    prompt.kind === 'new-folder'
      ? 'Create Directory'
      : prompt.kind === 'new-file'
        ? 'Create File'
        : 'Rename Item';

  return (
    <DialogFrame title={title} onClose={onCancel}>
      <form
        className="ic-modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onConfirm(value.trim());
        }}
      >
        <input
          type="text"
          className="ic-quick-input"
          style={{ height: 32, fontSize: 12 }}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            prompt.kind === 'new-folder'
              ? 'Folder name'
              : prompt.kind === 'new-file'
                ? 'File name (e.g. notes.txt)'
                : 'New name'
          }
        />
        <div className="ic-dialog-actions">
          <button type="button" className="ic-btn" onClick={onCancel}>
            CANCEL
          </button>
          <button type="submit" className="ic-btn ic-btn-primary" disabled={!value.trim()}>
            {prompt.kind === 'rename' ? 'RENAME' : 'CREATE'}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
};

interface DeleteConfirmModalProps {
  paths: string[] | null;
  defaultPermanent?: boolean;
  onCancel: () => void;
  onConfirm: (permanent: boolean) => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  paths,
  defaultPermanent = false,
  onCancel,
  onConfirm,
}) => {
  const [permanent, setPermanent] = useState(defaultPermanent);

  useEffect(() => {
    setPermanent(defaultPermanent);
  }, [paths, defaultPermanent]);

  if (!paths || paths.length === 0) return null;
  const count = paths.length;

  return (
    <DialogFrame title={`Delete ${count === 1 ? 'Item' : `${count} Items`}`} onClose={onCancel}>
      <div className="ic-modal-body">
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
          {count === 1
            ? `Delete "${paths[0].split('\\').pop() ?? paths[0]}"?`
            : `Delete ${count} selected items?`}
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 11.5, fontFamily: 'var(--ic-font-mono)', color: 'var(--ic-text-secondary)' }}>
          <input
            type="checkbox"
            checked={permanent}
            onChange={(e) => setPermanent(e.target.checked)}
          />
          <span>Permanently delete (skip Recycle Bin)</span>
        </label>
        <div className="ic-dialog-actions">
          <button type="button" className="ic-btn" onClick={onCancel}>
            CANCEL
          </button>
          <button
            type="button"
            className="ic-btn ic-btn-danger-solid"
            onClick={() => onConfirm(permanent)}
          >
            {permanent ? 'DELETE PERMANENTLY' : 'RECYCLE BIN'}
          </button>
        </div>
      </div>
    </DialogFrame>
  );
};

interface TagEditModalProps {
  tag: TagItem | null;
  onCancel: () => void;
  onSave: (patch: { name: string; color: string; description: string }) => void;
}

export const TagEditModal: React.FC<TagEditModalProps> = ({ tag, onCancel, onSave }) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(TAG_COLOR_PALETTE[0]);
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (tag) {
      setName(tag.name);
      setColor(tag.color);
      setDescription(tag.description);
    }
  }, [tag]);

  if (!tag) return null;

  return (
    <DialogFrame title="Edit Label" onClose={onCancel}>
      <form
        className="ic-modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onSave({ name: name.trim(), color: color.trim() || '#22d3ee', description: description.trim() });
          }
        }}
      >
        <div className="ic-section-block">
          <div className="ic-section-label">Name</div>
          <input
            type="text"
            className="ic-quick-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="ic-section-block">
          <div className="ic-section-label">Description</div>
          <input
            type="text"
            className="ic-quick-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description"
          />
        </div>
        <div className="ic-section-block">
          <div className="ic-section-label">Accent Bar Color</div>
          <div className="ic-swatch-row">
            {TAG_COLOR_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                className={`ic-swatch ${color.toLowerCase() === c.toLowerCase() ? 'is-selected' : ''}`}
                style={{ backgroundColor: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <input
              type="text"
              className="ic-quick-input"
              style={{ width: 88, height: 22, fontSize: 10.5 }}
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </div>
        </div>
        <div className="ic-dialog-actions">
          <button type="button" className="ic-btn" onClick={onCancel}>
            CANCEL
          </button>
          <button type="submit" className="ic-btn ic-btn-primary" disabled={!name.trim()}>
            SAVE
          </button>
        </div>
      </form>
    </DialogFrame>
  );
};

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'CONFIRM',
  destructive = false,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;
  return (
    <DialogFrame title={title} onClose={onCancel}>
      <div className="ic-modal-body">
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>{message}</p>
        <div className="ic-dialog-actions">
          <button type="button" className="ic-btn" onClick={onCancel}>
            CANCEL
          </button>
          <button
            type="button"
            className={`ic-btn ${destructive ? 'ic-btn-danger-solid' : 'ic-btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </DialogFrame>
  );
};

interface PropertiesModalProps {
  filePath: string | null;
  onClose: () => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({ filePath, onClose }) => {
  const [propsData, setPropsData] = useState<FileProperties | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!filePath || !window.iclassify) {
      setPropsData(null);
      return;
    }
    setLoading(true);
    setError(null);
    window.iclassify
      .getProperties(filePath)
      .then((res) => {
        if (active) setPropsData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to read properties.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filePath]);

  if (!filePath) return null;

  return (
    <DialogFrame title="Properties" wide onClose={onClose}>
      <div className="ic-modal-body">
        {loading ? (
          <div className="ic-empty-state" style={{ minHeight: 140 }}>
            <div className="ic-spinner" />
          </div>
        ) : error ? (
          <div style={{ color: 'var(--ic-danger)', fontFamily: 'var(--ic-font-mono)', fontSize: 11.5 }}>{error}</div>
        ) : propsData ? (
          <>
            <div className="ic-prop-grid">
              <div className="ic-prop-label">Name</div>
              <div className="ic-prop-value">{propsData.name}</div>
              <div className="ic-prop-label">Type</div>
              <div className="ic-prop-value">{propsData.isDirectory ? 'Folder' : 'File'}</div>
              <div className="ic-prop-label">Path</div>
              <div className="ic-prop-value">{propsData.path}</div>
              <div className="ic-prop-label">Size</div>
              <div className="ic-prop-value">
                {formatBytes(propsData.size)} ({propsData.size.toLocaleString()} B)
              </div>
              <div className="ic-prop-label">Created</div>
              <div className="ic-prop-value">{formatDate(propsData.createdAt)}</div>
              <div className="ic-prop-label">Modified</div>
              <div className="ic-prop-value">{formatDate(propsData.modifiedAt)}</div>
              <div className="ic-prop-label">Accessed</div>
              <div className="ic-prop-value">{formatDate(propsData.accessedAt)}</div>
              <div className="ic-prop-label">Attributes</div>
              <div className="ic-prop-value">
                {[
                  propsData.isReadOnly ? 'READ-ONLY' : 'WRITABLE',
                  propsData.isHidden ? 'HIDDEN' : 'VISIBLE',
                ].join(' // ')}
              </div>
              <div className="ic-prop-label">Metadata Sync</div>
              <div className="ic-prop-value">
                <span
                  className={`ic-sync-badge ${
                    propsData.adsPresent
                      ? 'is-synced'
                      : propsData.sidecarPresent
                        ? 'is-sidecar'
                        : 'is-local'
                  }`}
                >
                  <Icon
                    icon={
                      propsData.adsPresent || propsData.sidecarPresent
                        ? checkmarkCircleOutline
                        : warningOutline
                    }
                    style={{ fontSize: 12 }}
                  />
                  {propsData.adsPresent
                    ? 'NTFS stream :iclassify.meta'
                    : propsData.sidecarPresent
                      ? 'USB sidecar .iclassify.meta.json'
                      : !propsData.adsSupported
                        ? 'ADS unsupported (sidecar fallback active)'
                        : 'No portable metadata written yet'}
                </span>
              </div>
            </div>

            {propsData.adsPayload && (
              <div className="ic-section-block" style={{ marginTop: 4 }}>
                <div className="ic-section-label">
                  {propsData.sidecarPresent && !propsData.adsPresent
                    ? 'Raw USB Sidecar Metadata JSON'
                    : 'Raw NTFS ADS Metadata JSON'}
                </div>
                <pre className="ic-text-preview-box" style={{ maxHeight: 160 }}>
                  {JSON.stringify(propsData.adsPayload, null, 2)}
                </pre>
              </div>
            )}
          </>
        ) : null}

        <div className="ic-dialog-actions">
          <button type="button" className="ic-btn ic-btn-primary" onClick={onClose}>
            CLOSE
          </button>
        </div>
      </div>
    </DialogFrame>
  );
};
