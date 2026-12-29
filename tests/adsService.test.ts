import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdsService } from '../electron/services/adsService';
import type { AdsPayload } from '../src/shared/types';

const isWindows = process.platform === 'win32';

describe.skipIf(!isWindows)('AdsService (NTFS Alternate Data Streams)', () => {
  let tempDir: string;
  let adsService: AdsService;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iclassify-ads-'));
    adsService = new AdsService();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('writes, reads, and deletes ADS on a file without altering contents or mtime', async () => {
    const filePath = path.join(tempDir, 'invoice.txt');
    const originalContent = 'Invoice #1042 — Total $500.00\r\n';
    fs.writeFileSync(filePath, originalContent, 'utf8');

    // Set an explicit historical mtime so we can verify preservation reliably
    const pastTime = new Date('2024-03-15T10:20:30.000Z');
    fs.utimesSync(filePath, pastTime, pastTime);
    const beforeStat = fs.statSync(filePath);

    const payload: AdsPayload = {
      version: 1,
      tags: [
        { name: 'Finance', color: '#eab308' },
        { name: 'Important', color: '#ef4444' },
      ],
      note: 'Q1 client invoice paid via wire',
      customFields: { Client: 'Acme Corp', Year: '2024' },
      updatedAt: new Date().toISOString(),
    };

    const writeRes = await adsService.writeAds(filePath, payload);
    expect(writeRes.ok).toBe(true);

    // Content must be untouched
    expect(fs.readFileSync(filePath, 'utf8')).toBe(originalContent);

    // mtime preserved within 1000ms tolerance
    const afterWriteStat = fs.statSync(filePath);
    expect(Math.abs(afterWriteStat.mtimeMs - beforeStat.mtimeMs)).toBeLessThanOrEqual(1000);

    // Read back payload
    const readBack = await adsService.readAds(filePath);
    expect(readBack).toEqual(payload);

    // Delete ADS
    const delRes = await adsService.deleteAds(filePath);
    expect(delRes.ok).toBe(true);
    expect(await adsService.readAds(filePath)).toBeNull();

    // Content & mtime still intact after ADS deletion
    expect(fs.readFileSync(filePath, 'utf8')).toBe(originalContent);
    const afterDelStat = fs.statSync(filePath);
    expect(Math.abs(afterDelStat.mtimeMs - beforeStat.mtimeMs)).toBeLessThanOrEqual(1000);
  });

  it('writes, reads, and deletes ADS on a directory', async () => {
    const subDir = path.join(tempDir, 'project-folder');
    fs.mkdirSync(subDir);

    const pastTime = new Date('2024-06-01T08:00:00.000Z');
    fs.utimesSync(subDir, pastTime, pastTime);
    const beforeStat = fs.statSync(subDir);

    const payload: AdsPayload = {
      version: 1,
      tags: [{ name: 'Work', color: '#3b82f6' }],
      note: 'Main workspace folder',
      customFields: { Team: 'Platform' },
      updatedAt: new Date().toISOString(),
    };

    const writeRes = await adsService.writeAds(subDir, payload);
    expect(writeRes.ok).toBe(true);
    expect(await adsService.readAds(subDir)).toEqual(payload);

    const afterWriteStat = fs.statSync(subDir);
    expect(Math.abs(afterWriteStat.mtimeMs - beforeStat.mtimeMs)).toBeLessThanOrEqual(1000);

    const delRes = await adsService.deleteAds(subDir);
    expect(delRes.ok).toBe(true);
    expect(await adsService.readAds(subDir)).toBeNull();
  });

  it('returns null / graceful error for drive roots', async () => {
    expect(adsService.getAdsPath('C:\\')).toBeNull();
    expect(adsService.isSupportedForPath('C:\\')).toBe(false);
    expect(await adsService.readAds('C:\\')).toBeNull();

    const writeRes = await adsService.writeAds('C:\\', {
      version: 1,
      tags: [],
      note: '',
      customFields: {},
      updatedAt: new Date().toISOString(),
    });
    expect(writeRes.ok).toBe(false);
    expect(writeRes.error).toBeTruthy();
  });

  it('returns null when no ADS stream exists on a file', async () => {
    const filePath = path.join(tempDir, 'plain.txt');
    fs.writeFileSync(filePath, 'plain', 'utf8');
    expect(await adsService.readAds(filePath)).toBeNull();
  });
});
