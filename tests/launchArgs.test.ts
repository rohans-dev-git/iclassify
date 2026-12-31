import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveLaunchDirectoryArg } from '../electron/services/pathUtils';

describe('resolveLaunchDirectoryArg', () => {
  let tempDir: string;
  let folderWithSpaces: string;
  let sampleFile: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iclassify-launch-'));
    folderWithSpaces = path.join(tempDir, 'My USB Folder');
    fs.mkdirSync(folderWithSpaces, { recursive: true });
    sampleFile = path.join(folderWithSpaces, 'notes.txt');
    fs.writeFileSync(sampleFile, 'hello', 'utf8');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('resolves an existing directory path including spaces', () => {
    expect(resolveLaunchDirectoryArg([folderWithSpaces])).toBe(folderWithSpaces);
    expect(resolveLaunchDirectoryArg([`"${folderWithSpaces}"`])).toBe(folderWithSpaces);
  });

  it('handles Windows Explorer drive-root quote escaping quirk', () => {
    expect(resolveLaunchDirectoryArg(['C:"'])).toBe('C:\\');
  });

  it('resolves a file path to its parent directory', () => {
    expect(resolveLaunchDirectoryArg([sampleFile])).toBe(folderWithSpaces);
  });

  it('ignores flags, ".", and nonexistent paths', () => {
    expect(
      resolveLaunchDirectoryArg(['--enable-logging', '.', path.join(tempDir, 'missing-dir')])
    ).toBeNull();
  });
});
