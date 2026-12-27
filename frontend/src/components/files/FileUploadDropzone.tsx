import React, { useCallback, useId, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { ErrorBanner } from '../../design-system';
import '../../styles/msTheme.css';

const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;

interface FileUploadDropzoneProps {
  onFilesSelected: (files: File[]) => void;
  disabled?: boolean;
  multiple?: boolean;
  accept?: string;
  label?: string;
  hint?: string;
  className?: string;
  maxFileSizeBytes?: number;
  /** Mobile camera capture: environment | user */
  capture?: 'environment' | 'user' | boolean;
  /** A plain attach button; files can still be dropped on it. Needs an `.ms-theme` page. */
  compact?: boolean;
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept) return true;
  const tokens = accept.split(',').map((t) => t.trim().toLowerCase());
  const name = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token);
    if (token.endsWith('/*')) return mime.startsWith(token.replace('/*', '/'));
    return mime === token;
  });
}

const FileUploadDropzone: React.FC<FileUploadDropzoneProps> = ({
  onFilesSelected,
  disabled = false,
  multiple = true,
  accept,
  label = 'Choose files to attach',
  hint = 'Click to browse or drag files here',
  className = '',
  maxFileSizeBytes = DEFAULT_MAX_BYTES,
  capture,
  compact = false,
}) => {
  const inputId = useId();
  const [dragOver, setDragOver] = useState(false);
  const [rejectMsg, setRejectMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const validateAndEmit = useCallback(
    (list: FileList | null) => {
      if (!list?.length) return;
      const accepted: File[] = [];
      const rejected: string[] = [];
      for (const file of Array.from(list)) {
        if (!matchesAccept(file, accept)) {
          rejected.push(`${file.name}: type not allowed`);
          continue;
        }
        if (file.size > maxFileSizeBytes) {
          rejected.push(`${file.name}: exceeds size limit`);
          continue;
        }
        accepted.push(file);
      }
      if (rejected.length) setRejectMsg(rejected.join('; '));
      else setRejectMsg(null);
      if (accepted.length) onFilesSelected(accepted);
    },
    [accept, maxFileSizeBytes, onFilesSelected]
  );

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (disabled) return;
    validateAndEmit(e.dataTransfer.files);
  };

  return (
    <div className={className}>
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className="relative"
      >
        {compact ? (
          <button
            type="button"
            disabled={disabled}
            onClick={openPicker}
            className={`inline-flex items-center gap-2 rounded-md px-2.5 py-3 text-[16px] font-medium leading-none text-ms-ink transition-colors hover:bg-ms-sunk disabled:opacity-60 ${
              dragOver ? 'bg-ms-sunk' : ''
            }`}
          >
            <Paperclip className="h-[18px] w-[18px] text-ms-muted" aria-hidden />
            {label}
          </button>
        ) : (
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          onClick={openPicker}
          className={`ms-theme ms-app flex w-full min-h-[48px] items-center gap-3 rounded-md border bg-ms-page px-3 py-2.5 text-left transition-colors touch-manipulation ${
            disabled
              ? 'cursor-not-allowed border-ms-line opacity-50'
              : dragOver
                ? 'border-ms-accent bg-ms-sunk'
                : 'border-ms-line hover:bg-ms-sunk'
          }`}
        >
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${
              dragOver ? 'bg-ms-sunk text-ms-accent' : 'text-ms-muted'
            }`}
            aria-hidden
          >
            <Paperclip className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-medium text-ms-ink">
              {label}
            </span>
            <span className="block truncate text-[15px] text-ms-muted">{hint}</span>
          </span>
          <span className="shrink-0 rounded-md border border-ms-line px-3 py-1.5 text-[15px] font-medium text-ms-ink">
            Browse
          </span>
        </button>
        )}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        className="sr-only"
        multiple={multiple}
        accept={accept}
        capture={capture === true ? 'environment' : capture || undefined}
        disabled={disabled}
        onChange={(e) => {
          validateAndEmit(e.target.files);
          e.target.value = '';
        }}
      />
      {rejectMsg && <ErrorBanner className="mt-2" message={rejectMsg} onRetry={() => setRejectMsg(null)} />}
    </div>
  );
};

export default FileUploadDropzone;
