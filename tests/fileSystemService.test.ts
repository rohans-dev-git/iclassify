import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdsService } from '../electron/services/adsService';
import { FileSystemService } from '../electron/services/fileSystemService';
import { MetadataService } from '../electron/services/metadataService';
import { createMetadataStore, type IMetadataStore } from '../electron/services/metadataStore';

describe('FileSystemService', () => {
  let rootDir: string;
  let dbDir: string;
  let workDir: string;
  let store: IMetadataStore;
  let adsService: AdsService;
  let metaService: MetadataService;
  let fsService: FileSystemService;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iclassify-fs-'));
    dbDir = path.join(rootDir, 'db');
    workDir = path.join(rootDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });
    store = createMetadataStore(dbDir, 'json');
    adsService = new AdsService();
    metaService = new MetadataService(store, adsService);
    fsService = new FileSystemService(metaService, adsService);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('creates folders/files, lists them, and respects showHidden', async () => {
    expect((await fsService.createFolder(workDir, 'Alpha')).ok).toBe(true);
    expect((await fsService.createFile(workDir, 'readme.txt')).ok).toBe(true);
    expect((await fsService.createFile(workDir, '.secret')).ok).toBe(true);

    const visibleOnly = await fsService.listDirectory(workDir, { showHidden: false });
    expect(visibleOnly.map((e) => e.name)).toEqual(['Alpha', 'readme.txt']);

    const withHidden = await fsService.listDirectory(workDir, { showHidden: true });
    expect(withHidden.map((e) => e.name)).toEqual(['Alpha', '.secret', 'readme.txt']);
  });

  it('validates Windows names on rename and preserves metadata', async () => {
    const filePath = path.join(workDir, 'draft.txt');
    fs.writeFileSync(filePath, 'hello', 'utf8');
    const tag = metaService.createTag({ name: 'Draft', color: '#eab308' });
    await metaService.setFileMetadata(filePath, {
      tagIds: [tag.id],
      note: 'keep me',
      customFields: {},
    });

    // Reject invalid Windows names
    expect((await fsService.renameItem(filePath, 'bad:name.txt')).ok).toBe(false);
    expect((await fsService.renameItem(filePath, 'CON')).ok).toBe(false);
    expect((await fsService.renameItem(filePath, 'trailing.')).ok).toBe(false);

    // Valid rename
    const renameRes = await fsService.renameItem(filePath, 'final.txt');
    expect(renameRes.ok).toBe(true);
    const finalPath = path.join(workDir, 'final.txt');
    expect(fs.existsSync(finalPath)).toBe(true);
    expect(metaService.getFileMetadata(finalPath)?.note).toBe('keep me');
  });

  it('copies with collision auto-rename, moves, and propagates metadata', async () => {
    const srcFile = path.join(workDir, 'report.txt');
    fs.writeFileSync(srcFile, 'quarterly data', 'utf8');
    const tag = metaService.createTag({ name: 'Reports', color: '#3b82f6' });
    await metaService.setFileMetadata(srcFile, {
      tagIds: [tag.id],
      note: 'Q3 summary',
      customFields: { Dept: 'Sales' },
    });

    // Copy into same folder -> auto-rename to "report - Copy.txt"
    const copyRes = await fsService.copyOrMoveItems([srcFile], workDir, 'copy');
    expect(copyRes.ok).toBe(true);
    const copiedPath = path.join(workDir, 'report - Copy.txt');
    expect(fs.existsSync(copiedPath)).toBe(true);
    expect(metaService.getFileMetadata(copiedPath)?.customFields).toEqual({ Dept: 'Sales' });

    // Move copied file into subfolder
    const subDir = path.join(workDir, 'archive');
    fs.mkdirSync(subDir);
    const moveRes = await fsService.copyOrMoveItems([copiedPath], subDir, 'move');
    expect(moveRes.ok).toBe(true);
    const movedPath = path.join(subDir, 'report - Copy.txt');
    expect(fs.existsSync(movedPath)).toBe(true);
    expect(metaService.getFileMetadata(movedPath)?.note).toBe('Q3 summary');

    // Moving a folder into itself must fail gracefully
    const badMove = await fsService.copyOrMoveItems([subDir], subDir, 'move');
    expect(badMove.ok).toBe(false);
  });

  it('reads text preview, detects binary files, returns properties and drives', async () => {
    const txtPath = path.join(workDir, 'notes.md');
    fs.writeFileSync(txtPath, 'Line 1\nLine 2', 'utf8');
    const txtPrev = await fsService.readTextPreview(txtPath);
    expect(txtPrev.ok).toBe(true);
    expect(txtPrev.content).toBe('Line 1\nLine 2');
    expect(txtPrev.truncated).toBe(false);

    const binPath = path.join(workDir, 'data.bin');
    fs.writeFileSync(binPath, Buffer.from([0x01, 0x00, 0x02, 0x03]));
    const binPrev = await fsService.readTextPreview(binPath);
    expect(binPrev.ok).toBe(false);
    expect(binPrev.isBinary).toBe(true);

    const props = await fsService.getProperties(txtPath);
    expect(props.name).toBe('notes.md');
    expect(props.size).toBe(13);

    const drives = await fsService.getDrives();
    expect(drives.length).toBeGreaterThan(0);
  });

  it('lists 120+ files accurately with bounded concurrency', async () => {
    const bulkDir = path.join(workDir, 'many-files');
    fs.mkdirSync(bulkDir);
    const total = 125;
    for (let i = 0; i < total; i += 1) {
      fs.writeFileSync(path.join(bulkDir, `item-${String(i).padStart(3, '0')}.txt`), 'x', 'utf8');
    }
    const entries = await fsService.listDirectory(bulkDir);
    expect(entries).toHaveLength(total);
    expect(entries[0].name).toBe('item-000.txt');
    expect(entries[total - 1].name).toBe('item-124.txt');
  });
});
