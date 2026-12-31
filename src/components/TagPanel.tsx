import React, { useEffect, useMemo, useState } from 'react';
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
  getFileTypeLabel,
} from '../utils/formatters';
import { Icon } from './Icon';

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

  const [folderMeta, setFolderMeta] = useState<FileMetadata | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);

  const [tagInput, setTagInput] = useState('');
  const [newInlineColor, setNewInlineColor] = useState<string>(TAG_COLOR_PALETTE[5]);

  const [fieldKeyDraft, setFieldKeyDraft] = useState('');
  const [fieldValDraft, setFieldValDraft] = useState('');

  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [textPreviewTruncated, setTextPreviewTruncated] = useState(false);
  const [textPreviewLoading, setTextPreviewLoading] = useState(false);
  const [textPreviewError, setTextPreviewError] = useState<string | null>(null);
  const [previewImgBroken, setPreviewImgBroken] = useState(false);

  const [createName, setCreateName] = useState('');
  const [createColor, setCreateColor] = useState<string>(TAG_COLOR_PALETTE[0]);
  const [createDesc, setCreateDesc] = useState('');

  const [searchDraft, setSearchDraft] = useState<MetadataSearchQuery>(props.searchQuery);
  useEffect(() => {
    setSearchDraft(props.searchQuery);
  }, [props.searchQuery]);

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

  useEffect(() => {
    setNoteDraft(activeMeta?.note ?? '');
    setNoteDirty(false);
    setPreviewImgBroken(false);
    setTextPreview(null);
    setTextPreviewError(null);
    setTextPreviewTruncated(false);
  }, [inspectPath]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const renderSyncBadge = (meta: FileMetadata, marginTopAuto?: boolean) => {
    const source = meta.syncSource ?? (meta.adsSynced ? 'ads' : 'local');
    const badgeClass =
      source === 'ads'
        ? 'is-synced'
        : source === 'sidecar'
          ? 'is-sidecar'
          : 'is-local';
    const label =
      source === 'ads'
        ? 'NTFS ADS SYNCED'
        : source === 'sidecar'
          ? 'USB SIDECAR SYNCED'
          : 'LOCAL INDEX ONLY';
    const tooltip =
      source === 'ads'
        ? 'Metadata written to NTFS Alternate Data Stream (:iclassify.meta) and indexed locally'
        : source === 'sidecar'
          ? 'Metadata saved portably in folder sidecar (.iclassify.meta.json) for FAT32 / exFAT USB drives'
          : 'Metadata indexed locally (both NTFS ADS and folder sidecar writes were unavailable)';
    return (
      <div
        className={`ic-sync-badge ${badgeClass}`}
        style={marginTopAuto ? { marginTop: 'auto' } : undefined}
        title={tooltip}
      >
        <Icon
          icon={source === 'local' ? warningOutline : checkmarkCircleOutline}
          style={{ fontSize: 12 }}
        />
        {label}
      </div>
    );
  };

  return (
    <aside className="ic-tag-panel ic-tile" style={{ width: props.width }}>
      <div className="ic-tile-header">
        <span>03 // METADATA</span>
        <span className="ic-tile-header-meta">{tags.length} LABELS</span>
      </div>

      <div className="ic-tag-panel-header">
        <div className="ic-tag-panel-title-row">
          <h2 className="ic-tag-panel-title">
            <Icon icon={pricetagsOutline} style={{ color: 'var(--ic-accent)', fontSize: 13 }} />
            Tags &amp; Labels
          </h2>
          <span className="ic-count-badge">{tags.length}</span>
        </div>

        <div className="ic-seg" style={{ width: '100%' }}>
          <button
            type="button"
            className={`ic-seg-btn ${tab === 'inspector' ? 'is-active' : ''}`}
            onClick={() => onTabChange('inspector')}
          >
            INSPECT
          </button>
          <button
            type="button"
            className={`ic-seg-btn ${tab === 'labels' ? 'is-active' : ''}`}
            onClick={() => onTabChange('labels')}
          >
            LABELS
          </button>
          <button
            type="button"
            className={`ic-seg-btn ${tab === 'search' ? 'is-active' : ''}`}
            onClick={() => onTabChange('search')}
          >
            SEARCH
          </button>
        </div>
      </div>

      <div className="ic-tag-panel-body ic-scroll">
        {/* === INSPECTOR TAB === */}
        {tab === 'inspector' && (
          <>
            {/* Assigned Labels at TOP */}
            <div className="ic-section-block">
              <div className="ic-section-label">
                <span>{isMulti ? 'Bulk Labels' : 'Assigned Labels'}</span>
                {isMulti && (
                  <span style={{ fontWeight: 500, textTransform: 'none', fontSize: 9.5 }}>
                    SOLID=ALL // DASH=SOME
                  </span>
                )}
              </div>

              {!isMulti && (
                <div className="ic-chip-wrap">
                  {(activeMeta?.tags ?? []).length === 0 ? (
                    <span style={{ fontSize: 11, color: 'var(--ic-text-muted)', fontFamily: 'var(--ic-font-mono)' }}>
                      none assigned
                    </span>
                  ) : (
                    activeMeta?.tags.map((tag) => (
                      <span
                        key={tag.id}
                        className="ic-tag-pill"
                        style={{ borderLeftColor: tag.color }}
                      >
                        {tag.name}
                        <button
                          type="button"
                          onClick={() => void handleToggleTagOnSelection(tag.id)}
                          title={`Remove "${tag.name}"`}
                        >
                          <Icon icon={closeOutline} style={{ fontSize: 11 }} />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              )}

              <input
                type="text"
                className="ic-quick-input"
                placeholder="add or create label..."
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
                      <span className="ic-tag-bar-dot" style={{ backgroundColor: tag.color }} />
                      <span>{tag.name}</span>
                    </button>
                  ))}
                  {!exactTagExists && (
                    <div
                      style={{
                        padding: '6px 8px',
                        borderTop: filteredSuggestions.length > 0 ? '1px solid var(--ic-border)' : 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div className="ic-swatch-row">
                        {TAG_COLOR_PALETTE.slice(0, 8).map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`ic-swatch ${newInlineColor === c ? 'is-selected' : ''}`}
                            style={{ backgroundColor: c }}
                            onClick={() => setNewInlineColor(c)}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        className="ic-suggestion-item"
                        style={{ padding: '2px 0', color: 'var(--ic-accent)', fontWeight: 600 }}
                        onClick={() => void handleInlineCreateAndAssign()}
                      >
                        <Icon icon={addOutline} />
                        create &amp; apply &ldquo;{tagInput.trim()}&rdquo;
                      </button>
                    </div>
                  )}
                </div>
              )}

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
                      className={`ic-toggle-tag-btn ${
                        state === 'all' ? 'is-active' : state === 'some' ? 'is-partial' : ''
                      }`}
                      style={{ borderLeftColor: tag.color }}
                      onClick={() => void handleToggleTagOnSelection(tag.id)}
                      title={
                        state === 'all'
                          ? `Click to remove "${tag.name}"`
                          : state === 'some'
                            ? `Some selected items have "${tag.name}" — click to apply to all`
                            : `Click to add "${tag.name}"`
                      }
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metadata Notes */}
            {!isMulti && inspectPath && (
              <div className="ic-section-block">
                <div className="ic-section-label">
                  <span>Metadata Notes</span>
                  {noteDirty && (
                    <button
                      type="button"
                      className="ic-btn"
                      style={{ height: 18, fontSize: 9.5, color: 'var(--ic-accent)' }}
                      onClick={() => {
                        setNoteDirty(false);
                        void saveMetadata({ note: noteDraft });
                      }}
                    >
                      SAVE
                    </button>
                  )}
                </div>
                <textarea
                  className="ic-textarea"
                  rows={3}
                  placeholder="searchable notes or context..."
                  value={noteDraft}
                  onChange={(e) => {
                    setNoteDraft(e.target.value);
                    setNoteDirty(true);
                  }}
                  onBlur={() => {
                    if (noteDirty) {
                      setNoteDirty(false);
                      void saveMetadata({ note: noteDraft });
                    }
                  }}
                />
              </div>
            )}

            {/* Custom Key-Value Metadata Fields */}
            {!isMulti && inspectPath && (
              <div className="ic-section-block">
                <div className="ic-section-label">Custom Fields</div>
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
                      className="ic-icon-btn"
                      style={{ width: 16, height: 16, fontSize: 12 }}
                      onClick={() => void handleRemoveCustomField(k)}
                      title={`Remove "${k}"`}
                    >
                      <Icon icon={closeOutline} />
                    </button>
                  </div>
                ))}

                <div className="ic-kv-row">
                  <input
                    type="text"
                    className="ic-quick-input"
                    placeholder="key"
                    value={fieldKeyDraft}
                    onChange={(e) => setFieldKeyDraft(e.target.value)}
                  />
                  <input
                    type="text"
                    className="ic-quick-input"
                    placeholder="value"
                    value={fieldValDraft}
                    onChange={(e) => setFieldValDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && fieldKeyDraft.trim()) {
                        void handleAddCustomField();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="ic-btn ic-btn-primary"
                    style={{ height: 26, width: 26, padding: 0 }}
                    disabled={!fieldKeyDraft.trim()}
                    onClick={() => void handleAddCustomField()}
                    title="Add field"
                  >
                    <Icon icon={addOutline} />
                  </button>
                </div>
              </div>
            )}

            {/* Preview / Open · Explorer · Info Card at BOTTOM (only when 1+ items selected) */}
            {(isMulti || singleEntry) && (
              <div className="ic-preview-card" style={{ marginTop: 'auto' }}>
                {isMulti ? (
                  <>
                    <div className="ic-preview-name">
                      {selectedEntries.length} items selected
                    </div>
                    <p className="ic-preview-path">
                      Toggle labels above to batch add or remove across selected entries.
                    </p>
                  </>
                ) : singleEntry ? (
                  <>
                    <div className="ic-preview-media">
                      {singleEntry.category === 'image' && !previewImgBroken ? (
                        <img
                          src={buildPreviewUrl(singleEntry.path)}
                          alt={singleEntry.name}
                          decoding="async"
                          onError={() => setPreviewImgBroken(true)}
                        />
                      ) : (
                        <Icon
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
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="ic-btn ic-btn-outline"
                        onClick={() => props.onOpenEntry(singleEntry)}
                      >
                        <Icon icon={openOutline} style={{ fontSize: 12 }} />
                        OPEN
                      </button>
                      <button
                        type="button"
                        className="ic-btn"
                        onClick={() => props.onRevealPath(singleEntry.path)}
                      >
                        <Icon icon={folderOpenOutline} style={{ fontSize: 12 }} />
                        EXPLORER
                      </button>
                      <button
                        type="button"
                        className="ic-btn"
                        onClick={() => props.onOpenProperties(singleEntry.path)}
                      >
                        <Icon icon={informationCircleOutline} style={{ fontSize: 12 }} />
                        INFO
                      </button>
                    </div>
                    {canTextPreview && (
                      <div>
                        {textPreview === null ? (
                          <button
                            type="button"
                            className="ic-btn"
                            onClick={handleLoadTextPreview}
                            disabled={textPreviewLoading}
                            style={{ fontSize: 10 }}
                          >
                            {textPreviewLoading ? 'LOADING...' : 'READ TEXT PREVIEW'}
                          </button>
                        ) : (
                          <>
                            <pre className="ic-text-preview-box">{textPreview || '(empty file)'}</pre>
                            {textPreviewTruncated && (
                              <div style={{ fontSize: 10, color: 'var(--ic-text-muted)', marginTop: 2, fontFamily: 'var(--ic-font-mono)' }}>
                                truncated at 64 KB
                              </div>
                            )}
                          </>
                        )}
                        {textPreviewError && (
                          <div style={{ fontSize: 10.5, color: 'var(--ic-text-muted)', fontFamily: 'var(--ic-font-mono)' }}>
                            {textPreviewError}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : null}

                {!isMulti && activeMeta && renderSyncBadge(activeMeta)}
              </div>
            )}

            {!isMulti && !singleEntry && activeMeta && renderSyncBadge(activeMeta, true)}
          </>
        )}

        {/* === ALL LABELS TAB === */}
        {tab === 'labels' && (
          <>
            <form className="ic-preview-card" onSubmit={(e) => void handleCreateLabelFromTab(e)}>
              <div className="ic-section-label">Create Label</div>
              <input
                type="text"
                className="ic-quick-input"
                placeholder="label name (e.g. tax-2026)"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
              />
              <input
                type="text"
                className="ic-quick-input"
                placeholder="optional description"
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
              <button
                type="submit"
                className="ic-btn ic-btn-primary"
                style={{ width: '100%', height: 26 }}
                disabled={!createName.trim()}
              >
                <Icon icon={addOutline} />
                CREATE LABEL
              </button>
            </form>

            <div className="ic-section-block">
              <div className="ic-section-label">Registry ({tags.length})</div>
              {tags.length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--ic-text-muted)', fontFamily: 'var(--ic-font-mono)' }}>
                  no labels created
                </div>
              ) : (
                tags.map((tag) => (
                  <div key={tag.id} className="ic-label-card">
                    <span className="ic-tag-bar-dot" style={{ backgroundColor: tag.color }} />
                    <div
                      className="ic-label-card-info"
                      onClick={() => props.onFilterByTag(tag.id)}
                      title={`Search all items labeled "${tag.name}"`}
                    >
                      <div className="ic-label-card-name">
                        <span>{tag.name}</span>
                        <span className="ic-count-badge">{tag.fileCount ?? 0}</span>
                      </div>
                      {tag.description && (
                        <div className="ic-label-card-desc">{tag.description}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="ic-icon-btn"
                      onClick={() => props.onEditTagModal(tag)}
                      title="Edit label"
                    >
                      <Icon icon={createOutline} />
                    </button>
                    <button
                      type="button"
                      className="ic-icon-btn is-danger"
                      onClick={() => props.onDeleteTagConfirm(tag)}
                      title="Delete label"
                    >
                      <Icon icon={trashOutline} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div
              className="ic-section-block"
              style={{ marginTop: 'auto', paddingTop: 8, borderTop: '1px solid var(--ic-border)' }}
            >
              <button
                type="button"
                className="ic-btn ic-btn-outline"
                style={{ width: '100%', height: 26 }}
                onClick={props.onSyncAds}
              >
                <Icon icon={syncOutline} />
                SYNC FOLDER METADATA
              </button>
              <button
                type="button"
                className="ic-btn"
                style={{ width: '100%', height: 24, color: 'var(--ic-text-muted)' }}
                onClick={props.onPruneMissing}
              >
                PRUNE MISSING PATHS
              </button>
            </div>
          </>
        )}

        {/* === SEARCH TAB === */}
        {tab === 'search' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div className="ic-section-block">
              <div className="ic-section-label">Query Text</div>
              <input
                type="text"
                className="ic-quick-input"
                placeholder="filename, tags, notes, fields..."
                value={searchDraft.text ?? ''}
                onChange={(e) => setSearchDraft((prev) => ({ ...prev, text: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') props.onRunSearch(searchDraft);
                }}
              />
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">
                <span>Labels</span>
                <button
                  type="button"
                  className="ic-btn ic-btn-outline"
                  style={{ height: 18, fontSize: 9.5, color: 'var(--ic-accent)' }}
                  onClick={() =>
                    setSearchDraft((prev) => ({
                      ...prev,
                      matchMode: prev.matchMode === 'AND' ? 'OR' : 'AND',
                    }))
                  }
                >
                  {searchDraft.matchMode === 'OR' ? 'ANY (OR)' : 'ALL (AND)'}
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
                      style={{ borderLeftColor: tag.color }}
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
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ic-section-block">
              <div className="ic-section-label">Custom Field</div>
              <div className="ic-kv-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <input
                  type="text"
                  className="ic-quick-input"
                  placeholder="key"
                  value={searchDraft.customFieldKey ?? ''}
                  onChange={(e) =>
                    setSearchDraft((prev) => ({ ...prev, customFieldKey: e.target.value }))
                  }
                />
                <input
                  type="text"
                  className="ic-quick-input"
                  placeholder="value"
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
                style={{ width: '100%', height: 26 }}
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
              <div className="ic-section-label">Scope</div>
              <select
                className="ic-sort-select"
                style={{ width: '100%', height: 26 }}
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
              <button
                type="button"
                className="ic-btn ic-btn-primary"
                style={{ flex: 1, height: 28 }}
                onClick={() => props.onRunSearch(searchDraft)}
              >
                <Icon icon={searchOutline} />
                RUN QUERY
              </button>
              <button
                type="button"
                className="ic-btn ic-btn-outline"
                style={{ height: 28 }}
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
                RESET
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
