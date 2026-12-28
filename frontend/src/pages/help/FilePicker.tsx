import React, { useId, useState } from 'react';
import { ms } from '../../styles/ms';
import { helpUi } from './helpUi';

const MAX_FILES = 3;
const MAX_MB = 10;
const TYPES = '.jpg,.jpeg,.png,.gif,.pdf,.txt,.csv,.xlsx,.docx';
const ALLOWED = new Set(TYPES.split(','));

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function FilePicker({ files, onChange, label = 'Files' }: { files: File[]; onChange: (files: File[]) => void; label?: string }) {
  const id = useId();
  const [error, setError] = useState('');

  const add = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list);
    const wrongType = picked.find((f) => !ALLOWED.has(f.name.slice(f.name.lastIndexOf('.')).toLowerCase()));
    const tooBig = picked.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (wrongType) return setError(`“${wrongType.name}” cannot be attached. Use a picture, PDF, Word, Excel, CSV or text file.`);
    if (tooBig) return setError(`“${tooBig.name}” is larger than ${MAX_MB} MB. Attach a smaller copy.`);
    if (files.length + picked.length > MAX_FILES) return setError(`You can attach up to ${MAX_FILES} files.`);
    setError('');
    return onChange([...files, ...picked]);
  };

  return (
    <div>
      <p id={`${id}-label`} className={ms.label}>
        {label} <span className="font-normal text-ms-muted">(optional)</span>
      </p>
      {files.length > 0 && (
        <ul className="mt-1.5 rounded-md border border-ms-line">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 border-b border-ms-line px-3.5 py-2 text-[16px] last:border-0">
              <span className="min-w-0 break-words">
                {f.name} <span className="text-ms-muted">{size(f.size)}</span>
              </span>
              <button type="button" className={`${helpUi.link} min-h-10 shrink-0`} aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, n) => n !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length < MAX_FILES && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <label
            htmlFor={id}
            className={`${ms.btnSecondary} cursor-pointer focus-within:ring-2 focus-within:ring-ms-accent focus-within:ring-offset-2 focus-within:ring-offset-ms-page`}
          >
            Attach files
            <input
              id={id}
              type="file"
              multiple
              accept={TYPES}
              className="sr-only"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <span className={ms.small}>
            Up to {MAX_FILES} files, {MAX_MB} MB each
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className={`${helpUi.error} mt-2`}>
          {error}
        </p>
      )}
    </div>
  );
}
