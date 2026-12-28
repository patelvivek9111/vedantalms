import React, { useState } from 'react';
import { ms } from '../../styles/ms';
import { formatDayTime, helpError, type RequestDetail, type RequestFile, type RequestMessage } from './helpApi';
import { helpUi } from './helpUi';

function FileLink({ file, open }: { file: RequestFile; open: (file: RequestFile) => Promise<Blob> }) {
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  const download = async () => {
    setState('busy');
    try {
      const url = URL.createObjectURL(await open(file));
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState('idle');
    } catch (err) {
      setState(helpError(err, 'We could not open this file. Please try again.'));
    }
  };
  return (
    <li>
      <button type="button" className={`${helpUi.link} min-h-10 break-all text-left text-[16px]`} disabled={state === 'busy'} onClick={() => void download()}>
        {state === 'busy' ? `Downloading ${file.name}…` : `Download ${file.name}`}
      </button>
      {state !== 'idle' && state !== 'busy' && (
        <p role="alert" className={helpUi.error}>
          {state}
        </p>
      )}
    </li>
  );
}

function sender(m: RequestMessage, viewer: RequestDetail['viewer']): string {
  if (m.from === 'requester') return viewer === 'requester' ? 'You' : m.authorName;
  if (m.from === 'platform') return `${m.authorName}, MySl8te`;
  return m.authorName;
}

export function Conversation({ request, openFile }: { request: RequestDetail; openFile?: (file: RequestFile) => Promise<Blob> }) {
  return (
    <ol className={ms.sheet} aria-label="Messages">
      {request.messages.map((m) =>
        m.from === 'system' ? (
          <li key={m.id} className={`${ms.small} border-b border-ms-line px-5 py-3 last:border-0 sm:px-7`}>
            {m.body} · {formatDayTime(m.createdAt)}
          </li>
        ) : (
          <li key={m.id} className={`border-b border-ms-line px-5 py-5 last:border-0 sm:px-7 ${m.internal ? 'bg-ms-gilt-soft' : ''}`}>
            <p className="flex flex-wrap items-baseline gap-x-2 text-[16px]">
              <span className="font-semibold text-ms-ink">{sender(m, request.viewer)}</span>
              <time dateTime={m.createdAt} className="text-[15px] text-ms-muted">
                {formatDayTime(m.createdAt)}
              </time>
              {m.internal && <span className="text-[15px] font-medium text-ms-ink">Internal note, hidden from the person who asked</span>}
            </p>
            <p className={`${helpUi.text} mt-1.5 max-w-[68ch] whitespace-pre-line break-words`}>{m.body}</p>
            {m.files.length > 0 && openFile && (
              <ul className="mt-2">
                {m.files.map((f) => (
                  <FileLink key={f.id} file={f} open={openFile} />
                ))}
              </ul>
            )}
          </li>
        )
      )}
    </ol>
  );
}
