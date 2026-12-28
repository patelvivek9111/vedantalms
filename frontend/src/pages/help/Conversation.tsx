import React, { useState } from 'react';
import { ms } from '../../styles/ms';
import { formatDayTime, helpError, priorityLabel, topicLabel, type RequestDetail, type RequestEvent, type RequestFile, type RequestMessage } from './helpApi';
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

const ADDRESS = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;

/** Message text with web addresses made into links. The full address stays visible, so nobody is sent somewhere unexpected. */
function MessageText({ text }: { text: string }) {
  return (
    <>
      {text.split(ADDRESS).map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className={`${helpUi.link} break-all`}>
            {part}
          </a>
        ) : (
          part
        )
      )}
    </>
  );
}

function eventText({ what, to, byName }: RequestEvent): string {
  const who = byName || 'The help desk';
  if (what === 'status') return `${who} set the status to ${to.toLowerCase()}`;
  if (what === 'assignee') return to === byName ? `${who} took this request` : to ? `${who} asked ${to} to answer` : `${who} set this to nobody answering`;
  if (what === 'priority') return `${who} set the priority to ${priorityLabel(to).toLowerCase()}`;
  if (what === 'topic') return `${who} changed the topic to ${topicLabel(to).toLowerCase()}`;
  if (what === 'tags') return to ? `${who} set the tags to ${to}` : `${who} removed the tags`;
  if (what === 'logged') return `${who} wrote this down for ${to}`;
  return `${who} joined this ${to.charAt(0).toLowerCase()}${to.slice(1)}`;
}

const EARLIER_AFTER = 12;
const SHOWN = 8;

export function Conversation({ request, openFile }: { request: RequestDetail; openFile?: (file: RequestFile) => Promise<Blob> }) {
  const [all, setAll] = useState(false);
  const entries = [
    ...request.messages.map((m) => ({ key: m.id, at: m.createdAt, message: m, event: null })),
    ...(request.history ?? []).map((h, i) => ({ key: `h${i}`, at: h.at, message: null, event: h })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const hidden = !all && entries.length > EARLIER_AFTER ? entries.length - SHOWN : 0;
  // The first message says what the request is about, so it always stays.
  const shown = hidden ? [entries[0], ...entries.slice(hidden)] : entries;

  return (
    <ol className={ms.sheet} aria-label="Messages">
      {shown.map(({ key, at, message: m, event }, i) => (
        <React.Fragment key={key}>
          {hidden > 1 && i === 1 && (
            <li className="border-b border-ms-line bg-ms-sunk px-5 py-2 sm:px-7">
              <button type="button" className={`${helpUi.link} min-h-10 text-[16px]`} onClick={() => setAll(true)}>
                Show {hidden - 1} earlier entries
              </button>
            </li>
          )}
          {event || m!.from === 'system' ? (
            <li className={`${ms.small} break-words border-b border-ms-line px-5 py-2.5 last:border-0 sm:px-7`}>
              {event ? eventText(event) : m!.body} · <time dateTime={at}>{formatDayTime(at)}</time>
            </li>
          ) : (
            <li className={`border-b border-ms-line px-5 py-5 last:border-0 sm:px-7 ${m!.internal ? 'bg-ms-gilt-soft' : ''}`}>
              <p className="flex flex-wrap items-baseline gap-x-2 text-[16px]">
                <span className="font-semibold text-ms-ink">{sender(m!, request.viewer)}</span>
                <time dateTime={at} className="text-[15px] text-ms-muted">
                  {formatDayTime(at)}
                </time>
                {m!.internal && <span className="text-[15px] font-medium text-ms-ink">Internal note, hidden from the person who asked</span>}
              </p>
              <p className={`${helpUi.text} mt-1.5 max-w-[68ch] whitespace-pre-line break-words`}>
                <MessageText text={m!.body} />
              </p>
              {m!.files.length > 0 && openFile && (
                <ul className="mt-2">
                  {m!.files.map((f) => (
                    <FileLink key={f.id} file={f} open={openFile} />
                  ))}
                </ul>
              )}
            </li>
          )}
        </React.Fragment>
      ))}
    </ol>
  );
}
