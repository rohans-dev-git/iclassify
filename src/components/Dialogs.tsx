import React, { useEffect, useState } from 'react';
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonHeader,
  IonIcon,
  IonModal,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { checkmarkCircleOutline, closeOutline, warningOutline } from 'ionicons/icons';
import { TAG_COLOR_PALETTE, type FileProperties, type TagItem } from '../shared/types';
import { formatBytes, formatDate } from '../utils/formatters';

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

  const title =
    prompt?.kind === 'new-folder'
      ? 'Create New Folder'
      : prompt?.kind === 'new-file'
        ? 'Create New File'
        : 'Rename Item';

  return (
    <IonModal isOpen={Boolean(prompt)} onDidDismiss={onCancel} style={{ '--height': '210px', '--width': '420px', '--border-radius': '12px' }}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontSize: 15 }}>{title}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onCancel}>
              <IonIcon icon={closeOutline} slot="icon-only" />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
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
          style={{ height: 36, fontSize: 13 }}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            prompt?.kind === 'new-folder'
              ? 'Folder name'
              : prompt?.kind === 'new-file'
                ? 'File name (e.g. notes.txt)'
                : 'New name'
          }
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto' }}>
          <IonButton fill="clear" size="small" onClick={onCancel} style={{ textTransform: 'none' }}>
            Cancel
          </IonButton>
          <IonButton
            type="submit"
            size="small"
            disabled={!value.trim()}
            style={{ textTransform: 'none' }}
          >
            {prompt?.kind === 'rename' ? 'Rename' : 'Create'}
          </IonButton>
        </div>
      </form>
    </IonModal>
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

  const count = paths?.length ?? 0;

  return (
    <IonModal isOpen={Boolean(paths && paths.length > 0)} onDidDismiss={onCancel} style={{ '--height': '250px', '--width': '430px', '--border-radius': '12px' }}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontSize: 15 }}>
            Delete {count === 1 ? 'Item' : `${count} Items`}
          </IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onCancel}>
              <IonIcon icon={closeOutline} slot="icon-only" />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <div className="ic-modal-body">
        <p style={{ margin: 0, fontSize: 13 }}>
          {count === 1
            ? `Are you sure you want to delete "${paths?.[0].split('\\').pop() ?? paths?.[0]}"?`
            : `Are you sure you want to delete ${count} selected items?`}
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
          <IonCheckbox
            checked={permanent}
            onIonChange={(e) => setPermanent(Boolean(e.detail.checked))}
          />
          <span>Permanently delete (skip Recycle Bin)</span>
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto' }}>
          <IonButton fill="clear" size="small" onClick={onCancel} style={{ textTransform: 'none' }}>
            Cancel
          </IonButton>
          <IonButton
            color="danger"
            size="small"
            onClick={() => onConfirm(permanent)}
            style={{ textTransform: 'none' }}
          >
            {permanent ? 'Delete Permanently' : 'Move to Recycle Bin'}
          </IonButton>
        </div>
      </div>
    </IonModal>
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

  return (
    <IonModal isOpen={Boolean(tag)} onDidDismiss={onCancel} style={{ '--height': '320px', '--width': '430px', '--border-radius': '12px' }}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontSize: 15 }}>Edit Label</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onCancel}>
              <IonIcon icon={closeOutline} slot="icon-only" />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <form
        className="ic-modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onSave({ name: name.trim(), color: color.trim() || '#3b82f6', description: description.trim() });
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
          <div className="ic-section-label">Color</div>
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
              style={{ width: 88, height: 24, fontSize: 11.5 }}
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto' }}>
          <IonButton fill="clear" size="small" onClick={onCancel} style={{ textTransform: 'none' }}>
            Cancel
          </IonButton>
          <IonButton type="submit" size="small" disabled={!name.trim()} style={{ textTransform: 'none' }}>
            Save Changes
          </IonButton>
        </div>
      </form>
    </IonModal>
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

  return (
    <IonModal isOpen={Boolean(filePath)} onDidDismiss={onClose} style={{ '--height': '480px', '--width': '520px', '--border-radius': '12px' }}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontSize: 15 }}>Properties</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onClose}>
              <IonIcon icon={closeOutline} slot="icon-only" />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <div className="ic-modal-body">
        {loading ? (
          <div className="ic-empty-state" style={{ minHeight: 160 }}>
            <IonSpinner name="crescent" />
          </div>
        ) : error ? (
          <div style={{ color: '#dc2626' }}>{error}</div>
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
                {formatBytes(propsData.size)} ({propsData.size.toLocaleString()} bytes)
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
                  propsData.isReadOnly ? 'Read-only' : 'Writable',
                  propsData.isHidden ? 'Hidden' : 'Visible',
                ].join(' · ')}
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
                  <IonIcon
                    icon={
                      propsData.adsPresent || propsData.sidecarPresent
                        ? checkmarkCircleOutline
                        : warningOutline
                    }
                  />
                  {propsData.adsPresent
                    ? 'NTFS stream :iclassify.meta present'
                    : propsData.sidecarPresent
                      ? 'Folder sidecar .iclassify.meta.json present'
                      : !propsData.adsSupported
                        ? 'ADS unsupported (sidecar fallback active)'
                        : 'No portable metadata written yet'}
                </span>
              </div>
            </div>

            {propsData.adsPayload && (
              <div className="ic-section-block" style={{ marginTop: 8 }}>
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

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto' }}>
          <IonButton size="small" onClick={onClose} style={{ textTransform: 'none' }}>
            Close
          </IonButton>
        </div>
      </div>
    </IonModal>
  );
};
