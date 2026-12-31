import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdsService } from '../electron/services/adsService';
import { FileSystemService } from '../electron/services/fileSystemService';
import { MetadataService } from '../electron/services/metadataService';
import { createMetadataStore, type IMetadataStore } from '../electron/services/metadataStore';
import { SIDECAR_FILE_NAME, SidecarService } from '../electron/services/sidecarService';
import type { AdsPayload } from '../src/shared/types';

class UnsupportedAdsStub extends AdsService {
  override isSupportedForPath(): boolean {
    return false;
  }

  override async readAds(): Promise<AdsPayload | null> {
    return null;
  }

  override async writeAds(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'EINVAL: ADS not supported on FAT32/exFAT' };
  }

  override async deleteAds(): Promise<{ ok: boolean; error?: string }> {
    return { ok: true };
  }
}

describe('SidecarService (FAT32 / exFAT folder sidecar)', () => {
  let tempDir: string;
  let sidecar: SidecarService;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iclassify-sidecar-'));
    sidecar = new SidecarService();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('writes, reads, renames, deletes entries and removes empty sidecar file', async () => {
    const fileA = path.join(tempDir, 'Photo.JPG');
    const fileB = path.join(tempDir, 'Renamed.JPG');
    const payload: AdsPayload = {
      version: 1,
      tags: [{ name: 'Vacation', color: '#06b6d4' }],
      note: 'Beach sunset',
      customFields: { Location: 'Goa' },
      updatedAt: new Date().toISOString(),
    };

    const writeRes = await sidecar.writeEntry(fileA, payload);
    expect(writeRes.ok).toBe(true);
    expect(fs.existsSync(path.join(tempDir, SIDECAR_FILE_NAME))).toBe(true);
    expect(await sidecar.readEntry(fileA)).toEqual(payload);

    // Case-insensitive lookup
    expect(await sidecar.readEntry(path.join(tempDir, 'photo.jpg'))).toEqual(payload);

    // Rename inside same directory
    expect((await sidecar.renameEntry(fileA, fileB)).ok).toBe(true);
    expect(await sidecar.readEntry(fileA)).toBeNull();
    expect(await sidecar.readEntry(fileB)).toEqual(payload);

    // Deleting last entry removes .iclassify.meta.json completely
    expect((await sidecar.deleteEntry(fileB)).ok).toBe(true);
    expect(fs.existsSync(path.join(tempDir, SIDECAR_FILE_NAME))).toBe(false);
  });

  it('serializes concurrent writes to the same directory with zero lost updates', async () => {
    const count = 10;
    await Promise.all(
      Array.from({ length: count }, (_, idx) =>
        sidecar.writeEntry(path.join(tempDir, `file-${idx}.txt`), {
          version: 1,
          tags: [{ name: `Tag${idx}`, color: '#3b82f6' }],
          note: `note-${idx}`,
          customFields: {},
          updatedAt: new Date().toISOString(),
        })
      )
    );

    const dirMap = await sidecar.readDirectory(tempDir);
    expect(dirMap.size).toBe(count);
    for (let i = 0; i < count; i += 1) {
      expect(dirMap.get(`file-${i}.txt`)?.note).toBe(`note-${i}`);
    }
  });
});

describe.each(['sqlite', 'json'] as const)(
  'FAT32 / exFAT Sidecar fallback integration (%s backend)',
  (backend) => {
    let rootDir: string;
    let dbDir: string;
    let usbDir: string;
    let store: IMetadataStore;
    let adsStub: UnsupportedAdsStub;
    let sidecar: SidecarService;
    let metaService: MetadataService;
    let fsService: FileSystemService;

    beforeEach(() => {
      rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `iclassify-usb-${backend}-`));
      dbDir = path.join(rootDir, 'db');
      usbDir = path.join(rootDir, 'usb');
      fs.mkdirSync(usbDir, { recursive: true });
      store = createMetadataStore(dbDir, backend);
      adsStub = new UnsupportedAdsStub();
      sidecar = new SidecarService();
      metaService = new MetadataService(store, adsStub, sidecar);
      fsService = new FileSystemService(metaService, adsStub, undefined, sidecar);
    });

    afterEach(() => {
      store.close();
      fs.rmSync(rootDir, { recursive: true, force: true });
    });

    it('falls back to sidecar with no warning, syncs to a fresh DB, and keeps sidecar clean on rename/delete', async () => {
      const target = path.join(usbDir, 'trip.mp4');
      fs.writeFileSync(target, 'video-bytes', 'utf8');

      const tag = metaService.createTag({ name: 'Travel', color: '#14b8a6' });
      const res = await metaService.setFileMetadata(target, {
        tagIds: [tag.id],
        note: 'From USB drive',
        customFields: { Drive: 'SanDisk' },
      });

      expect(res.adsWarning).toBeUndefined();
      expect(res.metadata?.adsSynced).toBe(false);
      expect(res.metadata?.syncSource).toBe('sidecar');
      expect(fs.existsSync(path.join(usbDir, SIDECAR_FILE_NAME))).toBe(true);

      // Properties shows sidecarPresent: true + raw payload
      const props = await fsService.getProperties(target);
      expect(props.adsPresent).toBe(false);
      expect(props.sidecarPresent).toBe(true);
      expect(props.adsPayload?.note).toBe('From USB drive');

      // Bulk-tag multiple files concurrently on the USB folder
      const bulkFiles = Array.from({ length: 6 }, (_, i) => {
        const fp = path.join(usbDir, `doc-${i}.txt`);
        fs.writeFileSync(fp, `content-${i}`, 'utf8');
        return fp;
      });
      const bulkRes = await metaService.applyBulkTags(bulkFiles, { addTagIds: [tag.id] });
      expect(bulkRes.adsWarnings).toHaveLength(0);
      const sidecarEntries = await sidecar.readDirectory(usbDir);
      expect(sidecarEntries.size).toBe(7);

      // Fresh DB (simulating plugging the USB into another PC / new drive letter)
      const otherPcDb = path.join(rootDir, 'other-pc-db');
      const otherStore = createMetadataStore(otherPcDb, backend);
      try {
        const otherMeta = new MetadataService(otherStore, new UnsupportedAdsStub(), new SidecarService());
        const syncRes = await otherMeta.syncDirectoryFromAds(usbDir);
        expect(syncRes.syncedCount).toBe(7);
        expect(syncRes.discoveredTags).toBe(1);

        const recovered = otherMeta.getFileMetadata(target);
        expect(recovered?.syncSource).toBe('sidecar');
        expect(recovered?.note).toBe('From USB drive');
        expect(recovered?.customFields).toEqual({ Drive: 'SanDisk' });
        expect(recovered?.tags[0].name).toBe('Travel');
      } finally {
        otherStore.close();
      }

      // Rename updates sidecar key
      const renameRes = await fsService.renameItem(target, 'holiday.mp4');
      expect(renameRes.ok).toBe(true);
      expect(await sidecar.readEntry(target)).toBeNull();
      expect((await sidecar.readEntry(path.join(usbDir, 'holiday.mp4')))?.note).toBe('From USB drive');

      // Deleting items cleans up their sidecar entries (and removes empty file)
      const allToDelete = [path.join(usbDir, 'holiday.mp4'), ...bulkFiles];
      const delRes = await fsService.deleteItems(allToDelete, true);
      expect(delRes.ok).toBe(true);
      expect(fs.existsSync(path.join(usbDir, SIDECAR_FILE_NAME))).toBe(false);
    });
  }
);
