import React, { useEffect, useMemo, useState } from 'react';
import {
  IonBadge,
  IonButton,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTextarea,
} from '@ionic/react';
import {
  addOutline,
  checkmarkCircleOutline,
  closeOutline,
  createOutline,
  folderOpenOutline,
  informationCircleOutline,
  openOutline,
  pricetagsOutline,
  searchOutline,
  syncOutline,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';
import type { TagPanelTab } from '../hooks/useExplorerState';
import {
  TAG_COLOR_PALETTE,
  type FileCategory,
  type FileEntry,
  type FileMetadata,
  type MetadataSearchQuery,
  type TagItem,
} from '../shared/types';
import {
  buildPreviewUrl,
  formatBytes,
  formatDate,
  getCategoryColor,
  getCategoryIcon,
  getContrastTextColor,
  getFileTypeLabel,
} from '../utils/formatters';

interface TagPanelProps {
  width: number;
  tab: TagPanelTab;
  onTabChange: (tab: TagPanelTab) => void;
  currentDir: string;
  selectedEntries: FileEntry[];
  tags: TagItem[];
  searchQuery: MetadataSearchQuery;
  onSaveFileMetadata: (
    filePath: string,
    input: { tagIds: string[]; note: string; customFields: Record<string, string> }
  ) => Promise<void>;
  onApplyBulkTags: (
    filePaths: string[],
    patch: { addTagIds?: string[]; removeTagIds?: string[] }
  ) => Promise<void>;
  onCreateTag: (input: { name: string; color: string; description?: string }) => Promise<TagItem | null>;
  onEditTagModal: (tag: TagItem) => void;
  onDeleteTagConfirm: (tag: TagItem) => void;
  onFilterByTag: (tagId: string) => void;
  onRunSearch: (query: MetadataSearchQuery) => void;
  onResetSearch: () => void;
  onSyncAds: () => void;
  onPruneMissing: () => void;
  onOpenEntry: (entry: FileEntry) => void;
  onRevealPath: (filePath: string) => void;
  onOpenProperties: (filePath: string) => void;
}

const CATEGORY_OPTIONS: Array<{ value: FileCategory | 'all'; label: string }> = [
  { value: 'all', label: 'All file types' },
  { value: 'folder', label: 'Folders' },
  { value: 'image', label: 'Images' },
  { value: 'document', label: 'Documents' },
  { value: 'pdf', label: 'PDF' },
  { value: 'code', label: 'Code & Config' },
  { value: 'audio', label: 'Audio' },
  { value: 'video', label: 'Video' },
  { value: 'archive', label: 'Archives' },
  { value: 'executable', label: 'Apps & Executables' },
];

export const TagPanel: React.FC<TagPanelProps> = (props) => {
  const { selectedEntries, currentDir, tags, tab, onTabChange } = props;
  const isMulti = selectedEntries.length > 1;
  const singleEntry = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const inspectPath = isMulti ? '' : (singleEntry?.path ?? currentDir);

  // Loaded metadata for current folder when nothing is selected
  const [folderMeta, setFolderMeta] = useState<FileMetadata | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);

  // Quick-add tag input
  const [tagInput, setTagInput] = useState('');
  const [newInlineColor, setNewInlineColor] = useState<string>(TAG_COLOR_PALETTE[6]);

  // Custom metadata field draft
  const [fieldKeyDraft, setFieldKeyDraft] = useState('');
  const [fieldValDraft, setFieldValDraft] = useState('');

  // Text preview state
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [textPreviewTruncated, setTextPreviewTruncated] = useState(false);
  const [textPreviewLoading, setTextPreviewLoading] = useState(false);
  const [textPreviewError, setTextPreviewError] = useState<string | null>(null);
  const [previewImgBroken, setPreviewImgBroken] = useState(false);

  // All Labels tab create form
  const [createName, setCreateName] = useState('');
  const [createColor, setCreateColor] = useState<string>(TAG_COLOR_PALETTE[0]);
  const [createDesc, setCreateDesc] = useState('');

  // Search tab local draft synced with active search query
  const [searchDraft, setSearchDraft] = useState<MetadataSearchQuery>(props.searchQuery);
  useEffect(() => {
    setSearchDraft(props.searchQuery);
  }, [props.searchQuery]);

  // Load folder metadata when inspecting current folder
  useEffect(() => {
    let active = true;
    if (isMulti || singleEntry || !currentDir || !window.iclassify) {
      setFolderMeta(null);
      return;
    }
    void window.iclassify.getFileMetadata(currentDir).then((meta) => {
      if (active) setFolderMeta(meta);
    });
    return () => {
      active = false;
    };
  }, [isMulti, singleEntry, currentDir, tags]);

  const activeMeta: FileMetadata | null = isMulti
    ? null
    : singleEntry
      ? singleEntry.metadata
      : folderMeta;

  // Reset note draft & preview when target changes
  useEffect(() => {
    setNoteDraft(activeMeta?.note ?? '');
    setNoteDirty(false);
    setPreviewImgBroken(false);
    setTextPreview(null);
    setTextPreviewError(null);
    setTextPreviewTruncated(false);
  }, [inspectPath]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync note draft if backend metadata updates externally while not dirty
  useEffect(() => {
    if (!noteDirty) {
      setNoteDraft(activeMeta?.note ?? '');
    }
  }, [activeMeta?.note, noteDirty]);

  const saveMetadata = async (patch: {
    tagIds?: string[];
    note?: string;
    customFields?: Record<string, string>;
  }) => {
    if (!inspectPath) return;
    const nextTagIds = patch.tagIds ?? activeMeta?.tags.map((t) => t.id) ?? [];
    const nextNote = patch.note ?? activeMeta?.note ?? '';
    const nextFields = patch.customFields ?? activeMeta?.customFields ?? {};
    await props.onSaveFileMetadata(inspectPath, {
      tagIds: nextTagIds,
      note: nextNote,
      customFields: nextFields,
    });
    if (!singleEntry && window.iclassify) {
      const updated = await window.iclassify.getFileMetadata(inspectPath);
      setFolderMeta(updated);
    }
  };

  const handleToggleTagOnSelection = async (tagId: string) => {
    if (isMulti) {
      const paths = selectedEntries.map((e) => e.path);
      const allHave = selectedEntries.every((e) =>
        e.metadata?.tags.some((t) => t.id === tagId)
      );
      await props.onApplyBulkTags(
        paths,
        allHave ? { removeTagIds: [tagId] } : { addTagIds: [tagId] }
      );
      return;
    }

    if (!inspectPath) return;
    const currentIds = activeMeta?.tags.map((t) => t.id) ?? [];
    const nextIds = currentIds.includes(tagId)
      ? currentIds.filter((id) => id !== tagId)
      : [...currentIds, tagId];
    await saveMetadata({ tagIds: nextIds });
  };

  const filteredSuggestions = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    if (!q) return [];
    return tags.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 6);
  }, [tagInput, tags]);

  const exactTagExists = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    if (!q) return true;
    return tags.some((t) => t.name.toLowerCase() === q);
  }, [tagInput, tags]);

  const handleInlineCreateAndAssign = async () => {
    const name = tagInput.trim();
    if (!name) return;
    const created = await props.onCreateTag({ name, color: newInlineColor });
    if (!created) return;
    setTagInput('');
    if (isMulti) {
      await props.onApplyBulkTags(
        selectedEntries.map((e) => e.path),
        { addTagIds: [created.id] }
      );
    } else if (inspectPath) {
      const currentIds = activeMeta?.tags.map((t) => t.id) ?? [];
      await saveMetadata({ tagIds: [...currentIds, created.id] });
    }
  };

  const handleLoadTextPreview = async () => {
    if (!singleEntry || singleEntry.isDirectory || !window.iclassify) return;
    setTextPreviewLoading(true);
    setTextPreviewError(null);
    const res = await window.iclassify.readTextPreview(singleEntry.path);
    setTextPreviewLoading(false);
    if (res.ok) {
      setTextPreview(res.content ?? '');
      setTextPreviewTruncated(Boolean(res.truncated));
    } else {
      setTextPreviewError(res.error || 'Preview unavailable.');
    }
  };

  const handleAddCustomField = async () => {
    const k = fieldKeyDraft.trim();
    const v = fieldValDraft.trim();
    if (!k) return;
    const nextFields = { ...(activeMeta?.customFields ?? {}), [k]: v };
    await saveMetadata({ customFields: nextFields });
    setFieldKeyDraft('');
    setFieldValDraft('');
  };

  const handleRemoveCustomField = async (key: string) => {
    const nextFields = { ...(activeMeta?.customFields ?? {}) };
    delete nextFields[key];
    await saveMetadata({ customFields: nextFields });
  };

  const handleCreateLabelFromTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    const created = await props.onCreateTag({
      name: createName.trim(),
      color: createColor,
      description: createDesc.trim(),
    });
    if (created) {
      setCreateName('');
      setCreateDesc('');
    }
  };

  const canTextPreview =
    singleEntry &&
    !singleEntry.isDirectory &&
    (singleEntry.category === 'code' ||
      singleEntry.category === 'document' ||
      ['.txt', '.md', '.json', '.xml', '.csv', '.log', '.ini', '.yaml', '.yml'].includes(
        singleEntry.extension
      ));

  const customFieldEntries = Object.entries(activeMeta?.customFields ?? {});

  // For multi-select tag states
  const multiTagState = useMemo(() => {
    const map = new Map<string, 'all' | 'some' | 'none'>();
    if (!isMulti) return map;
    for (const tag of tags) {
      const count = selectedEntries.filter((e) =>
        e.metadata?.tags.some((t) => t.id === tag.id)
      ).length;
      if (count === 0) map.set(tag.id, 'none');
      else if (count === selectedEntries.length) map.set(tag.id, 'all');
      else map.set(tag.id, 'some');
    }
    return map;
  }, [isMulti, selectedEntries, tags]);

  return (
    <aside className="ic-tag-panel" style={{ width: props.width }}>
      <div className="ic-tag-panel-header">
        <div className="ic-tag-panel-title-row">
          <h2 className="ic-tag-panel-title">
            <IonIcon icon={pricetagsOutline} color="primary" />
            Tags &amp; Labels
          </h2>
          <IonBadge className="ic-sidebar-badge">{tags.length}</IonBadge>
        </div>

        <IonSegment
          className="ic-panel-segment"
          value={tab}
          onIonChange={(e) => {
            const val = e.detail.value as TagPanelTab | undefined;
            if (val) onTabChange(val);
          }}
        >
          <IonSegmentButton value="inspector">Inspector</IonSegmentButton>
          <IonSegmentButton value="labels">All Labels</IonSegmentButton>
          <IonSegmentButton value="search">Search</IonSegmentButton>
        </IonSegment>
      </div>

      <div className="ic-tag-panel-body ic-scroll">
        {/* === INSPECTOR TAB === */}
        {tab === 'inspector' && (
          <>
            {/* Assigned Tags (Single or Multi-select legend) */}
            <div className="ic-section-block">
              <div className="ic-section-label">
                <span>{isMulti ? 'Bulk Labels' : 'Assigned Labels'}</span>
                {isMulti && (
                  <span style={{ fontWeight: 500, textTransform: 'none', fontSize: 10.5 }}>
                    Solid = All · Dashed = Some
                  </span>
                )}
              </div>

              {!isMulti && (
                <div className="ic-chip-wrap">
                  {(activeMeta?.tags ?? []).length === 0 ? (
                    <span style={{ fontSize: 12, color: 'var(--ic-text-muted)' }}>
                      No labels assigned yet.
                    </span>
                  ) : (
                    activeMeta?.tags.map((tag) => (
                      <span
                        key={tag.id}
                        className="ic-tag-pill"
                        style={{
                          backgroundColor: tag.color,
                          color: getContrastTextColor(tag.color),
                        }}
                      >
                        {tag.name}
                        <button
                          type="button"
                          onClick={() => void handleToggleTagOnSelection(tag.id)}
                          title={`Remove "${tag.name}"`}
                        >
                          <IonIcon icon={closeOutline} style={{ fontSize: 13 }} />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              )}

              {/* Quick-add / Create tag */}
              <input
                type="text"
                className="ic-quick-input"
                placeholder="Add or create label…"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && tagInput.trim()) {
                    e.preventDefault();
                    if (filteredSuggestions.length > 0 && exactTagExists) {
                      const exact = tags.find(
                        (t) => t.name.toLowerCase() === tagInput.trim().toLowerCase()
                      );
                      if (exact) {
                        void handleToggleTagOnSelection(exact.id);
                        setTagInput('');
                      }
                    } else if (!exactTagExists) {
                      void handleInlineCreateAndAssign();
                    }
                  }
                }}
              />

              {tagInput.trim() && (
                <div className="ic-suggestions">
                  {filteredSuggestions.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className="ic-suggestion-item"
                      onClick={() => {
                        void handleToggleTagOnSelection(tag.id);
                        setTagInput('');
                      }}
                    >
                      <span className="ic-tag-dot" style={{ backgroundColor: tag.color }} />
                      <span>{tag.name}</span>
                    </button>
                  ))}
                  {!exactTagExists && (
                    <div style={{ padding: '6px 8px', borderTop: filteredSuggestions.length > 0 ? '1px solid var(--ic-border)' : 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="ic-swatch-row">
                        {TAG_COLOR_PALETTE.slice(0, 8).map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`ic-swatch ${newInlineColor === c ? 'is-selected' : ''}`}
                            style={{ backgroundColor: c, width: 16, height: 16 }}
                            onClick={() => setNewInlineColor(c)}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        className="ic-suggestion-item"
                        style={{ padding: '3px 0', color: 'var(--ic-accent)', fontWeight: 600 }}
                        onClick={() => void handleInlineCreateAndAssign()}
                      >
                        <IonIcon icon={addOutline} />
                        Create &amp; apply &ldquo;{tagInput.trim()}&rdquo;
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* One-click toggle grid */}
              <div className="ic-chip-wrap" style={{ marginTop: 2 }}>
                {tags.map((tag) => {
                  const state = isMulti
                    ? multiTagState.get(tag.id) ?? 'none'
                    : activeMeta?.tags.some((t) => t.id === tag.id)
                      ? 'all'
                      : 'none';
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={`ic-toggle-tag-btn ${state === 'all' ? 'is-active' : state === 'some' ? 'is-partial' : ''
                        }`}
                      style={
                        state === 'all'
                          ? {
                            backgroundColor: tag.color,
                            color: getContrastTextColor(tag.color),
                          }
                          : undefined
                      }
                      onClick={() => void handleToggleTagOnSelection(tag.id)}
                      title={
                        state === 'all'
                          ? `Click to remove "${tag.name}"`
                          : state === 'some'
                            ? `Some selected items have "${tag.name}" — click to apply to all`
                            : `Click to add "${tag.name}"`
                      }
                    >
                      {state !== 'all' && (
                        <span
                          className="ic-tag-dot"
                          style={{ backgroundColor: tag.color, width: 8, height: 8 }}
                        />
                      )}
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metadata Notes (Single / Folder only) */}
            {!isMulti && inspectPath && (
              <div className="ic-section-block">
                <div className="ic-section-label">
                  <span>Metadata Notes</span>
                  {noteDirty && (
                    <button
                      type="button"
                      onClick={() => {
                        setNoteDirty(false);
                        void saveMetadata({ note: noteDraft });
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ic-accent)',
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Save
                    </button>
                  )}
                </div>
                <IonTextarea
                  className="ic-textarea"
                  rows={3}
                  autoGrow
                  placeholder="Write searchable notes or context about this file…"
                  value={noteDraft}
                  onIonInput={(e) => {
                    setNoteDraft(e.detail.value ?? '');
                    setNoteDirty(true);
                  }}
                  onIonBlur={() => {
                    if (noteDirty) {
                      setNoteDirty(false);
                      void saveMetadata({ note: noteDraft });
                    }
                  }}
                />
              </div>
            )}

            {/* Custom Key-Value Metadata Fields (Single / Folder only) */}
            {!isMulti && inspectPath && (
              <div className="ic-section-block">
                <div className="ic-section-label">Custom Metadata Fields</div>
                {customFieldEntries.map(([k, v]) => (
                  <div key={k} className="ic-kv-display">
                    <span className="ic-kv-key" title={k}>
                      {k}
                    </span>
                    <span className="ic-kv-val" title={v}>
                      {v}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveCustomField(k)}
                      title={`Remove "${k}"`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ic-text-muted)',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                    >
                      <IonIcon icon={closeOutline} style={{ fontSize: 14 }} />
                    </button>
                  </div>
                ))}

                <div className="ic-kv-row">
                  <input
                    type="text"
                    className="ic-quick-input"
                    placeholder="Key (e.g. Client)"
                    value={fieldKeyDraft}
                    onChange={(e) => setFieldKeyDraft(e.target.value)}
                  />
                  <input
                    type="text"
                    className="ic-quick-input"
                    placeholder="Value (e.g. Acme)"
                    value={fieldValDraft}
                    onChange={(e) => setFieldValDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && fieldKeyDraft.trim()) {
                        void handleAddCustomField();
                      }
                    }}
                  />
                  <IonButton
                    size="small"
                    fill="solid"
                    disabled={!fieldKeyDraft.trim()}
                    onClick={() => void handleAddCustomField()}
                    style={{ height: 30, minHeight: 30, margin: 0, '--padding-start': '8px', '--padding-end': '8px' }}
                  >
                    <IonIcon icon={addOutline} slot="icon-only" />
                  </IonButton>
                </div>
              </div>
            )}

            {/* Preview / Selection Details (bottom) */}
            {(isMulti || singleEntry) && (
              <div className="ic-preview-card" style={{ marginTop: 'auto' }}>
                {isMulti ? (
                  <>
                    <div className="ic-preview-name">
                      {selectedEntries.length} items selected
                    </div>
                    <p className="ic-preview-path">
                      Toggle labels above to add or remove them across all selected files and folders.
                    </p>
                  </>
                ) : singleEntry ? (
                  <>
                    <div className="ic-preview-media">
                      {singleEntry.category === 'image' && !previewImgBroken ? (
                        <img
                          src={buildPreviewUrl(singleEntry.path)}
                          alt={singleEntry.name}
                          onError={() => setPreviewImgBroken(true)}
                        />
                      ) : (
                        <IonIcon
                          icon={getCategoryIcon(singleEntry.category)}
                          style={{ color: getCategoryColor(singleEntry.category) }}
                        />
                      )}
                    </div>
                    <h3 className="ic-preview-name">{singleEntry.name}</h3>
                    <p className="ic-preview-path">{singleEntry.path}</p>
                    <div className="ic-preview-meta-row">
                      <span>{getFileTypeLabel(singleEntry)}</span>
                      {!singleEntry.isDirectory && <span>{formatBytes(singleEntry.size)}</span>}
                      <span>{formatDate(singleEntry.modifiedAt)}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <IonButton
                        size="small"
                        fill="outline"
                        onClick={() => props.onOpenEntry(singleEntry)}
                        style={{ height: 26, minHeight: 26, fontSize: 11.5, textTransform: 'none', margin: 0 }}
                      >
                        <IonIcon icon={openOutline} slot="start" />
                        Open
                      </IonButton>
                      <IonButton
                        size="small"
                        fill="clear"
                        onClick={() => props.onRevealPath(singleEntry.path)}
                        style={{ height: 26, minHeight: 26, fontSize: 11.5, textTransform: 'none', margin: 0 }}
                      >
                        <IonIcon icon={folderOpenOutline} slot="start" />
                        Explorer
                      </IonButton>
                      <IonButton
                        size="small"
                        fill="clear"
                        onClick={() => props.onOpenProperties(singleEntry.path)}
                        style={{ height: 26, minHeight: 26, fontSize: 11.5, textTransform: 'none', margin: 0 }}
                      >
                        <IonIcon icon={informationCircleOutline} slot="start" />
                        Info
                      </IonButton>
                    </div>
                    {canTextPreview && (
                      <div>
                        {textPreview === null ? (
                          <IonButton
                            size="small"
                            fill="clear"
                            onClick={handleLoadTextPreview}
                            disabled={textPreviewLoading}
                            style={{ height: 24, minHeight: 24, fontSize: 11, textTransform: 'none', margin: 0 }}
                          >
                            {textPreviewLoading ? (
                              <IonSpinner name="crescent" style={{ width: 12, height: 12, marginRight: 5 }} />
                            ) : null}
                            Load text preview
                          </IonButton>
                        ) : (
                          <>
                            <pre className="ic-text-preview-box">{textPreview || '(empty file)'}</pre>
                            {textPreviewTruncated && (
                              <div style={{ fontSize: 10.5, color: 'var(--ic-text-muted)', marginTop: 2 }}>
                                Preview truncated at 64 KB
                              </div>
                            )}
                          </>
                        )}
                        {textPreviewError && (
                          <div style={{ fontSize: 11, color: 'var(--ic-text-muted)' }}>
                            {textPreviewError}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : null}

                {!isMulti && activeMeta && (() => {
                  const source = activeMeta.syncSource ?? (activeMeta.adsSynced ? 'ads' : 'local');
                  const badgeClass =
                    source === 'ads'
                      ? 'is-synced'
                      : source === 'sidecar'
                        ? 'is-sidecar'
                        : 'is-local';
                  const label =
                    source === 'ads'
                      ? 'NTFS ADS Synced'
                      : source === 'sidecar'
                        ? 'USB Sidecar Synced'
                        : 'Local Index Only';
                  const tooltip =
                    source === 'ads'
                      ? 'Metadata written to NTFS Alternate Data Stream (:iclassify.meta) and indexed locally'
                      : source === 'sidecar'
                        ? 'Metadata saved portably in folder sidecar (.iclassify.meta.json) for FAT32 / exFAT USB drives'
                        : 'Metadata indexed locally (both NTFS ADS and folder sidecar writes were unavailable)';
                  return (
                    <div className={`ic-sync-badge ${badgeClass}`} title={tooltip}>
                      <IonIcon
                        icon={source === 'local' ? warningOutline : checkmarkCircleOutline}
                      />
                      {label}
                    </div>
                  );
                })()}
              </div>
            )}

            {!isMulti && !singleEntry && activeMeta && (() => {
              const source = activeMeta.syncSource ?? (activeMeta.adsSynced ? 'ads' : 'local');
              const badgeClass =
                source === 'ads'
                  ? 'is-synced'
                  : source === 'sidecar'
                    ? 'is-sidecar'
                    : 'is-local';
              const label =
                source === 'ads'
                  ? 'NTFS ADS Synced'
                  : source === 'sidecar'
                    ? 'USB Sidecar Synced'
                    : 'Local Index Only';
              const tooltip =
                source === 'ads'
                  ? 'Metadata written to NTFS Alternate Data Stream (:iclassify.meta) and indexed locally'
                  : source === 'sidecar'
                    ? 'Metadata saved portably in folder sidecar (.iclassify.meta.json) for FAT32 / exFAT USB drives'
                    : 'Metadata indexed locally (both NTFS ADS and folder sidecar writes were unavailable)';
              return (
                <div
                  className={`ic-sync-badge ${badgeClass}`}
                  style={{ marginTop: 'auto' }}
                  title={tooltip}
                >
                  <IonIcon
                    icon={source === 'local' ? warningOutline : checkmarkCircleOutline}
                  />
                  {label}
                </div>
              );
            })()}
          </>
        )}

        {/* === ALL LABELS TAB === */}
        {tab === 'labels' && (
          <>
            <form className="ic-preview-card" onSubmit={(e) => void handleCreateLabelFromTab(e)}>
              <div className="ic-section-label">Create New Label</div>
              <input
                type="text"
                className="ic-quick-input"
                placeholder="Label name (e.g. Tax 2026)"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
              />
              <input
                type="text"
                className="ic-quick-input"
                placeholder="Optional description"
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
              />
              <div className="ic-swatch-row">
                {TAG_COLOR_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ic-swatch ${createColor === c ? 'is-selected' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => setCreateColor(c)}
                  />
                ))}
              </div>
              <IonButton
                type="submit"
                size="small"
                expand="block"
                disabled={!createName.trim()}
                style={{ height: 30, minHeight: 30, textTransform: 'none', margin: 0 }}
              >
                <IonIcon icon={addOutline} slot="start" />
                Create Label
              </IonButton>
            </form>

            <div className="ic-section-block">
              <div className="ic-section-label">All Labels ({tags.length})</div>
              {tags.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--ic-text-muted)' }}>
                  No labels created yet.
                </div>
              ) : (
                tags.map((tag) => (
                  <div key={tag.id} className="ic-label-card">
                    <span className="ic-tag-dot" style={{ backgroundColor: tag.color }} />
                    <div
                      className="ic-label-card-info"
                      onClick={() => props.onFilterByTag(tag.id)}
                      title={`Search all items labeled "${tag.name}"`}
                    >
                      <div className="ic-label-card-name">
                        <span>{tag.name}</span>
                        <IonBadge className="ic-sidebar-badge">{tag.fileCount ?? 0}</IonBadge>
                      </div>
                      {tag.description && (
                        <div className="ic-label-card-desc">{tag.description}</div>
                      )}
                    </div>
                    <IonButton
                      fill="clear"
                      size="small"
                      className="ic-icon-btn"
                      onClick={() => props.onEditTagModal(tag)}
                      title="Edit label"
                    >
                      <IonIcon icon={createOutline} slot="icon-only" />
                    </IonButton>
                    <IonButton
                      fill="clear"
                      size="small"
                      color="danger"
                      className="ic-icon-btn"
                      onClick={() => props.onDeleteTagConfirm(tag)}
                      title="Delete label"
                    >
                      <IonIcon icon={trashOutline} slot="icon-only" />
                    </IonButton>
                  </div>
                ))
              )}
            </div>

            <div className="ic-section-block" style={{ marginTop: 'auto', paddingTop: 8, borderTop: '1px solid var(--ic-border)' }}>
              <IonButton
                fill="outline"
                size="small"
                expand="block"
                onClick={props.onSyncAds}
                style={{ height: 30, minHeight: 30, textTransform: 'none', margin: 0 }}
              >
                <IonIcon icon={syncOutline} slot="start" />
                Sync Folder NTFS Tags
              </IonButton>
              <IonButton
                fill="clear"
                size="small"
                expand="block"
                onClick={props.onPruneMissing}
                style={{ height: 28, minHeight: 28, textTransform: 'none', margin: 0, color: 'var(--ic-text-muted)' }}
              >
                Prune Missing Paths
              </IonButton>
            </div>
          </>
        )}

        {/* === SEARCH TAB === */}
        {tab === 'search' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="ic-section-block">
              <div className="ic-section-label">Search Text</div>
              <input
                type="text"
                className="ic-quick-input"
                placeholder="Matches filename, tags, notes & fields…"
                value={searchDraft.text ?? ''}
                onChange={(e) => setSearchDraft((prev) => ({ ...prev, text: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') props.onRunSearch(searchDraft);
                }}
              />
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">
                <span>Filter by Labels</span>
                <button
                  type="button"
                  onClick={() =>
                    setSearchDraft((prev) => ({
                      ...prev,
                      matchMode: prev.matchMode === 'AND' ? 'OR' : 'AND',
                    }))
                  }
                  style={{
                    border: '1px solid var(--ic-border)',
                    background: 'var(--ic-surface-subtle)',
                    color: 'var(--ic-accent)',
                    borderRadius: 4,
                    padding: '1px 6px',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {searchDraft.matchMode === 'OR' ? 'Match ANY (OR)' : 'Match ALL (AND)'}
                </button>
              </div>
              <div className="ic-chip-wrap">
                {tags.map((tag) => {
                  const selected = (searchDraft.tagIds ?? []).includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={`ic-toggle-tag-btn ${selected ? 'is-active' : ''}`}
                      style={
                        selected
                          ? {
                            backgroundColor: tag.color,
                            color: getContrastTextColor(tag.color),
                          }
                          : undefined
                      }
                      onClick={() => {
                        setSearchDraft((prev) => {
                          const current = prev.tagIds ?? [];
                          return {
                            ...prev,
                            tagIds: current.includes(tag.id)
                              ? current.filter((id) => id !== tag.id)
                              : [...current, tag.id],
                          };
                        });
                      }}
                    >
                      {!selected && (
                        <span
                          className="ic-tag-dot"
                          style={{ backgroundColor: tag.color, width: 8, height: 8 }}
                        />
                      )}
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">Custom Metadata Field</div>
              <div className="ic-kv-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <input
                  type="text"
                  className="ic-quick-input"
                  placeholder="Field key"
                  value={searchDraft.customFieldKey ?? ''}
                  onChange={(e) =>
                    setSearchDraft((prev) => ({ ...prev, customFieldKey: e.target.value }))
                  }
                />
                <input
                  type="text"
                  className="ic-quick-input"
                  placeholder="Field value"
                  value={searchDraft.customFieldValue ?? ''}
                  onChange={(e) =>
                    setSearchDraft((prev) => ({ ...prev, customFieldValue: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">File Type</div>
              <select
                className="ic-sort-select"
                style={{ width: '100%', height: 30 }}
                value={searchDraft.category ?? 'all'}
                onChange={(e) =>
                  setSearchDraft((prev) => ({
                    ...prev,
                    category: e.target.value as FileCategory | 'all',
                  }))
                }
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">Search Scope</div>
              <select
                className="ic-sort-select"
                style={{ width: '100%', height: 30 }}
                value={searchDraft.scope}
                onChange={(e) =>
                  setSearchDraft((prev) => ({
                    ...prev,
                    scope: e.target.value as MetadataSearchQuery['scope'],
                  }))
                }
              >
                <option value="global">All Indexed Tagged Files</option>
                <option value="folder">Current Folder Only</option>
                <option value="recursive">Current Folder + Subfolders</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <IonButton
                size="small"
                expand="block"
                style={{ flex: 1, height: 32, textTransform: 'none', margin: 0 }}
                onClick={() => props.onRunSearch(searchDraft)}
              >
                <IonIcon icon={searchOutline} slot="start" />
                Search
              </IonButton>
              <IonButton
                size="small"
                fill="outline"
                style={{ height: 32, textTransform: 'none', margin: 0 }}
                onClick={() => {
                  const empty: MetadataSearchQuery = {
                    text: '',
                    tagIds: [],
                    matchMode: 'AND',
                    customFieldKey: '',
                    customFieldValue: '',
                    scope: 'global',
                    category: 'all',
                  };
                  setSearchDraft(empty);
                  props.onResetSearch();
                }}
              >
                Reset
              </IonButton>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
