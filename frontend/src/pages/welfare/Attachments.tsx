import React, { useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react';
import axios from 'axios';
import { registrarAuthHeaders, registrarUrl } from '../registrar/registrarApi';
import type { Attachment } from '../registrar/welfareApi';
import { formatFileSize } from '../../utils/fileTypes';
import { useUi } from './welfareUi';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const LINE = 'flex items-center gap-3 px-3.5 py-2.5';

const FileIcon = ({ image }: { image: boolean }) => {
  const Icon = image ? ImageIcon : FileText;
  return <Icon className="h-5 w-5 shrink-0 opacity-70" aria-hidden />;
};

/** Photos and PDFs open in a new tab; Word files download. The files need a sign-in, so a plain link won't do. */
async function openFile(path: string, file: Attachment) {
  const viewable = file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf';
  // Opened before the download starts, or the browser blocks it as a pop-up.
  const tab = viewable ? window.open('', '_blank') : null;
  try {
    const res = await axios.get(registrarUrl(path), { headers: registrarAuthHeaders(), responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    if (tab) tab.location.href = url;
    else {
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** The files sent with a report. `pathFor` gives the address this reader may use. */
export function AttachmentList({ files, pathFor }: { files?: Attachment[]; pathFor: (file: Attachment) => string }) {
  const ui = useUi();
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  if (!files?.length) return null;

  const open = async (file: Attachment) => {
    setError('');
    setOpening(file.fileAssetId);
    try {
      await openFile(pathFor(file), file);
    } catch {
      setError(`Could not open ${file.name}. Please try again.`);
    } finally {
      setOpening('');
    }
  };

  return (
    <section>
      <h4 className={ui.label}>{files.length === 1 ? 'Attachment' : 'Attachments'}</h4>
      <ul className={`${ui.sheet} ${ui.divide} mt-2`}>
        {files.map((file) => (
          <li key={file.fileAssetId}>
            <button
              type="button"
              className={`${LINE} ${ui.rowHover} w-full text-left`}
              disabled={opening === file.fileAssetId}
              onClick={() => void open(file)}
            >
              <FileIcon image={file.mimeType.startsWith('image/')} />
              <span className={`${ui.text} min-w-0 flex-1 break-words`}>{file.name}</span>
              <span className={`${ui.meta} shrink-0`}>{opening === file.fileAssetId ? 'Opening…' : formatFileSize(file.size)}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className={`${ui.alertError} mt-2`}>
          {error}
        </p>
      )}
    </section>
  );
}

/** Optional files for a new report. They are sent when the report is saved. */
export function AttachmentPicker({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
  const ui = useUi();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  const add = (picked: File[]) => {
    const fresh = picked.filter((file) => !files.some((other) => other.name === file.name && other.size === file.size));
    const allowed = fresh.filter((file) => /\.(pdf|jpe?g|png|docx?)$/i.test(file.name) && file.size <= MAX_BYTES);
    const problems = [];
    if (allowed.length < fresh.length) problems.push('Use photos (JPG or PNG), PDF or Word files, up to 10 MB each.');
    if (files.length + allowed.length > MAX_FILES) problems.push(`You can attach up to ${MAX_FILES} files.`);
    setError(problems.join(' '));
    onChange([...files, ...allowed].slice(0, MAX_FILES));
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={`${ui.btnSecondary} gap-2`} disabled={disabled || files.length >= MAX_FILES} onClick={() => input.current?.click()}>
          <Paperclip className="h-[18px] w-[18px] shrink-0" aria-hidden />
          Attach files
        </button>
        <span className={ui.meta}>Optional. Photos, PDF or Word, up to 10 MB each.</span>
      </div>
      <input
        ref={input}
        type="file"
        aria-label="Attach files"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => {
          add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      {files.length > 0 && (
        <ul className={`${ui.sheet} ${ui.divide} mt-3`} aria-label="Files to send">
          {files.map((file) => (
            <li key={`${file.name}-${file.size}`} className={LINE}>
              <FileIcon image={file.type.startsWith('image/')} />
              <span className={`${ui.text} min-w-0 flex-1 break-words`}>{file.name}</span>
              <span className={`${ui.meta} shrink-0`}>{formatFileSize(file.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                disabled={disabled}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center !p-0"
                onClick={() => onChange(files.filter((other) => other !== file))}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className={`${ui.alertError} mt-2`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** "2 files", for a row in a list. */
export function AttachmentCount({ files }: { files?: Attachment[] }) {
  if (!files?.length) return null;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Paperclip className="h-3.5 w-3.5" aria-hidden />
      {files.length === 1 ? '1 file' : `${files.length} files`}
    </span>
  );
}
