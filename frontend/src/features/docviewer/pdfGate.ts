import { detectPreviewKind, getExtension, type NormalizedFile } from '../../utils/fileTypes';
import { isDocViewerAnnotationsEnabled } from './flags';

const CONVERTIBLE_OFFICE_EXT = new Set(['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls']);

function isConvertibleOfficeFile(file: { name?: string; mimeType?: string }): boolean {
  const name = file.name || '';
  const ext = getExtension(name);
  if (CONVERTIBLE_OFFICE_EXT.has(ext)) return true;
  const mime = (file.mimeType || '').toLowerCase();
  return (
    mime.includes('wordprocessingml') ||
    mime.includes('spreadsheetml') ||
    mime.includes('presentationml') ||
    mime === 'application/msword' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.ms-powerpoint'
  );
}

/** FileAsset eligible for DocViewer Annotate / View annotated feedback (PDF or convertible Office). */
export function isDocViewerAnnotatableFile(file: {
  fileAssetId?: string;
  name?: string;
  mimeType?: string;
}): boolean {
  if (!file?.fileAssetId) return false;
  const kind = detectPreviewKind({
    name: file.name || '',
    mimeType: file.mimeType,
  });
  if (kind === 'pdf') return true;
  if (kind === 'office') return isConvertibleOfficeFile(file);
  return false;
}

/** @deprecated alias — includes Office since Phase 5 */
export function isDocViewerPdfFile(file: {
  fileAssetId?: string;
  name?: string;
  mimeType?: string;
}): boolean {
  return isDocViewerAnnotatableFile(file);
}

export function listDocViewerPdfFiles(files: NormalizedFile[]): NormalizedFile[] {
  if (!isDocViewerAnnotationsEnabled()) return [];
  return files.filter((f) => isDocViewerAnnotatableFile(f));
}

export function listDocViewerAnnotatableFiles(files: NormalizedFile[]): NormalizedFile[] {
  return listDocViewerPdfFiles(files);
}
