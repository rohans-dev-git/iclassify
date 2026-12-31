import fs from 'node:fs';
import path from 'node:path';
import type { FileCategory } from '../../src/shared/types';

const RESERVED_WIN_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const INVALID_WIN_CHARS = /[<>:"/\\|?*\x00-\x1f]/;

export function normalizeWindowsPath(inputPath: string): string {
  const trimmed = inputPath.trim();
  if (!trimmed) return '';
  // Expand bare drive letters like "C:" -> "C:\"
  const withRootSlash = /^[a-zA-Z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed;
  const resolved = path.win32.resolve(withRootSlash);
  const root = path.win32.parse(resolved).root;
  if (resolved.toLowerCase() === root.toLowerCase()) {
    return root.endsWith('\\') ? root : `${root}\\`;
  }
  return resolved.replace(/\\+$/, '');
}

export function toPathKey(inputPath: string): string {
  return normalizeWindowsPath(inputPath).toLowerCase();
}

export function isDriveRoot(inputPath: string): boolean {
  const norm = normalizeWindowsPath(inputPath);
  if (!norm) return false;
  const root = path.win32.parse(norm).root;
  return root.toLowerCase() === norm.toLowerCase();
}

export function getParentDir(inputPath: string): string {
  const norm = normalizeWindowsPath(inputPath);
  if (!norm) return '';
  if (isDriveRoot(norm)) return norm;
  return normalizeWindowsPath(path.win32.dirname(norm));
}

export function getBaseName(inputPath: string): string {
  const norm = normalizeWindowsPath(inputPath);
  if (!norm) return '';
  if (isDriveRoot(norm)) return norm;
  return path.win32.basename(norm);
}

export function getExtension(fileName: string, isDirectory: boolean): string {
  if (isDirectory) return '';
  return path.win32.extname(fileName).toLowerCase();
}

export function isValidWindowsName(name: string): boolean {
  if (!name || name === '.' || name === '..') return false;
  if (/[. ]$/.test(name)) return false;
  if (INVALID_WIN_CHARS.test(name)) return false;
  if (RESERVED_WIN_NAMES.test(name)) return false;
  return true;
}

const IMAGE_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif', '.tif', '.tiff', '.heic',
]);
const DOC_EXTS = new Set([
  '.doc', '.docx', '.odt', '.rtf', '.txt', '.md', '.markdown', '.csv', '.tsv', '.xls', '.xlsx',
  '.ods', '.ppt', '.pptx', '.odp', '.epub', '.log',
]);
const PDF_EXTS = new Set(['.pdf']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.flac', '.aac', '.ogg', '.opus', '.m4a', '.wma']);
const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v', '.flv']);
const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.html', '.htm', '.css',
  '.scss', '.sass', '.less', '.py', '.rs', '.go', '.java', '.kt', '.c', '.h', '.cpp', '.hpp',
  '.cs', '.php', '.rb', '.sh', '.ps1', '.bat', '.cmd', '.sql', '.xml', '.yaml', '.yml', '.toml',
  '.ini', '.env', '.vue', '.svelte', '.graphql', '.prisma',
]);
const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.tgz', '.iso']);
const EXEC_EXTS = new Set(['.exe', '.msi', '.msix', '.appx', '.dll', '.com', '.scr', '.lnk']);

export function classifyExtension(ext: string, isDirectory: boolean): FileCategory {
  if (isDirectory) return 'folder';
  const lower = ext.toLowerCase();
  if (IMAGE_EXTS.has(lower)) return 'image';
  if (PDF_EXTS.has(lower)) return 'pdf';
  if (DOC_EXTS.has(lower)) return 'document';
  if (AUDIO_EXTS.has(lower)) return 'audio';
  if (VIDEO_EXTS.has(lower)) return 'video';
  if (CODE_EXTS.has(lower)) return 'code';
  if (ARCHIVE_EXTS.has(lower)) return 'archive';
  if (EXEC_EXTS.has(lower)) return 'executable';
  return 'other';
}

export function isSameOrDescendantPath(candidatePath: string, ancestorPath: string): boolean {
  const candKey = toPathKey(candidatePath);
  const ancKey = toPathKey(ancestorPath);
  if (candKey === ancKey) return true;
  const prefix = ancKey.endsWith('\\') ? ancKey : `${ancKey}\\`;
  return candKey.startsWith(prefix);
}

export function getCollisionSafeName(
  baseName: string,
  isDirectory: boolean,
  attempt: number
): string {
  if (attempt <= 0) return baseName;
  const suffix = attempt === 1 ? ' - Copy' : ` - Copy (${attempt})`;
  if (isDirectory) return `${baseName}${suffix}`;
  const ext = path.win32.extname(baseName);
  const stem = ext ? baseName.slice(0, -ext.length) : baseName;
  return `${stem}${suffix}${ext}`;
}

export function resolveLaunchDirectoryArg(args: string[], cwd?: string): string | null {
  const execKey = toPathKey(process.execPath);

  for (const raw of args) {
    let cleaned = raw.trim();
    if (!cleaned || cleaned === '.' || cleaned.startsWith('-')) continue;

    // Handle Windows Explorer "%1" drive-root quote escaping quirk (e.g. `E:"` -> `E:\`)
    cleaned = cleaned.replace(/^"+/, '');
    if (/^[a-zA-Z]:"$/.test(cleaned)) {
      cleaned = `${cleaned.slice(0, 2)}\\`;
    } else {
      cleaned = cleaned.replace(/"+$/, '');
    }
    if (!cleaned || cleaned === '.' || cleaned.startsWith('-')) continue;

    const resolved = cwd
      ? normalizeWindowsPath(path.win32.resolve(cwd, cleaned))
      : normalizeWindowsPath(cleaned);
    if (!resolved) continue;

    try {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) return resolved;
      if (stat.isFile()) {
        const key = toPathKey(resolved);
        if (key === execKey || key.endsWith('\\dist-electron\\main.cjs')) {
          continue;
        }
        return getParentDir(resolved);
      }
    } catch {
      // Ignore invalid or nonexistent CLI arguments
    }
  }

  return null;
}
