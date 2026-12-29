import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdsService } from '../electron/services/adsService';
import { MetadataService } from '../electron/services/metadataService';
import { createMetadataStore, type IMetadataStore } from '../electron/services/metadataStore';

describe.each(['sqlite', 'json'] as const)('MetadataService (%s backend)', (backend) => {
  let rootDir: string;
  let dbDir: string;
  let filesDir: string;
  let store: IMetadataStore;
  let adsService: AdsService;
  let metaService: MetadataService;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `iclassify-meta-${backend}-`));
    dbDir = path.join(rootDir, 'db');
    filesDir = path.join(rootDir, 'files');
    fs.mkdirSync(filesDir, { recursive: true });
    store = createMetadataStore(dbDir, backend);
    adsService = new AdsService();
    metaService = new MetadataService(store, adsService);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('supports tag CRUD, rename/recolor propagation, and delete cleanup', async () => {
    const filePath = path.join(filesDir, 'contract.pdf');
    fs.writeFileSync(filePath, 'pdf-stub', 'utf8');

    const created = metaService.createTag({
      name: 'Legal',
      color: '#ec4899',
      description: 'Contracts and agreements',
    });
    expect(created.name).toBe('Legal');

    await metaService.setFileMetadata(filePath, {
      tagIds: [created.id],
      note: 'Signed NDA',
      customFields: { Partner: 'Contoso' },
    });

    // Rename & recolor tag — must propagate to ADS and file metadata
    const updateRes = await metaService.updateTag(created.id, {
      name: 'Legal Docs',
      color: '#9333ea',
    });
    expect(updateRes.tag?.name).toBe('Legal Docs');
    expect(metaService.getFileMetadata(filePath)?.tags[0].name).toBe('Legal Docs');
    if (process.platform === 'win32') {
      const ads = await adsService.readAds(filePath);
      expect(ads?.tags[0]).toEqual({ name: 'Legal Docs', color: '#9333ea' });
    }

    // Delete tag — file still has note & customFields, so metadata stays without the tag
    const delRes = await metaService.deleteTag(created.id);
    expect(delRes.ok).toBe(true);
    expect(delRes.affectedCount).toBe(1);
    const after = metaService.getFileMetadata(filePath);
    expect(after?.tags).toHaveLength(0);
    expect(after?.note).toBe('Signed NDA');
  });

  it('supports single & bulk tagging and full metadata search (AND/OR, text, custom fields, scopes, category)', async () => {
    const subDir = path.join(filesDir, 'nested');
    fs.mkdirSync(subDir);

    const f1 = path.join(filesDir, 'roadmap.md');
    const f2 = path.join(filesDir, 'receipt.png');
    const f3 = path.join(subDir, 'budget.txt');
    const f4 = path.join(filesDir, 'untagged.log');
    fs.writeFileSync(f1, '# Roadmap', 'utf8');
    fs.writeFileSync(f2, 'png-bytes', 'utf8');
    fs.writeFileSync(f3, 'budget', 'utf8');
    fs.writeFileSync(f4, 'log', 'utf8');

    const tAlpha = metaService.createTag({ name: 'Alpha', color: '#ef4444' });
    const tBeta = metaService.createTag({ name: 'Beta', color: '#3b82f6' });

    await metaService.setFileMetadata(f1, {
      tagIds: [tAlpha.id, tBeta.id],
      note: 'Launch milestones for Q4',
      customFields: { Client: 'Acme', Quarter: 'Q4' },
    });
    await metaService.setFileMetadata(f2, {
      tagIds: [tAlpha.id],
      note: 'Hotel booking',
      customFields: { Client: 'Globex' },
    });
    await metaService.setFileMetadata(f3, {
      tagIds: [tBeta.id],
      note: 'Annual forecast',
      customFields: { Client: 'Acme', Quarter: 'Q1' },
    });

    // Bulk tag f2 and f4 with Beta
    const bulk = await metaService.applyBulkTags([f2, f4], { addTagIds: [tBeta.id] });
    expect(bulk.updatedByPath[f2]?.tags.map((t) => t.name).sort()).toEqual(['Alpha', 'Beta']);
    expect(bulk.updatedByPath[f4]?.tags.map((t) => t.name)).toEqual(['Beta']);

    // Multi-tag AND
    const andRes = await metaService.searchByMetadata({
      tagIds: [tAlpha.id, tBeta.id],
      matchMode: 'AND',
      scope: 'global',
    });
    expect(andRes.entries.map((e) => e.name).sort()).toEqual(['receipt.png', 'roadmap.md']);

    // Multi-tag OR
    const orRes = await metaService.searchByMetadata({
      tagIds: [tAlpha.id, tBeta.id],
      matchMode: 'OR',
      scope: 'global',
    });
    expect(orRes.total).toBe(4);

    // Search text matching note
    const noteRes = await metaService.searchByMetadata({
      text: 'milestones',
      scope: 'global',
    });
    expect(noteRes.entries.map((e) => e.name)).toEqual(['roadmap.md']);

    // Search text matching custom field value
    const valTextRes = await metaService.searchByMetadata({
      text: 'globex',
      scope: 'global',
    });
    expect(valTextRes.entries.map((e) => e.name)).toEqual(['receipt.png']);

    // Explicit custom field key + value filter
    const kvRes = await metaService.searchByMetadata({
      customFieldKey: 'Client',
      customFieldValue: 'Acme',
      scope: 'global',
    });
    expect(kvRes.entries.map((e) => e.name).sort()).toEqual(['budget.txt', 'roadmap.md']);

    // Category filter
    const imgRes = await metaService.searchByMetadata({
      tagIds: [tAlpha.id],
      category: 'image',
      scope: 'global',
    });
    expect(imgRes.entries.map((e) => e.name)).toEqual(['receipt.png']);

    // Folder scope excludes nested subfolder
    const folderRes = await metaService.searchByMetadata({
      tagIds: [tBeta.id],
      scope: 'folder',
      folderPath: filesDir,
    });
    expect(folderRes.entries.map((e) => e.name).sort()).toEqual([
      'receipt.png',
      'roadmap.md',
      'untagged.log',
    ]);

    // Recursive scope includes nested subfolder
    const recRes = await metaService.searchByMetadata({
      tagIds: [tBeta.id],
      scope: 'recursive',
      folderPath: filesDir,
    });
    expect(recRes.entries.map((e) => e.name).sort()).toEqual([
      'budget.txt',
      'receipt.png',
      'roadmap.md',
      'untagged.log',
    ]);
  });

  it('updates file and descendant metadata paths on renamePathPrefix', async () => {
    const oldDir = path.join(filesDir, 'old-folder');
    const newDir = path.join(filesDir, 'new-folder');
    fs.mkdirSync(oldDir);
    const childFile = path.join(oldDir, 'notes.txt');
    fs.writeFileSync(childFile, 'hello', 'utf8');

    const tag = metaService.createTag({ name: 'Project', color: '#14b8a6' });
    await metaService.setFileMetadata(oldDir, {
      tagIds: [tag.id],
      note: 'dir note',
      customFields: {},
    });
    await metaService.setFileMetadata(childFile, {
      tagIds: [tag.id],
      note: 'child note',
      customFields: { Stage: 'Active' },
    });

    fs.renameSync(oldDir, newDir);
    metaService.renamePathPrefix(oldDir, newDir, true);

    expect(metaService.getFileMetadata(oldDir)).toBeNull();
    expect(metaService.getFileMetadata(newDir)?.note).toBe('dir note');
    const movedChild = path.join(newDir, 'notes.txt');
    expect(metaService.getFileMetadata(movedChild)?.customFields).toEqual({ Stage: 'Active' });
  });

  it.skipIf(process.platform !== 'win32')(
    'discovers NTFS ADS tags, notes, and custom fields into a brand-new database',
    async () => {
      const targetFile = path.join(filesDir, 'portable.docx');
      fs.writeFileSync(targetFile, 'doc-content', 'utf8');

      const customTag = metaService.createTag({
        name: 'PortableLabel',
        color: '#f97316',
      });
      await metaService.setFileMetadata(targetFile, {
        tagIds: [customTag.id],
        note: 'Travels via NTFS ADS',
        customFields: { Owner: 'Alice' },
      });

      // Fresh empty DB in a separate directory
      const freshDbDir = path.join(rootDir, 'fresh-db');
      const freshStore = createMetadataStore(freshDbDir, backend);
      try {
        const freshService = new MetadataService(freshStore, new AdsService());
        expect(freshService.getFileMetadata(targetFile)).toBeNull();

        const syncRes = await freshService.syncDirectoryFromAds(filesDir);
        expect(syncRes.syncedCount).toBe(1);
        expect(syncRes.discoveredTags).toBe(1);

        const recovered = freshService.getFileMetadata(targetFile);
        expect(recovered?.adsSynced).toBe(true);
        expect(recovered?.note).toBe('Travels via NTFS ADS');
        expect(recovered?.customFields).toEqual({ Owner: 'Alice' });
        expect(recovered?.tags[0].name).toBe('PortableLabel');
        expect(recovered?.tags[0].color).toBe('#f97316');

        // Confirm it is immediately searchable in the new DB
        const searchRes = await freshService.searchByMetadata({
          text: 'PortableLabel',
          scope: 'global',
        });
        expect(searchRes.entries.map((e) => e.name)).toEqual(['portable.docx']);
      } finally {
        freshStore.close();
      }
    }
  );
});
