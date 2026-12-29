import {
  archiveOutline,
  codeSlashOutline,
  desktopOutline,
  documentsOutline,
  documentTextOutline,
  downloadOutline,
  folderOutline,
  homeOutline,
  imageOutline,
  imagesOutline,
  musicalNotesOutline,
  terminalOutline,
  videocamOutline,
} from 'ionicons/icons';
import type { FileCategory, FileEntry } from '../shared/types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${exp === 0 ? Math.round(val) : val.toFixed(val >= 100 ? 0 : 1)} ${units[exp]}`;
}

export function formatDate(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getCategoryIcon(category: FileCategory): string {
  switch (category) {
    case 'folder':
      return folderOutline;
    case 'image':
      return imageOutline;
    case 'pdf':
    case 'document':
      return documentTextOutline;
    case 'audio':
      return musicalNotesOutline;
    case 'video':
      return videocamOutline;
    case 'code':
      return codeSlashOutline;
    case 'archive':
      return archiveOutline;
    case 'executable':
      return terminalOutline;
    default:
      return documentTextOutline;
  }
}

export function getCategoryColor(category: FileCategory): string {
  switch (category) {
    case 'folder':
      return '#eab308';
    case 'image':
      return '#14b8a6';
    case 'pdf':
      return '#ef4444';
    case 'document':
      return '#3b82f6';
    case 'audio':
      return '#a855f7';
    case 'video':
      return '#ec4899';
    case 'code':
      return '#0ea5e9';
    case 'archive':
      return '#f97316';
    case 'executable':
      return '#64748b';
    default:
      return '#94a3b8';
  }
}

export function getCategoryLabel(category: FileCategory): string {
  switch (category) {
    case 'folder':
      return 'Folder';
    case 'image':
      return 'Image';
    case 'pdf':
      return 'PDF';
    case 'document':
      return 'Document';
    case 'audio':
      return 'Audio';
    case 'video':
      return 'Video';
    case 'code':
      return 'Code';
    case 'archive':
      return 'Archive';
    case 'executable':
      return 'App';
    default:
      return 'File';
  }
}

export function getFileTypeLabel(entry: FileEntry): string {
  if (entry.isDirectory) return 'Folder';
  if (entry.extension) return `${entry.extension.slice(1).toUpperCase()} File`;
  return getCategoryLabel(entry.category);
}

export function getQuickAccessIcon(iconKey: string): string {
  switch (iconKey) {
    case 'desktop':
      return desktopOutline;
    case 'documents':
      return documentsOutline;
    case 'download':
      return downloadOutline;
    case 'images':
      return imagesOutline;
    case 'musical-notes':
      return musicalNotesOutline;
    case 'videocam':
      return videocamOutline;
    case 'home':
    default:
      return homeOutline;
  }
}

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

export function getBreadcrumbs(dirPath: string): BreadcrumbSegment[] {
  if (!dirPath) return [];
  const clean = dirPath.replace(/\//g, '\\').replace(/\\+$/, '');
  const driveMatch = clean.match(/^([a-zA-Z]:)(?:\\(.*))?$/);
  if (!driveMatch) {
    return [{ label: clean, path: dirPath }];
  }

  const drive = `${driveMatch[1]}\\`;
  const rest = driveMatch[2] ? driveMatch[2].split('\\').filter(Boolean) : [];
  const segments: BreadcrumbSegment[] = [{ label: driveMatch[1], path: drive }];

  let current = driveMatch[1];
  for (const part of rest) {
    current = `${current}\\${part}`;
    segments.push({ label: part, path: current });
  }
  return segments;
}

export function getParentPath(dirPath: string): string {
  if (!dirPath) return '';
  const clean = dirPath.replace(/\//g, '\\').replace(/\\+$/, '');
  if (/^[a-zA-Z]:$/.test(clean)) return `${clean}\\`;
  const lastSlash = clean.lastIndexOf('\\');
  if (lastSlash === -1) return dirPath;
  const parent = clean.slice(0, lastSlash);
  return /^[a-zA-Z]:$/.test(parent) ? `${parent}\\` : parent;
}

export function buildPreviewUrl(filePath: string): string {
  return `iclassify-file://local/?path=${encodeURIComponent(filePath)}`;
}

export function getContrastTextColor(hexColor: string): string {
  const hex = hexColor.replace('#', '');
  if (hex.length !== 6) return '#ffffff';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#ffffff';
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0f172a' : '#ffffff';
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (target.closest('ion-input, ion-textarea, ion-searchbar, [contenteditable="true"]')) {
    return true;
  }
  return false;
}
